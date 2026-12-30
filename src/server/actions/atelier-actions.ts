'use server';

import { z } from "zod";
import { auth } from "@/auth";
import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { sortLadderEntries } from "@/lib/mini-games-ladder";
import { loadGuildLadderMembers } from "@/server/games/mini-games-ladder-members";
import { getMiniGameAvailability, MINI_GAME_IDS } from "@/server/games/mini-games-status";
import { getUserContext } from "./user-actions";
import { isModuleEnabled } from "./module-actions";

const atelierLadderQuerySchema = z.object({
    guildId: z.string().trim().min(1).max(80),
    type: z.enum(["all_time", "month"]),
});

const ATELIER_LADDER_LIMIT = 10;

/**
 * DTO public : aucun userId, snowflake, email ni guildId. Seuls le pseudo
 * courant et l'URL d'avatar Discord d'affichage (`User.image`) sont exposés.
 */
export interface AtelierLadderEntry {
    rank: number;
    userName: string;
    userAvatar: string | null;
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
                select: { userId: true, userName: true, bestScore: true },
            });
            const fallbackNames = new Map<string, string | null>(
                ranks.map((rank) => [rank.userId, rank.userName ?? null]),
            );
            const members = await loadGuildLadderMembers(
                parsed.data.guildId,
                ranks.map((rank) => rank.userId),
                fallbackNames,
            );
            return ranks
                .flatMap((rank) => {
                    const member = members.get(rank.userId);
                    if (!member) return [];
                    return [{
                        userName: member.userName,
                        userAvatar: member.userAvatar,
                        bestScore: rank.bestScore,
                    }];
                })
                .map((entry, index) => ({
                    rank: index + 1,
                    ...entry,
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

        const candidates = sortLadderEntries([...bestByUser.values()], 50);
        const fallbackNames = new Map<string, string | null>(
            candidates.map((entry) => [entry.userId, entry.userName ?? null]),
        );
        const members = await loadGuildLadderMembers(
            parsed.data.guildId,
            candidates.map((entry) => entry.userId),
            fallbackNames,
        );
        return sortLadderEntries(
            candidates.flatMap((entry) => {
                const member = members.get(entry.userId);
                if (!member) return [];
                return [{
                    userId: entry.userId,
                    userName: member.userName,
                    bestScore: entry.bestScore,
                }];
            }),
            ATELIER_LADDER_LIMIT,
        ).map((entry, index) => {
            const member = members.get(entry.userId);
            return {
                rank: index + 1,
                userName: member?.userName ?? entry.userName,
                userAvatar: member?.userAvatar ?? null,
                bestScore: entry.bestScore,
            };
        });
    } catch (error) {
        logger.error("[Atelier] Lecture du classement impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return [];
    }
}
