"use server";
import { logger } from "@/lib/logger";

import { db } from "@/lib/prisma";
import { getUserContext } from "@/server/actions/user-actions";
import { redis } from "@/lib/redis";
import { GUILD_STATS_CACHE_TTL_SECONDS, guildStatsCacheKey } from "@/lib/guild-stats-cache";

// ============================================
// TYPES
// ============================================

export interface GuildRecord {
    label: string;
    value: string;
    icon: string;
}

interface RetentionGrowth {
    month: string;
    joins: number;
    leaves: number;
}

/**
 * Synthèse d'accueil — **seuls les champs lus par le dashboard** (B-3, 21/11/2026).
 * La page Stats Guilde étant supprimée, `getGuildStats` n'a plus à charger les
 * ~40 requêtes des anciens onglets : présence, progression Dofus, meilleur
 * record et évolution des membres du mois suffisent.
 *
 * La forme garde `records` / `retention.growth` pour rester compatible avec un
 * cache Redis écrit par une version précédente pendant son TTL de 3 min.
 */
export interface GuildStats {
    activeMembers: number;
    quests: {
        guildCompletionRate: number;
    };
    records: GuildRecord[];
    retention: {
        growth: RetentionGrowth[];
    };
}

// ============================================
// MAIN ACTION
// ============================================

export async function getGuildStats(guildId: string): Promise<{
    success: boolean;
    error?: string;
    stats?: GuildStats;
}> {
    // 1. Autorisation AVANT toute lecture — y compris le cache.
    //    Le cache est une accélération, pas une garde : servi avant l'auth, il laissait
    //    lire les statistiques d'une guilde au cache chaud sans en être membre (l'action
    //    est POST-able publiquement, seuls ses appelants internes sont authentifiés).
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) {
        return { success: false, error: "Non autorisé" };
    }

    const cacheKey = guildStatsCacheKey(guildId);

    // 2. Check Redis Cache (3 min — données de guilde, jamais personnelles ; B-3)
    try {
        const cached = await redis.get(cacheKey).catch(() => null);
        if (cached) {
            return { success: true, stats: JSON.parse(cached) as GuildStats };
        }
    } catch (e) {
        // Cache indisponible = simple ralentissement, pas un refus : mesure en `warn`.
        logger.warn("[Stats] Redis error:", e);
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, missionVitrineMode: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const vitrineMode = guildConfig.missionVitrineMode || false;
        const internalGuildId = guildConfig.id;
        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

        const [
            activeMembers,
            completions,
            topXpMember,
            oldestMember,
            monthJoins,
            monthLeaves,
        ] = await Promise.all([
            db.userProfile.count({
                where: { guildId: internalGuildId, status: "ACTIVE" },
            }),
            // Même périmètre qu'avant : moyenne des 10 profils les plus avancés.
            db.playerDofusProgress.groupBy({
                by: ["profileId"],
                where: { guildId: internalGuildId },
                _avg: { completionPercent: true },
                orderBy: { _avg: { completionPercent: "desc" } },
                take: 10,
            }),
            // Vitrine : on ne lit même pas le meilleur XP (information de progression).
            vitrineMode
                ? Promise.resolve(null)
                : db.userProfile.findFirst({
                    where: { guildId: internalGuildId, status: "ACTIVE" },
                    orderBy: { xp: "desc" },
                    select: { discordNickname: true, pseudoDofus: true, xp: true, user: { select: { name: true } } },
                }),
            db.userProfile.findFirst({
                where: { guildId: internalGuildId, status: "ACTIVE", discordJoinedAt: { not: null } },
                orderBy: { discordJoinedAt: "asc" },
                select: { discordNickname: true, pseudoDofus: true, discordJoinedAt: true, user: { select: { name: true } } },
            }),
            db.userProfile.count({
                where: { guildId: internalGuildId, createdAt: { gte: monthStart } },
            }),
            db.userProfile.count({
                where: { guildId: internalGuildId, archivedAt: { gte: monthStart } },
            }),
        ]);

        const guildCompletionRate = completions.length > 0
            ? Math.round(
                completions.reduce(
                    (acc, profile) => acc + (profile._avg.completionPercent || 0),
                    0,
                ) / completions.length,
            )
            : 0;

        const records: GuildRecord[] = [];
        if (topXpMember && !vitrineMode) {
            records.push({
                label: "Plus d'XP",
                value: `${getName(topXpMember)} — ${(topXpMember.xp || 0).toLocaleString("fr-FR")} XP`,
                icon: "crown",
            });
        }
        if (oldestMember?.discordJoinedAt) {
            const days = Math.floor(
                (Date.now() - oldestMember.discordJoinedAt.getTime()) / (1000 * 60 * 60 * 24),
            );
            records.push({
                label: "Doyen de la guilde",
                value: `${getName(oldestMember)} — ${days} jours`,
                icon: "timer",
            });
        }

        const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
        const stats: GuildStats = {
            activeMembers,
            quests: {
                guildCompletionRate,
            },
            records,
            retention: {
                growth: [{ month, joins: monthJoins, leaves: monthLeaves }],
            },
        };

        await redis.set(cacheKey, JSON.stringify(stats), "EX", GUILD_STATS_CACHE_TTL_SECONDS).catch(() => {});

        return {
            success: true,
            stats,
        };
    } catch (error) {
        logger.error("[getGuildStats] Error:", error);
        return { success: false, error: "Erreur lors du chargement des statistiques" };
    }
}

function getName(p: { discordNickname?: string | null; pseudoDofus?: string | null; user?: { name?: string | null } | null }): string {
    return p.discordNickname || p.pseudoDofus || p.user?.name || "Inconnu";
}
