/**
 * Ingestion des snapshots du client Dofus (Lot 2) — cœur serveur Prisma + disque.
 *
 * Invariants :
 *   · aucune écriture dans les tables de données de jeu (`GameItem`, `GameQuest`…) ;
 *   · manifeste revalidé par Zod à chaque étape (jamais confiance à la base seule) ;
 *   · hash + taille vérifiés AVANT d'écrire le fichier (écriture atomique) ;
 *   · rejeu d'un snapshot complet = no-op ; reprise via `missing[]` (DB + fichiers disque) ;
 *   · rétention bornée (2 versions complètes, brouillons > 7 j supprimés — DB + disque).
 */

import { createHash } from "crypto";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
    GAME_DATA_CLIENT_DATASET_LABEL,
    GAME_DATA_SNAPSHOT_RETENTION_COUNT,
    clientSnapshotTransportManifestSchema,
    isGameDataClientDatasetName,
    selectClientSnapshotsToPrune,
    summarizeClientSnapshotManifest,
    type ClientSnapshotTransportManifest,
    type GameDataClientDatasetName,
    type GameDataClientSnapshotDiffRow,
    type GameDataClientSnapshotView,
} from "@/lib/game-data-client-snapshots";
import {
    clientSnapshotChangesPath,
    clientSnapshotDatasetPath,
    clientSnapshotFileExists,
    clientSnapshotManifestPath,
    removeClientSnapshotDir,
    writeClientSnapshotFileAtomic,
} from "@/server/game-data-snapshot-storage";
import { deleteChangelogEdition, readChangelogEditionSummary } from "@/server/game-data-changelog-store";

export function sha256Hex(data: Buffer): string {
    return createHash("sha256").update(data).digest("hex");
}

function parseStoredManifest(value: unknown): ClientSnapshotTransportManifest {
    const parsed = clientSnapshotTransportManifestSchema.safeParse(value);
    if (!parsed.success) {
        throw new Error("Manifeste de snapshot invalide en base");
    }
    return parsed.data;
}

export type InitClientSnapshotResult = {
    snapshotId: string;
    status: "receiving" | "complete";
    missing: string[];
    changesMissing: boolean;
};

type SnapshotErrorResult = {
    ok: false;
    status: 400 | 404 | 409;
    error: string;
    missing?: string[];
    changesMissing?: boolean;
};

export type CompleteClientSnapshotResult =
    | {
          ok: true;
          status: "complete";
          snapshotId: string;
          alreadyComplete: boolean;
          needsProcessing: boolean;
          clientVersion: string;
          hasChanges: boolean;
          anomaly: boolean;
      }
    | SnapshotErrorResult;

export type IngestWriteResult = { ok: true } | SnapshotErrorResult;

/**
 * Vérifie que les fichiers des datasets déjà enregistrés existent encore ; sinon retire la
 * ligne (le prochain `init` / `complete` redemandera le dataset).
 */
async function filterReceivedDatasets(snapshot: {
    id: string;
    clientVersion: string;
    snapshotSha256: string;
    datasets: { name: string }[];
}): Promise<Set<string>> {
    const valid = new Set<string>();
    for (const dataset of snapshot.datasets) {
        if (!isGameDataClientDatasetName(dataset.name)) continue;
        const expected = clientSnapshotDatasetPath(snapshot.clientVersion, snapshot.snapshotSha256, dataset.name);
        if (await clientSnapshotFileExists(expected)) {
            valid.add(dataset.name);
        } else {
            await db.gameDataSnapshotDataset
                .deleteMany({ where: { snapshotId: snapshot.id, name: dataset.name } })
                .catch(() => undefined);
        }
    }
    return valid;
}

/**
 * État d'avancement d'un brouillon RECEIVING : datasets manquants (ligne DB **et** fichier
 * disque) + journal de changements manquant (fichier **et** `changesReceivedAt`). Source
 * unique pour `init` (reprise) et `complete` — la même règle aux deux étages.
 */
async function describeReceivingState(
    snapshot: {
        id: string;
        clientVersion: string;
        snapshotSha256: string;
        changesReceivedAt: Date | null;
        datasets: { name: string }[];
    },
    manifest: ClientSnapshotTransportManifest,
): Promise<{ missing: string[]; changesMissing: boolean }> {
    const received = await filterReceivedDatasets(snapshot);
    const missing = manifest.datasets.map((dataset) => dataset.name).filter((name) => !received.has(name));
    const changesMissing =
        Boolean(manifest.changes) &&
        (!snapshot.changesReceivedAt ||
            !(await clientSnapshotFileExists(clientSnapshotChangesPath(snapshot.clientVersion, snapshot.snapshotSha256))));
    return { missing, changesMissing };
}

