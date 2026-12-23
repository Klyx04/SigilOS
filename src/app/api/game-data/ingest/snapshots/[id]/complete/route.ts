import { NextResponse } from "next/server";
import { guardGameDataIngest } from "@/server/game-data-ingest-http";
import { completeClientSnapshot } from "@/server/game-data-snapshots";
import { enqueueClientSnapshotProcessing } from "@/lib/queue/game-data-queue";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const SNAPSHOT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * 🔒 `POST /api/game-data/ingest/snapshots/[id]/complete` — clôture un snapshot dont tous
 * les fichiers sont reçus (409 sinon, avec `missing[]` / `changesMissing`), puis met en file
 * le traitement du journal (`GameDataChangeLog`) + l'alerte God éventuelle (worker BullMQ).
 * Idempotent : un snapshot déjà complet n'est pas recréé ; si le traitement n'a jamais eu
 * lieu (`journaledAt` nul), le job est remis en file.
 */
export async function POST(
    req: Request,
    ctx: { params: Promise<{ id: string }> },
) {
    const denied = await guardGameDataIngest(req, "complete", 60);
    if (denied) return denied;

    const { id } = await ctx.params;
    if (!SNAPSHOT_ID_RE.test(id)) {
        return NextResponse.json({ error: "Identifiant de snapshot invalide" }, { status: 400 });
    }

    try {
        const result = await completeClientSnapshot(id);
        if (!result.ok) {
            return NextResponse.json(
                {
                    error: result.error,
                    ...(result.missing ? { missing: result.missing } : {}),
                    ...(result.changesMissing !== undefined ? { changesMissing: result.changesMissing } : {}),
                },
                { status: result.status },
            );
        }

        let jobId: string | null = null;
        let queue: string = "skipped";
        if (result.needsProcessing) {
            const queued = await enqueueClientSnapshotProcessing(result.snapshotId);
            jobId = queued.jobId;
            queue = queued.outcome;
            if (queued.outcome === "unavailable") {
                logger.warn("[GameDataIngest] file indisponible pour le traitement du snapshot", {
                    snapshotId: result.snapshotId,
                });
            }
        }
        return NextResponse.json({
            status: "complete",
            snapshotId: result.snapshotId,
            alreadyComplete: result.alreadyComplete,
            clientVersion: result.clientVersion,
            hasChanges: result.hasChanges,
            anomaly: result.anomaly,
            jobId,
            queue,
        });
    } catch (error) {
        logger.error("[GameDataIngest] complete:", {
            error: error instanceof Error ? error.message : String(error),
        });
        return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
    }
}
