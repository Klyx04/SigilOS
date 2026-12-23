import { NextResponse } from "next/server";
import {
    GAME_DATA_SNAPSHOT_MAX_MANIFEST_BYTES,
    clientSnapshotTransportManifestSchema,
} from "@/lib/game-data-client-snapshots";
import { guardGameDataIngest, readBoundedRequestBody } from "@/server/game-data-ingest-http";
import { initClientSnapshot } from "@/server/game-data-snapshots";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * 🔒 `POST /api/game-data/ingest/snapshots` — initialise (ou reprend) l'upload d'un snapshot
 * du client Dofus. Authentification machine dédiée (`x-game-data-secret`), manifeste Zod borné.
 * Réponse : `{ snapshotId, status, missing[], changesMissing }` (aucune écriture dans les
 * données de jeu : uniquement `GameDataSnapshot`).
 */
export async function POST(req: Request) {
    const denied = await guardGameDataIngest(req, "init", 120);
    if (denied) return denied;

    const body = await readBoundedRequestBody(req, GAME_DATA_SNAPSHOT_MAX_MANIFEST_BYTES);
    if (!body.ok) return body.response;

    let json: unknown;
    try {
        json = JSON.parse(body.buffer.toString("utf8"));
    } catch {
        return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
    }
    const parsed = clientSnapshotTransportManifestSchema.safeParse(json);
    if (!parsed.success) {
        return NextResponse.json(
            {
                error: "Manifeste invalide",
                issues: parsed.error.issues.slice(0, 5).map((issue) => ({
                    path: issue.path.slice(0, 4).map(String),
                    message: issue.message.slice(0, 160),
                })),
            },
            { status: 400 },
        );
    }

    try {
        const result = await initClientSnapshot(parsed.data);
        return NextResponse.json(result);
    } catch (error) {
        logger.error("[GameDataIngest] init snapshot:", {
            error: error instanceof Error ? error.message : String(error),
        });
        return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
    }
}
