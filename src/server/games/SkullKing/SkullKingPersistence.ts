/**
 * Le Roi des Crânes — persistance additive des parties terminées, historique et
 * classement de guilde.
 *
 * Principes :
 * - écriture **idempotente** par `matchKey` (un double `GAME_END` ou un rematch
 *   ne crée jamais de doublon) ; le classement n'est mis à jour que si la partie
 *   vient réellement d'être créée ;
 * - mapping **public uniquement** (`SkullKingMatchSummary`) : participants,
 *   sièges, noms, scores finaux, scores par manche compacts, gagnants et
 *   configuration de salon. Jamais de main, de pioche ni de carte cachée ;
 * - toute panne DB est journalisée sans PII et ne casse jamais la fin de partie ;
 * - lectures isolées par `guildId` (discordGuildId), entrées validées par Zod,
 *   bornes strictes, DTO sans `userId` ni snowflake.
 */
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
    clampSummaryInt,
    normalizeSummaryText,
    type SkullKingMatchRecord,
    type SkullKingRecordedPlayer,
} from "./SkullKingMatchSummary";

export {
    buildFinishedMatchRecord,
    type SkullKingFinishedMatchInput,
    type SkullKingMatchRecord,
    type SkullKingRecordedPlayer,
    type SkullKingRoomPlayerMeta,
    type SkullKingRoundSummary,
} from "./SkullKingMatchSummary";

const MAX_SCORE = 1_000_000;
const MAX_NAME_LENGTH = 80;
const MAX_AVATAR_LENGTH = 500;
const MAX_ROUNDS = 50;

const guildIdSchema = z.string().trim().min(1).max(80);
const userIdSchema = z.string().trim().min(1).max(80);
const leaderboardLimitSchema = z.number().int().min(1).max(50);
const historyLimitSchema = z.number().int().min(1).max(20);

export interface SkullKingRecordResult {
    persisted: boolean;
    matchId?: string;
}

export interface SkullKingLeaderboardEntry {
    rank: number;
    userName: string;
    userAvatar: string | null;
    matches: number;
    wins: number;
    totalScore: number;
    bestScore: number;
}

export interface SkullKingHistoryEntry {
    endedAt: string;
    score: number;
    placement: number;
    isWinner: boolean;
    playerCount: number;
    roundsPlayed: number;
    totalRounds: number;
}

export interface SkullKingRecentMatchPlayer {
    name: string;
    isBot: boolean;
    score: number;
    placement: number;
    isWinner: boolean;
    left: boolean;
}

export interface SkullKingRecentMatch {
    endedAt: string;
    roundsPlayed: number;
    totalRounds: number;
    playerCount: number;
    winnerNames: string[];
    players: SkullKingRecentMatchPlayer[];
}

export interface SkullKingPalmaresData {
    leaderboard: SkullKingLeaderboardEntry[];
    recentMatches: SkullKingRecentMatch[];
    myHistory: SkullKingHistoryEntry[];
}

export const EMPTY_SKULL_KING_PALMARES: SkullKingPalmaresData = Object.freeze({
    leaderboard: [],
    recentMatches: [],
    myHistory: [],
});

type DbClient = Pick<typeof db, "skullKingRank">;

function isUniqueConstraintError(error: unknown): boolean {
    return Boolean(
        error &&
            typeof error === "object" &&
            "code" in error &&
            (error as { code?: unknown }).code === "P2002",
    );
}

interface RankAggregate {
    userId: string;
    name: string;
    avatar: string | null;
    score: number;
    isWinner: boolean;
}

function aggregateHumanRanks(players: readonly SkullKingRecordedPlayer[]): RankAggregate[] {
    const byUser = new Map<string, RankAggregate>();
    for (const player of players) {
        if (player.isBot) continue;
        const userId = normalizeSummaryText(player.userId, 80);
        if (!userId) continue;
        const current = byUser.get(userId);
        if (!current) {
            byUser.set(userId, {
                userId,
                name: player.name,
                avatar: player.avatar,
                score: player.finalScore,
                isWinner: player.isWinner,
            });
            continue;
        }
        if (player.finalScore > current.score) {
            current.score = player.finalScore;
            current.name = player.name;
            current.avatar = player.avatar;
        }
        if (player.isWinner) current.isWinner = true;
    }
    return [...byUser.values()];
}