/** Rétention : dernières versions COMPLETE + brouillons expirés (DB puis disque). */
export async function pruneClientSnapshots(now: Date = new Date()): Promise<number> {
    try {
        const rows = await db.gameDataSnapshot.findMany({
            select: {
                id: true,
                status: true,
                snapshotSha256: true,
                clientVersion: true,
                completedAt: true,
                receivedAt: true,
                createdAt: true,
            },
        });
        const toPrune = selectClientSnapshotsToPrune(rows, { now, keep: GAME_DATA_SNAPSHOT_RETENTION_COUNT });
        if (toPrune.length === 0) return 0;
        await db.gameDataSnapshot.deleteMany({ where: { id: { in: toPrune.map((row) => row.id) } } });
        for (const row of toPrune) {
            await removeClientSnapshotDir(row.clientVersion, row.snapshotSha256);
            await deleteChangelogEdition(row.id);
        }
        return toPrune.length;
    } catch (error) {
        logger.warn("[GameDataSnapshot] purge impossible (non bloquant)", {
            error: error instanceof Error ? error.message : String(error),
        });
        return 0;
    }
}

/** Initialise (ou reprend) l'upload d'un snapshot : idempotent par `snapshotSha256`. */
export async function initClientSnapshot(manifest: ClientSnapshotTransportManifest): Promise<InitClientSnapshotResult> {
    await pruneClientSnapshots();
    const summary = summarizeClientSnapshotManifest(manifest);

    const existing = await db.gameDataSnapshot.findUnique({
        where: { snapshotSha256: manifest.snapshot_sha256 },
        include: { datasets: { select: { name: true } } },
    });
    if (existing) {
        if (existing.status === "COMPLETE") {
            return { snapshotId: existing.id, status: "complete", missing: [], changesMissing: false };
        }
        // On calcule la reprise sur le manifeste STOCKÉ (celui contre lequel les PUT sont
        // validés), pas sur le manifeste entrant d'un éventuel rejeu.
        const stored = parseStoredManifest(existing.manifest);
        const { missing, changesMissing } = await describeReceivingState(existing, stored);
        return { snapshotId: existing.id, status: "receiving", missing, changesMissing };
    }

    const buildDateRaw = manifest.client.build_date ? new Date(manifest.client.build_date) : null;
    const buildDate = buildDateRaw && !Number.isNaN(buildDateRaw.getTime()) ? buildDateRaw : null;

    try {
        const created = await db.gameDataSnapshot.create({
            data: {
                clientVersion: manifest.client.version,
                environment: manifest.client.environment ?? "beta",
                unityVersion: manifest.client.unity_version ?? null,
                buildDate,
                snapshotSchema: manifest.snapshot_schema,
                transportSchema: manifest.transport_schema,
                snapshotSha256: manifest.snapshot_sha256,
                status: "RECEIVING",
                toolName: manifest.tool.name,
                toolVersion: manifest.tool.version,
                datasetCount: summary.datasetCount,
                totalRecords: summary.totalRecords,
                totalGzipBytes: summary.totalGzipBytes,
                diffFromVersion: summary.diffFromVersion,
                ...(manifest.diff ? { diffSummary: manifest.diff as never } : {}),
                hasChanges: summary.hasChanges,
                anomaly: summary.anomaly,
                ...(manifest.diff ? { anomalies: manifest.diff.anomalies as never } : {}),
                manifest: manifest as never,
                ...(manifest.changes
                    ? {
                          changesContentSha256: null,
                          changesGzipSha256: null,
                          changesGzipBytes: null,
                          changesCount: manifest.changes.count,
                      }
                    : {}),
            },
            include: { datasets: { select: { name: true } } },
        });
        // Le manifeste validé est aussi posé sur disque (débogage / audit 2 bis). Une
        // écriture disque ratée ne casse pas l'ingestion (les données utiles sont en base).
        await writeClientSnapshotFileAtomic(
            clientSnapshotManifestPath(created.clientVersion, created.snapshotSha256),
            Buffer.from(JSON.stringify(manifest) + "\n", "utf8"),
        ).catch((error) => {
            logger.warn("[GameDataSnapshot] manifeste disque non écrit (non bloquant)", {
                error: error instanceof Error ? error.message : String(error),
            });
        });
        return {
            snapshotId: created.id,
            status: "receiving",
            missing: manifest.datasets.map((dataset) => dataset.name),
            changesMissing: Boolean(manifest.changes),
        };
    } catch (error) {
        // Course sur l'unicité (deux init simultanés) : on relit la ligne gagnante.
        const raced = await db.gameDataSnapshot.findUnique({
            where: { snapshotSha256: manifest.snapshot_sha256 },
            include: { datasets: { select: { name: true } } },
        });
        if (raced) {
            if (raced.status === "COMPLETE") {
                return { snapshotId: raced.id, status: "complete", missing: [], changesMissing: false };
            }
            const stored = parseStoredManifest(raced.manifest);
            const { missing, changesMissing } = await describeReceivingState(raced, stored);
            return { snapshotId: raced.id, status: "receiving", missing, changesMissing };
        }
        throw error;
    }
}

