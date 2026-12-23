"use server";

/**
 * Actions serveur God — snapshots du client Dofus (Lot 2).
 * Lecture seule : la réception vient de la route machine `/api/game-data/ingest/*`
 * (secret dédié). Garde fail-closed identique au module game-data.
 */

import { isSuperAdmin, canAccessBrick } from "@/server/actions/super-admin-actions";
import { listClientSnapshotsForGod } from "@/server/game-data-snapshots";
import type { GameDataClientSnapshotView } from "@/lib/game-data-client-snapshots";
import { logger } from "@/lib/logger";

async function canAccessGameData(): Promise<boolean> {
    if (await isSuperAdmin()) return true;
    return canAccessBrick("game-data");
}

export async function getGameDataClientSnapshotsAction(
    limit = 10,
): Promise<{ success: boolean; error?: string; data?: GameDataClientSnapshotView[] }> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    try {
        return { success: true, data: await listClientSnapshotsForGod(limit) };
    } catch (error) {
        logger.error("[god] snapshots client illisibles:", error);
        return { success: false, error: "Snapshots indisponibles" };
    }
}