async function updateGuildRanks(tx: DbClient, record: SkullKingMatchRecord): Promise<void> {
    const humans = aggregateHumanRanks(record.players);
    if (humans.length === 0) return;

    const existing = await tx.skullKingRank.findMany({
        where: { guildId: record.guildId, userId: { in: humans.map((human) => human.userId) } },
        select: { userId: true, bestScore: true },
    });
    const existingBest = new Map(existing.map((row) => [row.userId, row.bestScore] as const));

    const newRanks = humans
        .filter((human) => !existingBest.has(human.userId))
        .map((human) => ({
            guildId: record.guildId,
            userId: human.userId,
            userName: human.name,
            userAvatar: human.avatar,
            matches: 1,
            wins: human.isWinner ? 1 : 0,
            totalScore: human.score,
            bestScore: human.score,
        }));
    if (newRanks.length > 0) {
        await tx.skullKingRank.createMany({ data: newRanks });
    }

    for (const human of humans) {
        const currentBest = existingBest.get(human.userId);
        if (currentBest === undefined) continue;
        await tx.skullKingRank.updateMany({
            where: { guildId: record.guildId, userId: human.userId },
            data: {
                userName: human.name,
                userAvatar: human.avatar,
                matches: { increment: 1 },
                wins: { increment: human.isWinner ? 1 : 0 },
                totalScore: { increment: human.score },
            },
        });
        if (human.score > currentBest) {
            // Garde d'état dans le WHERE : un meilleur score concurrent n'est jamais écrasé.
            await tx.skullKingRank.updateMany({
                where: {
                    guildId: record.guildId,
                    userId: human.userId,
                    bestScore: { lt: human.score },
                },
                data: { bestScore: human.score },
            });
        }
    }
}

/**
 * Persiste une partie terminée de façon idempotente (`matchKey` unique) puis
 * met à jour le classement humain dans la même transaction. N'échoue jamais
 * bruyamment vers l'appelant (fin de partie préservée).
 */
export async function recordFinishedMatch(
    record: SkullKingMatchRecord,
): Promise<SkullKingRecordResult> {
    const guildId = normalizeSummaryText(record?.guildId, 80);
    const matchKey = normalizeSummaryText(record?.matchKey, 120);
    if (!guildId || !matchKey || !Array.isArray(record?.players) || record.players.length === 0) {
        return { persisted: false };
    }

    try {
        const existing = await db.skullKingMatch.findUnique({
            where: { matchKey },
            select: { id: true },
        });
        if (existing) return { persisted: false, matchId: existing.id };

        const matchId = await db.$transaction(async (tx) => {
            const created = await tx.skullKingMatch.create({
                data: {
                    matchKey,
                    guildId,
                    roomId: normalizeSummaryText(record.roomId, 64) || "salon",
                    status: "FINISHED",
                    ruleVersion: normalizeSummaryText(record.ruleVersion, 20) || "2024.1",
                    config: record.config as unknown as Prisma.InputJsonValue,
                    totalRounds: clampSummaryInt(record.totalRounds, 1, MAX_ROUNDS, 10),
                    roundsPlayed: clampSummaryInt(record.roundsPlayed, 0, MAX_ROUNDS, 0),
                    playerCount: record.players.length,
                    winnerIds: record.winnerIds as unknown as Prisma.InputJsonValue,
                    startedAt: record.startedAt,
                    endedAt: record.endedAt,
                    players: {
                        create: record.players.map((player) => ({
                            guildId,
                            seat: player.seat,
                            userId: player.isBot ? null : player.userId,
                            name: player.name,
                            isBot: player.isBot,
                            left: player.left,
                            absent: player.absent,
                            finalScore: player.finalScore,
                            placement: player.placement,
                            isWinner: player.isWinner,
                            roundsJson: player.rounds as unknown as Prisma.InputJsonValue,
                        })),
                    },
                    scores: {
                        create: record.players
                            .filter((player) => !player.isBot && Boolean(player.userId))
                            .map((player) => ({
                                guildId,
                                userId: player.userId as string,
                                userName: player.name,
                                userAvatar: player.avatar,
                                score: player.finalScore,
                                placement: player.placement,
                            })),
                    },
                },
                select: { id: true },
            });
            await updateGuildRanks(tx as unknown as DbClient, record);
            return created.id;
        });

        return { persisted: true, matchId };
    } catch (error) {
        if (isUniqueConstraintError(error)) {
            // Deux appels concurrents pour la même partie : le second est ignoré.
            return { persisted: false };
        }
        logger.error("[SkullKing] Persistance de la partie échouée", {
            roomId: normalizeSummaryText(record?.roomId, 64) || undefined,
            error: error instanceof Error ? error.message : String(error),
        });
        return { persisted: false };
    }
}

function toIsoString(value: unknown): string {
    if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
    if (typeof value === "string") {
        const parsed = new Date(value);
        if (Number.isFinite(parsed.getTime())) return parsed.toISOString();
    }
    return new Date(0).toISOString();
}

