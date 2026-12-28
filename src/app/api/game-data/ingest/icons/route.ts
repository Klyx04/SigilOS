import { NextResponse } from "next/server";
import {
    GAME_DATA_ICON_MAX_MANIFEST_BYTES,
    gameDataIconPackManifestSchema,
} from "@/lib/game-data-icon-pack";
import { guardGameDataIngest, readBoundedRequestBody } from "@/server/game-data-ingest-http";
import { initGameDataIconPack } from "@/server/game-data-icon-pack";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * `POST /api/game-data/ingest/icons` — initialise (ou reprend) l'upload d'un pack d'icônes
 * du client Dofus (Lot F7). Même secret machine dédié que les snapshots, manifeste Zod borné.
 */
export async function POST(req: Request) {
    const denied = await guardGameDataIngest(req, "icons-init", 120);
    if (denied) return denied;

    const body = await readBoundedRequestBody(req, GAME_DATA_ICON_MAX_MANIFEST_BYTES);
    if (!body.ok) return body.response;

    let json: unknown;
    try {
        json = JSON.parse(body.buffer.toString("utf8"));
    } catch {
        return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
    }
    const parsed = gameDataIconPackManifestSchema.safeParse(json);
    if (!parsed.success) {
        return NextResponse.json(
            {
                error: "Manifeste d'icônes invalide",
                issues: parsed.error.issues.slice(0, 5).map((issue) => ({
                    path: issue.path.slice(0, 4).map(String),
                    message: issue.message.slice(0, 160),
                })),
            },
            { status: 400 },
        );
    }

    try {
        const result = await initGameDataIconPack(parsed.data);
        if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
        return NextResponse.json({
            packId: result.packId,
            status: result.status,
            missing: result.missing,
        });
    } catch (error) {
        logger.error("[GameDataIconIngest] init pack:", {
            error: error instanceof Error ? error.message : String(error),
        });
        return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
    }
}
