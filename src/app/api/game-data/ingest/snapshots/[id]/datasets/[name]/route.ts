import { NextResponse } from "next/server";
import {
    GAME_DATA_SNAPSHOT_MAX_DATASET_GZIP_BYTES,
    isGameDataClientDatasetName,
} from "@/lib/game-data-client-snapshots";
import { guardGameDataIngest, readBoundedRequestBody } from "@/server/game-data-ingest-http";
import { recordClientSnapshotDataset, sha256Hex } from "@/server/game-data-snapshots";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const SNAPSHOT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * 🔒 `PUT /api/game-data/ingest/snapshots/[id]/datasets/[name]` — reçoit un dataset gzippé
 * (NDJSON, ≤ 4 Mo), vérifie sa taille + son sha256 contre le manifeste, écrit atomiquement
 * dans `private_uploads/game-data/snapshots/...` et enregistre la ligne `GameDataSnapshotDataset`.
 * Idempotent (même hash rejoué = OK).
 */
export async function PUT(
    req: Request,
    ctx: { params: Promise<{ id: string; name: string }> },
) {
    const denied = await guardGameDataIngest(req, "dataset", 240);
    if (denied) return denied;

    const { id, name } = await ctx.params;
    if (!SNAPSHOT_ID_RE.test(id)) {
        return NextResponse.json({ error: "Identifiant de snapshot invalide" }, { status: 400 });
    }
    if (!isGameDataClientDatasetName(name)) {
        return NextResponse.json({ error: "Dataset inconnu" }, { status: 400 });
    }

    const body = await readBoundedRequestBody(req, GAME_DATA_SNAPSHOT_MAX_DATASET_GZIP_BYTES);
    if (!body.ok) return body.response;

    const declaredHash = req.headers.get("x-content-sha256");
    if (declaredHash && declaredHash !== sha256Hex(body.buffer)) {
        return NextResponse.json({ error: "Hash déclaré différent du corps reçu" }, { status: 400 });
    }

    try {
        const result = await recordClientSnapshotDataset(id, name, body.buffer);
        if (result.ok) return NextResponse.json({ ok: true });
        return NextResponse.json(
            {
                error: result.error,
                ...(result.missing ? { missing: result.missing } : {}),
                ...(result.changesMissing !== undefined ? { changesMissing: result.changesMissing } : {}),
            },
            { status: result.status },
        );
    } catch (error) {
        logger.error("[GameDataIngest] dataset:", {
            dataset: name,
            error: error instanceof Error ? error.message : String(error),
        });
        return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
    }
}
