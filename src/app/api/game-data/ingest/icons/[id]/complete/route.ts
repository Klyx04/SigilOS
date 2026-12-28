import { NextResponse } from "next/server";
import { guardGameDataIngest } from "@/server/game-data-ingest-http";
import { completeGameDataIconPack } from "@/server/game-data-icon-pack";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const PACK_ID_RE = /^[a-f0-9]{64}$/;

/**
 * `POST /api/game-data/ingest/icons/[id]/complete` — vérifie tous les chunks, applique le
 * pack dans le volume d'assets (écritures atomiques, archivage des disparus) et enregistre
 * l'état installé. Idempotent.
 */
export async function POST(
    req: Request,
    ctx: { params: Promise<{ id: string }> },
) {
    const denied = await guardGameDataIngest(req, "icons-complete", 30);
    if (denied) return denied;

    const { id } = await ctx.params;
    if (!PACK_ID_RE.test(id)) {
        return NextResponse.json({ error: "Identifiant de pack invalide" }, { status: 400 });
    }

    try {
        const result = await completeGameDataIconPack(id);
        if (!result.ok) {
            return NextResponse.json(
                {
                    error: result.error,
                    ...(result.missing ? { missing: result.missing } : {}),
                },
                { status: result.status },
            );
        }
        return NextResponse.json(result);
    } catch (error) {
        logger.error("[GameDataIconIngest] complete:", {
            packId: id.slice(0, 12),
            error: error instanceof Error ? error.message : String(error),
        });
        return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
    }
}
