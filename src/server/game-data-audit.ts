/**
 * Lot 2 bis — **audit d'obsolescence base ↔ snapshot client**, LECTURE SEULE.
 *
 * Aucune écriture en base : on inventorie par famille (source, fraîcheur, volume) et on
 * compte/échantillonne les écarts entre les tables du site (`GameItem`, `GameItemSet`,
 * `GameQuest`, `Monster`, `Dungeon`…) et un snapshot du client Dofus (stable de préférence).
 *
 * Le rapport est un JSON borné stocké dans `private_uploads/game-data/audits/latest.json`
 * et affiché dans God → Données de jeu → Outil client. Toute réconciliation ultérieure
 * (Lot 2 bis phase 2) fera l'objet d'un lot séparé, après lecture de ce rapport.
 */

import { mkdir, open, readFile, rm, stat } from "fs/promises";
import path from "path";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
    GAME_DATA_AUDIT_SAMPLE_LIMIT,
    isGameDataAuditReport,
    type GameDataAuditFamily,
    type GameDataAuditReport,
    type GameDataAuditSample,
} from "@/lib/game-data-audit";
import {
    clientSnapshotDatasetPath,
    clientSnapshotFileExists,
    gameDataPrivateUploadsRoot,
    writeClientSnapshotFileAtomic,
} from "@/server/game-data-snapshot-storage";
import { streamNdjsonRecords } from "@/server/game-data-ndjson";
import {
    buildRecipeFromSnapshot,
    RECONCILE_MAX_MONSTER_DROPS,
    storedRecipeComparable,
} from "@/lib/game-data-reconcile";
import { isMonsterStatDocumented } from "@/lib/monster-stat-choice";

const AUDIT_SCHEMA = 1;
const AUDIT_LOCK_STALE_MS = 120_000;

/** Un audit est déjà en cours (verrou fichier partagé app ↔ worker). */
export class GameDataAuditBusyError extends Error {
    constructor(message = "Audit déjà en cours") {
        super(message);
        this.name = "GameDataAuditBusyError";
    }
}

interface SnapshotForAudit {
    id: string;
    clientVersion: string;
    environment: string;
    snapshotSha256: string;
    completedAt: Date | null;
    manifest: unknown;
}

type JsonRecord = Record<string, unknown>;

function normalizeInt(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Math.trunc(Number(value));
    return null;
}

function asText(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

function pushSample(list: GameDataAuditSample[], sample: GameDataAuditSample): void {
    if (list.length < GAME_DATA_AUDIT_SAMPLE_LIMIT) list.push(sample);
}

function isoOrNull(date: Date | null | undefined): string | null {
    return date ? date.toISOString() : null;
}

function snapshotDatasetHash(snapshot: SnapshotForAudit, dataset: string): string | null {
    const manifest = snapshot.manifest as { datasets?: { name?: unknown; sha256?: unknown }[] } | null;
    const entry = Array.isArray(manifest?.datasets)
        ? manifest.datasets.find((candidate) => candidate?.name === dataset)
        : undefined;
    return typeof entry?.sha256 === "string" ? entry.sha256 : null;
}

function snapshotExtractedAt(snapshot: SnapshotForAudit, _dataset: string): string | null {
    const manifest = snapshot.manifest as { generated_at?: unknown; created_at?: unknown } | null;
    const generated = typeof manifest?.generated_at === "string" && manifest.generated_at.trim() ? manifest.generated_at : null;
    const created = typeof manifest?.created_at === "string" && manifest.created_at.trim() ? manifest.created_at : null;
    return generated ?? created ?? isoOrNull(snapshot.completedAt);
}

async function forEachSnapshotRecord(
    snapshot: SnapshotForAudit,
    dataset: Parameters<typeof clientSnapshotDatasetPath>[2],
    onRecord: (record: JsonRecord) => void,
): Promise<number> {
    const filePath = clientSnapshotDatasetPath(snapshot.clientVersion, snapshot.snapshotSha256, dataset);
    // Fail-closed : un fichier de dataset absent produirait des « orphelins » massifs faux
    // (toute la table paraîtrait absente du snapshot) — on refuse le rapport.
    if (!(await clientSnapshotFileExists(filePath))) {
        throw new Error(`Dataset ${dataset} absent du snapshot ${snapshot.clientVersion} : audit impossible.`);
    }
    let count = 0;
    for await (const record of streamNdjsonRecords(filePath)) {
        count += 1;
        onRecord(record);
    }
    return count;
}

export function auditReportFilePath(): string {
    return path.join(gameDataPrivateUploadsRoot(), "game-data", "audits", "latest.json");
}

/** Verrou exclusif d'audit (fichier `.lock`, `wx` atomique) ; `null` si un audit tourne déjà. */
async function acquireGameDataAuditLock(): Promise<(() => Promise<void>) | null> {
    const lockPath = `${auditReportFilePath()}.lock`;
    await mkdir(path.dirname(lockPath), { recursive: true });
    for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
            const handle = await open(lockPath, "wx");
            try {
                await handle.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }), "utf8");
            } finally {
                await handle.close();
            }
            return async () => {
                await rm(lockPath, { force: true }).catch(() => undefined);
            };
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
            try {
                const info = await stat(lockPath);
                if (Date.now() - info.mtimeMs > AUDIT_LOCK_STALE_MS) {
                    await rm(lockPath, { force: true }).catch(() => undefined);
                    continue;
                }
            } catch {
                continue;
            }
            return null;
        }
    }
    return null;
}

