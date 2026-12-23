"use server";

/**
 * Actions God — changelog Discord des snapshots client (Lot 2 ter).
 *
 * Lecture seule + publication **manuelle** (super-admin ou brique `game-data`, fail-closed) :
 * utile quand le snapshot est en anomalie (auto bloquée) ou quand le salon n'était pas encore
 * configuré à la complétion. Le salon vient de `GAME_DATA_CHANGELOG_CHANNEL_ID` (env).
 */

import { revalidatePath } from "next/cache";
import { isSuperAdmin, canAccessBrick } from "@/server/actions/super-admin-actions";
import {
    ensurePublishedClientChangelog,
    getConfiguredChangelogChannelId,
} from "@/server/game-data-changelog";
import { logger } from "@/lib/logger";

const SNAPSHOT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

async function canAccessGameData(): Promise<boolean> {
    if (await isSuperAdmin()) return true;
    return canAccessBrick("game-data");
}

export async function getGameDataChangelogConfigAction(): Promise<{
    success: boolean;
    error?: string;
    data?: { channelConfigured: boolean };
}> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    return { success: true, data: { channelConfigured: getConfiguredChangelogChannelId() !== null } };
}

export async function publishGameDataChangelogAction(
    snapshotId: string,
    opts: { allowAnomaly?: boolean } = {},
): Promise<{ success: boolean; error?: string; data?: { messageId: string | null; channelId: string | null } }> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    if (typeof snapshotId !== "string" || !SNAPSHOT_ID_RE.test(snapshotId)) {
        return { success: false, error: "Snapshot invalide" };
    }
    try {
        // Contrôle fin dans l'action (fail-closed : anomalie = intention explicite requise).
        const { db } = await import("@/lib/prisma");
        const snapshot = await db.gameDataSnapshot.findUnique({
            where: { id: snapshotId },
            select: { status: true, hasChanges: true, anomaly: true },
        });
        if (!snapshot) return { success: false, error: "Snapshot introuvable" };
        if (snapshot.status !== "COMPLETE") return { success: false, error: "Snapshot non clôturé" };
        if (!snapshot.hasChanges) return { success: false, error: "Aucun changement à publier" };
        if (snapshot.anomaly && opts.allowAnomaly !== true) {
            return {
                success: false,
                error: "Snapshot en anomalie : confirme la publication manuelle (allowAnomaly).",
            };
        }
        const result = await ensurePublishedClientChangelog(snapshotId, { auto: false });
        revalidatePath("/god");
        return {
            success: true,
            data: { messageId: result.messageId, channelId: result.edition?.channelId ?? null },
        };
    } catch (error) {
        logger.error("[god] publication changelog:", {
            snapshotId,
            error: error instanceof Error ? error.message : String(error),
        });
        const message = error instanceof Error ? error.message : "Publication impossible";
        return { success: false, error: message.slice(0, 200) };
    }
}
