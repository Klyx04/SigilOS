/**
 * Lot 2 bis phase 2 — cœur de la **réconciliation contrôlée** base ← snapshot client stable.
 *
 * Partagé entre l'outil ops bêta (`scripts/reconcile-game-data.ts`, dry-run/apply manuel) et
 * la réconciliation automatique à la clôture d'un snapshot stable sans anomalie
 * (`src/server/game-data-auto-reconcile.ts`, worker bêta uniquement).
 *
 * Garde-fous : verrou fichier partagé (app/worker/ops via le volume `private_uploads`),
 * aucune suppression, journal `GameDataChangeLog` pour chaque écriture, curation God
 * prioritaire (`GameQuest.contentJson`/`contentHash`/`imageUrl` non touchés), idempotent.
 */

import { existsSync } from "fs";
import { mkdir, open, rm, stat } from "fs/promises";
import path from "path";
import { Prisma, type PrismaClient } from "@prisma/client";
import { streamNdjsonRecords } from "./game-data-ndjson";
import {
    buildCharacteristicFromSnapshot,
    buildEffectFromSnapshot,
    buildItemFromSnapshot,
    buildItemSetFromSnapshot,
    buildMonsterFromSnapshot,
    buildQuestFromSnapshot,
    buildRecipeFromSnapshot,
    buildSnapshotDatasetFilePath,
    itemSetTiersEqual,
    storedRecipeComparable,
    type ReconcileCharacteristic,
    type ReconcileEffect,
    type ReconcileItem,
    type ReconcileItemSet,
    type ReconcileMonsterBuildContext,
    type ReconcileMonsterSpellLevel,
    type ReconcileMonsterSpellRef,
    type ReconcileMonsterSummary,
    type ReconcileQuest,
    type ReconcileRecipe,
    type ReconcileUnmappedEffect,
} from "../lib/game-data-reconcile";
import { hashPayload } from "../lib/dofensive-sync";
import { resolveGameDataSourceOwner } from "../lib/game-data-source-mode";
import { diffCollection, GAME_DATA_CHANGELOG_KEEP_PER_DATASET } from "../lib/game-data-changelog";
import { SPELL_CHANGE_KEYS } from "../lib/dofus-spells";
import {
    buildCommonSpellsFromSnapshot,
    COMMON_SPELLBOOK_CLASS_ID,
    COMMON_SPELLBOOK_CLASS_NAME,
    resolveCommonSpellTypeIds,
} from "../lib/common-spells-snapshot";
import {
    buildClassSpellbooksFromSnapshot,
    collectClassSpellIdsFromVariants,
} from "../lib/class-spells-snapshot";

export type GameDataReconcilePass = "a" | "b" | "c" | "d" | "e" | "f" | "all";

export interface GameDataReconcilePassSummary {
    pass: "a" | "b" | "c" | "d" | "e" | "f";
    created: number;
    updated: number;
    skipped: number;
    ignoredEffects: number;
}

export interface GameDataReconcileReport {
    snapshot: {
        id: string;
        clientVersion: string;
        environment: string;
        snapshotSha256: string;
    };
    runId: string;
    apply: boolean;
    passes: GameDataReconcilePassSummary[];
    totals: { created: number; updated: number; skipped: number };
}

export interface RunGameDataReconcileOptions {
    db: PrismaClient;
    baseDir: string;
    pass: GameDataReconcilePass;
    apply: boolean;
    runIdPrefix?: string;
    log?: (line: string) => void;
}

const RECONCILE_LOCK_STALE_MS = 180_000;

/** Une réconciliation est déjà en cours (verrou fichier partagé). */
export class GameDataReconcileBusyError extends Error {
    constructor(message = "Réconciliation déjà en cours") {
        super(message);
        this.name = "GameDataReconcileBusyError";
    }
}

interface SnapshotRef {
    id: string;
    clientVersion: string;
    environment: string;
    snapshotSha256: string;
    completedAt: Date | null;
}

async function selectReferenceSnapshot(db: PrismaClient): Promise<SnapshotRef> {
    const orderBy = [{ completedAt: { sort: "desc" as const, nulls: "last" as const } }, { createdAt: "desc" as const }];
    const select = {
        id: true,
        clientVersion: true,
        environment: true,
        snapshotSha256: true,
        completedAt: true,
    } as const;
    const stable = await db.gameDataSnapshot.findMany({
        where: { status: "COMPLETE", environment: { not: "beta" } },
        orderBy,
        select,
        take: 1,
    });
    if (stable.length > 0) return stable[0];
    const latest = await db.gameDataSnapshot.findMany({
        where: { status: "COMPLETE" },
        orderBy,
        select,
        take: 1,
    });
    if (latest.length === 0) throw new Error("Aucun snapshot COMPLETE : envoyer un snapshot d'abord.");
    return latest[0];
}

function reconcileLockPath(baseDir: string): string {
    return path.join(baseDir, "private_uploads", "game-data", "audits", "reconcile.lock");
}

