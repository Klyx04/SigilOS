/**
 * 🧪 **Sorts communs depuis le snapshot client** — adaptateur PUR (aucun IO, aucun fetch).
 *
 * Le snapshot client porte `spell_types`, `spells` et `spell_levels` (mêmes racines que le
 * bestiaire de la Passe E). Les sorts communs sont les sorts dont le type est **« Communs »**
 * (sorts de base) ou **« Variantes Communs »** (variantes) — mesuré le 30/12/2026 sur le
 * client 3.8.4.9 : 12 paires = 24 sorts. On ne code plus de liste d'ids en dur : le snapshot
 * fait foi, et la Passe F écrit le résultat dans `ClassSpellbook` (`classId = 0`).
 *
 * Les niveaux client (`spell_levels`) sont normalisés vers la forme attendue par
 * `gradeFromLevel` / `normalizeSpell` (mêmes règles que DofusDB : PA, portée, crit, dégâts,
 * critiques, zone, poussée) : aucune règle de dégâts n'est dupliquée ici.
 */

import type { ClassSpellGrade } from "@/lib/class-spells-siphon";
import {
    COMMON_SPELL_DOFUSDB_TYPE_IDS,
    COMMON_SPELL_LOCAL_ID_BASE,
    commonSpellLocalId,
    type CommonSpellDamage,
} from "@/lib/common-spells-siphon";
import { gradeFromLevel, normalizeSpell } from "@/lib/dofus-spell-normalize";

export { COMMON_SPELL_LOCAL_ID_BASE, commonSpellLocalId };

/** `ClassSpellbook.classId` réservé au catalogue des sorts communs (les classes sont 1-20). */
export const COMMON_SPELLBOOK_CLASS_ID = 0;
export const COMMON_SPELLBOOK_CLASS_NAME = "Communs";

/** Niveau maximal pris en compte pour choisir le grade par défaut (forme canonique). */
const DEFAULT_CHAR_LEVEL = 200;

function toRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function toInt(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Math.trunc(Number(value));
    return null;
}

function toNumberList(value: unknown): number[] {
    if (Array.isArray(value)) {
        return value
            .map((item) => toInt(item))
            .filter((n): n is number => n !== null && n > 0);
    }
    if (typeof value === "string" && value.trim()) {
        return value
            .split(/\s+/)
            .map((part) => toInt(part))
            .filter((n): n is number => n !== null && n > 0);
    }
    return [];
}

function toText(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
}

function normalizeLabel(value: unknown): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

export interface CommonSpellTypeIds {
    baseTypeIds: number[];
    variantTypeIds: number[];
}

/**
 * Résout les ids de `spell_types` qui désignent les sorts communs (`Communs`) et leurs
 * variantes (`Variantes Communs`).
 *
 * ⚠️ Mesure du 30/12/2026 : plusieurs types portent le libellé « Communs » (ex. type 497 =
 * sorts événementiels Éclat Kao / Chocolatomanie, 8 sorts) — un filtrage par libellé seul
 * ajoutait ces sorts au catalogue (32 au lieu de 24 sur la bêta). Les ids de type **21**
 * (`Communs`) et **463** (`Variantes Communs`) sont donc les seuls retenus, et leur libellé
 * est vérifié pour échouer explicitement si le snapshot change de nomenclature.
 */
export function resolveCommonSpellTypeIds(
    spellTypes: readonly Record<string, unknown>[],
): CommonSpellTypeIds {
    const labelsById = new Map<number, string[]>();
    for (const raw of spellTypes ?? []) {
        const record = toRecord(raw);
        const id = toInt(record.id);
        if (id === null || id <= 0) continue;
        labelsById.set(
            id,
            [record.long_name ?? record.longName, record.short_name ?? record.shortName].map(normalizeLabel),
        );
    }
    const baseId = COMMON_SPELL_DOFUSDB_TYPE_IDS.base;
    const variantId = COMMON_SPELL_DOFUSDB_TYPE_IDS.variant;
    const baseLabels = labelsById.get(baseId);
    if (!baseLabels || !baseLabels.some((label) => label === "communs" || label === "sorts communs")) {
        throw new Error(
            `[common-spells] type « Communs » (#${baseId}) introuvable dans spell_types du snapshot`,
        );
    }
    const variantLabels = labelsById.get(variantId);
    if (
        !variantLabels ||
        !variantLabels.some(
            (label) =>
                label === "variantes communs" ||
                label === "variantes des communs" ||
                label === "variantes sorts communs",
        )
    ) {
        throw new Error(
            `[common-spells] type « Variantes Communs » (#${variantId}) introuvable dans spell_types du snapshot`,
        );
    }
    return {
        baseTypeIds: [baseId],
        variantTypeIds: [variantId],
    };
}

