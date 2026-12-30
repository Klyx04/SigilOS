"use server";

import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { getUserContext } from "@/server/actions/user-actions";
import {
    buildClassDistribution,
    buildMonthlyGrowth,
    buildWeeklyActivity,
    formatVoiceHours,
    summarizeGroupFill,
    type DashboardClassShare,
    type DashboardMonthlyGrowth,
    type DashboardWeeklyActivity,
} from "@/lib/dashboard-kpi";
import { applyGodLocks, normalizeGodLocks } from "@/lib/module-lock";
import { DEFAULT_MODULES, type ModuleKey } from "@/lib/module-types";
import { getPlatformModuleState } from "@/server/platform-module-state";

export type DashboardKpis = {
    generatedAt: string;
    vitrineMode: boolean;
    missionsEnabled: boolean;
    questsEnabled: boolean;
    successesEnabled: boolean;
    pollsEnabled: boolean;
    calendarEnabled: boolean;
    members: {
        active: number;
        joinsMonth: number;
        leavesMonth: number;
        retentionRate: number;
        onVacation: number;
        vacations: { name: string; start: string; end: string | null; image: string | null; reason?: string | null }[];
        trialsRunning: number;
        trialsExpired: number;
        growth: DashboardMonthlyGrowth[];
        avgSeniorityDays: number;
        membersOverYear: number;
        membersOverYearShare: number;
        joins6m: number;
        leaves6m: number;
        net6m: number;
    };
    progression: {
        dofusCompletionRate: number;
        successesMonth: number;
        classes: { total: number; entries: DashboardClassShare[] };
    };
    activity: {
        upcomingEvents: number;
        nextEvent: { title: string; startDate: string; participants: number; maxParticipants: number | null } | null;
        activeGroups: number;
        groupFillRate: number;
        pollsActive: number;
        discordMessagesTotal: number;
        discordVoiceHours: string;
        discordActive7d: number;
        discordActiveMessages7d: number;
        discordActiveVoice7d: number;
        discordPresenceRate: number;
        discordMessagesPerActive: number;
        discordVoiceSecondsPerActive: number;
        guildActivity7d: number;
        weeklyActivity: DashboardWeeklyActivity[];
    };
    records: {
        topXp: { name: string; value: number } | null;
        oldest: { name: string; days: number } | null;
        recentMembers: { name: string; joinedAt: string; image: string | null }[];
    };
};

function displayName(p: {
    pseudoDofus?: string | null;
    discordNickname?: string | null;
    user?: { name?: string | null } | null;
}): string {
    return p.pseudoDofus || p.discordNickname || p.user?.name || "Inconnu";
}

/**
 * KPI complets du dashboard — **staff uniquement** (demande 27/12/2026).
 * La garde est appliquée AVANT toute lecture en base ; un membre non staff
 * reçoit un refus explicite et aucune requête n'est lancée.
 */