/** Classement de guilde (borné ≤ 50), isolé par `guildId`. */
export async function getGuildLeaderboard(
    guildId: string,
    limit = 10,
): Promise<SkullKingLeaderboardEntry[]> {
    const parsedGuild = guildIdSchema.safeParse(guildId);
    const parsedLimit = leaderboardLimitSchema.safeParse(limit);
    if (!parsedGuild.success || !parsedLimit.success) return [];
    try {
        const rows = await db.skullKingRank.findMany({
            where: { guildId: parsedGuild.data },
            orderBy: [
                { wins: "desc" },
                { bestScore: "desc" },
                { totalScore: "desc" },
                { userId: "asc" },
            ],
            take: parsedLimit.data,
            select: {
                userName: true,
                userAvatar: true,
                matches: true,
                wins: true,
                totalScore: true,
                bestScore: true,
            },
        });
        return rows.map((row, index) => ({
            rank: index + 1,
            userName: normalizeSummaryText(row.userName, MAX_NAME_LENGTH) || "Membre",
            userAvatar: normalizeSummaryText(row.userAvatar ?? null, MAX_AVATAR_LENGTH) || null,
            matches: clampSummaryInt(row.matches, 0, MAX_SCORE, 0),
            wins: clampSummaryInt(row.wins, 0, MAX_SCORE, 0),
            totalScore: clampSummaryInt(row.totalScore, -MAX_SCORE, MAX_SCORE, 0),
            bestScore: clampSummaryInt(row.bestScore, -MAX_SCORE, MAX_SCORE, 0),
        }));
    } catch (error) {
        logger.error("[SkullKing] Lecture du classement impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return [];
    }
}

/** Historique borné d'un membre dans une guilde (isolation `guildId` + `userId`). */
export async function getMemberHistory(
    guildId: string,
    userId: string,
    limit = 10,
): Promise<SkullKingHistoryEntry[]> {
    const parsedGuild = guildIdSchema.safeParse(guildId);
    const parsedUser = userIdSchema.safeParse(userId);
    const parsedLimit = historyLimitSchema.safeParse(limit);
    if (!parsedGuild.success || !parsedUser.success || !parsedLimit.success) return [];
    try {
        const rows = await db.skullKingScore.findMany({
            where: { guildId: parsedGuild.data, userId: parsedUser.data },
            orderBy: [{ createdAt: "desc" }],
            take: parsedLimit.data,
            select: {
                score: true,
                placement: true,
                createdAt: true,
                match: {
                    select: {
                        endedAt: true,
                        playerCount: true,
                        roundsPlayed: true,
                        totalRounds: true,
                    },
                },
            },
        });
        return rows.map((row) => ({
            endedAt: toIsoString(row.match?.endedAt ?? row.createdAt),
            score: clampSummaryInt(row.score, -MAX_SCORE, MAX_SCORE, 0),
            placement: clampSummaryInt(row.placement, 1, 9, 1),
            isWinner: row.placement === 1,
            playerCount: clampSummaryInt(row.match?.playerCount, 0, 9, 0),
            roundsPlayed: clampSummaryInt(row.match?.roundsPlayed, 0, MAX_ROUNDS, 0),
            totalRounds: clampSummaryInt(row.match?.totalRounds, 1, MAX_ROUNDS, 10),
        }));
    } catch (error) {
        logger.error("[SkullKing] Lecture de l'historique impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return [];
    }
}

/** Dernières parties terminées de la guilde (borné, sans identité sensible). */
export async function getRecentMatches(
    guildId: string,
    limit = 5,
): Promise<SkullKingRecentMatch[]> {
    const parsedGuild = guildIdSchema.safeParse(guildId);
    const parsedLimit = historyLimitSchema.safeParse(limit);
    if (!parsedGuild.success || !parsedLimit.success) return [];
    try {
        const rows = await db.skullKingMatch.findMany({
            where: { guildId: parsedGuild.data, status: "FINISHED" },
            orderBy: [{ endedAt: "desc" }, { id: "desc" }],
            take: parsedLimit.data,
            select: {
                endedAt: true,
                roundsPlayed: true,
                totalRounds: true,
                playerCount: true,
                players: {
                    orderBy: [{ placement: "asc" }, { seat: "asc" }],
                    select: {
                        name: true,
                        isBot: true,
                        finalScore: true,
                        placement: true,
                        isWinner: true,
                        left: true,
                    },
                },
            },
        });
        return rows.map((row) => {
            const players: SkullKingRecentMatchPlayer[] = (row.players ?? []).map((player) => ({
                name: normalizeSummaryText(player.name, MAX_NAME_LENGTH) || "Membre",
                isBot: Boolean(player.isBot),
                score: clampSummaryInt(player.finalScore, -MAX_SCORE, MAX_SCORE, 0),
                placement: clampSummaryInt(player.placement, 1, 9, 1),
                isWinner: Boolean(player.isWinner),
                left: Boolean(player.left),
            }));
            return {
                endedAt: toIsoString(row.endedAt),
                roundsPlayed: clampSummaryInt(row.roundsPlayed, 0, MAX_ROUNDS, 0),
                totalRounds: clampSummaryInt(row.totalRounds, 1, MAX_ROUNDS, 10),
                playerCount: clampSummaryInt(row.playerCount, 0, 9, players.length),
                winnerNames: players
                    .filter((player) => player.isWinner)
                    .map((player) => player.name),
                players,
            };
        });
    } catch (error) {
        logger.error("[SkullKing] Lecture des dernières parties impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return [];
    }
}
