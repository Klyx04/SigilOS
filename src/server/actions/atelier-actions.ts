'use server';

import { z } from "zod";
import { auth } from "@/auth";
import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { sortLadderEntries } from "@/lib/mini-games-ladder";
import { getMiniGameAvailability, MINI_GAME_IDS } from "@/server/games/mini-games-status";
import { getUserContext } from "./user-actions";
import { isModuleEnabled } from "./module-actions";

const atelierLadderQuerySchema = z.object({
    guildId: z.string().trim().min(1).max(80),
    type: z.enum(["all_time", "month"]),
});

const ATELIER_LADDER_LIMIT = 10;

/** DTO public : aucun userId, snowflake, email, avatar ni guildId. */
export interface AtelierLadderEntry {
    rank: number;
    userName: string;
    bestScore: number;
}

async function canReadAtelierLadder(guildId: string): Promise<boolean> {
    const session = await auth();
    if (!session?.user?.id) return false;
    const ctx = await getUserContext(guildId);
    if (!(ctx.isAuthenticated && ctx.isMember && ctx.canViewMiniGames)) return false;
    const moduleEnabled = await isModuleEnabled(guildId, "minigames");
    if (!moduleEnabled && !ctx.isSuperAdmin) return false;
    const availability = await getMiniGameAvailability(MINI_GAME_IDS.ATELIER);
    return availability.isEnabled;
}

export async function getAtelierLadder(
    guildId: string,
    type: "all_time" | "month" = "all_time",
): Promise<AtelierLadderEntry[]> {
    const parsed = atelierLadderQuerySchema.safeParse({ guildId, type });
    if (!parsed.success) return [];

    try {
        if (!(await canReadAtelierLadder(parsed.data.guildId))) return [];

        if (parsed.data.type === "all_time") {
            const ranks = await db.atelierRank.findMany({
                where: { guildId: parsed.data.guildId },
                orderBy: [
                    { bestScore: "desc" },
                    { updatedAt: "asc" },
                    { userId: "asc" },
                ],
                take: ATELIER_LADDER_LIMIT,
                select: { userName: true, bestScore: true },
            });
            return ranks.map((rank, index) => ({
                rank: index + 1,
                userName: rank.userName,
                bestScore: rank.bestScore,
            }));
        }

        const startOfMonth = new Date();
        startOfMonth.setDate(1);
        startOfMonth.setHours(0, 0, 0, 0);

        const monthlyScores = await db.atelierScore.groupBy({
            by: ["userId", "userName"],
            where: {
                guildId: parsed.data.guildId,
                createdAt: { gte: startOfMonth },
            },
            _max: { score: true },
        });

        const bestByUser = new Map<
            string,
            { userId: string; userName: string; bestScore: number }
        >();
        for (const row of monthlyScores) {
            const bestScore = row._max?.score ?? 0;
            const current = bestByUser.get(row.userId);
            if (!current || bestScore > current.bestScore) {
                bestByUser.set(row.userId, {
                    userId: row.userId,
                    userName: row.userName,
                    bestScore,
                });
            }
        }

        return sortLadderEntries([...bestByUser.values()], ATELIER_LADDER_LIMIT).map(
            (entry, index) => ({
                rank: index + 1,
                userName: entry.userName,
                bestScore: entry.bestScore,
            }),
        );
    } catch (error) {
        logger.error("[Atelier] Lecture du classement impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return [];
    }
}
