'use server';

import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { auth } from "@/auth";
import { getUserContext } from "./user-actions";
import { sortLadderEntries } from "@/lib/mini-games-ladder";
import { loadGuildLadderMembers } from "@/server/games/mini-games-ladder-members";
import { z } from "zod";

const ladderQuerySchema = z.object({
    guildId: z.string().trim().min(1).max(80),
    type: z.enum(["all_time", "month"]),
});

async function canReadMiniGamesLadder(guildId: string): Promise<boolean> {
    const session = await auth();
    if (!session?.user?.id) return false;
    const ctx = await getUserContext(guildId);
    return Boolean(ctx.isAuthenticated && ctx.isMember && ctx.canViewMiniGames);
}

export async function getGeoguesserLadder(guildId: string, type: 'all_time' | 'month' = 'all_time') {
    const parsed = ladderQuerySchema.safeParse({ guildId, type });
    if (!parsed.success) return [];
    if (!(await canReadMiniGamesLadder(parsed.data.guildId))) return [];

    try {
        if (parsed.data.type === 'all_time') {
            const ranks = await db.geoguesserRank.findMany({
                where: { guildId: parsed.data.guildId },
                orderBy: [
                    { bestScore: 'desc' },
                    { updatedAt: 'asc' },
                    { userId: 'asc' },
                ],
                take: 10
            });
            // Membres partis filtrés + pseudo/avatar Discord courants.
            const fallbackNames = new Map<string, string | null>(
                ranks.map((r) => [r.userId, r.userName ?? null]),
            );
            const members = await loadGuildLadderMembers(
                parsed.data.guildId,
                ranks.map((r) => r.userId),
                fallbackNames,
            );
            return ranks.flatMap((r) => {
                const member = members.get(r.userId);
                if (!member) return [];
                return [{
                    userId: r.userId,
                    userName: member.userName,
                    userAvatar: member.userAvatar,
                    bestScore: r.bestScore,
                }];
            });
        }

        const startOfMonth = new Date();
        startOfMonth.setDate(1);
        startOfMonth.setHours(0, 0, 0, 0);

        const monthlyScores = await db.geoguesserScore.groupBy({
            by: ['userId', 'userName', 'userAvatar'],
            where: {
                guildId: parsed.data.guildId,
                createdAt: { gte: startOfMonth }
            },
            _max: {
                score: true
            },
            orderBy: {
                _max: {
                    score: 'desc'
                }
            }
        });

        const candidates = sortLadderEntries(
            monthlyScores.map((s: any) => ({
                userId: s.userId,
                userName: s.userName,
                userAvatar: s.userAvatar,
                bestScore: s._max?.score || 0
            })),
            50,
        );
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
                    userAvatar: member.userAvatar,
                    bestScore: entry.bestScore,
                }];
            }),
            10,
        );
    } catch (error) {
        logger.error("Failed to fetch ladder:", error);
        return [];
    }
}
