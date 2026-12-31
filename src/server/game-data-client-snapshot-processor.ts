/**
 * Traitement d'un snapshot client Dofus clôturé (Lot 2, worker BullMQ).
 *
 *   · lit `changes.ndjson.gz` **en flux borné** (plafond d'octets décompressés, lignes
 *     plafonnées, hash + taille comparés au manifeste) — jamais tout en mémoire ;
 *   · écrit le journal `GameDataChangeLog` en mode **strict** (une erreur DB fait échouer
 *     le job pour retry, jamais de snapshot marqué « journalisé » à tort) ;
 *   · alerte God **uniquement** s'il y a de vrais changements ou une anomalie — aucun bruit
 *     sur un snapshot sans changement ; anomalie ⇒ alerte God dédiée (pas de publication auto) ;
 *   · marque `journaledAt` / `journaledCount` seulement après succès complet.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { compose } from "node:stream";
import { finished } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
    GAME_DATA_CLIENT_DATASET_LABEL,
    GAME_DATA_SNAPSHOT_MAX_CHANGES_NDJSON_BYTES,
    GAME_DATA_SNAPSHOT_MAX_LINE_BYTES,
    clientSnapshotChangeEntrySchema,
    clientSnapshotTransportManifestSchema,
    summarizeClientSnapshotManifest,
    type ClientSnapshotChangesMeta,
    type ClientSnapshotTransportManifest,
    type GameDataClientDatasetName,
} from "@/lib/game-data-client-snapshots";
import {
    GAME_DATA_CHANGELOG_KEEP_PER_DATASET,
    recordGameDataChanges,
    type GameDataChangeEntry,
} from "@/lib/game-data-changelog";
import { clientSnapshotChangesPath } from "@/server/game-data-snapshot-storage";
import { notifyGod } from "@/server/god-notifications";

export interface ClientSnapshotProcessingResult {
    snapshotId: string;
    skipped: boolean;
    journaled: number;
    invalidLines: number;
    alerted: boolean;
}

function parseManifest(value: unknown): ClientSnapshotTransportManifest {
    const parsed = clientSnapshotTransportManifestSchema.safeParse(value);
    if (!parsed.success) throw new Error("Manifeste de snapshot invalide en base");
    return parsed.data;
}

/**
 * Lit `changes.ndjson.gz` en flux borné et vérifie l'intégrité (octets + sha256) contre le
 * manifeste. Toute ligne invalide ou tout écart d'empreinte lève une erreur (fail-closed :
 * le job BullMQ réessaie, le snapshot reste « journal en attente » visible dans God).
 */
async function readChangeEntries(
    filePath: string,
    meta: ClientSnapshotChangesMeta,
): Promise<{ byDataset: Map<GameDataClientDatasetName, GameDataChangeEntry[]>; invalidLines: number }> {
    const byDataset = new Map<GameDataClientDatasetName, GameDataChangeEntry[]>();
    let invalidLines = 0;
    let seen = 0;
    let totalBytes = 0;
    let oversized = false;
    let buffer: Buffer = Buffer.alloc(0);
    const hash = createHash("sha256");

    const handleLine = (lineBuffer: Buffer): void => {
        let line = lineBuffer;
        if (line.length > 0 && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1);
        if (oversized) {
            oversized = false;
            invalidLines += 1;
            return;
        }
        if (line.length === 0) return;
        seen += 1;
        if (seen > meta.count || line.length > GAME_DATA_SNAPSHOT_MAX_LINE_BYTES) {
            invalidLines += 1;
            return;
        }
        let json: unknown;
        try {
            json = JSON.parse(line.toString("utf8"));
        } catch {
            invalidLines += 1;
            return;
        }
        const parsed = clientSnapshotChangeEntrySchema.safeParse(json);
        if (!parsed.success) {
            invalidLines += 1;
            return;
        }
        const entry = parsed.data;
        const list = byDataset.get(entry.dataset) ?? [];
        if (list.length < GAME_DATA_CHANGELOG_KEEP_PER_DATASET) {
            list.push({
                entityType: entry.entityType,
                entityId: entry.entityId,
                entityName: entry.entityName ?? null,
                changeType: entry.changeType,
                fields: entry.fields ?? null,
            });
            byDataset.set(entry.dataset, list);
        }
    };

    const stream = compose(createReadStream(filePath), createGunzip());
    // Attaché avant l'itération : absorbe l'AbortError éventuel émis quand on
    // interrompt le flux (ligne invalide, taille dépassée) sans jamais masquer
    // l'erreur métier levée par la boucle. `finished` garantit aussi la
    // fermeture du descripteur avant le nettoyage (tests Windows).
    const closed = finished(stream).catch(() => undefined);
    try {
        for await (const chunk of stream) {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
            totalBytes += buf.length;
            if (
                totalBytes > GAME_DATA_SNAPSHOT_MAX_CHANGES_NDJSON_BYTES ||
                totalBytes > meta.ndjson_bytes
            ) {
                throw new Error("Journal de changements trop volumineux (décompressé)");
            }
            hash.update(buf);
            buffer = buffer.length > 0 ? Buffer.concat([buffer, buf]) : buf;
            let newline = buffer.indexOf(0x0a);
            while (newline !== -1) {
                handleLine(buffer.subarray(0, newline));
                buffer = buffer.subarray(newline + 1);
                newline = buffer.indexOf(0x0a);
            }
            if (buffer.length > GAME_DATA_SNAPSHOT_MAX_LINE_BYTES) {
                // Ligne géante sans fin : on jette le tampon (mémoire bornée) et on compte une
                // ligne invalide à son `\n` (ou en fin de flux).
                oversized = true;
                buffer = Buffer.alloc(0);
            }
        }
    } finally {
        if (!stream.destroyed && !stream.readableEnded) stream.destroy();
        await closed;
    }
    if (oversized || buffer.length > 0) handleLine(buffer);

    if (totalBytes !== meta.ndjson_bytes) {
        throw new Error("Taille décompressée du journal différente du manifeste");
    }
    if (hash.digest("hex") !== meta.content_sha256) {
        throw new Error("Empreinte du journal différente du manifeste");
    }
    if (invalidLines > 0) {
        throw new Error(`Journal de changements invalide (${invalidLines} ligne(s))`);
    }
    return { byDataset, invalidLines };
}

