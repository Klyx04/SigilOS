/**
 * Version du snapshot client de référence (dernier `COMPLETE` stable, sinon dernier
 * `COMPLETE`) — lue en base avec cache mémoire 5 min, fail-soft (null si pas de snapshot).
 * Alimente le badge « iso dernière version du jeu » public et interne.
 */
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import type { GameDataVersionInfo } from "@/lib/game-data-version";

const TTL_MS = 5 * 60 * 1000;
let cache: { value: GameDataVersionInfo | null; expiresAt: number } | null = null;

export function resetGameDataVersionCache(): void {
    cache = null;
}

export async function getGameDataVersionInfo(): Promise<GameDataVersionInfo | null> {
    if (cache && cache.expiresAt > Date.now()) return cache.value;
    const model = (db as unknown as {
        gameDataSnapshot?: {
            findMany?: (args: unknown) => Promise<
                Array<{
                    clientVersion: string;
                    unityVersion: string | null;
                    environment: string;
                    completedAt: Date | string | null;
                }>
            >;
        };
    }).gameDataSnapshot;
    if (!model || typeof model.findMany !== "function") return null;
    try {
        const orderBy = [
            { completedAt: { sort: "desc" as const, nulls: "last" as const } },
            { createdAt: "desc" as const },
        ];
        const select = {
            clientVersion: true,
            unityVersion: true,
            environment: true,
            completedAt: true,
        };
        let rows = await model.findMany({
            where: { status: "COMPLETE", environment: { not: "beta" } },
            orderBy,
            select,
            take: 1,
        });
        if (rows.length === 0) {
            rows = await model.findMany({
                where: { status: "COMPLETE" },
                orderBy,
                select,
                take: 1,
            });
        }
        const row = rows[0];
        const version = String(row?.clientVersion ?? "").trim();
        const value: GameDataVersionInfo | null = version
            ? {
                  clientVersion: version,
                  unityVersion: row.unityVersion ?? null,
                  environment: String(row.environment ?? "stable"),
                  completedAt: row.completedAt
                      ? new Date(row.completedAt).toISOString()
                      : null,
              }
            : null;
        cache = { value, expiresAt: Date.now() + TTL_MS };
        return value;
    } catch (error) {
        logger.warn("[game-data-version] lecture snapshot impossible", { error: String(error) });
        return null;
    }
}