/** Reçoit un dataset gzippé : borné, hash vérifié contre le manifeste, écriture atomique. */
export async function recordClientSnapshotDataset(
    snapshotId: string,
    datasetName: string,
    gzBuffer: Buffer,
): Promise<IngestWriteResult> {
    if (!isGameDataClientDatasetName(datasetName)) {
        return { ok: false, status: 400, error: "Dataset inconnu" };
    }
    const snapshot = await db.gameDataSnapshot.findUnique({ where: { id: snapshotId } });
    if (!snapshot) return { ok: false, status: 404, error: "Snapshot inconnu" };
    const manifest = parseStoredManifest(snapshot.manifest);
    const meta = manifest.datasets.find((dataset) => dataset.name === datasetName);
    if (!meta) return { ok: false, status: 400, error: "Dataset absent du manifeste" };

    const digest = sha256Hex(gzBuffer);
    if (gzBuffer.length !== meta.gzip_bytes || digest !== meta.gzip_sha256) {
        return { ok: false, status: 400, error: "Hash ou taille du dataset invalide" };
    }
    if (snapshot.status !== "RECEIVING") {
        const existing = await db.gameDataSnapshotDataset.findUnique({
            where: { snapshotId_name: { snapshotId, name: datasetName } },
            select: { gzipSha256: true },
        });
        if (existing?.gzipSha256 === meta.gzip_sha256) return { ok: true };
        return { ok: false, status: 409, error: "Snapshot déjà complet" };
    }

    await writeClientSnapshotFileAtomic(
        clientSnapshotDatasetPath(snapshot.clientVersion, snapshot.snapshotSha256, datasetName),
        gzBuffer,
    );
    // Garde d'état dans le WHERE (`status = RECEIVING`) sous transaction : la clôture
    // concurrente (updateMany vers COMPLETE) sérialise avec ce verrou, pas de ligne
    // dataset écrite après coup sur un snapshot déjà clos.
    return db.$transaction(async (tx) => {
        const lock = await tx.gameDataSnapshot.updateMany({
            where: { id: snapshotId, status: "RECEIVING" },
            data: { updatedAt: new Date() },
        });
        if (lock.count === 0) {
            const current = await tx.gameDataSnapshot.findUnique({
                where: { id: snapshotId },
                select: { status: true },
            });
            if (current?.status === "COMPLETE") {
                const existingRow = await tx.gameDataSnapshotDataset.findUnique({
                    where: { snapshotId_name: { snapshotId, name: datasetName } },
                    select: { gzipSha256: true },
                });
                if (existingRow?.gzipSha256 === meta.gzip_sha256) return { ok: true as const };
                return { ok: false as const, status: 409 as const, error: "Snapshot déjà complet" };
            }
            return { ok: false as const, status: 409 as const, error: "Snapshot modifié pendant l'envoi" };
        }
        await tx.gameDataSnapshotDataset.upsert({
            where: { snapshotId_name: { snapshotId, name: datasetName } },
            create: {
                snapshotId,
                name: datasetName,
                recordKey: meta.key,
                schemaVersion: meta.schema_version,
                count: meta.count,
                sha256: meta.sha256,
                sourceRoot: meta.source_root ?? null,
                sourceSha256: meta.source_sha256 ?? null,
                contentSha256: meta.content_sha256,
                gzipSha256: meta.gzip_sha256,
                gzipBytes: meta.gzip_bytes,
                ndjsonBytes: meta.ndjson_bytes,
            },
            update: {
                recordKey: meta.key,
                schemaVersion: meta.schema_version,
                count: meta.count,
                sha256: meta.sha256,
                sourceRoot: meta.source_root ?? null,
                sourceSha256: meta.source_sha256 ?? null,
                contentSha256: meta.content_sha256,
                gzipSha256: meta.gzip_sha256,
                gzipBytes: meta.gzip_bytes,
                ndjsonBytes: meta.ndjson_bytes,
                receivedAt: new Date(),
            },
        });
        return { ok: true as const };
    });
}

