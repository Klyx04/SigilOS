/**
 * Lot 2 bis phase 2 — adaptateurs purs snapshot client → lignes de la base (réconciliation).
 *
 * Séparés du script d'écriture (`scripts/reconcile-game-data.ts`) pour être testés sans base :
 *   · `GameCharacteristic` / `GameEffect` depuis `characteristics` / `effects` (mêmes règles que
 *     le référentiel DofusDB de `src/lib/market/referential-siphon.ts`) ;
 *   · `GameItemSet` depuis `item_sets` (mêmes règles de paliers / codes de stat que
 *     `item-sets-siphon.ts`, source client) ;
 *   · `GameQuest` depuis `quests` + `quest_categories` (nom/niveaux/catégorie seulement ;
 *     le contenu curé n'est jamais touché ici).
 *
 * Aucune écriture ici : seuls des plans validés/normalisés.
 */

import crypto from "crypto";
import path from "path";
import { normalizeItemSetTiers, type ItemSetTier } from "./dofus-set-bonuses";
import { isNonStatEffectId, resolveStatLineCode } from "./dofus-stat-lines";
import { stableStringify } from "./stable-json";
import { toNativeEffects, type DofusItemEffectLike, type MarketNativeEffect } from "./market/effects";
import { resolveMarketItemFamily } from "./market/item-families";
import { COMBAT_SPELLS_PAYLOAD_VERSION } from "./dofensive-spells";
import { cleanDofusText } from "./dofus-spells";

export interface ReconcileCharacteristic {
    id: number;
    name: string;
    keyword: string | null;
    iconKey: string | null;
}

export interface ReconcileEffect {
    id: number;
    name: string;
    characteristic: number | null;
    isInPercent: boolean;
    category: number | null;
    iconKey: string | null;
    characteristicOperator: string | null;
    isNegativeValue: boolean;
}

export interface ReconcileItemSetTierEffect {
    code: string;
    value: number;
    effectId: number;
}

export interface ReconcileItemSetTier {
    count: number;
    effects: ReconcileItemSetTierEffect[];
}

export interface ReconcileItemSet {
    id: number;
    name: string;
    itemCount: number;
    itemsIds: number[];
    tiers: ReconcileItemSetTier[];
    dataHash: string;
}

export interface ReconcileQuest {
    dofusDbId: number;
    name: string;
    levelMin: number | null;
    levelMax: number | null;
    category: string | null;
}

/** Effet d'objet stocké dans `GameItem.effects` (forme compacte compatible UI historique). */
export interface ReconcileItemEffect {
    effectId: number;
    characteristic: number | null;
    diceNum: number;
    diceSide: number;
    value: number;
    category: number | null;
    elementId: number | null;
}

/** Recette persistée dans `GameItem.recipe` (même forme que `SiphonedRecipe`). */
export interface ReconcileStoredRecipe {
    job: { id: number } | null;
    resultLevel: number | null;
    ingredients: Array<{ id: number; name: { fr: string } }>;
    quantities: number[];
}

export interface ReconcileRecipe {
    resultId: number;
    resultName: string | null;
    resultLevel: number | null;
    stored: ReconcileStoredRecipe;
}

export interface ReconcileItem {
    ankamaId: number;
    name: string;
    level: number;
    description: string | null;
    typeId: number | null;
    typeName: string;
    superTypeId: number | null;
    superTypeName: string | null;
    category: "equipment" | "resources" | "consumables" | "cosmetics";
    effects: ReconcileItemEffect[];
    nativeEffects: MarketNativeEffect[] | null;
    hasRecipe: boolean;
    recipe: ReconcileStoredRecipe | null;
    realWeight: number | null;
    priceNpc: number | null;
    itemSetId: number | null;
    itemSetName: string | null;
    /** `null` = aucune condition ; `criterionsKnown=false` = champ absent du snapshot → ne pas écraser. */
    criterions: string | null;
    criterionsKnown: boolean;
    dataHash: string;
}

export interface ReconcileItemBuildContext {
    types: ReadonlyMap<number, { name: string; superTypeId: number | null }>;
    setNames: ReadonlyMap<number, string>;
    effectDefinitions: ReadonlyMap<number, { characteristic: number | null; category: number | null }>;
    superTypeNames: ReadonlyMap<number, string>;
    recipe: ReconcileRecipe | null;
}

export interface ReconcileUnmappedEffect {
    effectId: number;
    characteristic: number | null;
}

function toInt(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Math.trunc(Number(value));
    return null;
}

function toText(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function buildCharacteristicFromSnapshot(record: Record<string, unknown>): ReconcileCharacteristic | null {
    const id = toInt(record.id);
    if (id === null || id <= 0) return null;
    return {
        id,
        name: toText(record.name) ?? `Caractéristique ${id}`,
        keyword: toText(record.keyword),
        iconKey: toText(record.asset),
    };
}

function cleanEffectDescription(description: string | null): string | null {
    if (!description) return null;
    const cleaned = description
        .replace(/\{\{[^}]*\}\}/g, " ")
        .replace(/\{[^}]*\}/g, " ")
        .replace(/#\d+(~\d+)?/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim()
        .replace(/^[-+]\s*/, "");
    return cleaned || null;
}

export function buildEffectFromSnapshot(
    record: Record<string, unknown>,
    characteristicNames: ReadonlyMap<number, string>,
): ReconcileEffect | null {
    const id = toInt(record.id);
    if (id === null || id <= 0) return null;
    const characteristic = toInt(record.characteristic);
    const description = toText(record.description);
    const fromCharacteristic = characteristic !== null ? characteristicNames.get(characteristic) : undefined;
    const name = fromCharacteristic ?? cleanEffectDescription(description) ?? `Effet ${id}`;
    const iconId = toInt(record.icon_id);
    return {
        id,
        name,
        characteristic,
        isInPercent: toInt(record.is_in_percent) === 1,
        category: toInt(record.category),
        iconKey: iconId !== null ? String(iconId) : null,
        characteristicOperator: toText(record.characteristic_operator),
        isNegativeValue: description ? description.trim().startsWith("-") : false,
    };
}

