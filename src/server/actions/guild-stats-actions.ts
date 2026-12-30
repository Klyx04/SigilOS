"use server";
import { logger } from "@/lib/logger";

import { db } from "@/lib/prisma";
import { getUserContext } from "@/server/actions/user-actions";
import { redis } from "@/lib/redis";
import { GUILD_STATS_CACHE_TTL_SECONDS, guildStatsCacheKey } from "@/lib/guild-stats-cache";
import { buildMonthlyGrowth } from "@/lib/dashboard-kpi";
import { applyGodLocks, normalizeGodLocks } from "@/lib/module-lock";
import { DEFAULT_MODULES, type ModuleKey } from "@/lib/module-types";
import { getPlatformModuleState } from "@/server/platform-module-state";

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
 * Les règles sont les mêmes que le tableau KPI staff : arrivées sur la date
 * d'entrée réelle (`guildJoinedAt ?? discordJoinedAt ?? createdAt`), départs
 * Discord suivis + profils archivés (hors mise en sommeil volontaire), moyenne
 * Dofus sur les profils actifs, et KPI de module masqués s'il est éteint.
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

export async function getGuildStats(guildId: string): Promise<{
    success: boolean;
    error?: string;
    stats?: GuildStats;
}> {
    // 1. Autorisation AVANT toute lecture — y compris le cache.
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
        logger.warn("[Stats] Redis error:", e);
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, missionVitrineMode: true, modules: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const vitrineMode = guildConfig.missionVitrineMode || false;
        const internalGuildId = guildConfig.id;
        const platformState = await getPlatformModuleState().catch(() => ({ locks: [] as ModuleKey[], notices: {} }));
        const rawModules = guildConfig.modules === undefined
            ? { ...DEFAULT_MODULES, missions: true, quests: true, succes: true, polls: true, calendar: true }
            : guildConfig.modules;
        const effectiveModules = applyGodLocks(
            { ...DEFAULT_MODULES, ...(rawModules ?? {}) },
            [...normalizeGodLocks((rawModules as { disabledByGod?: unknown } | null)?.disabledByGod), ...platformState.locks],
        );
        const missionsEnabled = effectiveModules.missions !== false;
        const questsEnabled = effectiveModules.quests !== false;
        const now = new Date();

        const [profiles, topXpMember, discordActivityRows, completions] = await Promise.all([
            db.userProfile.findMany({
                where: { guildId: internalGuildId },
                select: {
                    id: true,
                    status: true,
                    createdAt: true,
                    guildJoinedAt: true,
                    discordJoinedAt: true,
                    archivedAt: true,
                    archiveReason: true,
                    pseudoDofus: true,
                    discordNickname: true,
                    user: {
                        select: {
                            name: true,
                            accounts: { where: { provider: "discord" }, select: { providerAccountId: true } },
                        },
                    },
                },
            }),
            vitrineMode || !missionsEnabled
                ? Promise.resolve(null)
                : db.userProfile.findFirst({
                    where: { guildId: internalGuildId, status: "ACTIVE" },
                    orderBy: { xp: "desc" },
                    select: { discordNickname: true, pseudoDofus: true, xp: true, user: { select: { name: true } } },
                }),
            db.discordMemberActivity.findMany({
                where: { guildId: internalGuildId },
                select: { discordId: true, leftDiscordAt: true },
            }),
            db.playerDofusProgress.groupBy({
                by: ["profileId"],
                where: { guildId: internalGuildId },
                _avg: { completionPercent: true },
            }),
        ]);

        const activeProfiles = profiles.filter((p) => p.status === "ACTIVE");
        const arrivalDate = (p: {
            guildJoinedAt?: Date | string | null;
            discordJoinedAt?: Date | string | null;
            createdAt: Date | string;
        }) => p.guildJoinedAt ?? p.discordJoinedAt ?? p.createdAt;

        const discordLeaves = discordActivityRows
            .map((row) => row.leftDiscordAt)
            .filter((value): value is Date => value instanceof Date && !Number.isNaN(value.getTime()));
        const activityLeftDiscordIds = new Set(
            discordActivityRows.filter((row) => row.leftDiscordAt).map((row) => row.discordId),
        );
        const growth = buildMonthlyGrowth(
            profiles.map((p) => {
                const discordId = p.user?.accounts?.[0]?.providerAccountId;
                const alreadyTrackedAsDiscordLeave = !!discordId && activityLeftDiscordIds.has(discordId);
                const fallbackLeave =
                    !alreadyTrackedAsDiscordLeave && p.status !== "ACTIVE" && p.archiveReason !== "USER_LEAVE"
                        ? p.archivedAt
                        : null;
                return { joinedAt: arrivalDate(p), createdAt: p.createdAt, archivedAt: fallbackLeave };
            }),
            now,
            1,
            { extraLeaves: discordLeaves },
        );
        const currentMonth = growth[growth.length - 1];

        const activeIds = new Set(activeProfiles.map((p) => p.id).filter(Boolean));
        const progressRows = activeIds.size > 0 ? completions.filter((row) => activeIds.has(row.profileId)) : completions;
        const guildCompletionRate = progressRows.length > 0
            ? Math.round(
                progressRows.reduce(
                    (acc, profile) => acc + (profile._avg.completionPercent || 0),
                    0,
                ) / progressRows.length,
            )
            : 0;

        const oldestProfile = activeProfiles.reduce<(typeof activeProfiles)[number] | null>((oldest, profile) => {
            if (!oldest) return profile;
            return new Date(arrivalDate(profile)).getTime() < new Date(arrivalDate(oldest)).getTime() ? profile : oldest;
        }, null);
        const oldestDays = oldestProfile
            ? Math.max(0, Math.floor((now.getTime() - new Date(arrivalDate(oldestProfile)).getTime()) / 86_400_000))
            : null;

        const records: GuildRecord[] = [];
        if (topXpMember && !vitrineMode && missionsEnabled) {
            records.push({
                label: "Plus d'XP",
                value: `${getName(topXpMember)} — ${(topXpMember.xp || 0).toLocaleString("fr-FR")} XP`,
                icon: "crown",
            });
        }
        if (oldestProfile && oldestDays !== null) {
            records.push({
                label: "Doyen de la guilde",
                value: `${getName(oldestProfile)} — ${oldestDays} jours`,
                icon: "timer",
            });
        }

        const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
        const stats: GuildStats = {
            activeMembers: activeProfiles.length,
            quests: {
                guildCompletionRate: questsEnabled ? guildCompletionRate : 0,
            },
            records,
            retention: {
                growth: [{ month, joins: currentMonth?.joins ?? 0, leaves: currentMonth?.leaves ?? 0 }],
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
