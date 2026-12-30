/**
 * Lecture serveur des artisans de guilde pour un métier donné (lecture seule,
 * cloisonnée par guilde, cache court 60 s par (guilde, métier)).
 */

import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { collectGuildArtisans, type GuildArtisanRow } from "@/lib/guild-artisans";
import { resolveMetierJob } from "@/lib/metiers";

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { expiresAt: number; rows: GuildArtisanRow[] }>();

export function resetGuildArtisansCache(): void {
    cache.clear();
}

export async function listGuildArtisansForMetier(
    guildDiscordId: string,
    metierName: string,
    options: { requiredLevel?: number | null; limit?: number } = {},
): Promise<GuildArtisanRow[]> {
    const job = resolveMetierJob(metierName);
    const label = job?.name || metierName;
    if (!label) return [];
    const cacheKey = `${guildDiscordId}:${label}:${options.requiredLevel ?? ""}:${options.limit ?? 40}`;
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.rows;
    try {
        if (process.env.VITEST === "true") return [];
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildDiscordId },
            select: { id: true },
        });
        if (!guildConfig) return [];
        const profiles = await db.userProfile.findMany({
            where: { guildId: guildConfig.id, status: "ACTIVE" },
            select: {
                id: true,
                pseudoDofus: true,
                classe: true,
                metiers: true,
                user: { select: { name: true, image: true } },
            },
            take: 500,
        });
        const rows = collectGuildArtisans(profiles, label, options);
        cache.set(cacheKey, { rows, expiresAt: Date.now() + CACHE_TTL_MS });
        if (cache.size > 300) {
            const now = Date.now();
            for (const [key, entry] of cache) {
                if (entry.expiresAt <= now) cache.delete(key);
            }
            if (cache.size > 300) {
                const oldest = cache.keys().next().value;
                if (oldest !== undefined) cache.delete(oldest);
            }
        }
        return rows;
    } catch (error) {
        logger.warn("[guild-artisans] lecture impossible", { error: String(error) });
        return [];
    }
}