function normalizeClientItemSetTiers(
    rawTiers: unknown[],
    effectCharacteristics: ReadonlyMap<number, number | null>,
): { tiers: ReconcileItemSetTier[]; ignored: ReconcileUnmappedEffect[] } {
    const tiers: ReconcileItemSetTier[] = [];
    const ignored: ReconcileUnmappedEffect[] = [];
    for (let index = 0; index < rawTiers.length; index += 1) {
        const rawTier = rawTiers[index];
        if (!Array.isArray(rawTier) || rawTier.length === 0) continue;
        const effects: ReconcileItemSetTierEffect[] = [];
        for (const rawEffect of rawTier) {
            if (!rawEffect || typeof rawEffect !== "object") continue;
            const line = rawEffect as Record<string, unknown>;
            const effectId = toInt(line.effect_id);
            if (effectId === null || effectId <= 0) continue;
            if (isNonStatEffectId(effectId)) continue;
            const characteristic = effectCharacteristics.get(effectId) ?? null;
            const diceNum = toInt(line.dice_num) ?? 0;
            const rawValue = toInt(line.value) ?? 0;
            const value = diceNum !== 0 ? diceNum : rawValue;
            if (value === 0) continue;
            const code = resolveStatLineCode({ characteristic, effectId });
            if (!code) {
                // Ligne non mappable (métadonnée/cosmétique ou effet sans code de stat : ex. 10
                // attitude, 146 « Change les paroles », 2897 « max. ») : on l'écarte sans
                // inventer de stat, et on la signale pour revue (jamais devinée en Vitalité).
                ignored.push({ effectId, characteristic });
                continue;
            }
            effects.push({ code, value: Math.round(value), effectId });
        }
        if (effects.length > 0) tiers.push({ count: index + 1, effects });
    }
    return { tiers, ignored };
}

export function buildItemSetFromSnapshot(
    record: Record<string, unknown>,
    effectCharacteristics: ReadonlyMap<number, number | null>,
):
    | { ok: true; set: ReconcileItemSet; ignored: ReconcileUnmappedEffect[] }
    | { ok: false; id: number | null; reason: string } {
    const id = toInt(record.id);
    if (id === null || id <= 0) return { ok: false, id: null, reason: "id invalide" };
    const name = toText(record.name);
    if (!name) return { ok: false, id, reason: "nom absent" };

    const rawItems = Array.isArray(record.items) ? record.items : [];
    const itemsIds = [
        ...new Set(
            rawItems
                .map((entry) => toInt(entry))
                .filter((itemId): itemId is number => itemId !== null && itemId > 0),
        ),
    ];
    if (itemsIds.length === 0) return { ok: false, id, reason: "aucune pièce" };
    if (!Array.isArray(record.effects)) return { ok: false, id, reason: "paliers absents" };

    const normalized = normalizeClientItemSetTiers(record.effects, effectCharacteristics);
    const validatedTiers = normalizeItemSetTiers(normalized.tiers) as ReconcileItemSetTier[];
    const dataHash = crypto
        .createHash("md5")
        .update(stableStringify({ name, itemsIds, tiers: validatedTiers }))
        .digest("hex");
    return {
        ok: true,
        set: {
            id,
            name: name.slice(0, 120),
            itemCount: itemsIds.length,
            itemsIds,
            tiers: validatedTiers,
            dataHash,
        },
        ignored: normalized.ignored,
    };
}

export function buildQuestFromSnapshot(
    record: Record<string, unknown>,
    categoryNames: ReadonlyMap<number, string>,
): ReconcileQuest | null {
    const dofusDbId = toInt(record.id);
    if (dofusDbId === null || dofusDbId <= 0) return null;
    const name = toText(record.name);
    if (!name) return null;
    const categoryId = toInt(record.category_id);
    const category = categoryId !== null ? (categoryNames.get(categoryId) ?? null) : null;
    return {
        dofusDbId,
        name,
        levelMin: toInt(record.level_min),
        levelMax: toInt(record.level_max),
        category,
    };
}

const MAX_RECIPE_INGREDIENTS = 50;
const MAX_EFFECTS_PER_ITEM = 80;

/** Recette d'artisanat client (`recipes`) → forme persistée `GameItem.recipe`. */
export function buildRecipeFromSnapshot(record: Record<string, unknown>): ReconcileRecipe | null {
    const resultId = toInt(record.result_id);
    if (resultId === null || resultId <= 0) return null;
    const rawIngredients = Array.isArray(record.ingredients) ? record.ingredients : [];
    if (rawIngredients.length === 0) return null;
    const rawQuantities = Array.isArray(record.quantities) ? record.quantities : [];
    const ingredientIds = Array.isArray(record.ingredient_ids) ? record.ingredient_ids : [];
    const ingredients: Array<{ id: number; name: { fr: string } }> = [];
    const quantities: number[] = [];
    for (let index = 0; index < rawIngredients.length && ingredients.length < MAX_RECIPE_INGREDIENTS; index += 1) {
        const raw = rawIngredients[index];
        if (!raw || typeof raw !== "object") continue;
        const entry = raw as Record<string, unknown>;
        const id = toInt(entry.id ?? ingredientIds[index]);
        if (id === null || id <= 0) continue;
        const name = (toText(entry.name) ?? `Ingrédient ${id}`).slice(0, 120);
        const quantity = Math.min(Math.max(toInt(entry.quantity) ?? toInt(rawQuantities[index]) ?? 1, 1), 9999);
        ingredients.push({ id, name: { fr: name } });
        quantities.push(quantity);
    }
    if (ingredients.length === 0) return null;
    const jobId = toInt(record.job_id);
    const stored: ReconcileStoredRecipe = {
        job: jobId !== null && jobId > 0 ? { id: jobId } : null,
        resultLevel: toInt(record.result_level),
        ingredients,
        quantities,
    };
    return {
        resultId,
        resultName: toText(record.result_name)?.slice(0, 160) ?? null,
        resultLevel: stored.resultLevel,
        stored,
    };
}

