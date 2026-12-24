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