/** Effet brut client (`effect_id`, `dice_num`, `zone_descr`…) → forme DofusDB attendue par `dofus-spells`. */
function normalizeClientEffect(raw: unknown): Record<string, unknown> | null {
    const record = toRecord(raw);
    const effectId = toInt(record.effect_id ?? record.effectId ?? record.actionId ?? record.id);
    if (effectId === null) return null;
    const zoneRaw = toRecord(record.zone_descr ?? record.zoneDescr);
    const zoneShape = toInt(zoneRaw.shape);
    const zoneDescr =
        zoneShape !== null && zoneShape > 0
            ? {
                  shape: zoneShape,
                  param1: toInt(zoneRaw.param1 ?? zoneRaw.param_1) ?? 0,
                  param2: toInt(zoneRaw.param2 ?? zoneRaw.param_2) ?? 0,
                  damageDecreaseStepPercent:
                      toInt(zoneRaw.damage_decrease_step_percent ?? zoneRaw.damageDecreaseStepPercent) ?? 0,
                  maxDamageDecreaseApplyCount:
                      toInt(zoneRaw.max_damage_decrease_apply_count ?? zoneRaw.maxDamageDecreaseApplyCount) ?? 0,
              }
            : null;
    return {
        effectId,
        diceNum: toInt(record.dice_num ?? record.diceNum) ?? 0,
        diceSide: toInt(record.dice_side ?? record.diceSide) ?? 0,
        value: toInt(record.value) ?? 0,
        effectElement: toInt(record.effect_element ?? record.effectElement) ?? 0,
        duration: toInt(record.duration) ?? 0,
        ...(zoneDescr ? { zoneDescr } : {}),
    };
}

function normalizeClientEffectList(raw: unknown): Record<string, unknown>[] {
    if (!Array.isArray(raw)) return [];
    return raw.map(normalizeClientEffect).filter((effect): effect is Record<string, unknown> => effect !== null);
}

/**
 * Convertit un `spell_levels` client en objet compatible `gradeFromLevel` (mêmes champs que
 * DofusDB : grade, minPlayerLevel, apCost, range, criticalHitProbability, effects, criticalEffect).
 * Les noms de champs client varient entre camelCase et snake_case : les deux sont acceptés.
 */
export function normalizeClientSpellLevel(raw: Record<string, unknown>): Record<string, unknown> {
    const range = toInt(raw.range ?? raw.maxRange ?? raw.max_range) ?? 0;
    const mFlags = toInt(raw.m_flags ?? raw.mFlags);
    const effects = normalizeClientEffectList(raw.effects);
    const criticalRaw = Array.isArray(raw.critical_effect)
        ? raw.critical_effect
        : Array.isArray(raw.criticalEffect)
          ? raw.criticalEffect
          : [];
    const criticalEffect = normalizeClientEffectList(criticalRaw);
    const castInLine =
        raw.castInLine != null ? Boolean(raw.castInLine) : mFlags !== null ? (mFlags & 1) !== 0 : false;
    const castInDiagonal =
        raw.castInDiagonal != null ? Boolean(raw.castInDiagonal) : mFlags !== null ? (mFlags & 2) !== 0 : false;
    const castTestLos =
        raw.castTestLos != null ? raw.castTestLos !== false : mFlags !== null ? (mFlags & 4) !== 0 : true;
    return {
        grade: toInt(raw.grade ?? raw.level) ?? 1,
        minPlayerLevel: toInt(raw.minPlayerLevel ?? raw.min_player_level) ?? 1,
        apCost: toInt(raw.apCost ?? raw.ap_cost) ?? 0,
        minRange: toInt(raw.minRange ?? raw.min_range) ?? 0,
        range,
        maxRange: range,
        criticalHitProbability:
            toInt(raw.criticalHitProbability ?? raw.critical_hit_probability ?? raw.criticalChance) ?? 0,
        maxCastPerTurn: toInt(raw.maxCastPerTurn ?? raw.max_cast_per_turn) ?? 0,
        maxCastPerTarget: toInt(raw.maxCastPerTarget ?? raw.max_cast_per_target) ?? 0,
        minCastInterval: toInt(raw.minCastInterval ?? raw.min_cast_interval) ?? 0,
        castInLine,
        castInDiagonal,
        castTestLos,
        previewZones: Array.isArray(raw.previewZones) ? raw.previewZones : [],
        zone: raw.zone ?? null,
        effects,
        criticalEffect,
    };
}

