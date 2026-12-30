/**
 * L'Atelier de Kerubim — persistance du classement de fin de partie.
 *
 * Écrit uniquement côté serveur, à partir des scores calculés par `RecipeRoom`
 * (`computeAtelierScore`). Les scores de la partie sont insérés en un seul
 * `createMany` idempotent (unicité `guildId + gameId + userId`), puis les rangs
 * sont lus en une requête et mis à jour dans une seule transaction. Toute panne
 * DB est journalisée sans jamais interrompre la fin de partie.
 */

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export interface AtelierPersistableScore {
    userId: string;
    userName: string;
    userAvatar?: string | null;
    score: number;
}

export interface PersistAtelierGameInput {
    guildId: string;
    gameId: string;
    players: readonly AtelierPersistableScore[];
}

export interface PersistAtelierGameResult {
    persisted: number;
}

const MAX_SCORE = 10_000_000;
const MAX_NAME_LENGTH = 80;
const MAX_AVATAR_LENGTH = 500;

function normalizeText(value: unknown, max: number): string {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizeScore(value: unknown): number {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.max(0, Math.min(MAX_SCORE, Math.trunc(number)));
}

/**
 * Normalise et déduplique les joueurs (dernier score maximum par `userId`) avant
 * écriture. Exporté pur pour les tests de bordure.
 */
export function normalizeAtelierScores(
    players: readonly AtelierPersistableScore[],
): Array<{ userId: string; userName: string; userAvatar: string | null; score: number }> {
    const byUser = new Map<
        string,
        { userId: string; userName: string; userAvatar: string | null; score: number }
    >();
    for (const player of players) {
        const userId = normalizeText(player?.userId, 80);
        if (!userId) continue;
        const userName = normalizeText(player?.userName, MAX_NAME_LENGTH) || "Membre";
        const userAvatar = normalizeText(player?.userAvatar, MAX_AVATAR_LENGTH) || null;
        const score = normalizeScore(player?.score);
        const current = byUser.get(userId);
        if (!current || score > current.score) {
            byUser.set(userId, { userId, userName, userAvatar, score });
        }
    }
    return [...byUser.values()];
}

/**
 * Persiste une partie classée : scores en lot (idempotent par `gameId`) et
 * agrégats `AtelierRank`. N'échoue jamais bruyamment vers l'appelant.
 */
export async function persistAtelierGameScores(
    input: PersistAtelierGameInput,
): Promise<PersistAtelierGameResult> {
    const guildId = normalizeText(input?.guildId, 80);
    const gameId = normalizeText(input?.gameId, 80);
    const rows = normalizeAtelierScores(input?.players ?? []).map((player) => ({
        guildId,
        gameId,
        userId: player.userId,
        userName: player.userName,
        userAvatar: player.userAvatar,
        score: player.score,
    }));
    if (!guildId || !gameId || rows.length === 0) return { persisted: 0 };

    try {
        const inserted = await db.atelierScore.createMany({
            data: rows,
            skipDuplicates: true,
        });
        const persisted = inserted.count;
        if (persisted === 0) return { persisted: 0 };

        const userIds = rows.map((row) => row.userId);
        const existingRanks = await db.atelierRank.findMany({
            where: { guildId, userId: { in: userIds } },
            select: { userId: true, bestScore: true },
        });
        const existingByUser = new Map(
            existingRanks.map((rank) => [rank.userId, rank.bestScore] as const),
        );

        const newRanks = rows
            .filter((row) => !existingByUser.has(row.userId))
            .map((row) => ({
                guildId,
                userId: row.userId,
                userName: row.userName,
                userAvatar: row.userAvatar,
                bestScore: row.score,
                totalPoints: row.score,
                gamesPlayed: 1,
            }));

        const operations: Prisma.PrismaPromise<Prisma.BatchPayload>[] = [];
        if (newRanks.length > 0) {
            operations.push(db.atelierRank.createMany({ data: newRanks }));
        }
        for (const row of rows) {
            const currentBest = existingByUser.get(row.userId);
            if (currentBest === undefined) continue;
            operations.push(
                db.atelierRank.updateMany({
                    where: { guildId, userId: row.userId },
                    data: {
                        userName: row.userName,
                        userAvatar: row.userAvatar,
                        totalPoints: { increment: row.score },
                        gamesPlayed: { increment: 1 },
                    },
                }),
            );
            if (row.score > currentBest) {
                // Garde d'état dans le WHERE : un rang concurrent plus haut n'est jamais écrasé.
                operations.push(
                    db.atelierRank.updateMany({
                        where: { guildId, userId: row.userId, bestScore: { lt: row.score } },
                        data: { bestScore: row.score },
                    }),
                );
            }
        }
        if (operations.length > 0) {
            await db.$transaction(operations);
        }
        return { persisted };
    } catch (error) {
        logger.error("[Atelier] Persistance du classement échouée", {
            guildId,
            gameId,
            error: error instanceof Error ? error.message : String(error),
        });
        return { persisted: 0 };
    }
}
