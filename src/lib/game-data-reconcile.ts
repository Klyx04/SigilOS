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
