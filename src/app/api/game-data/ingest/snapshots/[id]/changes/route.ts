import { NextResponse } from "next/server";
import { GAME_DATA_SNAPSHOT_MAX_CHANGES_GZIP_BYTES } from "@/lib/game-data-client-snapshots";
import { guardGameDataIngest, readBoundedRequestBody } from "@/server/game-data-ingest-http";
import { recordClientSnapshotChanges, sha256Hex } from "@/server/game-data-snapshots";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const SNAPSHOT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * 🔒 `PUT /api/game-data/ingest/snapshots/[id]/changes` — reçoit `changes.ndjson.gz`
 * (journal compact des changements, ≤ 4 Mo), vérifie taille + sha256 contre le manifeste.
 */
export async function PUT(
    req: Request,
    ctx: { params: Promise<{ id: string }> },
) {
    const denied = await guardGameDataIngest(req, "changes", 60);
    if (denied) return denied;

    const { id } = await ctx.params;
    if (!SNAPSHOT_ID_RE.test(id)) {
        return NextResponse.json({ error: "Identifiant de snapshot invalide" }, { status: 400 });
    }

    const body = await readBoundedRequestBody(req, GAME_DATA_SNAPSHOT_MAX_CHANGES_GZIP_BYTES);
    if (!body.ok) return body.response;

    const declaredHash = req.headers.get("x-content-sha256");
    if (declaredHash && declaredHash !== sha256Hex(body.buffer)) {
        return NextResponse.json({ error: "Hash déclaré différent du corps reçu" }, { status: 400 });
    }

    try {
        const result = await recordClientSnapshotChanges(id, body.buffer);
        if (result.ok) return NextResponse.json({ ok: true });
        return NextResponse.json({ error: result.error }, { status: result.status });
    } catch (error) {
        logger.error("[GameDataIngest] changes:", {
            error: error instanceof Error ? error.message : String(error),
        });
        return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
    }
}