function buildDiffFields(manifest: ClientSnapshotTransportManifest): { name: string; value: string; inline?: boolean }[] {
    const diff = manifest.diff;
    if (!diff) return [];
    const rows = Object.entries(diff.datasets)
        .map(([name, summary]) => ({ name, ...summary }))
        .filter((row) => row.added + row.removed + row.modified > 0)
        .sort((a, b) => b.added + b.removed + b.modified - (a.added + a.removed + a.modified))
        .slice(0, 4);
    return rows.map((row) => ({
        name: GAME_DATA_CLIENT_DATASET_LABEL[row.name as GameDataClientDatasetName] ?? row.name,
        value: `+${row.added} ~${row.modified} −${row.removed}`,
        inline: true,
    }));
}

async function triggerAutoReconcile(snapshot: {
    id: string;
    clientVersion: string;
    environment: string;
    anomaly: boolean;
    hasChanges: boolean;
}): Promise<void> {
    try {
        const { maybeAutoReconcileClientSnapshot } = await import("@/server/game-data-auto-reconcile");
        await maybeAutoReconcileClientSnapshot(snapshot);
    } catch (error) {
        // La réconciliation auto ne doit jamais faire échouer le traitement du snapshot
        // (journal + changelog déjà faits) ; l'erreur est journalisée, l'alerte God est
        // gérée par le module lui-même.
        logger.warn("[GameDataSnapshot] réconciliation automatique bêta impossible", {
            snapshotId: snapshot.id,
            error: error instanceof Error ? error.message : String(error),
        });
    }
}

/**
 * Traite un snapshot COMPLETE : journal + alerte. Idempotent (un snapshot déjà journalisé
 * ne refait rien ; un retry après échec supprime les entrées du même `runId` avant réécriture).
 *
 * ⚠️ Pas de `dedupeKey` sur `notifyGod` ici : la déduplication de `notifyGod` consomme sa clé
 * AVANT l'écriture DB ; un retry BullMQ après échec serait alors dédupliqué à tort et le
 * snapshot marqué traité sans qu'aucune alerte ne soit jamais partie. L'idempotence est
 * portée par `journaledAt` (garde `updateMany where journaledAt: null`) + le `runId`.
 */