export async function getDashboardKpis(guildId: string): Promise<{
    success: boolean;
    error?: string;
    data?: DashboardKpis;
}> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) {
        return { success: false, error: "Non authentifié" };
    }
    const isStaff = Boolean(ctx.isAdmin || ctx.canManageMembers || ctx.canViewAuditLogs);
    if (!isStaff) {
        return { success: false, error: "Accès réservé au staff" };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, missionVitrineMode: true, modules: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const internalGuildId = guildConfig.id;
        const vitrineMode = Boolean(guildConfig.missionVitrineMode);
        const platformState = await getPlatformModuleState().catch(() => ({ locks: [] as ModuleKey[], notices: {} }));
        const rawModules = guildConfig.modules === undefined
            ? { ...DEFAULT_MODULES, missions: true, quests: true, succes: true, polls: true, calendar: true }
            : guildConfig.modules;
        const effectiveModules = applyGodLocks(
            { ...DEFAULT_MODULES, ...(rawModules ?? {}) },
            [...normalizeGodLocks((rawModules as { disabledByGod?: unknown } | null)?.disabledByGod), ...platformState.locks],
        );
        const moduleOn = (key: ModuleKey) => effectiveModules[key] !== false;
        const missionsEnabled = moduleOn("missions");
        const questsEnabled = moduleOn("quests");
        const successesEnabled = moduleOn("succes");
        const pollsEnabled = moduleOn("polls");
        const calendarEnabled = moduleOn("calendar");
        const now = new Date();
        const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
        const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

        const [
            profiles,
            topXpMember,
            discordActivityRows,
            dofusTop,
            successesMonth,
            upcomingEvents,
            djPosts,
            dreamRunsCount,
            pollsActive,
            discordAggregate,
            discordActive7d,
            discordActiveMessages7d,
            discordActiveVoice7d,
            guildActivity,
        ] = await Promise.all([
            db.userProfile.findMany({
                where: { guildId: internalGuildId },
                select: {
                    id: true,
                    createdAt: true,
                    guildJoinedAt: true,
                    discordJoinedAt: true,
                    archivedAt: true,
                    archiveReason: true,
                    status: true,
                    classe: true,
                    pseudoDofus: true,
                    discordNickname: true,
                    user: {
                        select: {
                            name: true,
                            image: true,
                            accounts: { where: { provider: "discord" }, select: { providerAccountId: true } },
                        },
                    },
                    trialValidated: true,
                    trialEndsAt: true,
                    vacationStart: true,
                    vacationEnd: true,
                    vacationReason: true,
                    absences: {
                        where: {
                            startDate: { lte: now },
                            OR: [{ endDate: null }, { endDate: { gte: now } }],
                        },
                        orderBy: { startDate: "asc" },
                        select: { id: true, startDate: true, endDate: true, reason: true, visibility: true },
                    },
                },
            }),
            vitrineMode
                ? Promise.resolve(null)
                : db.userProfile.findFirst({
                      where: { guildId: internalGuildId, status: "ACTIVE" },
                      orderBy: { xp: "desc" },
                      select: {
                          pseudoDofus: true,
                          discordNickname: true,
                          xp: true,
                          user: { select: { name: true } },
                      },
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
            db.achievementSubmission.count({
                where: {
                    guildId: internalGuildId,
                    status: "VALIDATED",
                    validatedAt: { gte: monthStart },
                },
            }),
            db.guildEvent.findMany({
                where: {
                    guildId: internalGuildId,
                    status: "PUBLISHED",
                    endDate: { gte: now },
                },
                orderBy: { startDate: "asc" },
                take: 8,
                select: {
                    id: true,
                    title: true,
                    type: true,
                    startDate: true,
                    maxParticipants: true,
                    _count: { select: { participants: true } },
                },
            }),
            db.djSearchPost.findMany({
                where: {
                    guildId: internalGuildId,
                    status: { in: ["OPEN", "FULL"] },
                },
                select: {
                    id: true,
                    maxMembers: true,
                    participants: { where: { status: "ACCEPTED" }, select: { id: true } },
                },
            }),
            db.dreamRun.count({
                where: {
                    guildId: guildConfig.discordGuildId ?? guildId,
                    status: { in: ["RECRUITING", "IN_PROGRESS"] },
                },
            }),
            db.poll.count({ where: { guildId: internalGuildId, status: "ACTIVE" } }),
            db.discordMemberActivity.aggregate({
                where: { guildId: internalGuildId, leftDiscordAt: null },
                _sum: { messagesTotal: true, voiceSecondsTotal: true },
            }),
            db.discordMemberActivity.count({
                where: {
                    guildId: internalGuildId,
                    leftDiscordAt: null,
                    OR: [{ lastMessageAt: { gte: weekAgo } }, { lastVoiceAt: { gte: weekAgo } }],
                },
            }),
            db.discordMemberActivity.count({
                where: { guildId: internalGuildId, leftDiscordAt: null, lastMessageAt: { gte: weekAgo } },
            }),
            db.discordMemberActivity.count({
                where: { guildId: internalGuildId, leftDiscordAt: null, lastVoiceAt: { gte: weekAgo } },
            }),
            db.guildActivity.findMany({
                where: { guildId: internalGuildId, createdAt: { gte: weekAgo } },
                select: { createdAt: true },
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
                // Un archivage volontaire (« mise en sommeil ») n'est pas un départ de guilde.
                const fallbackLeave =
                    !alreadyTrackedAsDiscordLeave && p.status !== "ACTIVE" && p.archiveReason !== "USER_LEAVE"
                        ? p.archivedAt
                        : null;
                return { joinedAt: arrivalDate(p), createdAt: p.createdAt, archivedAt: fallbackLeave };
            }),
            now,
            6,
            { extraLeaves: discordLeaves },
        );
        const currentMonth = growth[growth.length - 1];
        const archivedCount = profiles.filter((p) => Boolean(p.archivedAt)).length;
        const trialRunning = activeProfiles.filter((p) => !p.trialValidated).length;
        const trialExpired = activeProfiles.filter(
            (p) => !p.trialValidated && p.trialEndsAt !== null && new Date(p.trialEndsAt) < now,
        ).length;
        const isActivePeriod = (startValue: Date | string, endValue: Date | string | null | undefined) => {
            const start = new Date(startValue);
            if (Number.isNaN(start.getTime()) || start > now) return false;
            if (!endValue) return true;
            const end = new Date(endValue);
            return !Number.isNaN(end.getTime()) && end >= now;
        };
        const vacations = activeProfiles
            .flatMap((p) => {
                const absences = p.absences ?? [];
                if (absences.length > 0) {
                    return absences
                        .filter((absence) => isActivePeriod(absence.startDate, absence.endDate))
                        .map((absence) => ({
                            name: displayName(p),
                            start: new Date(absence.startDate).toISOString(),
                            end: absence.endDate ? new Date(absence.endDate).toISOString() : null,
                            image: p.user?.image ?? null,
                            reason: absence.visibility === "PRIVATE" ? null : (absence.reason ?? null),
                        }));
                }
                if (!p.vacationStart || !isActivePeriod(p.vacationStart, p.vacationEnd)) return [];
                return [{
                    name: displayName(p),
                    start: new Date(p.vacationStart).toISOString(),
                    end: p.vacationEnd ? new Date(p.vacationEnd).toISOString() : null,
                    image: p.user?.image ?? null,
                    reason: p.vacationReason ?? null,
                }];
            })
            .sort((a, b) => a.start.localeCompare(b.start));
        const onVacation = vacations.length;

        const nowMs = now.getTime();
        const DAY_MS = 86_400_000;
        const seniorityDays = activeProfiles.map((p) => {
            const joined = new Date(arrivalDate(p)).getTime();
            return Number.isFinite(joined) ? Math.max(0, Math.floor((nowMs - joined) / DAY_MS)) : 0;
        });
        const avgSeniorityDays =
            seniorityDays.length > 0
                ? Math.round(seniorityDays.reduce((sum, days) => sum + days, 0) / seniorityDays.length)
                : 0;
        const membersOverYear = seniorityDays.filter((days) => days >= 365).length;
        const membersOverYearShare =
            activeProfiles.length > 0 ? Math.round((membersOverYear / activeProfiles.length) * 100) : 0;
        const joins6m = growth.reduce((sum, month) => sum + month.joins, 0);
        const leaves6m = growth.reduce((sum, month) => sum + month.leaves, 0);
        const net6m = joins6m - leaves6m;

        const activeIds = new Set(activeProfiles.map((p) => p.id).filter(Boolean));
        const progressRows = activeIds.size > 0
            ? dofusTop.filter((row) => activeIds.has(row.profileId))
            : dofusTop;
        const dofusCompletionRate =
            progressRows.length > 0
                ? Math.round(
                      progressRows.reduce((sum, row) => sum + (row._avg.completionPercent ?? 0), 0) / progressRows.length,
                  )
                : 0;

        const fill = summarizeGroupFill(
            djPosts.map((post) => ({
                participantsCount: post.participants?.length ?? 0,
                maxMembers: post.maxMembers,
            })),
        );

        const aggregateSum = discordAggregate?._sum;
        const discordMessagesTotal = aggregateSum?.messagesTotal ?? 0;
        const discordVoiceSeconds = aggregateSum?.voiceSecondsTotal ?? 0;
        const activeCount = activeProfiles.length;
        const discordPresenceRate =
            activeCount > 0 ? Math.min(100, Math.round((discordActive7d / activeCount) * 100)) : 0;
        const discordMessagesPerActive = activeCount > 0 ? Math.round(discordMessagesTotal / activeCount) : 0;
        const discordVoiceSecondsPerActive = activeCount > 0 ? Math.round(discordVoiceSeconds / activeCount) : 0;
        const weeklyActivity = buildWeeklyActivity(guildActivity, now);
        const nextEvent = upcomingEvents[0]
            ? {
                  title: upcomingEvents[0].title,
                  startDate: new Date(upcomingEvents[0].startDate).toISOString(),
                  participants: upcomingEvents[0]._count?.participants ?? 0,
                  maxParticipants: upcomingEvents[0].maxParticipants ?? null,
              }
            : null;

        const oldestProfile = activeProfiles.reduce<(typeof activeProfiles)[number] | null>((oldest, profile) => {
            if (!oldest) return profile;
            return new Date(arrivalDate(profile)).getTime() < new Date(arrivalDate(oldest)).getTime() ? profile : oldest;
        }, null);
        const oldestDays = oldestProfile
            ? Math.max(0, Math.floor((now.getTime() - new Date(arrivalDate(oldestProfile)).getTime()) / 86_400_000))
            : null;
        const recentMembers = [...activeProfiles]
            .sort((a, b) => new Date(arrivalDate(b)).getTime() - new Date(arrivalDate(a)).getTime())
            .slice(0, 4)
            .map((member) => ({
                name: displayName(member),
                joinedAt: new Date(arrivalDate(member)).toISOString(),
                image: member.user?.image ?? null,
            }));

        return {
            success: true,
            data: {
                generatedAt: now.toISOString(),
                vitrineMode,
                missionsEnabled,
                questsEnabled,
                successesEnabled,
                pollsEnabled,
                calendarEnabled,
                members: {
                    active: activeProfiles.length,
                    joinsMonth: currentMonth?.joins ?? 0,
                    leavesMonth: currentMonth?.leaves ?? 0,
                    retentionRate:
                        activeProfiles.length + archivedCount > 0
                            ? Math.round((activeProfiles.length / (activeProfiles.length + archivedCount)) * 100)
                            : 0,
                    onVacation,
                    vacations,
                    trialsRunning: trialRunning,
                    trialsExpired: trialExpired,
                    growth,
                    avgSeniorityDays,
                    membersOverYear,
                    membersOverYearShare,
                    joins6m,
                    leaves6m,
                    net6m,
                },
                progression: {
                    dofusCompletionRate,
                    successesMonth,
                    classes: buildClassDistribution(
                        activeProfiles.map((p) => p.classe),
                        { max: 6 },
                    ),
                },
                activity: {
                    upcomingEvents: upcomingEvents.length,
                    nextEvent,
                    activeGroups: fill.activeGroups + dreamRunsCount,
                    groupFillRate: fill.fillRate,
                    pollsActive,
                    discordMessagesTotal,
                    discordVoiceHours: formatVoiceHours(discordVoiceSeconds),
                    discordActive7d,
                    discordActiveMessages7d,
                    discordActiveVoice7d,
                    discordPresenceRate,
                    discordMessagesPerActive,
                    discordVoiceSecondsPerActive,
                    guildActivity7d: weeklyActivity.reduce((sum, day) => sum + day.count, 0),
                    weeklyActivity,
                },
                records: {
                    topXp:
                        topXpMember && !vitrineMode && missionsEnabled
                            ? { name: displayName(topXpMember), value: topXpMember.xp ?? 0 }
                            : null,
                    oldest:
                        oldestProfile && oldestDays !== null
                            ? { name: displayName(oldestProfile), days: oldestDays }
                            : null,
                    recentMembers,
                },
            },
        };
    } catch (error) {
        logger.error("[getDashboardKpis]", error);
        return { success: false, error: "Statistiques indisponibles" };
    }
}
