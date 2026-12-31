"use server";

import { z } from "zod";
import { auth } from "@/auth";
import { logger } from "@/lib/logger";
import { getUserContext } from "./user-actions";
import { isModuleEnabled } from "./module-actions";
import { getMiniGameAvailability, MINI_GAME_IDS } from "@/server/games/mini-games-status";
import {
    EMPTY_SKULL_KING_PALMARES,
    getGuildLeaderboard,
    getMemberHistory,
    getRecentMatches,
    type SkullKingPalmaresData,
} from "@/server/games/SkullKing/SkullKingPersistence";

const palmaresQuerySchema = z
    .object({
        guildId: z.string().trim().min(1).max(80),
        limit: z.number().int().min(1).max(20).optional(),
    })
    .strict();

/**
 * Palmarès du Roi des Crânes pour la guilde de l'utilisateur connecté :
 * top classement (10), dernières parties (borné) et historique personnel
 * (dérivé de la session, jamais d'un userId client).
 *
 * Fail-closed : session, appartenance, permission mini-jeux, module actif et
 * jeu non en maintenance sont exigés AVANT toute lecture DB. Toute erreur
 * renvoie un palmarès vide sans fuite d'identité.
 */
export async function getSkullKingPalmares(
    guildId: string,
    limit = 5,
): Promise<SkullKingPalmaresData> {
    const parsed = palmaresQuerySchema.safeParse({ guildId, limit });
    if (!parsed.success) return EMPTY_SKULL_KING_PALMARES;

    try {
        const session = await auth();
        if (!session?.user?.id) return EMPTY_SKULL_KING_PALMARES;

        const ctx = await getUserContext(parsed.data.guildId);
        if (!(ctx.isAuthenticated && ctx.isMember && ctx.canViewMiniGames)) {
            return EMPTY_SKULL_KING_PALMARES;
        }

        const moduleEnabled = await isModuleEnabled(parsed.data.guildId, "minigames");
        if (!moduleEnabled && !ctx.isSuperAdmin) return EMPTY_SKULL_KING_PALMARES;

        const availability = await getMiniGameAvailability(MINI_GAME_IDS.SKULLKING);
        if (!availability.isEnabled) return EMPTY_SKULL_KING_PALMARES;

        const take = parsed.data.limit ?? 5;
        const [leaderboard, recentMatches, myHistory] = await Promise.all([
            getGuildLeaderboard(parsed.data.guildId, 10),
            getRecentMatches(parsed.data.guildId, take),
            getMemberHistory(parsed.data.guildId, session.user.id, take),
        ]);
        return { leaderboard, recentMatches, myHistory };
    } catch (error) {
        logger.error("[SkullKing] Lecture du palmarès impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return EMPTY_SKULL_KING_PALMARES;
    }
}