/** Reçoit `changes.ndjson.gz` : hash/taille vérifiés, écriture atomique. */
export async function recordClientSnapshotChanges(snapshotId: string, gzBuffer: Buffer): Promise<IngestWriteResult> {
    const snapshot = await db.gameDataSnapshot.findUnique({ where: { id: snapshotId } });
    if (!snapshot) return { ok: false, status: 404, error: "Snapshot inconnu" };
    const manifest = parseStoredManifest(snapshot.manifest);
    const meta = manifest.changes;
    if (!meta) return { ok: false, status: 400, error: "Aucun journal de changements dans le manifeste" };

    const digest = sha256Hex(gzBuffer);
    if (gzBuffer.length !== meta.gzip_bytes || digest !== meta.gzip_sha256) {
        return { ok: false, status: 400, error: "Hash ou taille du journal invalide" };
    }
    if (snapshot.status !== "RECEIVING") {
        if (snapshot.changesGzipSha256 === meta.gzip_sha256) return { ok: true };
        return { ok: false, status: 409, error: "Snapshot déjà complet" };
    }

    await writeClientSnapshotFileAtomic(
        clientSnapshotChangesPath(snapshot.clientVersion, snapshot.snapshotSha256),
        gzBuffer,
    );
    const data = {
        changesContentSha256: meta.content_sha256,
        changesGzipSha256: meta.gzip_sha256,
        changesGzipBytes: meta.gzip_bytes,
        changesCount: meta.count,
        changesReceivedAt: new Date(),
    };
    return db.$transaction(async (tx) => {
        const lock = await tx.gameDataSnapshot.updateMany({
            where: { id: snapshotId, status: "RECEIVING" },
            data,
        });
        if (lock.count > 0) return { ok: true as const };
        const current = await tx.gameDataSnapshot.findUnique({
            where: { id: snapshotId },
            select: { status: true, changesGzipSha256: true },
        });
        if (current?.status === "COMPLETE" && current.changesGzipSha256 === meta.gzip_sha256) {
            return { ok: true as const };
        }
        return { ok: false as const, status: 409 as const, error: "Snapshot déjà complet" };
    });
}

/** Clôture un snapshot : vérifie que tous les fichiers sont présents, passe en COMPLETE. */
export async function completeClientSnapshot(snapshotId: string): Promise<CompleteClientSnapshotResult> {
    const snapshot = await db.gameDataSnapshot.findUnique({
        where: { id: snapshotId },
        include: { datasets: { select: { name: true } } },
    });
    if (!snapshot) return { ok: false, status: 404, error: "Snapshot inconnu" };
    const manifest = parseStoredManifest(snapshot.manifest);

    if (snapshot.status === "COMPLETE") {
        return {
            ok: true,
            status: "complete",
            snapshotId: snapshot.id,
            alreadyComplete: true,
            needsProcessing: snapshot.journaledAt === null,
            clientVersion: snapshot.clientVersion,
            hasChanges: snapshot.hasChanges,
            anomaly: snapshot.anomaly,
        };
    }

    const { missing, changesMissing } = await describeReceivingState(snapshot, manifest);
    if (missing.length > 0 || changesMissing) {
        return {
            ok: false,
            status: 409,
            error: "Snapshot incomplet",
            missing,
            changesMissing,
        };
    }

    const updated = await db.gameDataSnapshot.updateMany({
        where: { id: snapshotId, status: "RECEIVING" },
        data: { status: "COMPLETE", completedAt: new Date() },
    });
    if (updated.count === 0) {
        const reRead = await db.gameDataSnapshot.findUnique({
            where: { id: snapshotId },
            select: { status: true, journaledAt: true },
        });
        if (reRead?.status === "COMPLETE") {
            return {
                ok: true,
                status: "complete",
                snapshotId,
                alreadyComplete: true,
                needsProcessing: reRead.journaledAt === null,
                clientVersion: snapshot.clientVersion,
                hasChanges: snapshot.hasChanges,
                anomaly: snapshot.anomaly,
            };
        }
        return { ok: false, status: 409, error: "Clôture concurrente impossible" };
    }
    await pruneClientSnapshots();
    return {
        ok: true,
        status: "complete",
        snapshotId,
        alreadyComplete: false,
        needsProcessing: true,
        clientVersion: snapshot.clientVersion,
        hasChanges: snapshot.hasChanges,
        anomaly: snapshot.anomaly,
    };
}