/** Signature comparable d'une recette persistée (ordre des ingrédients neutralisé). */
export function storedRecipeComparable(recipe: unknown): string {
    if (!recipe || typeof recipe !== "object" || Array.isArray(recipe)) return "";
    const entry = recipe as Record<string, unknown>;
    const ingredients = Array.isArray(entry.ingredients) ? entry.ingredients : [];
    const quantities = Array.isArray(entry.quantities) ? entry.quantities : [];
    const pairs: string[] = [];
    for (let index = 0; index < ingredients.length; index += 1) {
        const ing = ingredients[index];
        if (!ing || typeof ing !== "object") continue;
        const id = toInt((ing as Record<string, unknown>).id);
        const qty = toInt(quantities[index]) ?? 1;
        if (id === null || id <= 0) continue;
        pairs.push(`${id}:${Math.max(qty, 1)}`);
    }
    pairs.sort();
    return JSON.stringify({ level: toInt(entry.resultLevel), items: pairs });
}

function mapClientItemEffect(
    raw: unknown,
    effectDefinitions: ReadonlyMap<number, { characteristic: number | null; category: number | null }>,
): ReconcileItemEffect | null {
    if (!raw || typeof raw !== "object") return null;
    const fx = raw as Record<string, unknown>;
    const effectId = toInt(fx.effect_id ?? fx.effectId);
    if (effectId === null || effectId <= 0) return null;
    const definition = effectDefinitions.get(effectId);
    const element = toInt(fx.effect_element ?? fx.elementId);
    return {
        effectId,
        characteristic: toInt(fx.characteristic) ?? definition?.characteristic ?? null,
        diceNum: toInt(fx.dice_num ?? fx.diceNum) ?? 0,
        diceSide: toInt(fx.dice_side ?? fx.diceSide) ?? 0,
        value: toInt(fx.value) ?? 0,
        category: toInt(fx.category) ?? definition?.category ?? null,
        elementId: element !== null && element >= 0 ? element : null,
    };
}

function isConsumableTypeName(typeName: string): boolean {
    const typeLower = typeName.toLowerCase();
    return (
        typeLower.includes("consommable") ||
        typeLower.includes("potion") ||
        typeLower.includes("pain") ||
        typeLower.includes("viande") ||
        typeLower.includes("bière") ||
        typeLower.includes("boisson") ||
        typeLower.includes("friandise") ||
        typeLower.includes("nourriture")
    );
}

/**
 * Objet client (`items` + `item_types` + `effects` + `item_sets` + `recipes`) → `GameItem`.
 * Les flags `twoHanded`/`isLegendary`/`isSaleable` et `conditions` ne sont **pas** exposés
 * par le client : ils ne sont jamais écrasés (conservés côté base / défauts à la création).
 */
export function buildItemFromSnapshot(
    record: Record<string, unknown>,
    context: ReconcileItemBuildContext,
): { ok: true; item: ReconcileItem } | { ok: false; id: number | null; name: string | null; reason: string } {
    const ankamaId = toInt(record.id);
    if (ankamaId === null || ankamaId <= 0) return { ok: false, id: null, name: toText(record.name), reason: "id invalide" };
    const name = toText(record.name);
    if (!name) return { ok: false, id: ankamaId, name: null, reason: "nom absent" };

    const typeId = toInt(record.type_id);
    const type = typeId !== null ? context.types.get(typeId) : undefined;
    const typeName = type?.name?.trim() || "Item";
    const superTypeId = type?.superTypeId ?? null;
    const superTypeName = superTypeId !== null ? (context.superTypeNames.get(superTypeId) ?? null) : null;

    const family = resolveMarketItemFamily({ typeId, superTypeId, typeName });
    const category: ReconcileItem["category"] =
        family === "EQUIPMENT"
            ? "equipment"
            : family === "COSMETIC"
              ? "cosmetics"
              : isConsumableTypeName(typeName)
                ? "consumables"
                : "resources";

    const rawEffects = Array.isArray(record.effects) ? record.effects : [];
    const effects: ReconcileItemEffect[] = [];
    for (const raw of rawEffects) {
        if (effects.length >= MAX_EFFECTS_PER_ITEM) break;
        const mapped = mapClientItemEffect(raw, context.effectDefinitions);
        if (mapped) effects.push(mapped);
    }
    const nativeEffects = toNativeEffects({ effects: effects as unknown as DofusItemEffectLike[] });

    const setRaw = toInt(record.item_set_id);
    const itemSetId = setRaw !== null && setRaw > 0 ? setRaw : null;
    const itemSetName = itemSetId !== null ? (context.setNames.get(itemSetId) ?? null) : null;
    const description = toText(record.description);
    const criterionsKnown = record.criterions !== undefined;
    const criterionsRaw = criterionsKnown ? toText(record.criterions) : null;
    const criterions = criterionsRaw ? criterionsRaw.slice(0, 500) : null;
    const recipe = context.recipe?.stored ?? null;

    const base = {
        ankamaId,
        name: name.slice(0, 200),
        level: Math.max(1, toInt(record.level) ?? 1),
        description,
        typeId,
        typeName: typeName.slice(0, 120),
        superTypeId,
        superTypeName: superTypeName ? superTypeName.slice(0, 120) : null,
        category,
        effects,
        nativeEffects,
        hasRecipe: recipe !== null,
        recipe,
        realWeight: toInt(record.real_weight),
        priceNpc: toInt(record.price),
        itemSetId,
        itemSetName: itemSetName ? itemSetName.slice(0, 160) : null,
        criterions,
    };
    const dataHash = crypto.createHash("md5").update(stableStringify(base)).digest("hex");
    return { ok: true, item: { ...base, criterionsKnown, dataHash } };
}

// ─── Passe E — bestiaire (MonsterStat + résumé Monster/MonsterFamily) ─────────

export interface ReconcileMonsterGrade {
    grade: number;
    level: number;
    lifePoints: number;
    actionPoints: number;
    movementPoints: number;
    resists: {
        neutral: number;
        earth: number;
        fire: number;
        water: number;
        air: number;
    };
    carac: {
        wisdom: number;
        strength: number;
        intelligence: number;
        chance: number;
        agility: number;
        paDodge: number;
        pmDodge: number;
        gradeXp: number;
    };
    power: number | null;
    damage: number;
    healBonus: number;
    criticalHit: number;
    tackle: number;
    evade: number;
    apRemoval: number;
    mpRemoval: number;
    apDodge: number;
    mpDodge: number;
    initiative: number;
}

