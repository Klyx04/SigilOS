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
import type { Prisma, PrismaClient } from "@prisma/client";
import { streamNdjsonRecords } from "./game-data-ndjson";
import {
    buildCharacteristicFromSnapshot,
    buildEffectFromSnapshot,
    buildItemSetFromSnapshot,
    buildQuestFromSnapshot,
    buildSnapshotDatasetFilePath,
    itemSetTiersEqual,
    type ReconcileCharacteristic,
    type ReconcileEffect,
    type ReconcileItemSet,
    type ReconcileQuest,
    type ReconcileUnmappedEffect,
} from "../lib/game-data-reconcile";

export type GameDataReconcilePass = "a" | "b" | "c" | "all";

export interface GameDataReconcilePassSummary {
    pass: "a" | "b" | "c";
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
    changeType: "NEW" | "MODIFIED";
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