// ---------------------------------------------------------------------------
// Vue God (lecture seule, sérialisable — types dans la lib pure)
// ---------------------------------------------------------------------------

function readAnomalies(value: unknown): { dataset: string; reason: string }[] {
    if (!Array.isArray(value)) return [];
    return value
        .filter((item): item is { dataset: unknown; reason: unknown } => !!item && typeof item === "object")
        .filter((item) => typeof item.dataset === "string" && typeof item.reason === "string")
        .slice(0, 40)
        .map((item) => ({ dataset: String(item.dataset), reason: String(item.reason) }));
}

function readDiffRows(value: unknown): GameDataClientSnapshotDiffRow[] {
    if (!value || typeof value !== "object") return [];
    const datasets = (value as { datasets?: unknown }).datasets;
    if (!datasets || typeof datasets !== "object") return [];
    const rows: GameDataClientSnapshotDiffRow[] = [];
    for (const [name, raw] of Object.entries(datasets as Record<string, unknown>)) {
        if (!isGameDataClientDatasetName(name) || !raw || typeof raw !== "object") continue;
        const item = raw as Record<string, unknown>;
        rows.push({
            name,
            label: GAME_DATA_CLIENT_DATASET_LABEL[name],
            oldCount: Number(item.old_count) || 0,
            newCount: Number(item.new_count) || 0,
            added: Number(item.added) || 0,
            removed: Number(item.removed) || 0,
            modified: Number(item.modified) || 0,
        });
    }
    return rows.sort((a, b) => b.added + b.removed + b.modified - (a.added + a.removed + a.modified));
}

export async function listClientSnapshotsForGod(limit = 10): Promise<GameDataClientSnapshotView[]> {
    const bounded = Math.min(Math.max(Math.trunc(limit) || 10, 1), 20);
    const rows = await db.gameDataSnapshot.findMany({
        // Les snapshots COMPLETE d'abord (completedAt non nul), brouillons ensuite.
        orderBy: [{ completedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        take: bounded,
        include: { datasets: { orderBy: { name: "asc" } } },
    });
    return Promise.all(
        rows.map(async (row) => ({
            id: row.id,
            clientVersion: row.clientVersion,
            environment: row.environment,
            unityVersion: row.unityVersion,
            buildDate: row.buildDate ? row.buildDate.toISOString() : null,
            status: row.status,
            snapshotSha256: row.snapshotSha256,
            toolVersion: row.toolVersion,
            datasetCount: row.datasetCount,
            totalRecords: row.totalRecords,
            totalGzipBytes: row.totalGzipBytes,
            diffFromVersion: row.diffFromVersion,
            hasChanges: row.hasChanges,
            anomaly: row.anomaly,
            anomalies: readAnomalies(row.anomalies),
            diffDatasets: readDiffRows(row.diffSummary),
            changesCount: row.changesCount,
            journaledAt: row.journaledAt ? row.journaledAt.toISOString() : null,
            journaledCount: row.journaledCount,
            receivedAt: row.receivedAt.toISOString(),
            completedAt: row.completedAt ? row.completedAt.toISOString() : null,
            changelog: await readChangelogEditionSummary(row.id),
            datasets: row.datasets
                .filter((dataset): dataset is typeof dataset & { name: GameDataClientDatasetName } =>
                    isGameDataClientDatasetName(dataset.name),
                )
                .map((dataset) => ({
                    name: dataset.name,
                    label: GAME_DATA_CLIENT_DATASET_LABEL[dataset.name],
                    count: dataset.count,
                    schemaVersion: dataset.schemaVersion,
                    recordKey: dataset.recordKey,
                    gzipBytes: dataset.gzipBytes,
                    ndjsonBytes: dataset.ndjsonBytes,
                    receivedAt: dataset.receivedAt.toISOString(),
                })),
        })),
    );
}