export interface ReconcileMonsterDrop {
    objectId: number;
    name: string;
    nameEn: null;
    imageUrl: string;
    percent: number;
    percentByGrade: number[];
}

export interface ReconcileMonsterEffectDetail {
    label: string;
    duration: string | null;
    triggerDuration: null;
    triggers: string[];
    masks: string[];
    stateDescription: null;
    damage: { element: string; min: number; max: number; critMin?: number; critMax?: number } | null;
    pushDistance: number | null;
}

export interface ReconcileMonsterSpell {
    id: number;
    name: string;
    nameEn: null;
    imageUrl: string;
    iconId: number | null;
    unityIconId: number | null;
    description: string;
    descriptionEn: null;
    apCost: number;
    minRange: number;
    range: number;
    castTestLos: boolean;
    castInLine: boolean;
    castInDiagonal: boolean;
    criticalChance: number;
    criticalHitProbability: number;
    maxCastPerTurn: number;
    maxCastPerTarget: number;
    maxGlobalCastPerTurn?: number;
    maxGlobalCastPerTarget?: number;
    minCastInterval: number;
    grade: number;
    effects: string[];
    effectDetails: ReconcileMonsterEffectDetail[];
    criticalEffects: string[];
    hasCriticalEffects: boolean;
    zone: { shape: string; size: number; range: number } | null;
}

export interface ReconcileMonsterPassive {
    spellId: number;
    name: string;
    description: string;
    iconId: number;
    effects: [];
    apCost: number;
    range: number;
    minRange: number;
    castTestLos: boolean;
}

export interface ReconcileMonsterStat {
    id: number;
    name: string;
    nameEn: null;
    source: "client";
    /**
     * Fiche « documentée » (indexable / sitemap). Fixée à la première synchronisation client
     * depuis l'existence d'une ligne `MonsterStat` : les nouvelles fiches du catalogue client
     * restent consultables mais en `noindex` (pas de gonflement SEO).
     */
    documented: boolean;
    imageUrl: string;
    familyId: number | null;
    coordinates: null;
    encyclo: {
        raceId: number | null;
        superRaceId: number | null;
        isBoss: null;
        isMiniBoss: null;
        subareaIds: number[];
        aggressiveZoneSize: number | null;
        aggressiveLevelDiff: number | null;
        canTackle: null;
        canBePushed: null;
        canSwitchPos: null;
        canSwitchPosOnTarget: null;
        canBeCarried: null;
        canUsePortal: null;
        soulCaptureForbidden: null;
        canMove: null;
        canBeControlledByFightOwner: null;
        names: {
            raceName: string | null;
            superRaceName: string | null;
            zoneName: string | null;
        };
    };
    grades: ReconcileMonsterGrade[];
    drops: ReconcileMonsterDrop[];
    dropsUnavailable: boolean;
    spells: ReconcileMonsterSpell[];
    passive?: ReconcileMonsterPassive;
    spellsVersion: number;
}

export interface ReconcileMonsterSummary {
    id: number;
    name: string;
    raceId: number | null;
    raceName: string | null;
    superRaceId: number | null;
    superRaceName: string | null;
    level: number | null;
    imageUrl: string;
}

export interface ReconcileMonsterSpellRef {
    id: number;
    name: string;
    description: string;
    iconId: number | null;
}

export interface ReconcileMonsterSpellLevel {
    id: number;
    spellId: number;
    grade: number;
    apCost: number;
    minRange: number;
    range: number;
    criticalHitProbability: number;
    maxCastPerTurn: number;
    maxCastPerTarget: number;
    maxGlobalCastPerTurn: number;
    maxGlobalCastPerTarget: number;
    minCastInterval: number;
    mFlags: number;
    effects: unknown[];
    criticalEffect: unknown[];
}

export interface ReconcileMonsterBuildContext {
    races: ReadonlyMap<number, { name: string; superRaceId: number | null }>;
    superRaceNames: ReadonlyMap<number, string>;
    subareaNames: ReadonlyMap<number, string>;
    effectDefinitions: ReadonlyMap<number, { description: string | null; elementId: number | null }>;
    spells: ReadonlyMap<number, ReconcileMonsterSpellRef>;
    spellLevels: ReadonlyMap<number, ReconcileMonsterSpellLevel>;
    spellLevelsBySpell: ReadonlyMap<number, ReconcileMonsterSpellLevel[]>;
    spellStateNames: ReadonlyMap<number, string>;
}

const MAX_MONSTER_SPELLS = 40;
const MAX_SPELL_EFFECTS = 30;
const MAX_SPELL_CRITICAL_EFFECTS = 20;
const MAX_SPELL_DAMAGE_LINES = 30;
export const RECONCILE_MAX_MONSTER_DROPS = 120;
const DIRECT_DAMAGE_EFFECT_IDS = new Set([91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 112]);
const SPELL_ELEMENT_KEYS = ["neutre", "terre", "feu", "eau", "air"] as const;

function toRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function formatMonsterDropRate(value: number): number {
    if (!Number.isFinite(value) || value <= 0) return 0;
    if (value < 0.01) return Number.parseFloat(value.toFixed(3));
    return Number.parseFloat(value.toFixed(2));
}

function formatEffectDuration(duration: number): string | null {
    if (!Number.isFinite(duration) || duration === 0) return null;
    if (duration < 0) return "infini";
    return `pour ${duration} tour${duration > 1 ? "s" : ""}`;
}

function effectDurationSuffix(duration: number): string {
    if (!Number.isFinite(duration) || duration === 0) return "";
    if (duration < 0) return " - infini";
    return ` - ${duration} tour${duration > 1 ? "s" : ""}`;
}

function resolveStateLabels(text: string, stateNames: ReadonlyMap<number, string>): string {
    if (!text.includes("État")) return text;
    return text.replace(/État\s+(\d+)/g, (match, rawId: string) => {
        const name = stateNames.get(Number(rawId));
        return name ? `État ${name}` : match;
    });
}