export async function processClientSnapshotCompletion(snapshotId: string): Promise<ClientSnapshotProcessingResult> {
    const snapshot = await db.gameDataSnapshot.findUnique({ where: { id: snapshotId } });
    if (!snapshot) throw new Error("Snapshot introuvable");
    if (snapshot.status !== "COMPLETE") throw new Error("Snapshot non clôturé");
    if (snapshot.journaledAt) {
        // Retry BullMQ après un échec de publication Discord : le journal et l'alerte sont
        // déjà faits (aucun doublon), on retente uniquement le changelog auto.
        try {
            const { ensurePublishedClientChangelog } = await import("@/server/game-data-changelog");
            await ensurePublishedClientChangelog(snapshotId, { auto: true });
        } catch (error) {
            logger.warn("[GameDataSnapshot] retry changelog Discord échoué", {
                snapshotId,
                error: error instanceof Error ? error.message : String(error),
            });
            throw error;
        }
        await triggerAutoReconcile({
            id: snapshot.id,
            clientVersion: snapshot.clientVersion,
            environment: snapshot.environment,
            anomaly: snapshot.anomaly,
            hasChanges: snapshot.hasChanges,
        });
        return { snapshotId, skipped: true, journaled: 0, invalidLines: 0, alerted: false };
    }

    const manifest = parseManifest(snapshot.manifest);
    const summary = summarizeClientSnapshotManifest(manifest);
    let byDataset = new Map<GameDataClientDatasetName, GameDataChangeEntry[]>();
    let invalidLines = 0;

    if (manifest.changes && manifest.changes.count > 0) {
        if (!snapshot.changesReceivedAt) {
            throw new Error("Journal de changements non reçu (changesReceivedAt absent)");
        }
        const filePath = clientSnapshotChangesPath(snapshot.clientVersion, snapshot.snapshotSha256);
        ({ byDataset, invalidLines } = await readChangeEntries(filePath, manifest.changes));
    }

    const runId = `client-snapshot:${snapshot.id}`;
    await db.gameDataChangeLog.deleteMany({ where: { runId } });
    let journaled = 0;
    for (const [dataset, entries] of byDataset) {
        if (entries.length === 0) continue;
        // `strict: true` : si l'écriture échoue, on lève et BullMQ réessaie (jamais de
        // `journaledAt` posé sur un journal silencieusement perdu).
        journaled += await recordGameDataChanges(dataset, entries, { runId, strict: true });
    }

    let alerted = false;
    if (snapshot.anomaly) {
        const anomalies = summary.anomalies
            .slice(0, 4)
            .map((anomaly) => `${anomaly.dataset} : ${anomaly.reason}`)
            .join(" ; ");
        const notified = await notifyGod({
            title: `⚠️ Snapshot client Dofus ${snapshot.clientVersion} en anomalie`,
            message:
                `Le snapshot ${snapshot.clientVersion} (${snapshot.snapshotSha256.slice(0, 12)}) présente ` +
                `${summary.anomalies.length} anomalie(s) de diff : ${anomalies || "détail dans God"}. ` +
                "Aucune réconciliation n'est lancée ; vérifier dans God (Données de jeu → Outil client).",
            type: "SYSTEM",
            success: false,
            fields: [
                { name: "Version client", value: snapshot.clientVersion, inline: true },
                {
                    name: "Depuis",
                    value: manifest.diff?.from?.version ?? "première version",
                    inline: true,
                },
                { name: "Datasets", value: String(summary.datasetCount), inline: true },
                { name: "Anomalies", value: String(summary.anomalies.length), inline: true },
            ],
        });
        if (!notified.success) throw new Error("Alerte God en échec");
        alerted = true;
    } else if (snapshot.hasChanges) {
        const notified = await notifyGod({
            title: `📦 Nouveau snapshot client Dofus ${snapshot.clientVersion}`,
            message:
                `Le client Dofus ${snapshot.clientVersion} a été reçu (${summary.datasetCount} datasets, ` +
                `${summary.totalRecords} enregistrements). ` +
                `${manifest.diff?.from ? `Diff depuis ${manifest.diff.from.version} : ` : ""}` +
                `${journaled} changement(s) journalisé(s). Réconciliation automatique bêta déclenchée si version stable sans anomalie.`,
            type: "SYSTEM",
            success: true,
            fields: [
                { name: "Version client", value: snapshot.clientVersion, inline: true },
                {
                    name: "Depuis",
                    value: manifest.diff?.from?.version ?? "première version",
                    inline: true,
                },
                { name: "Changements", value: String(journaled), inline: true },
                ...buildDiffFields(manifest),
            ],
        });
        if (!notified.success) throw new Error("Alerte God en échec");
        alerted = true;
    }

    await db.gameDataSnapshot.updateMany({
        where: { id: snapshot.id, journaledAt: null },
        data: { journaledAt: new Date(), journaledCount: journaled },
    });
    // Lot 2 ter — édition changelog Discord pré-rendue (brouillon si anomalie/sans salon,
    // publication auto seulement si vrais changements + zéro anomalie + salon configuré).
    // Un échec de publication laisse le snapshot journalisé (`journaledAt` déjà posé) et
    // remonte pour que BullMQ réessaie : le retry ne refait QUE le changelog (branche
    // `journaledAt` ci-dessus), jamais le journal ni l'alerte.
    const { ensurePublishedClientChangelog } = await import("@/server/game-data-changelog");
    const changelog = await ensurePublishedClientChangelog(snapshot.id, { auto: true });
    logger.info("[GameDataSnapshot] changelog Discord traité", {
        snapshotId,
        status: changelog.status,
        reason: changelog.reason ?? null,
    });
    await triggerAutoReconcile({
        id: snapshot.id,
        clientVersion: snapshot.clientVersion,
        environment: snapshot.environment,
        anomaly: snapshot.anomaly,
        hasChanges: snapshot.hasChanges,
    });
    logger.info("[GameDataSnapshot] snapshot traité", {
        snapshotId,
        clientVersion: snapshot.clientVersion,
        journaled,
        invalidLines,
        alerted,
    });
    return { snapshotId, skipped: false, journaled, invalidLines, alerted };
}