export interface SnapshotCommonSpellsInput {
    spellTypes: readonly Record<string, unknown>[];
    spells: readonly Record<string, unknown>[];
    spellLevels: readonly Record<string, unknown>[];
}

/**
 * Construit le catalogue complet des sorts communs (base + variantes) depuis les lignes brutes
 * du snapshot client. Strict : un sort commun sans grade ou sans icône lève une erreur explicite
 * (jamais de catalogue tronqué ni d'entrée inventée).
 */
export function buildCommonSpellsFromSnapshot(input: SnapshotCommonSpellsInput): CommonSpellDamage[] {
    const { baseTypeIds, variantTypeIds } = resolveCommonSpellTypeIds(input.spellTypes);
    const baseSet = new Set(baseTypeIds);
    const variantSet = new Set(variantTypeIds);
    const commonTypeSet = new Set([...baseTypeIds, ...variantTypeIds]);

    const levelsById = new Map<number, Record<string, unknown>>();
    const levelsBySpellId = new Map<number, Record<string, unknown>[]>();
    for (const raw of input.spellLevels ?? []) {
        const record = toRecord(raw);
        const id = toInt(record.id);
        if (id === null || id <= 0) continue;
        levelsById.set(id, record);
        const spellId = toInt(record.spellId ?? record.spell_id);
        if (spellId !== null && spellId > 0) {
            const list = levelsBySpellId.get(spellId) ?? [];
            list.push(record);
            levelsBySpellId.set(spellId, list);
        }
    }

    const out: CommonSpellDamage[] = [];
    const seen = new Set<number>();
    for (const raw of input.spells ?? []) {
        const record = toRecord(raw);
        const officialId = toInt(record.id);
        if (officialId === null || officialId <= 0 || seen.has(officialId)) continue;
        const typeId = toInt(record.type_id ?? record.typeId);
        if (typeId === null || !commonTypeSet.has(typeId)) continue;
        const isVariant = variantSet.has(typeId) && !baseSet.has(typeId);
        seen.add(officialId);

        const label = toText(record.name) ?? `Sort ${officialId}`;
        const levelIds = toNumberList(record.spell_levels ?? record.spellLevels);
        const rawLevels =
            levelIds.length > 0
                ? levelIds
                      .map((id) => levelsById.get(id))
                      .filter((level): level is Record<string, unknown> => Boolean(level))
                : (levelsBySpellId.get(officialId) ?? []);
        if (rawLevels.length === 0) {
            throw new Error(`[common-spells] aucun grade résolu pour ${label} (id ${officialId})`);
        }
        const normalizedLevels = rawLevels
            .map((level) => normalizeClientSpellLevel(level))
            .sort(
                (a, b) =>
                    Number(a.grade ?? 0) - Number(b.grade ?? 0) ||
                    Number(a.minPlayerLevel ?? 1) - Number(b.minPlayerLevel ?? 1),
            );
        const accessible = normalizedLevels.filter(
            (level) => Number(level.minPlayerLevel ?? 1) <= DEFAULT_CHAR_LEVEL,
        );
        const chosen = (accessible.length > 0 ? accessible[accessible.length - 1] : normalizedLevels[0]) as Record<
            string,
            unknown
        >;

        const iconId = toInt(record.icon_id ?? record.iconId);
        if (iconId === null || iconId <= 0) {
            throw new Error(`[common-spells] icône officielle absente pour ${label} (id ${officialId})`);
        }
        const localId = commonSpellLocalId(officialId);
        const imageUrl = `https://api.dofusdb.fr/img/spells/sort_${iconId}.png`;
        const normalized = normalizeSpell({
            id: localId,
            name: label,
            description: record.description,
            imageUrl,
            _level: chosen,
        });
        if (!normalized) {
            throw new Error(`[common-spells] normalisation impossible pour ${label} (id ${officialId})`);
        }
        const grades: ClassSpellGrade[] = normalizedLevels.map((level) => gradeFromLevel(level));
        out.push({
            ...normalized,
            id: localId,
            dofusdbId: officialId,
            imageUrl,
            description: normalized.description,
            isVariant,
            grades,
        });
    }

    if (out.length === 0) {
        throw new Error("[common-spells] aucun sort commun trouvé dans le snapshot client");
    }

    return out.sort(
        (a, b) =>
            Number(Boolean(a.isVariant)) - Number(Boolean(b.isVariant)) ||
            a.name.localeCompare(b.name, "fr"),
    );
}