async function acquireReconcileLock(baseDir: string): Promise<(() => Promise<void>) | null> {
    const lockPath = reconcileLockPath(baseDir);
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
                if (Date.now() - info.mtimeMs > RECONCILE_LOCK_STALE_MS) {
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

async function readDataset(
    snapshot: SnapshotRef,
    baseDir: string,
    dataset: string,
    onRecord: (record: Record<string, unknown>) => void,
): Promise<void> {
    const file = buildSnapshotDatasetFilePath(baseDir, snapshot.clientVersion, snapshot.snapshotSha256, dataset);
    if (!existsSync(file)) {
        throw new Error(`Dataset ${dataset} absent du snapshot ${snapshot.clientVersion} : ${file}`);
    }
    for await (const record of streamNdjsonRecords(file)) onRecord(record);
}

interface JournalEntry {
    entityType: string;
    entityId: string;
    entityName: string;
    changeType: "NEW" | "MODIFIED" | "REMOVED";
    fields?: Record<string, { before: unknown; after: unknown }> | null;
}

async function writeJournal(
    db: PrismaClient,
    dataset: string,
    entries: JournalEntry[],
    runId: string,
): Promise<void> {
    if (entries.length === 0) return;
    await db.gameDataChangeLog.createMany({
        data: entries.map((entry) => ({
            dataset,
            entityType: entry.entityType,
            entityId: entry.entityId,
            entityName: entry.entityName,
            changeType: entry.changeType,
            fields: (entry.fields ?? null) as never,
            runId,
        })),
    });
}

function toInt(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Math.trunc(Number(value));
    return null;
}

function toText(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

function toRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

async function runPassA(
    db: PrismaClient,
    snapshot: SnapshotRef,
    baseDir: string,
    runId: string,
    apply: boolean,
    log: (line: string) => void,
): Promise<GameDataReconcilePassSummary> {
    log("── Passe A — référentiels (GameCharacteristic + GameEffect) ──");
    const dbChars = await db.gameCharacteristic.findMany({ select: { id: true, name: true } });
    const dbCharIds = new Set(dbChars.map((row) => row.id));
    const charNames = new Map<number, string>(dbChars.map((row) => [row.id, row.name]));
    const chars = new Map<number, ReconcileCharacteristic>();
    let snapshotCharCount = 0;
    await readDataset(snapshot, baseDir, "characteristics", (record) => {
        snapshotCharCount += 1;
        const characteristic = buildCharacteristicFromSnapshot(record);
        if (!characteristic) return;
        charNames.set(characteristic.id, characteristic.name);
        if (!dbCharIds.has(characteristic.id)) chars.set(characteristic.id, characteristic);
    });

    const dbEffects = await db.gameEffect.findMany({ select: { id: true } });
    const dbEffectIds = new Set(dbEffects.map((row) => row.id));
    const effects = new Map<number, ReconcileEffect>();
    let snapshotEffectCount = 0;
    await readDataset(snapshot, baseDir, "effects", (record) => {
        snapshotEffectCount += 1;
        const effect = buildEffectFromSnapshot(record, charNames);
        if (!effect) return;
        if (!dbEffectIds.has(effect.id)) effects.set(effect.id, effect);
    });

    const missingChars = [...chars.values()].sort((a, b) => a.id - b.id);
    const missingEffects = [...effects.values()].sort((a, b) => a.id - b.id);
    log(
        `[A] caractéristiques : snapshot ${snapshotCharCount} (ids>0) · base ${dbCharIds.size} · manquantes ${missingChars.length}`,
    );
    for (const characteristic of missingChars) {
        log(
            `  + ${characteristic.id} ${characteristic.name} (keyword=${characteristic.keyword ?? "-"}, icône=${characteristic.iconKey ?? "-"})`,
        );
    }
    log(
        `[A] effets : snapshot ${snapshotEffectCount} (ids>0) · base ${dbEffectIds.size} · manquants ${missingEffects.length}`,
    );
    for (const effect of missingEffects) {
        log(
            `  + ${effect.id} ${effect.name} (carac=${effect.characteristic ?? "-"}, %=${effect.isInPercent}, cat=${effect.category ?? "-"}, op=${effect.characteristicOperator ?? "-"}, négatif=${effect.isNegativeValue})`,
        );
    }
    if (!apply) {
        log("[A] dry-run — aucune écriture.");
        return { pass: "a", created: 0, updated: 0, skipped: 0, ignoredEffects: 0 };
    }
    let createdChars = 0;
    if (missingChars.length > 0) {
        const res = await db.gameCharacteristic.createMany({ data: missingChars, skipDuplicates: true });
        createdChars = res.count;
    }
    let createdEffects = 0;
    if (missingEffects.length > 0) {
        const res = await db.gameEffect.createMany({ data: missingEffects, skipDuplicates: true });
        createdEffects = res.count;
    }
    await writeJournal(
        db,
        "characteristics",
        missingChars.map((characteristic) => ({
            entityType: "characteristic",
            entityId: String(characteristic.id),
            entityName: characteristic.name,
            changeType: "NEW" as const,
        })),
        runId,
    );
    await writeJournal(
        db,
        "effects",
        missingEffects.map((effect) => ({
            entityType: "effect",
            entityId: String(effect.id),
            entityName: effect.name,
            changeType: "NEW" as const,
        })),
        runId,
    );
    log(`[A] appliqué : ${createdChars} caractéristique(s), ${createdEffects} effet(s) créés.`);
    return {
        pass: "a",
        created: createdChars + createdEffects,
        updated: 0,
        skipped: 0,
        ignoredEffects: 0,
    };
}

async function runPassB(
    db: PrismaClient,
    snapshot: SnapshotRef,
    baseDir: string,
    runId: string,
    apply: boolean,
    log: (line: string) => void,
): Promise<GameDataReconcilePassSummary> {
    log("── Passe B — panoplies (GameItemSet) ──");
    const effectCharacteristics = new Map<number, number | null>();
    await readDataset(snapshot, baseDir, "effects", (record) => {
        const id = toInt(record.id);
        if (id === null || id <= 0) return;
        effectCharacteristics.set(id, toInt(record.characteristic));
    });

    const dbSets = await db.gameItemSet.findMany({
        select: { id: true, name: true, itemCount: true, itemsIds: true, tiers: true },
    });
    const dbMap = new Map(dbSets.map((row) => [row.id, row]));
    const seenIds = new Set<number>();
    const creates: { set: ReconcileItemSet; ignored: ReconcileUnmappedEffect[] }[] = [];
    const updates: {
        before: (typeof dbSets)[number];
        after: ReconcileItemSet;
        fields: Record<string, { before: unknown; after: unknown }>;
        tierChanged: boolean;
        ignored: ReconcileUnmappedEffect[];
    }[] = [];
    const skipped: { id: number | null; name: string | null; reason: string }[] = [];
    let snapshotCount = 0;

    await readDataset(snapshot, baseDir, "item_sets", (record) => {
        snapshotCount += 1;
        const rawId = toInt(record.id);
        if (rawId === null || rawId <= 0) {
            skipped.push({ id: rawId, name: toText(record.name), reason: "id invalide" });
            return;
        }
        seenIds.add(rawId);
        const before = dbMap.get(rawId);
        if (before) {
            const rawName = (toText(record.name) ?? "").slice(0, 120);
            const rawItems = Array.isArray(record.items)
                ? [
                      ...new Set(
                          record.items
                              .map((entry) => toInt(entry))
                              .filter((itemId): itemId is number => itemId !== null && itemId > 0),
                      ),
                  ]
                : [];
            const beforeIds = [...before.itemsIds].sort((a, b) => a - b);
            const afterIds = [...rawItems].sort((a, b) => a - b);
            if (
                before.name === rawName &&
                before.itemCount === rawItems.length &&
                beforeIds.join(",") === afterIds.join(",")
            ) {
                return;
            }
        }
        const built = buildItemSetFromSnapshot(record, effectCharacteristics);
        if (!built.ok) {
            skipped.push({ id: built.id, name: toText(record.name), reason: built.reason });
            return;
        }
        const set = built.set;
        if (!before) {
            creates.push({ set, ignored: built.ignored });
            return;
        }
        const fields: Record<string, { before: unknown; after: unknown }> = {};
        if (before.name !== set.name) fields.name = { before: before.name, after: set.name };
        if (before.itemCount !== set.itemCount) fields.itemCount = { before: before.itemCount, after: set.itemCount };
        const beforeIds = [...before.itemsIds].sort((a, b) => a - b);
        const afterIds = [...set.itemsIds].sort((a, b) => a - b);
        if (beforeIds.join(",") !== afterIds.join(",")) {
            fields.itemsIds = { before: beforeIds, after: afterIds };
        }
        updates.push({
            before,
            after: set,
            fields,
            tierChanged: !itemSetTiersEqual(before.tiers, set.tiers),
            ignored: built.ignored,
        });
    });

    const orphans = dbSets.filter((row) => !seenIds.has(row.id));
    creates.sort((a, b) => a.set.id - b.set.id);
    updates.sort((a, b) => a.before.id - b.before.id);
    const ignoredEffects = [...creates.map((item) => item.ignored), ...updates.map((item) => item.ignored)].reduce(
        (sum, list) => sum + list.length,
        0,
    );
    log(
        `[B] panoplies : snapshot ${snapshotCount} · base ${dbSets.length} · à créer ${creates.length} · divergentes ${updates.length} · orphelines ${orphans.length} · refusées ${skipped.length}`,
    );
    for (const { set, ignored } of creates) {
        const ignoredNote =
            ignored.length > 0 ? ` · effets non mappés ignorés=${ignored.map((item) => item.effectId).join(",")}` : "";
        log(
            `  + ${set.id} ${set.name} (pièces=${set.itemCount}, paliers=${set.tiers.length}${set.tiers.map((t) => ` ${t.count}:${t.effects.length}`).join("")})${ignoredNote}`,
        );
    }
    for (const update of updates) {
        const ignoredNote =
            update.ignored.length > 0
                ? ` (effets ignorés=${update.ignored.map((item) => item.effectId).join(",")})`
                : "";
        log(
            `  ~ ${update.before.id} ${update.before.name} → ${JSON.stringify(update.fields)} (paliers modifiés=${update.tierChanged})${ignoredNote}`,
        );
    }
    for (const skip of skipped) {
        log(`  ! ${skip.id ?? "?"} ${skip.name ?? "(sans nom)"} : ${skip.reason}`);
    }
    if (orphans.length > 0) {
        log(`  (orphelines non touchées : ${orphans.slice(0, 10).map((row) => `${row.id} ${row.name}`).join(", ")})`);
    }
    if (!apply) {
        log("[B] dry-run — aucune écriture.");
        return {
            pass: "b",
            created: creates.length,
            updated: updates.length,
            skipped: skipped.length,
            ignoredEffects,
            // en dry-run, created/updated représentent le plan (aucune écriture)
        };
    }
    let created = 0;
    let updated = 0;
    for (const { set } of creates) {
        await db.gameItemSet.create({
            data: { ...set, tiers: set.tiers as unknown as Prisma.InputJsonValue },
        });
        created += 1;
    }
    for (const plan of updates) {
        const data: Prisma.GameItemSetUpdateInput = {
            name: plan.after.name,
            itemCount: plan.after.itemCount,
            itemsIds: plan.after.itemsIds,
            dataHash: plan.after.dataHash,
        };
        if (plan.tierChanged) data.tiers = plan.after.tiers as unknown as Prisma.InputJsonValue;
        await db.gameItemSet.update({ where: { id: plan.before.id }, data });
        if (plan.tierChanged) {
            plan.fields.tiers = { before: plan.before.tiers, after: plan.after.tiers };
        }
        updated += 1;
    }
    await writeJournal(
        db,
        "item_sets",
        [
            ...creates.map(({ set }) => ({
                entityType: "item_set",
                entityId: String(set.id),
                entityName: set.name,
                changeType: "NEW" as const,
            })),
            ...updates.map((plan) => ({
                entityType: "item_set",
                entityId: String(plan.before.id),
                entityName: plan.after.name,
                changeType: "MODIFIED" as const,
                fields: plan.fields,
            })),
        ],
        runId,
    );
    log(`[B] appliqué : ${created} panoplie(s) créée(s), ${updated} mise(s) à jour.`);
    return { pass: "b", created, updated, skipped: skipped.length, ignoredEffects };
}

async function runPassC(
    db: PrismaClient,
    snapshot: SnapshotRef,
    baseDir: string,
    runId: string,
    apply: boolean,
    log: (line: string) => void,
): Promise<GameDataReconcilePassSummary> {
    log("── Passe C — quêtes (GameQuest) ──");
    const categories = new Map<number, string>();
    await readDataset(snapshot, baseDir, "quest_categories", (record) => {
        const id = toInt(record.id);
        const name = toText(record.name);
        if (id !== null && id > 0 && name) categories.set(id, name);
    });

    const dbQuests = await db.gameQuest.findMany({
        select: { id: true, dofusDbId: true, name: true, levelMin: true, levelMax: true, category: true },
    });
    const byDofusId = new Map<number, (typeof dbQuests)[number]>();
    let duplicateDbIds = 0;
    for (const row of [...dbQuests].sort((a, b) => a.id.localeCompare(b.id))) {
        if (row.dofusDbId === null) continue;
        if (byDofusId.has(row.dofusDbId)) {
            duplicateDbIds += 1;
            continue;
        }
        byDofusId.set(row.dofusDbId, row);
    }
    const nameOwner = new Map<string, number | null>();
    for (const row of dbQuests) nameOwner.set(row.name, row.dofusDbId);

    const creates: { quest: ReconcileQuest; finalName: string }[] = [];
    const updates: {
        before: (typeof dbQuests)[number];
        patch: { name?: string; levelMin?: number | null; levelMax?: number | null };
        fields: Record<string, { before: unknown; after: unknown }>;
        finalName: string;
    }[] = [];
    const skipped: { id: number | null; name: string | null; reason: string }[] = [];
    let snapshotCount = 0;

    await readDataset(snapshot, baseDir, "quests", (record) => {
        snapshotCount += 1;
        const quest = buildQuestFromSnapshot(record, categories);
        if (!quest) {
            skipped.push({ id: toInt(record.id), name: toText(record.name), reason: "nom ou id absent" });
            return;
        }
        const existing = byDofusId.get(quest.dofusDbId);
        if (existing) {
            let finalName = quest.name;
            const owner = nameOwner.get(finalName);
            if (owner !== undefined && owner !== quest.dofusDbId) {
                finalName = `${quest.name} (#${quest.dofusDbId})`;
            }
            const patch: { name?: string; levelMin?: number | null; levelMax?: number | null } = {};
            const fields: Record<string, { before: unknown; after: unknown }> = {};
            if (existing.name !== finalName) {
                patch.name = finalName;
                fields.name = { before: existing.name, after: finalName };
            }
            if (existing.levelMin !== quest.levelMin) {
                patch.levelMin = quest.levelMin;
                fields.levelMin = { before: existing.levelMin, after: quest.levelMin };
            }
            if (existing.levelMax !== quest.levelMax) {
                patch.levelMax = quest.levelMax;
                fields.levelMax = { before: existing.levelMax, after: quest.levelMax };
            }
            if (Object.keys(patch).length > 0) {
                updates.push({ before: existing, patch, fields, finalName });
            }
            return;
        }
        let finalName = quest.name;
        if (nameOwner.has(finalName)) finalName = `${quest.name} (#${quest.dofusDbId})`;
        nameOwner.set(finalName, quest.dofusDbId);
        creates.push({ quest: { ...quest, name: finalName }, finalName });
    });

    creates.sort((a, b) => a.quest.dofusDbId - b.quest.dofusDbId);
    updates.sort((a, b) => (a.before.dofusDbId ?? 0) - (b.before.dofusDbId ?? 0));
    log(
        `[C] quêtes : snapshot ${snapshotCount} · base ${dbQuests.length} · à créer ${creates.length} · divergentes ${updates.length} · ignorées ${skipped.length}${duplicateDbIds > 0 ? ` · doublons dofusDbId base ${duplicateDbIds}` : ""}`,
    );
    for (const { quest, finalName } of creates) {
        log(
            `  + ${quest.dofusDbId} ${finalName} (niv. ${quest.levelMin ?? "?"}-${quest.levelMax ?? "?"}, cat=${quest.category ?? "-"})`,
        );
    }
    for (const update of updates) {
        log(`  ~ ${update.before.dofusDbId ?? "?"} ${update.before.name} → ${JSON.stringify(update.fields)}`);
    }
    for (const skip of skipped) {
        log(`  ! ${skip.id ?? "?"} ${skip.name ?? "(sans nom)"} : ${skip.reason}`);
    }
    if (!apply) {
        log("[C] dry-run — aucune écriture.");
        return {
            pass: "c",
            created: creates.length,
            updated: updates.length,
            skipped: skipped.length,
            ignoredEffects: 0,
        };
    }
    let created = 0;
    let updated = 0;
    for (const { quest, finalName } of creates) {
        await db.gameQuest.create({
            data: {
                name: finalName,
                dofusDbId: quest.dofusDbId,
                levelMin: quest.levelMin,
                levelMax: quest.levelMax,
                category: quest.category,
            },
        });
        created += 1;
    }
    for (const plan of updates) {
        await db.gameQuest.update({ where: { id: plan.before.id }, data: plan.patch });
        updated += 1;
    }
    await writeJournal(
        db,
        "quests",
        [
            ...creates.map(({ quest, finalName }) => ({
                entityType: "quest",
                entityId: String(quest.dofusDbId),
                entityName: finalName,
                changeType: "NEW" as const,
            })),
            ...updates.map((plan) => ({
                entityType: "quest",
                entityId: String(plan.before.dofusDbId ?? plan.before.id),
                entityName: plan.finalName,
                changeType: "MODIFIED" as const,
                fields: plan.fields,
            })),
        ],
        runId,
    );
    log(`[C] appliqué : ${created} quête(s) créée(s), ${updated} mise(s) à jour.`);
    return { pass: "c", created, updated, skipped: skipped.length, ignoredEffects: 0 };
}

function itemEffectsSignature(effects: unknown): string {
    if (!Array.isArray(effects)) return "";
    const parts: string[] = [];
    for (const raw of effects) {
        if (!raw || typeof raw !== "object") continue;
        const fx = raw as Record<string, unknown>;
        const id = toInt(fx.effectId ?? fx.effect_id);
        if (id === null) continue;
        parts.push(
            `${id}:${toInt(fx.diceNum ?? fx.dice_num) ?? 0}:${toInt(fx.diceSide ?? fx.dice_side) ?? 0}:${toInt(fx.value) ?? 0}`,
        );
    }
    parts.sort();
    return parts.join("|");
}

function normalizeSetIdForCompare(value: number | null | undefined): number | null {
    return value !== null && value !== undefined && value > 0 ? value : null;
}

interface ExistingItemRow {
    id: string;
    ankamaId: number;
    name: string;
    level: number;
    description: string | null;
    typeId: number | null;
    typeName: string;
    category: string;
    hasRecipe: boolean;
    recipe: unknown;
    realWeight: number | null;
    priceNpc: number | null;
    itemSetId: number | null;
    itemSetName: string | null;
    superTypeId: number | null;
    superTypeName: string | null;
    effects: unknown;
    criterions: string | null;
    isDeprecated: boolean;
}

function itemMismatches(existing: ExistingItemRow, item: ReconcileItem): Record<string, { before: unknown; after: unknown }> {
    const fields: Record<string, { before: unknown; after: unknown }> = {};
    const push = (name: string, before: unknown, after: unknown) => {
        if (JSON.stringify(before) !== JSON.stringify(after)) fields[name] = { before, after };
    };
    push("name", existing.name, item.name);
    push("level", Math.max(1, existing.level), item.level);
    push("description", existing.description ?? null, item.description);
    push("typeId", existing.typeId ?? null, item.typeId);
    push("typeName", existing.typeName, item.typeName);
    push("category", existing.category, item.category);
    push("hasRecipe", existing.hasRecipe, item.hasRecipe);
    if (storedRecipeComparable(existing.recipe) !== storedRecipeComparable(item.recipe)) {
        fields.recipe = { before: existing.recipe ?? null, after: item.recipe };
    }
    push("realWeight", existing.realWeight ?? 0, item.realWeight ?? 0);
    push("priceNpc", existing.priceNpc ?? 0, item.priceNpc ?? 0);
    push("itemSetId", normalizeSetIdForCompare(existing.itemSetId), item.itemSetId);
    // Nom de panoplie non résolu (absent d'`item_sets`) : on garde le nom existant plutôt que
    // de l'effacer ; panoplie supprimée (`itemSetId=null`) : on nettoie le nom.
    if (item.itemSetName !== null || item.itemSetId === null) {
        push("itemSetName", existing.itemSetName ?? null, item.itemSetName);
    }
    push("superTypeId", existing.superTypeId ?? null, item.superTypeId);
    if (item.superTypeName !== null) push("superTypeName", existing.superTypeName ?? null, item.superTypeName);
    // Champ `criterions` absent du snapshot : jamais écrasé (les conditions DSL des variantes
    // sont précieuses) ; présent et vide = suppression légitime des conditions.
    if (item.criterionsKnown) push("criterions", existing.criterions ?? null, item.criterions);
    // Comparaison **sémantique** des effets (id + dés + valeur) : une simple différence de
    // représentation (champs enrichis `characteristic`/`category` ou `nativeEffects` absents)
    // ne déclenche pas de réécriture de masse ; les lecteurs retombent sur `effects`
    // (`resolveNativeEffects`). Un objet mis à jour pour un autre motif reçoit la forme compacte.
    if (itemEffectsSignature(existing.effects) !== itemEffectsSignature(item.effects)) {
        fields.effects = { before: existing.effects ?? null, after: item.effects };
    }
    if (existing.isDeprecated) fields.isDeprecated = { before: true, after: false };
    return fields;
}

function buildItemUpdateData(item: ReconcileItem): Prisma.GameItemUpdateInput {
    const data: Prisma.GameItemUpdateInput = {
        name: item.name,
        level: item.level,
        description: item.description,
        typeId: item.typeId,
        typeName: item.typeName,
        category: item.category,
        effects: item.effects as unknown as Prisma.InputJsonValue,
        hasRecipe: item.hasRecipe,
        recipe: item.recipe ? (item.recipe as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        realWeight: item.realWeight,
        priceNpc: item.priceNpc,
        itemSetId: item.itemSetId,
        superTypeId: item.superTypeId,
        nativeEffects: item.nativeEffects
            ? (item.nativeEffects as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
        dataHash: item.dataHash,
        isDeprecated: false,
    };
    if (item.superTypeName !== null) data.superTypeName = item.superTypeName;
    if (item.itemSetName !== null || item.itemSetId === null) data.itemSetName = item.itemSetName;
    if (item.criterionsKnown) data.criterions = item.criterions;
    return data;
}

async function runPassD(
    db: PrismaClient,
    snapshot: SnapshotRef,
    baseDir: string,
    runId: string,
    apply: boolean,
    log: (line: string) => void,
): Promise<GameDataReconcilePassSummary> {
    log("── Passe D — objets & recettes (GameItem) ──");
    const types = new Map<number, { name: string; superTypeId: number | null }>();
    await readDataset(snapshot, baseDir, "item_types", (record) => {
        const id = toInt(record.id);
        if (id === null || id <= 0) return;
        types.set(id, {
            name: toText(record.name) ?? "Item",
            superTypeId: toInt(record.super_type_id),
        });
    });
    const setNames = new Map<number, string>();
    await readDataset(snapshot, baseDir, "item_sets", (record) => {
        const id = toInt(record.id);
        const name = toText(record.name);
        if (id !== null && id > 0 && name) setNames.set(id, name);
    });
    const effectDefinitions = new Map<number, { characteristic: number | null; category: number | null }>();
    await readDataset(snapshot, baseDir, "effects", (record) => {
        const id = toInt(record.id);
        if (id === null || id <= 0) return;
        effectDefinitions.set(id, {
            characteristic: toInt(record.characteristic),
            category: toInt(record.category),
        });
    });
    const recipes = new Map<number, ReconcileRecipe>();
    await readDataset(snapshot, baseDir, "recipes", (record) => {
        const recipe = buildRecipeFromSnapshot(record);
        if (recipe) recipes.set(recipe.resultId, recipe);
    });

    const superTypeNames = new Map<number, string>();
    const superRows = await db.gameItem.findMany({
        where: { superTypeId: { not: null }, superTypeName: { not: null } },
        select: { superTypeId: true, superTypeName: true },
        distinct: ["superTypeId"],
    });
    for (const row of superRows) {
        if (row.superTypeId !== null && row.superTypeName) superTypeNames.set(row.superTypeId, row.superTypeName);
    }

    const itemsFile = buildSnapshotDatasetFilePath(baseDir, snapshot.clientVersion, snapshot.snapshotSha256, "items");
    if (!existsSync(itemsFile)) {
        throw new Error(`Dataset items absent du snapshot ${snapshot.clientVersion} : ${itemsFile}`);
    }

    const databaseTotal = await db.gameItem.count();
    const chunkSize = 400;
    type Pending = { built: ReturnType<typeof buildItemFromSnapshot> };
    let chunk: Pending[] = [];
    let snapshotCount = 0;
    let skipped = 0;
    let createsPlanned = 0;
    let updatesPlanned = 0;
    let created = 0;
    let updated = 0;
    let existingSeen = 0;
    let createsLogged = 0;
    let updatesLogged = 0;
    let journalEntries: JournalEntry[] = [];

    const flush = async () => {
        if (chunk.length === 0) return;
        const ids = chunk
            .map((entry) => (entry.built.ok ? entry.built.item.ankamaId : null))
            .filter((id): id is number => id !== null);
        const existingRows = ids.length
            ? await db.gameItem.findMany({
                  where: { ankamaId: { in: ids } },
                  select: {
                      id: true,
                      ankamaId: true,
                      name: true,
                      level: true,
                      description: true,
                      typeId: true,
                      typeName: true,
                      category: true,
                      hasRecipe: true,
                      recipe: true,
                      realWeight: true,
                      priceNpc: true,
                      itemSetId: true,
                      itemSetName: true,
                      superTypeId: true,
                      superTypeName: true,
                      effects: true,
                      criterions: true,
                      isDeprecated: true,
                  },
              })
            : [];
        const existingByAnkamaId = new Map<number, ExistingItemRow>(existingRows.map((row) => [row.ankamaId, row]));
        for (const { built } of chunk) {
            snapshotCount += 1;
            if (!built.ok) {
                skipped += 1;
                if (skipped <= 20) log(`  ! ${built.id ?? "?"} ${built.name ?? "(sans nom)"} : ${built.reason}`);
                continue;
            }
            const item = built.item;
            const existing = existingByAnkamaId.get(item.ankamaId) ?? null;
            if (!existing) {
                createsPlanned += 1;
                if (createsLogged < 20) {
                    log(`  + ${item.ankamaId} ${item.name}`);
                    createsLogged += 1;
                }
                if (!apply) continue;
                const createData: Prisma.GameItemCreateInput = {
                    ankamaId: item.ankamaId,
                    name: item.name,
                    level: item.level,
                    typeId: item.typeId,
                    typeName: item.typeName,
                    category: item.category,
                    description: item.description,
                    effects: item.effects as unknown as Prisma.InputJsonValue,
                    hasRecipe: item.hasRecipe,
                    iconUrl: `/uploads/assets-dofus/items/${item.ankamaId}.webp`,
                    dataHash: item.dataHash,
                    isDeprecated: false,
                    realWeight: item.realWeight,
                    priceNpc: item.priceNpc,
                    itemSetId: item.itemSetId,
                    itemSetName: item.itemSetName,
                    superTypeId: item.superTypeId,
                    superTypeName: item.superTypeName,
                    criterions: item.criterions,
                };
                if (item.nativeEffects) createData.nativeEffects = item.nativeEffects as unknown as Prisma.InputJsonValue;
                if (item.recipe) createData.recipe = item.recipe as unknown as Prisma.InputJsonValue;
                await db.gameItem.create({ data: createData });
                created += 1;
                journalEntries.push({
                    entityType: "item",
                    entityId: String(item.ankamaId),
                    entityName: item.name,
                    changeType: "NEW",
                });
                continue;
            }
            existingSeen += 1;
            const fields = itemMismatches(existing, item);
            if (Object.keys(fields).length === 0) continue;
            updatesPlanned += 1;
            if (updatesLogged < 20) {
                log(`  ~ ${item.ankamaId} ${item.name} → ${Object.keys(fields).join(", ")}`);
                updatesLogged += 1;
            }
            if (!apply) continue;
            await db.gameItem.update({ where: { ankamaId: item.ankamaId }, data: buildItemUpdateData(item) });
            updated += 1;
            journalEntries.push({
                entityType: "item",
                entityId: String(item.ankamaId),
                entityName: item.name,
                changeType: "MODIFIED",
                fields,
            });
        }
        chunk = [];
        if (apply && journalEntries.length >= 500) {
            await writeJournal(db, "items", journalEntries, runId);
            journalEntries = [];
        }
    };

    for await (const record of streamNdjsonRecords(itemsFile)) {
        const id = toInt(record.id);
        const recipe = id !== null ? (recipes.get(id) ?? null) : null;
        chunk.push({
            built: buildItemFromSnapshot(record, {
                types,
                setNames,
                effectDefinitions,
                superTypeNames,
                recipe,
            }),
        });
        if (chunk.length >= chunkSize) await flush();
    }
    await flush();
    if (apply && journalEntries.length > 0) {
        await writeJournal(db, "items", journalEntries, runId);
        journalEntries = [];
    }

    const orphans = Math.max(0, databaseTotal - existingSeen);
    log(
        `[D] objets : snapshot ${snapshotCount} · base ${databaseTotal} · à créer ${createsPlanned} · divergents ${updatesPlanned} · orphelins ${orphans} · refusés ${skipped}`,
    );
    if (!apply) {
        log("[D] dry-run — aucune écriture.");
        return { pass: "d", created: createsPlanned, updated: updatesPlanned, skipped, ignoredEffects: 0 };
    }
    log(`[D] appliqué : ${created} objet(s) créé(s), ${updated} mis à jour.`);
    return { pass: "d", created, updated, skipped, ignoredEffects: 0 };
}

function normalizeMonsterNameKey(value: string): string {
    return value
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, " ");
}

async function runPassE(
    db: PrismaClient,
    snapshot: SnapshotRef,
    baseDir: string,
    runId: string,
    apply: boolean,
    log: (line: string) => void,
): Promise<GameDataReconcilePassSummary> {
    log("── Passe E — bestiaire (MonsterStat + Monster/MonsterFamily) ──");
    // Un seul écrivain par famille : si la bêta est basculée en `secours` (DofusDB/Dofensive
    // réactivés), la Passe E ne doit pas écrire par-dessus le bestiaire de secours.
    if (resolveGameDataSourceOwner("monsters") !== "client") {
        log(
            "[E] ignorée — famille monsters en secours (GAME_DATA_SOURCE_MONSTERS=client pour rendre le client propriétaire).",
        );
        return { pass: "e", created: 0, updated: 0, skipped: 0, ignoredEffects: 0 };
    }
    const races = new Map<number, { name: string; superRaceId: number | null }>();
    await readDataset(snapshot, baseDir, "monster_races", (record) => {
        const id = toInt(record.id);
        const name = toText(record.name);
        if (id === null || id <= 0 || !name) return;
        const superRaceId = toInt(record.super_race_id ?? record.superRaceId);
        races.set(id, { name, superRaceId: superRaceId !== null && superRaceId > 0 ? superRaceId : null });
    });
    const superRaceNames = new Map<number, string>();
    await readDataset(snapshot, baseDir, "monster_super_races", (record) => {
        const id = toInt(record.id);
        const name = toText(record.name);
        if (id !== null && id > 0 && name) superRaceNames.set(id, name);
    });
    const subareaNames = new Map<number, string>();
    await readDataset(snapshot, baseDir, "subareas", (record) => {
        const id = toInt(record.id);
        const name = toText(record.name);
        if (id !== null && id > 0 && name) subareaNames.set(id, name);
    });
    const effectDefinitions = new Map<number, { description: string | null; elementId: number | null }>();
    await readDataset(snapshot, baseDir, "effects", (record) => {
        const id = toInt(record.id);
        if (id === null || id <= 0) return;
        effectDefinitions.set(id, {
            description: toText(record.description),
            elementId: toInt(record.element_id ?? record.elementId),
        });
    });
    const spellStateNames = new Map<number, string>();
    await readDataset(snapshot, baseDir, "spell_states", (record) => {
        const id = toInt(record.id);
        const name = toText(record.name);
        if (id !== null && id > 0 && name) spellStateNames.set(id, name);
    });

    const [existingStatsRaw, monsterRows, familyRows] = await Promise.all([
        db.monsterStat.findMany({
            select: { monsterId: true, monsterName: true, versionHash: true, stats: true },
        }),
        db.monster.findMany({ select: { id: true, name: true, familyId: true, level: true, imageUrl: true } }),
        db.monsterFamily.findMany({ select: { id: true, name: true, level: true, imageUrl: true } }),
    ]);
    type ExistingMonsterStat = {
        monsterId: number;
        monsterName: string;
        versionHash: string | null;
        documented: boolean;
    };
    const existingStatById = new Map<number, ExistingMonsterStat>();
    for (const row of existingStatsRaw) {
        const stats = toRecord(row.stats);
        // Une fiche déjà en base reste « documentée » (indexable/sitemap) ; `documented: false`
        // explicite est respecté pour qu'une fiche catalogue ne devienne jamais indexable.
        existingStatById.set(row.monsterId, {
            monsterId: row.monsterId,
            monsterName: row.monsterName,
            versionHash: row.versionHash,
            documented: stats.documented !== false,
        });
    }
    const existingStats = [...existingStatById.values()];

    // 1re lecture des monstres : index léger (noms, races, niveaux) pour enrichir
    // Monster / MonsterFamily et collecter les sorts/niveaux nécessaires à tout le bestiaire.
    const summariesById = new Map<number, ReconcileMonsterSummary>();
    const summaryIdsByName = new Map<string, number[]>();
    const neededSpellIds = new Set<number>();
    const neededLevelIds = new Set<number>();
    let snapshotMonsterCount = 0;
    await readDataset(snapshot, baseDir, "monsters", (record) => {
        snapshotMonsterCount += 1;
        const id = toInt(record.id);
        const name = toText(record.name);
        if (id === null || id <= 0 || !name) return;
        if (summariesById.has(id)) return;
        const raceIdRaw = toInt(record.race);
        const raceId = raceIdRaw !== null && raceIdRaw > 0 ? raceIdRaw : null;
        const race = raceId !== null ? races.get(raceId) : undefined;
        const gradeLevels = Array.isArray(record.grades)
            ? record.grades
                  .map((grade) => toInt(toRecord(grade).level))
                  .filter((level): level is number => level !== null && level > 0)
            : [];
        const level = gradeLevels.length > 0 ? Math.min(...gradeLevels) : null;
        const summary: ReconcileMonsterSummary = {
            id,
            name: name.slice(0, 160),
            raceId,
            raceName: race?.name ?? null,
            superRaceId: race?.superRaceId ?? null,
            superRaceName: race?.superRaceId != null ? (superRaceNames.get(race.superRaceId) ?? null) : null,
            level,
            imageUrl: `/api/assets-dofus/monsters/${id}`,
        };
        summariesById.set(id, summary);
        const key = normalizeMonsterNameKey(name);
        const ids = summaryIdsByName.get(key) ?? [];
        if (!ids.includes(id)) ids.push(id);
        summaryIdsByName.set(key, ids);
        if (Array.isArray(record.spells)) {
            for (const raw of record.spells) {
                const spellId = toInt(raw);
                if (spellId !== null && spellId > 0) neededSpellIds.add(spellId);
            }
        }
        if (Array.isArray(record.grades)) {
            for (const rawGrade of record.grades) {
                const grade = toRecord(rawGrade);
                const starting = toInt(grade.starting_spell_id ?? grade.startingSpellId);
                if (starting !== null && starting > 0) neededLevelIds.add(starting);
            }
        }
    });

    const spells = new Map<number, ReconcileMonsterSpellRef>();
    await readDataset(snapshot, baseDir, "spells", (record) => {
        const id = toInt(record.id);
        if (id === null || id <= 0) return;
        spells.set(id, {
            id,
            name: toText(record.name) ?? `Sort #${id}`,
            description: toText(record.description) ?? "",
            iconId: toInt(record.icon_id ?? record.iconId),
        });
        if (!neededSpellIds.has(id)) return;
        if (Array.isArray(record.spell_levels)) {
            for (const raw of record.spell_levels) {
                const levelId = toInt(raw);
                if (levelId !== null && levelId > 0) neededLevelIds.add(levelId);
            }
        }
    });

    const spellLevels = new Map<number, ReconcileMonsterSpellLevel>();
    await readDataset(snapshot, baseDir, "spell_levels", (record) => {
        const id = toInt(record.id);
        if (id === null || id <= 0 || !neededLevelIds.has(id)) return;
        const spellId = toInt(record.spellId ?? record.spell_id);
        if (spellId === null || spellId <= 0) return;
        const effects = Array.isArray(record.effects) ? record.effects : [];
        const criticalEffect = Array.isArray(record.critical_effect)
            ? record.critical_effect
            : Array.isArray(record.criticalEffect)
              ? record.criticalEffect
              : [];
        spellLevels.set(id, {
            id,
            spellId,
            grade: toInt(record.grade) ?? 1,
            apCost: toInt(record.apCost ?? record.ap_cost) ?? 0,
            minRange: toInt(record.minRange ?? record.min_range) ?? 0,
            range: toInt(record.range) ?? 0,
            criticalHitProbability: toInt(record.criticalHitProbability ?? record.critical_hit_probability) ?? 0,
            maxCastPerTurn: toInt(record.maxCastPerTurn ?? record.max_cast_per_turn) ?? 0,
            maxCastPerTarget: toInt(record.maxCastPerTarget ?? record.max_cast_per_target) ?? 0,
            maxGlobalCastPerTurn: toInt(record.maxGlobalCastPerTurn ?? record.max_global_cast_per_turn) ?? 0,
            maxGlobalCastPerTarget: toInt(record.maxGlobalCastPerTarget ?? record.max_global_cast_per_target) ?? 0,
            minCastInterval: toInt(record.minCastInterval ?? record.min_cast_interval) ?? 0,
            mFlags: toInt(record.m_flags ?? record.mFlags) ?? 0,
            effects,
            criticalEffect,
        });
    });
    const spellLevelsBySpell = new Map<number, ReconcileMonsterSpellLevel[]>();
    for (const level of spellLevels.values()) {
        const list = spellLevelsBySpell.get(level.spellId) ?? [];
        list.push(level);
        spellLevelsBySpell.set(level.spellId, list);
    }
    for (const list of spellLevelsBySpell.values()) {
        list.sort((a, b) => a.grade - b.grade || a.id - b.id);
    }
    const context: ReconcileMonsterBuildContext = {
        races,
        superRaceNames,
        subareaNames,
        effectDefinitions,
        spells,
        spellLevels,
        spellLevelsBySpell,
        spellStateNames,
    };

    // 2e lecture en flux : construit et écrit chaque fiche (tout le bestiaire client, pas
    // seulement les boss/avis) ; le drapeau `documented` des lignes existantes est préservé.
    const statSkipped: { id: number | null; name: string | null; reason: string }[] = [];
    const seenStatIds = new Set<number>();
    const createSamples: { id: number; name: string; grades: number; spells: number }[] = [];
    const updateSamples: { id: number; name: string }[] = [];
    let statCreatesCount = 0;
    let statUpdatesCount = 0;
    let statUnchanged = 0;
    let created = 0;
    let updated = 0;
    let journal: JournalEntry[] = [];
    const pushJournal = (entry: JournalEntry) => {
        journal.push(entry);
        // Le journal est borné par rétention (500 entrées/dataset) : inutile d'insérer des
        // milliers de lignes qui seraient purgées aussitôt. On garde les dernières.
        if (journal.length > GAME_DATA_CHANGELOG_KEEP_PER_DATASET) {
            journal.splice(0, journal.length - GAME_DATA_CHANGELOG_KEEP_PER_DATASET);
        }
    };
    const flushJournal = async () => {
        if (journal.length === 0) return;
        await writeJournal(db, "monsters", journal, runId);
        journal = [];
    };
    // Écritures MonsterStat par paquets bornés (concurrence limitée) : le premier apply
    // synchronise 5 205 fiches sans 5 205 allers-retours séquentiels.
    const STAT_WRITE_BATCH_SIZE = 50;
    const STAT_WRITE_CONCURRENCY = 10;
    const pendingStatWrites: (() => Promise<unknown>)[] = [];
    const flushStatWrites = async () => {
        if (pendingStatWrites.length === 0) return;
        const batch = pendingStatWrites.splice(0, pendingStatWrites.length);
        for (let index = 0; index < batch.length; index += STAT_WRITE_CONCURRENCY) {
            await Promise.all(batch.slice(index, index + STAT_WRITE_CONCURRENCY).map((write) => write()));
        }
    };
    const monstersFile = buildSnapshotDatasetFilePath(
        baseDir,
        snapshot.clientVersion,
        snapshot.snapshotSha256,
        "monsters",
    );
    if (!existsSync(monstersFile)) {
        throw new Error(`Dataset monsters absent du snapshot ${snapshot.clientVersion} : ${monstersFile}`);
    }
    for await (const record of streamNdjsonRecords(monstersFile)) {
        const built = buildMonsterFromSnapshot(record, context);
        if (!built.ok) {
            statSkipped.push({ id: built.id, name: built.name, reason: built.reason });
            continue;
        }
        if (seenStatIds.has(built.stat.id)) {
            statSkipped.push({ id: built.stat.id, name: built.stat.name, reason: "doublon d'id dans le snapshot" });
            continue;
        }
        seenStatIds.add(built.stat.id);
        const before = existingStatById.get(built.stat.id);
        built.stat.documented = before ? before.documented : false;
        const versionHash = hashPayload(built.stat);
        if (before && before.versionHash === versionHash && before.monsterName === built.stat.name) {
            statUnchanged += 1;
            continue;
        }
        if (before) {
            statUpdatesCount += 1;
            if (updateSamples.length < 10) updateSamples.push({ id: built.stat.id, name: built.stat.name });
            if (!apply) continue;
            const stat = built.stat;
            const updateData = {
                monsterName: stat.name,
                stats: stat as unknown as Prisma.InputJsonValue,
                versionHash,
                lastSyncedAt: new Date(),
            };
            pendingStatWrites.push(() => db.monsterStat.update({ where: { monsterId: stat.id }, data: updateData }));
            updated += 1;
            pushJournal({
                entityType: "monster_stat",
                entityId: String(stat.id),
                entityName: stat.name,
                changeType: "MODIFIED",
            });
        } else {
            statCreatesCount += 1;
            if (createSamples.length < 10) {
                createSamples.push({
                    id: built.stat.id,
                    name: built.stat.name,
                    grades: built.stat.grades.length,
                    spells: built.stat.spells.length,
                });
            }
            if (!apply) continue;
            const stat = built.stat;
            const createData = {
                monsterId: stat.id,
                monsterName: stat.name,
                dungeonName: null,
                stats: stat as unknown as Prisma.InputJsonValue,
                versionHash,
                lastSyncedAt: new Date(),
            };
            pendingStatWrites.push(() => db.monsterStat.create({ data: createData }));
            created += 1;
            pushJournal({
                entityType: "monster_stat",
                entityId: String(stat.id),
                entityName: stat.name,
                changeType: "NEW",
            });
        }
        if (pendingStatWrites.length >= STAT_WRITE_BATCH_SIZE) await flushStatWrites();
    }
    await flushStatWrites();

    // Enrichissement des catalogues existants uniquement (jamais de nouvelle fiche Monster :
    // les 3 491 fiches manquantes restent une décision produit/SEO).
    const familyById = new Map(familyRows.map((row) => [row.id, row]));
    const raceMinLevels = new Map<number, number>();
    const raceSampleImage = new Map<number, string>();
    for (const summary of summariesById.values()) {
        if (summary.raceId === null) continue;
        if (summary.level !== null) {
            const current = raceMinLevels.get(summary.raceId);
            if (current === undefined || summary.level < current) raceMinLevels.set(summary.raceId, summary.level);
        }
        if (!raceSampleImage.has(summary.raceId)) raceSampleImage.set(summary.raceId, summary.imageUrl);
    }
    const raceIdByName = new Map<string, number>();
    for (const [raceId, race] of races) raceIdByName.set(normalizeMonsterNameKey(race.name), raceId);

    const familyUpdates: {
        before: (typeof familyRows)[number];
        patch: { level?: number; imageUrl?: string };
    }[] = [];
    for (const family of familyRows) {
        const raceId = raceIdByName.get(normalizeMonsterNameKey(family.name));
        if (raceId === undefined) continue;
        const patch: { level?: number; imageUrl?: string } = {};
        const minLevel = raceMinLevels.get(raceId);
        if (family.level == null && minLevel !== undefined) patch.level = minLevel;
        const sampleImage = raceSampleImage.get(raceId);
        if (!family.imageUrl && sampleImage) patch.imageUrl = sampleImage;
        if (Object.keys(patch).length > 0) familyUpdates.push({ before: family, patch });
    }
    familyUpdates.sort((a, b) => a.before.name.localeCompare(b.before.name, "fr"));

    const monsterUpdates: {
        before: (typeof monsterRows)[number];
        patch: { name?: string; level?: number; imageUrl?: string };
    }[] = [];
    for (const monster of monsterRows) {
        const candidates = summaryIdsByName.get(normalizeMonsterNameKey(monster.name)) ?? [];
        const summaries = candidates
            .map((id) => summariesById.get(id))
            .filter((summary): summary is ReconcileMonsterSummary => summary !== undefined);
        let matched = summaries.length === 1 ? summaries[0] : undefined;
        if (!matched && summaries.length > 1) {
            const familyName = familyById.get(monster.familyId)?.name ?? "";
            const sameFamily = summaries.filter(
                (summary) => normalizeMonsterNameKey(summary.raceName ?? "") === normalizeMonsterNameKey(familyName),
            );
            if (sameFamily.length === 1) matched = sameFamily[0];
        }
        if (!matched) continue;
        const patch: { name?: string; level?: number; imageUrl?: string } = {};
        if (monster.name !== matched.name) patch.name = matched.name;
        // Curation God préservée : on ne complète que les champs absents, jamais un niveau,
        // un visuel ou un rattachement de famille déjà renseigné à la main.
        if (monster.level == null && matched.level !== null) patch.level = matched.level;
        if (!monster.imageUrl && matched.imageUrl) patch.imageUrl = matched.imageUrl;
        if (Object.keys(patch).length > 0) monsterUpdates.push({ before: monster, patch });
    }
    monsterUpdates.sort((a, b) => a.before.name.localeCompare(b.before.name, "fr"));

    log(
        `[E] fiches monstres : snapshot ${snapshotMonsterCount} · MonsterStat base ${existingStats.length}` +
            ` · à créer ${statCreatesCount} · divergentes ${statUpdatesCount} · inchangées ${statUnchanged} · refusées ${statSkipped.length}`,
    );
    for (const plan of createSamples) {
        log(`  + ${plan.id} ${plan.name} (${plan.grades} grade(s), ${plan.spells} sort(s))`);
    }
    for (const plan of updateSamples) {
        log(`  ~ ${plan.id} ${plan.name}`);
    }
    for (const skip of statSkipped.slice(0, 10)) {
        log(`  ! ${skip.id ?? "?"} ${skip.name ?? "(sans nom)"} : ${skip.reason}`);
    }
    log(
        `[E] catalogues : ${monsterUpdates.length} monstre(s) et ${familyUpdates.length} famille(s) existants à enrichir` +
            " (aucune fiche Monster créée)",
    );
    if (!apply) {
        log("[E] dry-run — aucune écriture.");
        return {
            pass: "e",
            created: statCreatesCount,
            updated: statUpdatesCount + monsterUpdates.length + familyUpdates.length,
            skipped: statSkipped.length,
            ignoredEffects: 0,
        };
    }

    for (const plan of familyUpdates) {
        await db.monsterFamily.update({ where: { id: plan.before.id }, data: plan.patch });
        updated += 1;
        const fields: Record<string, { before: unknown; after: unknown }> = {};
        if (plan.patch.level !== undefined) {
            fields.level = { before: plan.before.level, after: plan.patch.level };
        }
        if (plan.patch.imageUrl !== undefined) {
            fields.imageUrl = { before: plan.before.imageUrl, after: plan.patch.imageUrl };
        }
        pushJournal({
            entityType: "monster_family",
            entityId: plan.before.id,
            entityName: plan.before.name,
            changeType: "MODIFIED",
            fields,
        });
    }
    for (const plan of monsterUpdates) {
        await db.monster.update({ where: { id: plan.before.id }, data: plan.patch });
        updated += 1;
        const fields: Record<string, { before: unknown; after: unknown }> = {};
        if (plan.patch.name !== undefined) fields.name = { before: plan.before.name, after: plan.patch.name };
        if (plan.patch.level !== undefined) fields.level = { before: plan.before.level, after: plan.patch.level };
        if (plan.patch.imageUrl !== undefined) {
            fields.imageUrl = { before: plan.before.imageUrl, after: plan.patch.imageUrl };
        }
        pushJournal({
            entityType: "monster",
            entityId: plan.before.id,
            entityName: plan.patch.name ?? plan.before.name,
            changeType: "MODIFIED",
            fields,
        });
    }
    await flushJournal();

    log(
        `[E] appliqué : ${statCreatesCount} fiche(s) créée(s), ${statUpdatesCount} fiche(s) mise(s) à jour, ` +
            `${monsterUpdates.length} monstre(s) et ${familyUpdates.length} famille(s) enrichis.`,
    );
    return { pass: "e", created, updated, skipped: statSkipped.length, ignoredEffects: 0 };
}

/**
 * **Passe F — sorts (catalogue client → `ClassSpellbook` #0 + grimoires 1-20).**
 *
 * · **Communs** : `spell_types` (#21 `Communs` / #463 `Variantes Communs`) + `spells` +
 *   `spell_levels` → ligne réservée `classId = 0`.
 * · **Classes** : si le snapshot porte `spell_variants` (paires base ↔ variante par `breed_id`),
 *   chaque classe jouable (breed → `DOFUS_CLASSES`) reconstruit son grimoire 44 sorts depuis
 *   `spells` + `spell_levels` → `classId` Dofusbook (1-20). Sans le dataset `spell_variants`,
 *   les grimoires de classe restent intacts (compatibilité ascendante des snapshots).
 *
 * Un seul écrivain par famille (`spells`) : la passe est ignorée en `secours`.
 */
async function runPassF(
    db: PrismaClient,
    snapshot: SnapshotRef,
    baseDir: string,
    runId: string,
    apply: boolean,
    log: (line: string) => void,
): Promise<GameDataReconcilePassSummary> {
    log("── Passe F — sorts (communs + grimoires de classe via spell_variants) ──");
    if (resolveGameDataSourceOwner("spells") !== "client") {
        log(
            "[F] ignorée — famille spells en secours (GAME_DATA_SOURCE_SPELLS=client pour rendre le client propriétaire).",
        );
        return { pass: "f", created: 0, updated: 0, skipped: 0, ignoredEffects: 0 };
    }
    const levelIdsOf = (record: Record<string, unknown>): number[] => {
        const raw = record.spell_levels ?? record.spellLevels;
        const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/\s+/) : [];
        return list
            .map((rawId) => toInt(rawId))
            .filter((levelId): levelId is number => levelId !== null && levelId > 0);
    };

    // 1. Types : on ne garde que les lignes « Communs » / « Variantes Communs ».
    const spellTypes: Record<string, unknown>[] = [];
    await readDataset(snapshot, baseDir, "spell_types", (record) => {
        spellTypes.push(record);
    });
    const { baseTypeIds, variantTypeIds } = resolveCommonSpellTypeIds(spellTypes);
    const commonTypeIds = new Set([...baseTypeIds, ...variantTypeIds]);

    // 2. Sorts : communs (type 21/463) + sorts de classe référencés par spell_variants.
    const commonSpellsRaw: Record<string, unknown>[] = [];
    const commonNeededLevelIds = new Set<number>();
    const variantsPath = buildSnapshotDatasetFilePath(
        baseDir,
        snapshot.clientVersion,
        snapshot.snapshotSha256,
        "spell_variants",
    );
    const hasSpellVariants = existsSync(variantsPath);
    const variantsRaw: Record<string, unknown>[] = [];
    if (hasSpellVariants) {
        await readDataset(snapshot, baseDir, "spell_variants", (record) => {
            variantsRaw.push(record);
        });
    }
    const classSpellIds = new Set(hasSpellVariants ? collectClassSpellIdsFromVariants(variantsRaw) : []);
    const classSpellsRaw: Record<string, unknown>[] = [];
    const classNeededLevelIds = new Set<number>();
    await readDataset(snapshot, baseDir, "spells", (record) => {
        const id = toInt(record.id);
        if (id !== null && classSpellIds.has(id)) {
            classSpellsRaw.push(record);
            for (const levelId of levelIdsOf(record)) classNeededLevelIds.add(levelId);
        }
        const typeId = toInt(record.type_id ?? record.typeId);
        if (typeId === null || !commonTypeIds.has(typeId)) return;
        commonSpellsRaw.push(record);
        for (const levelId of levelIdsOf(record)) commonNeededLevelIds.add(levelId);
    });

    // 3. Niveaux utiles uniquement (le snapshot en porte ~35k).
    const commonLevelsRaw: Record<string, unknown>[] = [];
    const classLevelsRaw: Record<string, unknown>[] = [];
    const neededLevelIds = new Set([...commonNeededLevelIds, ...classNeededLevelIds]);
    await readDataset(snapshot, baseDir, "spell_levels", (record) => {
        const levelId = toInt(record.id);
        if (levelId === null || !neededLevelIds.has(levelId)) return;
        if (commonNeededLevelIds.has(levelId)) commonLevelsRaw.push(record);
        if (classNeededLevelIds.has(levelId)) classLevelsRaw.push(record);
    });

    const commonBuilt = buildCommonSpellsFromSnapshot({
        spellTypes,
        spells: commonSpellsRaw,
        spellLevels: commonLevelsRaw,
    });
    const rows: { classId: number; className: string; spells: unknown[] }[] = [
        {
            classId: COMMON_SPELLBOOK_CLASS_ID,
            className: COMMON_SPELLBOOK_CLASS_NAME,
            spells: commonBuilt,
        },
    ];
    let classBookCount = 0;
    if (hasSpellVariants) {
        const classBooks = buildClassSpellbooksFromSnapshot({
            variants: variantsRaw,
            spells: classSpellsRaw,
            spellLevels: classLevelsRaw,
        });
        classBookCount = classBooks.length;
        for (const book of classBooks) {
            rows.push({ classId: book.classId, className: book.className, spells: book.spells });
        }
        log(
            `[F] ${commonBuilt.length} sort(s) commun(s) (${baseTypeIds.length} type(s) base, ${variantTypeIds.length} type(s) variante)` +
                ` + ${classBookCount} grimoire(s) de classe depuis spell_variants`,
        );
    } else {
        log(
            `[F] ${commonBuilt.length} sort(s) commun(s) — dataset spell_variants absent du snapshot : grimoires de classe laissés intacts.`,
        );
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let journalCount = 0;
    for (const row of rows) {
        const existing = await db.classSpellbook.findUnique({ where: { classId: row.classId } });
        const previousSpells = Array.isArray(existing?.spells)
            ? (existing.spells as unknown as Record<string, unknown>[])
            : null;
        const nextSpells = row.spells as unknown as Record<string, unknown>[];
        if (existing && JSON.stringify(previousSpells) === JSON.stringify(nextSpells)) {
            skipped += 1;
            continue;
        }
        const diffEntries = diffCollection(previousSpells, nextSpells, {
            entityType: "spell",
            labelPrefix: row.className,
            keys: SPELL_CHANGE_KEYS,
        });
        const journal: JournalEntry[] = diffEntries.map((entry) => ({
            entityType: entry.entityType,
            entityId: entry.entityId,
            entityName: entry.entityName ?? `${row.className} #${entry.entityId}`,
            changeType: entry.changeType,
            fields: (entry.fields ?? null) as JournalEntry["fields"],
        }));
        if (existing) updated += 1;
        else created += 1;
        journalCount += diffEntries.length;
        if (!apply) {
            log(
                `[F] grimoire #${row.classId} ${row.className} : ${nextSpells.length} sort(s), ${diffEntries.length} entrée(s) de journal (${existing ? "mise à jour" : "création"})`,
            );
            continue;
        }
        const payload = nextSpells as unknown as Prisma.InputJsonValue;
        await db.classSpellbook.upsert({
            where: { classId: row.classId },
            create: {
                classId: row.classId,
                className: row.className,
                spells: payload,
                spellCount: nextSpells.length,
            },
            update: {
                className: row.className,
                spells: payload,
                spellCount: nextSpells.length,
            },
        });
        await writeJournal(db, "CLASS_SPELLS", journal, runId);
        log(
            `[F] grimoire #${row.classId} ${row.className} : ${nextSpells.length} sort(s) écrit(s) (${existing ? "mise à jour" : "création"}).`,
        );
    }
    log(
        `[F] ${rows.length} grimoire(s) examiné(s) · ${created} création(s) · ${updated} mise(s) à jour · ${skipped} inchangé(s) · ${journalCount} entrée(s) de journal` +
            `${apply ? "" : " · dry-run, aucune écriture"}`,
    );
    return { pass: "f", created, updated, skipped, ignoredEffects: 0 };
}

/**
 * Exécute la réconciliation (une passe ou `all`) sur le snapshot stable de référence.
 * Verrou exclusif partagé par volume ; `apply=false` = dry-run strict (aucune écriture DB).
 */
export async function runGameDataReconciliation(
    options: RunGameDataReconcileOptions,
): Promise<GameDataReconcileReport> {
    const log = options.log ?? (() => undefined);
    const release = await acquireReconcileLock(options.baseDir);
    if (!release) throw new GameDataReconcileBusyError("Réconciliation déjà en cours");
    try {
        const snapshot = await selectReferenceSnapshot(options.db);
        const prefix = options.runIdPrefix ?? "game-data-reconcile";
        const runId = `${prefix}:${options.pass}:${new Date().toISOString()}`;
        log(
            `Réconciliation game-data — snapshot ${snapshot.clientVersion} (${snapshot.environment}, ${snapshot.id}, sha ${snapshot.snapshotSha256.slice(0, 12)})`,
        );
        log(
            `Mode : ${options.apply ? "APPLY (écriture)" : "DRY-RUN (aucune écriture)"} · passe(s) : ${options.pass} · runId ${runId}`,
        );
        const passes: GameDataReconcilePassSummary[] = [];
        if (options.pass === "a" || options.pass === "all") {
            passes.push(await runPassA(options.db, snapshot, options.baseDir, runId, options.apply, log));
        }
        if (options.pass === "b" || options.pass === "all") {
            passes.push(await runPassB(options.db, snapshot, options.baseDir, runId, options.apply, log));
        }
        if (options.pass === "c" || options.pass === "all") {
            passes.push(await runPassC(options.db, snapshot, options.baseDir, runId, options.apply, log));
        }
        if (options.pass === "d" || options.pass === "all") {
            passes.push(await runPassD(options.db, snapshot, options.baseDir, runId, options.apply, log));
        }
        if (options.pass === "e" || options.pass === "all") {
            passes.push(await runPassE(options.db, snapshot, options.baseDir, runId, options.apply, log));
        }
        if (options.pass === "f" || options.pass === "all") {
            passes.push(await runPassF(options.db, snapshot, options.baseDir, runId, options.apply, log));
        }
        const totals = passes.reduce(
            (acc, pass) => ({
                created: acc.created + pass.created,
                updated: acc.updated + pass.updated,
                skipped: acc.skipped + pass.skipped,
            }),
            { created: 0, updated: 0, skipped: 0 },
        );
        log("Terminé.");
        return {
            snapshot: {
                id: snapshot.id,
                clientVersion: snapshot.clientVersion,
                environment: snapshot.environment,
                snapshotSha256: snapshot.snapshotSha256,
            },
            runId,
            apply: options.apply,
            passes,
            totals,
        };
    } finally {
        await release();
    }
}

export { reconcileLockPath };
