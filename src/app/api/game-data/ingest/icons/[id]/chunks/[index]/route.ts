import { NextResponse } from "next/server";
import { createHash } from "crypto";
import { GAME_DATA_ICON_MAX_CHUNK_GZIP_BYTES } from "@/lib/game-data-icon-pack";
import { guardGameDataIngest, readBoundedRequestBody } from "@/server/game-data-ingest-http";
import { recordGameDataIconPackChunk } from "@/server/game-data-icon-pack";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const PACK_ID_RE = /^[a-f0-9]{64}$/;

/**
 * `PUT /api/game-data/ingest/icons/[id]/chunks/[index]` — reçoit un chunk NDJSON gzip
 * (≤ 4 Mo), vérifie sa taille + son sha256 contre le manifeste, l'écrit atomiquement.
 */
export async function PUT(
    req: Request,
    ctx: { params: Promise<{ id: string; index: string }> },
) {
    const denied = await guardGameDataIngest(req, "icons-chunk", 480);
    if (denied) return denied;

    const { id, index: rawIndex } = await ctx.params;
    if (!PACK_ID_RE.test(id)) {
        return NextResponse.json({ error: "Identifiant de pack invalide" }, { status: 400 });
    }
    if (!/^\d{1,3}$/.test(rawIndex)) {
        return NextResponse.json({ error: "Index de chunk invalide" }, { status: 400 });
    }
    const index = Number(rawIndex);

    const body = await readBoundedRequestBody(req, GAME_DATA_ICON_MAX_CHUNK_GZIP_BYTES);
    if (!body.ok) return body.response;

    const declaredHash = req.headers.get("x-content-sha256");
    if (declaredHash) {
        const actual = createHash("sha256").update(body.buffer).digest("hex");
        if (declaredHash !== actual) {
            return NextResponse.json({ error: "Hash déclaré différent du corps reçu" }, { status: 400 });
        }
    }

    try {
        const result = await recordGameDataIconPackChunk(id, index, body.buffer);
        if (result.ok) return NextResponse.json({ ok: true });
        return NextResponse.json({ error: result.error }, { status: result.status });
    } catch (error) {
        logger.error("[GameDataIconIngest] chunk:", {
            index,
            error: error instanceof Error ? error.message : String(error),
        });
        return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
    }
}