/**
 * Formate un effet client (`effects.description`) avec ses valeurs brutes.
 * Le client n'a que 4 familles de balises : `{{~1~2 à }}`, `{{~1~2 à -}}`,
 * `{{~ps}}` (pluriel) et `{{~zs}}` (nettoyées ensuite par `cleanDofusText`).
 */
export function formatClientSpellEffect(
    template: string,
    effect: Record<string, unknown>,
    stateNames?: ReadonlyMap<number, string>,
): string {
    if (!template.trim()) return "";
    const diceNum = toInt(effect.dice_num ?? effect.diceNum) ?? 0;
    const diceSide = toInt(effect.dice_side ?? effect.diceSide) ?? 0;
    const value = toInt(effect.value) ?? 0;
    const hasRange = diceSide > 0 && diceSide !== diceNum;
    let text = template.replace(/\{\{~\d+~\d+(.*?)\}\}/g, (_match, conditional: string) =>
        hasRange ? conditional : "",
    );
    const val1 = diceNum !== 0 ? diceNum : value;
    const val2 = hasRange ? diceSide : "";
    text = text
        .replace(/#1/g, String(val1))
        .replace(/#2/g, String(val2))
        .replace(/#3/g, String(value));
    text = cleanDofusText(text);
    if (stateNames && stateNames.size > 0) text = resolveStateLabels(text, stateNames);
    return text.trim();
}

function spellElementKey(effectElement: unknown): string {
    const key = SPELL_ELEMENT_KEYS[Math.max(0, Math.min(4, toInt(effectElement) ?? 0))];
    return key ?? "neutre";
}

function elementDamageStat(grade: Record<string, unknown>, element: string): number {
    switch (element) {
        case "terre":
            return Math.max(0, toInt(grade.strength) ?? 0);
        case "feu":
            return Math.max(0, toInt(grade.intelligence) ?? 0);
        case "eau":
            return Math.max(0, toInt(grade.chance) ?? 0);
        case "air":
            return Math.max(0, toInt(grade.agility) ?? 0);
        default:
            return 0;
    }
}

function buildMonsterGrade(grade: Record<string, unknown>, index: number): ReconcileMonsterGrade {
    const wisdom = toInt(grade.wisdom) ?? 0;
    const strength = toInt(grade.strength) ?? 0;
    const intelligence = toInt(grade.intelligence) ?? 0;
    const chance = toInt(grade.chance) ?? 0;
    const agility = toInt(grade.agility) ?? 0;
    const bonus = toRecord(grade.bonus_characteristics ?? grade.bonusCharacteristics);
    const tackleBonus =
        toInt(grade.tackle_bonus ?? grade.tackleBonus) ?? toInt(bonus.tackle_bonus ?? bonus.tackleBonus) ?? 0;
    const tackleEvade =
        toInt(grade.tackle_evade ?? grade.tackleEvade) ?? toInt(bonus.tackle_evade ?? bonus.tackleEvade) ?? 0;
    const paLostDodge =
        toInt(grade.pa_lost_dodge ?? grade.paLostDodge) ?? toInt(bonus.pa_lost_dodge ?? bonus.paLostDodge) ?? 0;
    const mpLostDodge =
        toInt(grade.mp_lost_dodge ?? grade.mpLostDodge) ?? toInt(bonus.mp_lost_dodge ?? bonus.mpLostDodge) ?? 0;
    const apRemoval = Math.floor(wisdom / 10);
    const mpRemoval = Math.floor(wisdom / 10);
    const initiative =
        toInt(grade.initiative) ??
        (toInt(grade.initiative_bonus ?? grade.initiativeBonus) ?? 0) + strength + intelligence + chance + agility;
    return {
        grade: toInt(grade.grade) ?? index + 1,
        level: toInt(grade.level) ?? 0,
        lifePoints: toInt(grade.life_points ?? grade.lifePoints) ?? 0,
        actionPoints: toInt(grade.action_points ?? grade.actionPoints) ?? 0,
        movementPoints: toInt(grade.movement_points ?? grade.movementPoints) ?? 0,
        resists: {
            neutral: toInt(grade.reduction_neutral ?? grade.reductionNeutral) ?? 0,
            earth: toInt(grade.reduction_earth ?? grade.reductionEarth) ?? 0,
            fire: toInt(grade.reduction_fire ?? grade.reductionFire) ?? 0,
            water: toInt(grade.reduction_water ?? grade.reductionWater) ?? 0,
            air: toInt(grade.reduction_air ?? grade.reductionAir) ?? 0,
        },
        carac: {
            wisdom,
            strength,
            intelligence,
            chance,
            agility,
            paDodge: apRemoval + paLostDodge,
            pmDodge: mpRemoval + mpLostDodge,
            gradeXp: toInt(grade.xp) ?? 0,
        },
        // Le client n'expose pas de « Puissance » : `null` (jamais un 0 inventé). Les autres
        // champs sont présents sur les 27 096 grades du snapshot 3.8.4.9 (vérifié).
        power: null,
        damage: toInt(grade.damage_bonus ?? grade.damageBonus) ?? 0,
        healBonus: toInt(grade.heal_bonus ?? grade.healBonus) ?? 0,
        criticalHit: toInt(grade.critical_hit_bonus ?? grade.criticalHitBonus) ?? 0,
        tackle: Math.floor(agility / 10) + tackleBonus,
        evade: Math.floor(agility / 10) + tackleEvade,
        apRemoval,
        mpRemoval,
        apDodge: apRemoval + paLostDodge,
        mpDodge: mpRemoval + mpLostDodge,
        initiative,
    };
}

function buildMonsterDrop(raw: unknown): ReconcileMonsterDrop | null {
    const drop = toRecord(raw);
    const objectId = toInt(drop.object_id ?? drop.objectId);
    if (objectId === null || objectId <= 0) return null;
    const rawGrades = Array.isArray(drop.percent_drops_for_grades)
        ? drop.percent_drops_for_grades
        : Array.isArray(drop.percentDropsForGrades)
          ? drop.percentDropsForGrades
          : [];
    const minRate =
        toInt(drop.min_drop_percentage ?? drop.minPercentDrop ?? drop.min_percent_drop) ?? 0;
    const maxRate =
        toInt(drop.max_drop_percentage ?? drop.maxPercentDrop ?? drop.max_percent_drop) ?? 0;
    const fallback = minRate > 0 ? minRate : maxRate > 0 ? maxRate : null;
    const gradePercents: number[] = [];
    for (let index = 0; index < 5; index += 1) {
        const rawValue = toInt(rawGrades[index]);
        if (rawValue !== null && rawValue > 0) gradePercents.push(rawValue);
        else if (fallback !== null) gradePercents.push(fallback);
        else gradePercents.push(rawValue ?? 0);
    }
    const firstNonZero = gradePercents.find((value) => value > 0);
    const rawPercent =
        firstNonZero ??
        fallback ??
        toInt(rawGrades[4]) ??
        toInt(rawGrades[0]) ??
        0;
    const name = (toText(drop.object_name ?? drop.objectName) ?? `Objet #${objectId}`).slice(0, 160);
    return {
        objectId,
        name,
        nameEn: null,
        imageUrl: `/api/assets-dofus/items/${objectId}`,
        percent: formatMonsterDropRate(rawPercent),
        percentByGrade: gradePercents.map(formatMonsterDropRate),
    };
}

function resolveSpellLevelForGrade(
    record: Record<string, unknown>,
    spellIndex: number,
    monsterGradeIndex: number,
    context: ReconcileMonsterBuildContext,
    spellId: number,
): { level: ReconcileMonsterSpellLevel | null; selectedGrade: number | null } {
    const rawGrades = Array.isArray(record.spell_grades) ? record.spell_grades : [];
    const raw = rawGrades[spellIndex];
    if (typeof raw === "string" && raw.trim()) {
        const slots = raw.split(";");
        const slot = slots[Math.min(Math.max(monsterGradeIndex, 0), slots.length - 1)];
        const grade = toInt(slot?.split(",")[0]);
        if (grade !== null && grade > 0) {
            const levels = context.spellLevelsBySpell.get(spellId) ?? [];
            const match = levels.find((level) => level.grade === grade) ?? null;
            if (match) return { level: match, selectedGrade: grade };
            return { level: levels[levels.length - 1] ?? null, selectedGrade: grade };
        }
    }
    const levels = context.spellLevelsBySpell.get(spellId) ?? [];
    return { level: levels[levels.length - 1] ?? null, selectedGrade: null };
}

function spellZoneFromLevel(level: ReconcileMonsterSpellLevel): ReconcileMonsterSpell["zone"] {
    for (const raw of [...level.effects, ...level.criticalEffect]) {
        const effect = toRecord(raw);
        const zone = toRecord(effect.zone_descr ?? effect.zoneDescr);
        const shapeCode = toInt(zone.shape) ?? 0;
        const size = Math.max(0, toInt(zone.param1) ?? 0);
        if (shapeCode <= 0 && size <= 0) continue;
        const letter = shapeCode > 0 ? String.fromCharCode(shapeCode) : "";
        let shape = "Inconnue";
        switch (letter.toUpperCase()) {
            case "P":
            case "+":
                shape = "Point";
                break;
            case "C":
                shape = "Cercle";
                break;
            case "X":
                shape = "Croix";
                break;
            case "L":
                shape = "Ligne";
                break;
            case "V":
                shape = "Cône";
                break;
            case "T":
                shape = "Perpend";
                break;
            case "G":
                shape = "Rectangle";
                break;
            default:
                if (size <= 0) shape = "Point";
        }
        return { shape, size, range: Math.max(0, toInt(zone.param2) ?? 0) };
    }
    return null;
}

function buildSpellFromLevel(
    spell: ReconcileMonsterSpellRef,
    level: ReconcileMonsterSpellLevel,
    context: ReconcileMonsterBuildContext,
    lastMonsterGrade: Record<string, unknown>,
): ReconcileMonsterSpell {
    const effects: string[] = [];
    const effectDetails: ReconcileMonsterEffectDetail[] = [];
    const damageDetails: ReconcileMonsterEffectDetail[] = [];
    for (const raw of level.effects.slice(0, MAX_SPELL_EFFECTS * 2)) {
        const effect = toRecord(raw);
        const effectId = toInt(effect.effect_id ?? effect.effectId);
        if (effectId === null) continue;
        const definition = context.effectDefinitions.get(effectId);
        const template = definition?.description ?? "";
        const label = formatClientSpellEffect(template, effect, context.spellStateNames);
        if (!label) continue;
        const durationValue = toInt(effect.duration) ?? 0;
        const element = spellElementKey(effect.effect_element ?? effect.effectElement ?? definition?.elementId);
        let damage: ReconcileMonsterEffectDetail["damage"] = null;
        if (DIRECT_DAMAGE_EFFECT_IDS.has(effectId)) {
            const rawMin = Math.max(0, toInt(effect.dice_num ?? effect.diceNum) ?? toInt(effect.value) ?? 0);
            const rawSide = toInt(effect.dice_side ?? effect.diceSide) ?? 0;
            const rawMax = rawSide > 0 ? rawSide : rawMin;
            if (rawMin > 0 || rawMax > 0) {
                const minBase = Math.min(rawMin > 0 ? rawMin : rawMax, rawMax);
                const maxBase = Math.max(rawMin, rawMax);
                const multiplier = 1 + elementDamageStat(lastMonsterGrade, element) / 100;
                const min = Math.floor(minBase * multiplier);
                const max = Math.floor(maxBase * multiplier);
                if (max > 0) damage = { element, min, max };
            }
        }
        const pushMatch = label.match(/repousse\s+de\s+(\d+)\s+case/i);
        const pushDistance = pushMatch ? Math.max(1, Number(pushMatch[1])) : null;
        const detail: ReconcileMonsterEffectDetail = {
            label,
            duration: formatEffectDuration(durationValue),
            triggerDuration: null,
            triggers: [],
            masks: [],
            stateDescription: null,
            damage,
            pushDistance,
        };
        effectDetails.push(detail);
        if (damage) damageDetails.push(detail);
        effects.push(`${label}${effectDurationSuffix(durationValue)}`);
        if (effectDetails.length >= MAX_SPELL_EFFECTS) break;
    }

    const criticalEffects: string[] = [];
    const criticalDamageByElement = new Map<string, { min: number; max: number }[]>();
    for (const raw of level.criticalEffect.slice(0, MAX_SPELL_CRITICAL_EFFECTS * 2)) {
        const effect = toRecord(raw);
        const effectId = toInt(effect.effect_id ?? effect.effectId);
        if (effectId === null) continue;
        const definition = context.effectDefinitions.get(effectId);
        const label = formatClientSpellEffect(definition?.description ?? "", effect, context.spellStateNames);
        if (!label) continue;
        const durationValue = toInt(effect.duration) ?? 0;
        criticalEffects.push(`${label}${effectDurationSuffix(durationValue)}`);
        if (DIRECT_DAMAGE_EFFECT_IDS.has(effectId)) {
            const rawMin = Math.max(0, toInt(effect.dice_num ?? effect.diceNum) ?? toInt(effect.value) ?? 0);
            const rawSide = toInt(effect.dice_side ?? effect.diceSide) ?? 0;
            const rawMax = rawSide > 0 ? rawSide : rawMin;
            if (rawMin > 0 || rawMax > 0) {
                const element = spellElementKey(effect.effect_element ?? effect.effectElement ?? definition?.elementId);
                const multiplier = 1 + elementDamageStat(lastMonsterGrade, element) / 100;
                const min = Math.floor(Math.min(rawMin > 0 ? rawMin : rawMax, rawMax) * multiplier);
                const max = Math.floor(Math.max(rawMin, rawMax) * multiplier);
                const bucket = criticalDamageByElement.get(element) ?? [];
                bucket.push({ min, max });
                criticalDamageByElement.set(element, bucket);
            }
        }
        if (criticalEffects.length >= MAX_SPELL_CRITICAL_EFFECTS) break;
    }
    // Rattache le jet critique quand la correspondance normale/critique est univoque (même règle
    // que la fusion Dofensive : jamais de critique deviné sur une ligne ambiguë).
    for (const detail of damageDetails.slice(0, MAX_SPELL_DAMAGE_LINES)) {
        if (!detail.damage) continue;
        const bucket = criticalDamageByElement.get(detail.damage.element);
        if (!bucket || bucket.length !== 1) continue;
        const matchingNormal = damageDetails.filter((candidate) => candidate.damage?.element === detail.damage?.element);
        if (matchingNormal.length !== 1) continue;
        detail.damage.critMin = bucket[0].min;
        detail.damage.critMax = bucket[0].max;
    }

    const mFlags = level.mFlags;
    const criticalHitProbability = Math.max(0, Math.min(100, level.criticalHitProbability));
    return {
        id: spell.id,
        name: spell.name,
        nameEn: null,
        imageUrl: spell.iconId ? `/api/assets-dofus/spells/sort_${spell.iconId}` : "",
        iconId: spell.iconId,
        unityIconId: spell.iconId,
        description: spell.description ?? "",
        descriptionEn: null,
        apCost: Math.max(0, level.apCost),
        minRange: Math.max(0, level.minRange),
        range: Math.max(0, level.range),
        castTestLos: (mFlags & 4) !== 0,
        castInLine: (mFlags & 1) !== 0,
        castInDiagonal: (mFlags & 2) !== 0,
        criticalChance: criticalHitProbability,
        criticalHitProbability,
        maxCastPerTurn: Math.max(0, level.maxCastPerTurn),
        maxCastPerTarget: Math.max(0, level.maxCastPerTarget),
        ...(level.maxGlobalCastPerTurn > 0 ? { maxGlobalCastPerTurn: level.maxGlobalCastPerTurn } : {}),
        ...(level.maxGlobalCastPerTarget > 0 ? { maxGlobalCastPerTarget: level.maxGlobalCastPerTarget } : {}),
        minCastInterval: Math.max(0, level.minCastInterval),
        grade: level.grade,
        effects: effects.slice(0, MAX_SPELL_EFFECTS),
        effectDetails,
        criticalEffects: criticalEffects.slice(0, MAX_SPELL_CRITICAL_EFFECTS),
        hasCriticalEffects: criticalEffects.length > 0,
        zone: spellZoneFromLevel(level),
    };
}

/**
 * Monstre client (`monsters` + races/sous-zones + sorts/niveaux + effets + états) → payload
 * `MonsterStat.stats` et résumé pour `Monster`/`MonsterFamily`. Aucune valeur inventée : les
 * drapeaux absents du client restent `null` et les sorts sans niveau sont ignorés.
 */
export function buildMonsterFromSnapshot(
    record: Record<string, unknown>,
    context: ReconcileMonsterBuildContext,
): { ok: true; stat: ReconcileMonsterStat; summary: ReconcileMonsterSummary } | { ok: false; id: number | null; name: string | null; reason: string } {
    const id = toInt(record.id);
    if (id === null || id <= 0) return { ok: false, id: null, name: toText(record.name), reason: "id invalide" };
    const name = toText(record.name);
    if (!name) return { ok: false, id, name: null, reason: "nom absent" };
    const rawGrades = Array.isArray(record.grades) ? record.grades.map(toRecord) : [];
    const grades = rawGrades.map((grade, index) => buildMonsterGrade(grade, index));
    if (grades.length === 0) return { ok: false, id, name, reason: "grades absents" };

    const raceIdRaw = toInt(record.race);
    const raceId = raceIdRaw !== null && raceIdRaw > 0 ? raceIdRaw : null;
    const race = raceId !== null ? context.races.get(raceId) : undefined;
    const superRaceId = race?.superRaceId ?? null;
    const raceName = race?.name ?? null;
    const superRaceName = superRaceId !== null ? (context.superRaceNames.get(superRaceId) ?? null) : null;
    const subareaIds = Array.isArray(record.subareas)
        ? [
              ...new Set(
                  record.subareas
                      .map((value) => toInt(value))
                      .filter((value): value is number => value !== null && value > 0),
              ),
          ].slice(0, 20)
        : [];
    const zoneName = subareaIds.length > 0 ? (context.subareaNames.get(subareaIds[0]) ?? null) : null;
    const imageUrl = `/api/assets-dofus/monsters/${id}`;
    const lastRawGrade = rawGrades[rawGrades.length - 1] ?? {};
    const monsterGradeIndex = rawGrades.length - 1;

    const startLevelId = rawGrades.map((grade) => toInt(grade.starting_spell_id ?? grade.startingSpellId)).find((value) => value !== null && value > 0) ?? null;
    const startLevel = startLevelId !== null ? context.spellLevels.get(startLevelId) : undefined;
    const startSpell = startLevel ? context.spells.get(startLevel.spellId) : undefined;
    const passive: ReconcileMonsterPassive | undefined =
        startLevel && startSpell
            ? {
                  spellId: startSpell.id,
                  name: startSpell.name,
                  description: startSpell.description ?? "",
                  iconId: startSpell.iconId ?? 0,
                  effects: [],
                  apCost: Math.max(0, startLevel.apCost),
                  range: Math.max(0, startLevel.range),
                  minRange: Math.max(0, startLevel.minRange),
                  castTestLos: (startLevel.mFlags & 4) !== 0,
              }
            : undefined;

    const spells: ReconcileMonsterSpell[] = [];
    const seenSpellIds = new Set<number>();
    if (startLevel && startSpell) {
        seenSpellIds.add(startSpell.id);
        spells.push(buildSpellFromLevel(startSpell, startLevel, context, lastRawGrade));
    }
    const rawSpellIds = Array.isArray(record.spells) ? record.spells : [];
    for (let index = 0; index < rawSpellIds.length && spells.length < MAX_MONSTER_SPELLS; index += 1) {
        const spellId = toInt(rawSpellIds[index]);
        if (spellId === null || spellId <= 0 || seenSpellIds.has(spellId)) continue;
        const spell = context.spells.get(spellId);
        if (!spell) continue;
        const resolved = resolveSpellLevelForGrade(record, index, monsterGradeIndex, context, spellId);
        if (!resolved.level) continue;
        seenSpellIds.add(spellId);
        spells.push(buildSpellFromLevel(spell, resolved.level, context, lastRawGrade));
    }

    const drops: ReconcileMonsterDrop[] = [];
    for (const rawDrop of Array.isArray(record.drops) ? record.drops : []) {
        if (drops.length >= RECONCILE_MAX_MONSTER_DROPS) break;
        const drop = buildMonsterDrop(rawDrop);
        if (drop) drops.push(drop);
    }
    // Iso DofusDB : les drops globaux (`global_drops`) suivent les drops spécifiques, dédupliqués
    // par `object_id` en gardant la PREMIÈRE occurrence (Gargandyas 9 → 6, Zuhul 61 + 21 = 82).
    const seenGlobalDropIds = new Set<number>();
    for (const rawDrop of Array.isArray(record.global_drops) ? record.global_drops : []) {
        if (drops.length >= RECONCILE_MAX_MONSTER_DROPS) break;
        const objectId = toInt(toRecord(rawDrop).object_id ?? toRecord(rawDrop).objectId);
        if (objectId === null || objectId <= 0 || seenGlobalDropIds.has(objectId)) continue;
        seenGlobalDropIds.add(objectId);
        const drop = buildMonsterDrop(rawDrop);
        if (drop) drops.push(drop);
    }

    const stat: ReconcileMonsterStat = {
        id,
        name: name.slice(0, 160),
        nameEn: null,
        source: "client",
        documented: false,
        imageUrl,
        familyId: raceId,
        coordinates: null,
        encyclo: {
            raceId,
            superRaceId,
            isBoss: null,
            isMiniBoss: null,
            subareaIds,
            aggressiveZoneSize: toInt(record.aggressive_zone_size ?? record.aggressiveZoneSize),
            aggressiveLevelDiff: toInt(record.aggressive_level_diff ?? record.aggressiveLevelDiff),
            canTackle: null,
            canBePushed: null,
            canSwitchPos: null,
            canSwitchPosOnTarget: null,
            canBeCarried: null,
            canUsePortal: null,
            soulCaptureForbidden: null,
            canMove: null,
            canBeControlledByFightOwner: null,
            names: { raceName, superRaceName, zoneName },
        },
        grades,
        drops,
        dropsUnavailable: drops.length === 0,
        spells,
        ...(passive ? { passive } : {}),
        spellsVersion: COMBAT_SPELLS_PAYLOAD_VERSION,
    };
    const summaryLevel = grades
        .map((grade) => grade.level)
        .filter((level) => level > 0)
        .sort((a, b) => a - b)[0] ?? null;
    return {
        ok: true,
        stat,
        summary: {
            id,
            name: name.slice(0, 160),
            raceId,
            raceName,
            superRaceId,
            superRaceName,
            level: summaryLevel,
            imageUrl,
        },
    };
}

/** Construit un chemin de dataset sous `private_uploads/game-data/snapshots/...` (borné). */
export function buildSnapshotDatasetFilePath(
    baseDir: string,
    version: string,
    snapshotSha256: string,
    dataset: string,
): string {
    if (!/^\d+(?:\.\d+){1,3}$/.test(version)) throw new Error("version snapshot invalide");
    if (!/^[a-f0-9]{64}$/.test(snapshotSha256)) throw new Error("snapshot_sha256 invalide");
    if (!/^[a-z0-9_]{1,40}$/.test(dataset)) throw new Error("dataset invalide");
    const root = path.resolve(baseDir, "private_uploads");
    const dir = path.resolve(root, "game-data", "snapshots", version, snapshotSha256.slice(0, 12), "datasets");
    if (!dir.startsWith(root + path.sep)) {
        throw new Error("Chemin de snapshot hors de private_uploads");
    }
    return path.join(dir, `${dataset}.ndjson.gz`);
}

/** Champs comparables d'une panoplie (hors `dataHash`/`updatedAt`). */
export function itemSetComparableFields(set: ReconcileItemSet): {
    name: string;
    itemCount: number;
    itemsIds: number[];
} {
    return { name: set.name, itemCount: set.itemCount, itemsIds: set.itemsIds };
}

export function itemSetTiersEqual(left: unknown, right: readonly ItemSetTier[]): boolean {
    return stableStringify(normalizeItemSetTiers(left)) === stableStringify(right);
}