export async function readGameDataAuditReport(): Promise<GameDataAuditReport | null> {
    try {
        const filePath = auditReportFilePath();
        if (!(await clientSnapshotFileExists(filePath))) return null;
        const parsed: unknown = JSON.parse(await readFile(filePath, "utf8"));
        return isGameDataAuditReport(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

export async function writeGameDataAuditReport(report: GameDataAuditReport): Promise<void> {
    await writeClientSnapshotFileAtomic(
        auditReportFilePath(),
        Buffer.from(JSON.stringify(report) + "\n", "utf8"),
    );
}

const REFERENCE_SNAPSHOT_SELECT = {
    id: true,
    clientVersion: true,
    environment: true,
    snapshotSha256: true,
    completedAt: true,
    manifest: true,
} as const;

/**
 * Snapshot de référence : dernier COMPLETE **stable** (`environment` ≠ `beta`), sinon le
 * dernier COMPLETE (bêta seule). Deux requêtes dédiées : une bêta plus récente ne peut
 * jamais masquer un snapshot stable plus ancien.
 */
async function selectReferenceSnapshot(): Promise<SnapshotForAudit> {
    const orderBy = [{ completedAt: { sort: "desc" as const, nulls: "last" as const } }, { createdAt: "desc" as const }];
    const stable = await db.gameDataSnapshot.findMany({
        where: { status: "COMPLETE", environment: { not: "beta" } },
        orderBy,
        select: REFERENCE_SNAPSHOT_SELECT,
        take: 1,
    });
    if (stable.length > 0) return stable[0] as SnapshotForAudit;
    const latest = await db.gameDataSnapshot.findMany({
        where: { status: "COMPLETE" },
        orderBy,
        select: REFERENCE_SNAPSHOT_SELECT,
        take: 1,
    });
    if (latest.length === 0) throw new Error("Aucun snapshot COMPLETE : envoyer un snapshot d'abord.");
    return latest[0] as SnapshotForAudit;
}

const ITEM_BATCH_SIZE = 1000;

function normalizeSetId(value: number | null | undefined): number {
    return value !== null && value !== undefined && value > 0 ? value : 0;
}

/**
 * Niveau d'objet : le client met `0` pour un objet sans exigence de niveau, la table
 * `GameItem.level` a un défaut `1`. On normalise les deux côtés (`0` → `1`) pour ne pas
 * signaler 17 faux divergents ; un vrai écart (ex. 1 vs 50) reste détecté.
 */
function normalizeItemLevel(value: unknown): number {
    const level = normalizeInt(value);
    return level === null || level < 1 ? 1 : level;
}

/**
 * Signature canonique des effets d'un objet — le client expose `snake_case`
 * (`effect_id`, `dice_num`, `dice_side`, `value`), la base le payload DofusDB
 * (`effectId`, `diceNum`, `diceSide`, `value`). On compare les plages (id + dés + valeur)
 * triées, sans les champs techniques propres à chaque source.
 */
function normalizeEffectsSignature(
    effects: unknown,
    keys: { id: string; num: string; side: string; value: string },
): string {
    if (!Array.isArray(effects)) return "";
    const parts: string[] = [];
    for (const raw of effects) {
        if (!raw || typeof raw !== "object") continue;
        const effect = raw as Record<string, unknown>;
        const id = normalizeInt(effect[keys.id]);
        if (id === null) continue;
        parts.push(
            `${id}:${normalizeInt(effect[keys.num]) ?? 0}:${normalizeInt(effect[keys.side]) ?? 0}:${normalizeInt(effect[keys.value]) ?? 0}`,
        );
    }
    parts.sort();
    return parts.join("|");
}

interface SnapshotItemLite {
    name: string | null;
    level: number;
    description: string | null;
    typeId: number | null;
    superTypeId: number | null;
    itemSetId: number;
    price: number;
    realWeight: number;
    criterions: string | null;
    effectsSig: string;
}

async function auditItems(snapshot: SnapshotForAudit): Promise<GameDataAuditFamily> {
    // Le super-type d'un objet vit dans `item_types` (id → super_type_id), pas dans `items`.
    const typeSuperType = new Map<number, number | null>();
    await forEachSnapshotRecord(snapshot, "item_types", (record) => {
        const id = normalizeInt(record.id);
        if (id === null || id <= 0) return;
        typeSuperType.set(id, normalizeInt(record.super_type_id));
    });
    // Snapshot lu en flux → index léger en mémoire (pas les effets bruts) ; base lue par lots
    // ordonnés par id (curseur) pour borner la mémoire du serveur.
    const snapshotItems = new Map<number, SnapshotItemLite>();
    let snapshotCount = 0;
    await forEachSnapshotRecord(snapshot, "items", (record) => {
        snapshotCount += 1;
        const id = normalizeInt(record.id);
        if (id === null) return;
        const typeId = normalizeInt(record.type_id);
        const superTypeId =
            typeId !== null && typeSuperType.has(typeId)
                ? (typeSuperType.get(typeId) ?? null)
                : normalizeInt(record.super_type_id);
        snapshotItems.set(id, {
            name: asText(record.name),
            level: normalizeItemLevel(record.level),
            description: asText(record.description),
            typeId,
            superTypeId,
            itemSetId: normalizeSetId(normalizeInt(record.item_set_id)),
            price: normalizeInt(record.price) ?? 0,
            realWeight: normalizeInt(record.real_weight) ?? 0,
            criterions: asText(record.criterions),
            effectsSig: normalizeEffectsSignature(record.effects, {
                id: "effect_id",
                num: "dice_num",
                side: "dice_side",
                value: "value",
            }),
        });
    });
    const max = await db.gameItem.aggregate({ _max: { updatedAt: true } });
    const seen = new Set<number>();
    let databaseCount = 0;
    let deprecated = 0;
    let missingInDb = 0;
    let orphanInDb = 0;
    let divergent = 0;
    const missingSample: GameDataAuditSample[] = [];
    const orphanSample: GameDataAuditSample[] = [];
    const divergentSample: GameDataAuditSample[] = [];
    const orphanTypes = new Map<string, number>();
    let cursor: number | undefined;
    for (;;) {
        const rows = await db.gameItem.findMany({
            ...(cursor !== undefined ? { skip: 1, cursor: { ankamaId: cursor } } : {}),
            orderBy: { ankamaId: "asc" },
            take: ITEM_BATCH_SIZE,
            select: {
                ankamaId: true,
                name: true,
                level: true,
                description: true,
                typeId: true,
                typeName: true,
                superTypeId: true,
                itemSetId: true,
                isDeprecated: true,
                priceNpc: true,
                realWeight: true,
                criterions: true,
                effects: true,
            },
        });
        if (rows.length === 0) break;
        for (const row of rows) {
            databaseCount += 1;
            if (row.isDeprecated) deprecated += 1;
            const snap = snapshotItems.get(row.ankamaId);
            if (!snap) {
                orphanInDb += 1;
                const typeLabel = row.typeName?.trim() || "Type inconnu";
                orphanTypes.set(typeLabel, (orphanTypes.get(typeLabel) ?? 0) + 1);
                const details: string[] = [];
                if (row.typeName?.trim()) details.push(row.typeName.trim());
                if (row.isDeprecated) details.push("déprécié");
                pushSample(orphanSample, {
                    id: String(row.ankamaId),
                    name: row.name,
                    detail: details.length > 0 ? details.join(" · ") : undefined,
                });
                continue;
            }
            seen.add(row.ankamaId);
            const mismatches: string[] = [];
            if ((snap.name ?? "") !== row.name) mismatches.push("name");
            if (snap.level !== normalizeItemLevel(row.level)) mismatches.push("level");
            if (snap.description !== asText(row.description)) mismatches.push("description");
            if (snap.typeId !== (row.typeId ?? null)) mismatches.push("type");
            if (snap.superTypeId !== (row.superTypeId ?? null)) mismatches.push("superType");
            if (snap.itemSetId !== normalizeSetId(row.itemSetId)) mismatches.push("itemSet");
            if (snap.price !== (row.priceNpc ?? 0)) mismatches.push("price");
            if (snap.realWeight !== (row.realWeight ?? 0)) mismatches.push("weight");
            if (snap.criterions !== asText(row.criterions)) mismatches.push("criterions");
            const dbEffectsSig = normalizeEffectsSignature(row.effects, {
                id: "effectId",
                num: "diceNum",
                side: "diceSide",
                value: "value",
            });
            if (snap.effectsSig !== dbEffectsSig) mismatches.push("effects");
            if (mismatches.length > 0) {
                divergent += 1;
                pushSample(divergentSample, {
                    id: String(row.ankamaId),
                    name: snap.name ?? undefined,
                    detail: mismatches.join(", "),
                });
            }
        }
        cursor = rows[rows.length - 1].ankamaId;
        if (rows.length < ITEM_BATCH_SIZE) break;
    }
    for (const [id, snap] of snapshotItems) {
        if (seen.has(id)) continue;
        missingInDb += 1;
        pushSample(missingSample, { id: String(id), name: snap.name ?? undefined });
    }

    const topOrphanTypes = [...orphanTypes.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 5)
        .map(([type, count]) => `${type} (${count})`)
        .join(", ");
    const metrics = [{ label: "Dépréciés en base", value: String(deprecated) }];
    if (orphanInDb > 0) {
        metrics.push({ label: "Orphelins — types principaux", value: topOrphanTypes || "Type inconnu" });
    }
    return {
        dataset: "items",
        label: "Objets & ressources",
        table: "GameItem",
        note: "Comparaison sur id Ankama : nom, niveau (0 = 1, sans exigence), description, type, super-type, panoplie, prix PNJ, poids, critères et signature des effets (id + dés + valeur, source client vs payload DofusDB). Les recettes ont leur propre famille. Les orphelins (présents en base, absents du client stable) sont classés par type et jamais supprimés automatiquement.",
        snapshotCount,
        databaseCount,
        snapshotFreshness: snapshotExtractedAt(snapshot, "items"),
        databaseFreshness: isoOrNull(max._max.updatedAt),
        missingInDb,
        missingSample,
        orphanInDb,
        orphanSample,
        divergent,
        divergentSample,
        metrics,
    };
}

async function auditRecipes(snapshot: SnapshotForAudit): Promise<GameDataAuditFamily> {
    const snapshotRecipes = new Map<number, { name: string | null; sig: string }>();
    let snapshotCount = 0;
    await forEachSnapshotRecord(snapshot, "recipes", (record) => {
        snapshotCount += 1;
        const recipe = buildRecipeFromSnapshot(record);
        if (!recipe) return;
        snapshotRecipes.set(recipe.resultId, {
            name: recipe.resultName,
            sig: storedRecipeComparable(recipe.stored),
        });
    });
    const max = await db.gameItem.aggregate({ _max: { updatedAt: true } });
    const seen = new Set<number>();
    let databaseCount = 0;
    let missingInDb = 0;
    let orphanInDb = 0;
    let divergent = 0;
    const missingSample: GameDataAuditSample[] = [];
    const orphanSample: GameDataAuditSample[] = [];
    const divergentSample: GameDataAuditSample[] = [];
    let cursor: number | undefined;
    for (;;) {
        const rows = await db.gameItem.findMany({
            ...(cursor !== undefined ? { skip: 1, cursor: { ankamaId: cursor } } : {}),
            orderBy: { ankamaId: "asc" },
            take: ITEM_BATCH_SIZE,
            select: { ankamaId: true, name: true, hasRecipe: true, recipe: true },
        });
        if (rows.length === 0) break;
        for (const row of rows) {
            const dbSig = storedRecipeComparable(row.recipe);
            const carriesRecipe = row.hasRecipe || dbSig !== "";
            if (carriesRecipe) databaseCount += 1;
            const snap = snapshotRecipes.get(row.ankamaId);
            if (!snap) {
                if (carriesRecipe) {
                    orphanInDb += 1;
                    pushSample(orphanSample, { id: String(row.ankamaId), name: row.name });
                }
                continue;
            }
            seen.add(row.ankamaId);
            if (!row.hasRecipe || dbSig === "" || dbSig !== snap.sig) {
                divergent += 1;
                pushSample(divergentSample, {
                    id: String(row.ankamaId),
                    name: snap.name ?? row.name,
                    detail: !row.hasRecipe
                        ? "hasRecipe"
                        : dbSig === ""
                          ? "recette absente"
                          : "ingrédients/quantités/niveau",
                });
            }
        }
        cursor = rows[rows.length - 1].ankamaId;
        if (rows.length < ITEM_BATCH_SIZE) break;
    }
    for (const [id, snap] of snapshotRecipes) {
        if (seen.has(id)) continue;
        missingInDb += 1;
        pushSample(missingSample, { id: String(id), name: snap.name ?? undefined });
    }
    return {
        dataset: "recipes",
        label: "Recettes d'artisanat",
        table: "GameItem.recipe",
        note: "Compare les recettes client (`result_id` → ingrédients, quantités, niveau) à `GameItem.recipe`/`hasRecipe` : un objet absent de la base est manquant, une recette absente ou divergente sur un objet existant est divergente, une recette en base sans recette client est orpheline. Aucune suppression automatique.",
        snapshotCount,
        databaseCount,
        snapshotFreshness: snapshotExtractedAt(snapshot, "recipes"),
        databaseFreshness: isoOrNull(max._max.updatedAt),
        missingInDb,
        missingSample,
        orphanInDb,
        orphanSample,
        divergent,
        divergentSample,
    };
}

async function auditItemSets(snapshot: SnapshotForAudit): Promise<GameDataAuditFamily> {
    const rows = await db.gameItemSet.findMany({
        select: { id: true, name: true, itemCount: true, itemsIds: true },
    });
    const max = await db.gameItemSet.aggregate({ _max: { updatedAt: true } });
    const dbMap = new Map(rows.map((row) => [row.id, row]));
    const seen = new Set<number>();
    let snapshotCount = 0;
    let missingInDb = 0;
    let divergent = 0;
    const missingSample: GameDataAuditSample[] = [];
    const divergentSample: GameDataAuditSample[] = [];

    await forEachSnapshotRecord(snapshot, "item_sets", (record) => {
        snapshotCount += 1;
        const id = normalizeInt(record.id);
        if (id === null) return;
        seen.add(id);
        const dbRow = dbMap.get(id);
        const name = asText(record.name) ?? undefined;
        if (!dbRow) {
            missingInDb += 1;
            pushSample(missingSample, { id: String(id), name });
            return;
        }
        const items = Array.isArray(record.items)
            ? (record.items as unknown[]).map((item) => normalizeInt(item)).filter((item): item is number => item !== null)
            : [];
        const mismatches: string[] = [];
        if ((asText(record.name) ?? "") !== dbRow.name) mismatches.push("name");
        if (items.length !== dbRow.itemCount) mismatches.push("itemCount");
        const sortedSnap = [...items].sort((a, b) => a - b).join(",");
        const sortedDb = [...dbRow.itemsIds].sort((a, b) => a - b).join(",");
        if (sortedSnap !== sortedDb) mismatches.push("itemsIds");
        if (mismatches.length > 0) {
            divergent += 1;
            pushSample(divergentSample, { id: String(id), name, detail: mismatches.join(", ") });
        }
    });

    const orphanSample: GameDataAuditSample[] = [];
    let orphanInDb = 0;
    for (const row of rows) {
        if (seen.has(row.id)) continue;
        orphanInDb += 1;
        pushSample(orphanSample, { id: String(row.id), name: row.name });
    }

    return {
        dataset: "item_sets",
        label: "Panoplies",
        table: "GameItemSet",
        snapshotCount,
        databaseCount: rows.length,
        snapshotFreshness: snapshotExtractedAt(snapshot, "item_sets"),
        databaseFreshness: isoOrNull(max._max.updatedAt),
        missingInDb,
        missingSample,
        orphanInDb,
        orphanSample,
        divergent,
        divergentSample,
    };
}

async function auditEffects(snapshot: SnapshotForAudit): Promise<GameDataAuditFamily> {
    const rows = await db.gameEffect.findMany({ select: { id: true } });
    const max = await db.gameEffect.aggregate({ _max: { updatedAt: true } });
    const dbIds = new Set(rows.map((row) => row.id));
    const seen = new Set<number>();
    let snapshotCount = 0;
    let missingInDb = 0;
    const missingSample: GameDataAuditSample[] = [];
    await forEachSnapshotRecord(snapshot, "effects", (record) => {
        snapshotCount += 1;
        const id = normalizeInt(record.id);
        // Ids techniques du client (0, négatifs) : absents du référentiel DofusDB par contrat
        // (`referential-siphon` ne garde que les ids > 0), pas des effets manquants.
        if (id === null || id <= 0) return;
        seen.add(id);
        if (!dbIds.has(id)) {
            missingInDb += 1;
            pushSample(missingSample, { id: String(id), name: asText(record.description) ?? undefined });
        }
    });
    const orphanSample: GameDataAuditSample[] = [];
    let orphanInDb = 0;
    for (const row of rows) {
        if (seen.has(row.id)) continue;
        orphanInDb += 1;
        pushSample(orphanSample, { id: String(row.id) });
    }
    return {
        dataset: "effects",
        label: "Effets",
        table: "GameEffect",
        note: "Comparaison par identifiant uniquement (ids techniques ≤ 0 ignorés, absents du référentiel) : les libellés client (gabarits) et DofusDB ne sont pas comparables tels quels.",
        snapshotCount,
        databaseCount: rows.length,
        snapshotFreshness: snapshotExtractedAt(snapshot, "effects"),
        databaseFreshness: isoOrNull(max._max.updatedAt),
        missingInDb,
        missingSample,
        orphanInDb,
        orphanSample,
        divergent: 0,
        divergentSample: [],
    };
}

async function auditCharacteristics(snapshot: SnapshotForAudit): Promise<GameDataAuditFamily> {
    const rows = await db.gameCharacteristic.findMany({ select: { id: true, name: true } });
    const max = await db.gameCharacteristic.aggregate({ _max: { updatedAt: true } });
    const dbMap = new Map(rows.map((row) => [row.id, row]));
    const seen = new Set<number>();
    let snapshotCount = 0;
    let missingInDb = 0;
    let divergent = 0;
    const missingSample: GameDataAuditSample[] = [];
    const divergentSample: GameDataAuditSample[] = [];
    await forEachSnapshotRecord(snapshot, "characteristics", (record) => {
        snapshotCount += 1;
        const id = normalizeInt(record.id);
        // Ids techniques (-1, 0) absents du référentiel DofusDB par contrat (ids > 0).
        if (id === null || id <= 0) return;
        seen.add(id);
        const dbRow = dbMap.get(id);
        if (!dbRow) {
            missingInDb += 1;
            pushSample(missingSample, { id: String(id), name: asText(record.name) ?? undefined });
            return;
        }
        const snapName = asText(record.name);
        if (snapName && snapName !== dbRow.name) {
            divergent += 1;
            pushSample(divergentSample, {
                id: String(id),
                name: snapName,
                detail: `nom base : ${dbRow.name}`,
            });
        }
    });
    const orphanSample: GameDataAuditSample[] = [];
    let orphanInDb = 0;
    for (const row of rows) {
        if (seen.has(row.id)) continue;
        orphanInDb += 1;
        pushSample(orphanSample, { id: String(row.id), name: row.name });
    }
    return {
        dataset: "characteristics",
        label: "Caractéristiques",
        table: "GameCharacteristic",
        note: "Ids techniques ≤ 0 ignorés (absents du référentiel DofusDB par contrat).",
        snapshotCount,
        databaseCount: rows.length,
        snapshotFreshness: snapshotExtractedAt(snapshot, "characteristics"),
        databaseFreshness: isoOrNull(max._max.updatedAt),
        missingInDb,
        missingSample,
        orphanInDb,
        orphanSample,
        divergent,
        divergentSample,
    };
}

async function auditQuests(
    snapshot: SnapshotForAudit,
): Promise<{ family: GameDataAuditFamily; snapshotQuestIds: Set<number> }> {
    const rows = await db.gameQuest.findMany({
        select: { dofusDbId: true, name: true, levelMin: true, levelMax: true },
    });
    const max = await db.gameQuest.aggregate({ _max: { updatedAt: true } });
    const dbMap = new Map<number, (typeof rows)[number]>();
    let withoutId = 0;
    let duplicateDbIds = 0;
    for (const row of rows) {
        if (row.dofusDbId === null) {
            withoutId += 1;
            continue;
        }
        if (dbMap.has(row.dofusDbId)) duplicateDbIds += 1;
        else dbMap.set(row.dofusDbId, row);
    }
    const snapshotQuestIds = new Set<number>();
    let snapshotCount = 0;
    let missingInDb = 0;
    let divergent = 0;
    const missingSample: GameDataAuditSample[] = [];
    const divergentSample: GameDataAuditSample[] = [];
    await forEachSnapshotRecord(snapshot, "quests", (record) => {
        snapshotCount += 1;
        const id = normalizeInt(record.id);
        if (id === null) return;
        snapshotQuestIds.add(id);
        const dbRow = dbMap.get(id);
        const name = asText(record.name) ?? undefined;
        if (!dbRow) {
            missingInDb += 1;
            pushSample(missingSample, { id: String(id), name });
            return;
        }
        const mismatches: string[] = [];
        const snapshotName = asText(record.name) ?? "";
        // Le siphon suffixe les homonymes ` (#dofusDbId)` (nom unique en base) : ce suffixe
        // conventionnel n'est pas une divergence de contenu.
        const collisionName = `${snapshotName} (#${id})`;
        if (snapshotName !== dbRow.name && dbRow.name !== collisionName) mismatches.push("name");
        if ((normalizeInt(record.level_min) ?? 0) !== (dbRow.levelMin ?? 0)) mismatches.push("levelMin");
        if ((normalizeInt(record.level_max) ?? 0) !== (dbRow.levelMax ?? 0)) mismatches.push("levelMax");
        if (mismatches.length > 0) {
            divergent += 1;
            pushSample(divergentSample, { id: String(id), name, detail: mismatches.join(", ") });
        }
    });
    const orphanSample: GameDataAuditSample[] = [];
    let orphanInDb = 0;
    for (const row of rows) {
        if (row.dofusDbId === null) continue;
        if (snapshotQuestIds.has(row.dofusDbId)) continue;
        orphanInDb += 1;
        pushSample(orphanSample, { id: String(row.dofusDbId), name: row.name });
    }
    const metrics: { label: string; value: string }[] = [];
    if (withoutId > 0) metrics.push({ label: "Lignes sans dofusDbId", value: String(withoutId) });
    if (duplicateDbIds > 0) metrics.push({ label: "Doublons dofusDbId", value: String(duplicateDbIds) });
    return {
        family: {
            dataset: "quests",
            label: "Quêtes",
            table: "GameQuest",
            note: "Comparaison par `dofusDbId` (name, levelMin, levelMax ; suffixe d'homonymie ` (#id)` du siphon toléré) ; lignes sans `dofusDbId` comptées à part (pas des orphelines).",
            snapshotCount,
            databaseCount: rows.length,
            snapshotFreshness: snapshotExtractedAt(snapshot, "quests"),
            databaseFreshness: isoOrNull(max._max.updatedAt),
            missingInDb,
            missingSample,
            orphanInDb,
            orphanSample,
            divergent,
            divergentSample,
            metrics: metrics.length > 0 ? metrics : undefined,
        },
        snapshotQuestIds,
    };
}

function monsterGradeSignatureFromSnapshot(grades: unknown[]): string {
    return JSON.stringify(
        grades.map((raw) => {
            const grade = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
            return [
                normalizeInt(grade.level) ?? 0,
                normalizeInt(grade.life_points ?? grade.lifePoints) ?? 0,
                normalizeInt(grade.action_points ?? grade.actionPoints) ?? 0,
                normalizeInt(grade.movement_points ?? grade.movementPoints) ?? 0,
                normalizeInt(grade.reduction_neutral ?? grade.reductionNeutral) ?? 0,
                normalizeInt(grade.reduction_earth ?? grade.reductionEarth) ?? 0,
                normalizeInt(grade.reduction_fire ?? grade.reductionFire) ?? 0,
                normalizeInt(grade.reduction_water ?? grade.reductionWater) ?? 0,
                normalizeInt(grade.reduction_air ?? grade.reductionAir) ?? 0,
            ];
        }),
    );
}

function monsterGradeSignatureFromStats(grades: unknown[]): string {
    return JSON.stringify(
        grades.map((raw) => {
            const grade = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
            const resists =
                grade.resists && typeof grade.resists === "object" && !Array.isArray(grade.resists)
                    ? (grade.resists as Record<string, unknown>)
                    : {};
            return [
                normalizeInt(grade.level) ?? 0,
                normalizeInt(grade.lifePoints) ?? 0,
                normalizeInt(grade.actionPoints) ?? 0,
                normalizeInt(grade.movementPoints) ?? 0,
                normalizeInt(resists.neutral) ?? 0,
                normalizeInt(resists.earth) ?? 0,
                normalizeInt(resists.fire) ?? 0,
                normalizeInt(resists.water) ?? 0,
                normalizeInt(resists.air) ?? 0,
            ];
        }),
    );
}

function sortedIntList(values: unknown[]): number[] {
    return values
        .map((value) => normalizeInt(value))
        .filter((value): value is number => value !== null)
        .sort((a, b) => a - b);
}

async function auditMonsters(snapshot: SnapshotForAudit): Promise<GameDataAuditFamily> {
    const [rows, statRows] = await Promise.all([
        db.monster.findMany({ select: { id: true, name: true } }),
        db.monsterStat.findMany({ select: { monsterId: true, monsterName: true, stats: true } }),
    ]);
    const max = await db.monster.aggregate({ _max: { updatedAt: true } });
    const dbByName = new Map<string, { id: string; name: string }>();
    for (const row of rows) {
        if (!dbByName.has(row.name)) dbByName.set(row.name, row);
    }
    const statIds = new Set(statRows.map((row) => row.monsterId));
    let coveredByStats = 0;
    const snapshotNames = new Set<string>();
    const snapshotById = new Map<
        number,
        { name: string | null; raceId: number | null; gradeSig: string; dropIds: number[]; subareaIds: number[] }
    >();
    let snapshotCount = 0;
    let missingInDb = 0;
    const missingSample: GameDataAuditSample[] = [];
    await forEachSnapshotRecord(snapshot, "monsters", (record) => {
        snapshotCount += 1;
        const id = normalizeInt(record.id);
        const name = asText(record.name);
        if (name) snapshotNames.add(name);
        if (id !== null && statIds.has(id)) coveredByStats += 1;
        if (id !== null) {
            const raceRaw = normalizeInt(record.race);
            snapshotById.set(id, {
                name: name ? name.slice(0, 160) : null,
                raceId: raceRaw !== null && raceRaw > 0 ? raceRaw : null,
                gradeSig: monsterGradeSignatureFromSnapshot(Array.isArray(record.grades) ? record.grades : []),
                dropIds: sortedIntList(
                    Array.isArray(record.drops)
                        ? record.drops
                              .slice(0, RECONCILE_MAX_MONSTER_DROPS)
                              .map((drop) =>
                                  drop && typeof drop === "object" && !Array.isArray(drop)
                                      ? ((drop as Record<string, unknown>).object_id ??
                                        (drop as Record<string, unknown>).objectId)
                                      : null,
                              )
                              .filter((value) => normalizeInt(value) !== null && (normalizeInt(value) ?? 0) > 0)
                        : [],
                ),
                subareaIds: [
                    ...new Set(
                        (Array.isArray(record.subareas) ? record.subareas : [])
                            .map((value) => normalizeInt(value))
                            .filter((value): value is number => value !== null && value > 0),
                    ),
                ]
                    .slice(0, 20)
                    .sort((a, b) => a - b),
            });
        }
        if (!name || dbByName.has(name)) return;
        missingInDb += 1;
        pushSample(missingSample, { id: id !== null ? String(id) : "?", name });
    });
    const orphanSample: GameDataAuditSample[] = [];
    let orphanInDb = 0;
    for (const row of rows) {
        if (snapshotNames.has(row.name)) continue;
        orphanInDb += 1;
        pushSample(orphanSample, { id: row.id, name: row.name });
    }

    let clientStats = 0;
    let documentedStats = 0;
    let divergent = 0;
    let statOrphans = 0;
    const divergentSample: GameDataAuditSample[] = [];
    for (const row of statRows) {
        const snap = snapshotById.get(row.monsterId);
        if (!snap) {
            statOrphans += 1;
            continue;
        }
        const stats =
            row.stats && typeof row.stats === "object" && !Array.isArray(row.stats)
                ? (row.stats as Record<string, unknown>)
                : {};
        const source = asText(stats.source);
        if (source === "client") clientStats += 1;
        if (isMonsterStatDocumented(stats)) documentedStats += 1;
        const mismatches: string[] = [];
        if (source !== "client") mismatches.push("source");
        if ((asText(stats.name) ?? row.monsterName ?? "") !== (snap.name ?? "")) mismatches.push("name");
        const encyclo =
            stats.encyclo && typeof stats.encyclo === "object" && !Array.isArray(stats.encyclo)
                ? (stats.encyclo as Record<string, unknown>)
                : {};
        const storedRace = normalizeInt(stats.familyId ?? encyclo.raceId);
        if ((storedRace !== null && storedRace > 0 ? storedRace : null) !== snap.raceId) mismatches.push("race");
        const storedGrades = Array.isArray(stats.grades) ? stats.grades : [];
        if (monsterGradeSignatureFromStats(storedGrades) !== snap.gradeSig) mismatches.push("grades");
        const storedDrops = Array.isArray(stats.drops)
            ? sortedIntList(
                  stats.drops.map((drop) =>
                      drop && typeof drop === "object" && !Array.isArray(drop)
                          ? ((drop as Record<string, unknown>).objectId ?? null)
                          : null,
                  ),
              )
            : [];
        if (storedDrops.join(",") !== snap.dropIds.join(",")) mismatches.push("drops");
        const storedSubareas = Array.isArray(encyclo.subareaIds)
            ? [...new Set(sortedIntList(encyclo.subareaIds))].sort((a, b) => a - b)
            : [];
        if (storedSubareas.join(",") !== snap.subareaIds.join(",")) mismatches.push("subareas");
        if (mismatches.length > 0) {
            divergent += 1;
            pushSample(divergentSample, {
                id: String(row.monsterId),
                name: snap.name ?? asText(row.monsterName) ?? undefined,
                detail: mismatches.join(", "),
            });
        }
    }
    return {
        dataset: "monsters",
        label: "Monstres",
        table: "Monster (+ MonsterStat)",
        note: "Appariement par nom pour `Monster` (pas d'id Ankama, les 3 491 fiches manquantes restent éditoriales) ; `MonsterStat` est comparé par id Ankama sur source/nom/race/grades/butins/sous-zones pour les fiches existantes.",
        snapshotCount,
        databaseCount: rows.length,
        snapshotFreshness: snapshotExtractedAt(snapshot, "monsters"),
        databaseFreshness: isoOrNull(max._max.updatedAt),
        missingInDb,
        missingSample,
        orphanInDb,
        orphanSample,
        divergent,
        divergentSample,
        metrics: [
            {
                label: "MonsterStat (fiches)",
                value: `${statRows.length} ligne(s) · ${coveredByStats}/${snapshotCount} id(s) du snapshot couverts`,
            },
            { label: "MonsterStat — source client", value: `${clientStats}/${statRows.length}` },
            { label: "MonsterStat — documentées", value: `${documentedStats}/${statRows.length}` },
            ...(statOrphans > 0
                ? [{ label: "MonsterStat hors snapshot", value: String(statOrphans) }]
                : []),
        ],
    };
}

async function auditDungeons(snapshot: SnapshotForAudit): Promise<GameDataAuditFamily> {
    const rows = await db.dungeon.findMany({ select: { id: true, dofusdbId: true, name: true } });
    const max = await db.dungeon.aggregate({ _max: { updatedAt: true } });
    const dbByDofusDbId = new Map<number, (typeof rows)[number]>();
    let withoutDofusdbId = 0;
    let duplicateDofusdbIds = 0;
    for (const row of rows) {
        if (row.dofusdbId === null) {
            withoutDofusdbId += 1;
            continue;
        }
        if (dbByDofusDbId.has(row.dofusdbId)) duplicateDofusdbIds += 1;
        else dbByDofusDbId.set(row.dofusdbId, row);
    }
    const seen = new Set<number>();
    let snapshotCount = 0;
    let missingInDb = 0;
    let divergent = 0;
    const missingSample: GameDataAuditSample[] = [];
    const divergentSample: GameDataAuditSample[] = [];
    await forEachSnapshotRecord(snapshot, "dungeons", (record) => {
        snapshotCount += 1;
        const id = normalizeInt(record.id);
        if (id === null) return;
        seen.add(id);
        const dbRow = dbByDofusDbId.get(id);
        const name = asText(record.name) ?? undefined;
        if (!dbRow) {
            missingInDb += 1;
            pushSample(missingSample, { id: String(id), name });
            return;
        }
        if ((asText(record.name) ?? "") !== dbRow.name) {
            divergent += 1;
            pushSample(divergentSample, { id: String(id), name, detail: "name" });
        }
    });
    const orphanSample: GameDataAuditSample[] = [];
    let orphanInDb = 0;
    for (const row of rows) {
        if (row.dofusdbId === null || seen.has(row.dofusdbId)) continue;
        orphanInDb += 1;
        pushSample(orphanSample, { id: String(row.dofusdbId), name: row.name });
    }
    return {
        dataset: "dungeons",
        label: "Donjons",
        table: "Dungeon",
        note: "`Dungeon` est un sous-ensemble éditorial (beaucoup de lignes sans `dofusdbId`) : les « manquants » ne sont pas forcément des oublis.",
        snapshotCount,
        databaseCount: rows.length,
        snapshotFreshness: snapshotExtractedAt(snapshot, "dungeons"),
        databaseFreshness: isoOrNull(max._max.updatedAt),
        missingInDb,
        missingSample,
        orphanInDb,
        orphanSample,
        divergent,
        divergentSample,
        metrics: [
            { label: "Lignes sans dofusdbId", value: String(withoutDofusdbId) },
            ...(duplicateDofusdbIds > 0
                ? [{ label: "Doublons dofusdbId", value: String(duplicateDofusdbIds) }]
                : []),
        ],
    };
}

async function auditClassSpellbook(snapshot: SnapshotForAudit): Promise<GameDataAuditFamily> {
    const [aggregate, spellCount, levelCount] = await Promise.all([
        db.classSpellbook.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
        (async () => {
            let count = 0;
            await forEachSnapshotRecord(snapshot, "spells", () => {
                count += 1;
            });
            return count;
        })(),
        (async () => {
            let count = 0;
            await forEachSnapshotRecord(snapshot, "spell_levels", () => {
                count += 1;
            });
            return count;
        })(),
    ]);
    const spellHash = snapshotDatasetHash(snapshot, "spells");
    const levelHash = snapshotDatasetHash(snapshot, "spell_levels");
    return {
        dataset: "spells + spell_levels",
        label: "Grimoires de classes",
        table: "ClassSpellbook",
        note: "Cache de sorts par classe au format DofusDB (pas de correspondance 1:1 avec les datasets client) : inventaire seulement, aucune comparaison de champs.",
        snapshotCount: spellCount,
        databaseCount: aggregate._count._all,
        snapshotFreshness: snapshotExtractedAt(snapshot, "spells"),
        databaseFreshness: isoOrNull(aggregate._max.updatedAt),
        missingInDb: 0,
        missingSample: [],
        orphanInDb: 0,
        orphanSample: [],
        divergent: 0,
        divergentSample: [],
        metrics: [
            { label: "Niveaux de sorts (snapshot)", value: String(levelCount) },
            ...(spellHash ? [{ label: "Hash spells", value: spellHash.slice(0, 12) }] : []),
            ...(levelHash ? [{ label: "Hash spell_levels", value: levelHash.slice(0, 12) }] : []),
        ],
    };
}

async function auditDofusGuide(snapshot: SnapshotForAudit, snapshotQuestIds: Set<number>): Promise<GameDataAuditFamily> {
    const [items, entries, itemAgg, entryCount] = await Promise.all([
        db.dofusItem.count(),
        db.dofusQuestEntry.findMany({ select: { id: true, name: true, dofusdbId: true } }),
        db.dofusItem.aggregate({ _max: { updatedAt: true } }),
        db.dofusQuestEntry.count(),
    ]);
    const orphanSample: GameDataAuditSample[] = [];
    let orphanInDb = 0;
    let withoutId = 0;
    for (const entry of entries) {
        if (entry.dofusdbId === null) {
            withoutId += 1;
            continue;
        }
        if (snapshotQuestIds.has(entry.dofusdbId)) continue;
        orphanInDb += 1;
        pushSample(orphanSample, { id: String(entry.dofusdbId), name: entry.name });
    }
    return {
        dataset: "quests",
        label: "Guide des Dofus (curation)",
        table: "DofusItem + DofusQuestEntry",
        note: "Contenu éditorial (jamais écrasé par un import) : on signale seulement les entrées dont la quête `dofusdbId` n'existe plus dans le snapshot. `DofusQuestEntry` n'a pas d'horodatage : fraîcheur = `DofusItem.updatedAt`.",
        snapshotCount: snapshotQuestIds.size,
        databaseCount: entries.length,
        snapshotFreshness: snapshotExtractedAt(snapshot, "quests"),
        databaseFreshness: isoOrNull(itemAgg._max.updatedAt),
        missingInDb: 0,
        missingSample: [],
        orphanInDb,
        orphanSample,
        divergent: 0,
        divergentSample: [],
        metrics: [
            { label: "Dofus (curation)", value: String(items) },
            { label: "Entrées de quêtes", value: String(entryCount) },
            { label: "Sans dofusdbId", value: String(withoutId) },
        ],
    };
}

/** Exécute l'audit complet (lecture seule, verrou exclusif) et renvoie le rapport (non écrit ici). */
export async function runGameDataAudit(): Promise<GameDataAuditReport> {
    const release = await acquireGameDataAuditLock();
    if (!release) throw new GameDataAuditBusyError("Audit déjà en cours");
    try {
        const snapshot = await selectReferenceSnapshot();
        const items = await auditItems(snapshot);
        const recipes = await auditRecipes(snapshot);
        const itemSets = await auditItemSets(snapshot);
        const effects = await auditEffects(snapshot);
        const characteristics = await auditCharacteristics(snapshot);
        const { family: quests, snapshotQuestIds } = await auditQuests(snapshot);
        const monsters = await auditMonsters(snapshot);
        const dungeons = await auditDungeons(snapshot);
        const classSpellbook = await auditClassSpellbook(snapshot);
        const dofusGuide = await auditDofusGuide(snapshot, snapshotQuestIds);
        // Le hash du dataset de référence vient du manifeste ; les familles composites
        // (`spells + spell_levels`) exposent leurs deux hashes dans leurs métriques.
        const families = [
            items,
            recipes,
            itemSets,
            effects,
            characteristics,
            quests,
            monsters,
            dungeons,
            classSpellbook,
            dofusGuide,
        ].map((family) => ({
            ...family,
            snapshotHash:
                family.dataset === "spells + spell_levels"
                    ? null
                    : snapshotDatasetHash(snapshot, family.dataset),
        }));
        const report: GameDataAuditReport = {
            schema: AUDIT_SCHEMA,
            generatedAt: new Date().toISOString(),
            snapshot: {
                id: snapshot.id,
                clientVersion: snapshot.clientVersion,
                environment: snapshot.environment,
                snapshotSha256: snapshot.snapshotSha256,
                completedAt: isoOrNull(snapshot.completedAt),
            },
            families,
            summary: {
                missingInDb: families.reduce((sum, family) => sum + family.missingInDb, 0),
                orphanInDb: families.reduce((sum, family) => sum + family.orphanInDb, 0),
                divergent: families.reduce((sum, family) => sum + family.divergent, 0),
            },
        };
        logger.info("[GameDataAudit] audit lecture seule terminé", {
            snapshotVersion: snapshot.clientVersion,
            missing: report.summary.missingInDb,
            orphans: report.summary.orphanInDb,
            divergent: report.summary.divergent,
        });
        return report;
    } finally {
        await release();
    }
}
