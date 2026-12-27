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

export type DashboardKpis = {
    generatedAt: string;
    vitrineMode: boolean;
    members: {
        active: number;
        joinsMonth: number;
        leavesMonth: number;
        retentionRate: number;
        onVacation: number;
        trialsRunning: number;
        trialsExpired: number;
        growth: DashboardMonthlyGrowth[];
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
            select: { id: true, discordGuildId: true, missionVitrineMode: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const internalGuildId = guildConfig.id;
        const vitrineMode = Boolean(guildConfig.missionVitrineMode);
        const now = new Date();
        const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
        const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

        const [
            profiles,
            topXpMember,
            oldestMember,
            recentMembers,
            dofusTop,
            successesMonth,
            upcomingEvents,
            djPosts,
            dreamRunsCount,
            pollsActive,
            discordAggregate,
            discordActive7d,
            guildActivity,
        ] = await Promise.all([
            db.userProfile.findMany({
                where: { guildId: internalGuildId },
                select: {
                    createdAt: true,
                    archivedAt: true,
                    status: true,
                    classe: true,
                    trialValidated: true,
                    trialEndsAt: true,
                    vacationStart: true,
                    vacationEnd: true,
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
            db.userProfile.findFirst({
                where: { guildId: internalGuildId, status: "ACTIVE", discordJoinedAt: { not: null } },
                orderBy: { discordJoinedAt: "asc" },
                select: {
                    pseudoDofus: true,
                    discordNickname: true,
                    discordJoinedAt: true,
                    user: { select: { name: true } },
                },
            }),
            db.userProfile.findMany({
                where: { guildId: internalGuildId, status: "ACTIVE" },
                orderBy: { createdAt: "desc" },
                take: 4,
                select: {
                    createdAt: true,
                    pseudoDofus: true,
                    discordNickname: true,
                    user: { select: { name: true, image: true } },
                },
            }),
            db.playerDofusProgress.groupBy({
                by: ["profileId"],
                where: { guildId: internalGuildId },
                _avg: { completionPercent: true },
                orderBy: { _avg: { completionPercent: "desc" } },
                take: 10,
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
                where: { guildId: internalGuildId },
                _sum: { messagesTotal: true, voiceSecondsTotal: true },
            }),
            db.discordMemberActivity.count({
                where: {
                    guildId: internalGuildId,
                    OR: [{ lastMessageAt: { gte: weekAgo } }, { lastVoiceAt: { gte: weekAgo } }],
                },
            }),
            db.guildActivity.findMany({
                where: { guildId: internalGuildId, createdAt: { gte: weekAgo } },
                select: { createdAt: true },
            }),
        ]);

        const activeProfiles = profiles.filter((p) => p.status === "ACTIVE");
        const growth = buildMonthlyGrowth(profiles, now, 6);
        const currentMonth = growth[growth.length - 1];
        const archivedCount = profiles.filter((p) => Boolean(p.archivedAt)).length;
        const trialRunning = activeProfiles.filter((p) => !p.trialValidated).length;
        const trialExpired = activeProfiles.filter(
            (p) => !p.trialValidated && p.trialEndsAt !== null && new Date(p.trialEndsAt) < now,
        ).length;
        const onVacation = activeProfiles.filter((p) => {
            if (!p.vacationStart) return false;
            const start = new Date(p.vacationStart);
            if (Number.isNaN(start.getTime()) || start > now) return false;
            if (!p.vacationEnd) return true;
            const end = new Date(p.vacationEnd);
            return !Number.isNaN(end.getTime()) && end >= now;
        }).length;

        const dofusCompletionRate =
            dofusTop.length > 0
                ? Math.round(
                      dofusTop.reduce((sum, row) => sum + (row._avg.completionPercent ?? 0), 0) / dofusTop.length,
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
        const weeklyActivity = buildWeeklyActivity(guildActivity, now);
        const nextEvent = upcomingEvents[0]
            ? {
                  title: upcomingEvents[0].title,
                  startDate: new Date(upcomingEvents[0].startDate).toISOString(),
                  participants: upcomingEvents[0]._count?.participants ?? 0,
                  maxParticipants: upcomingEvents[0].maxParticipants ?? null,
              }
            : null;

        const oldestDays =
            oldestMember?.discordJoinedAt
                ? Math.max(0, Math.floor((now.getTime() - new Date(oldestMember.discordJoinedAt).getTime()) / 86_400_000))
                : null;

        return {
            success: true,
            data: {
                generatedAt: now.toISOString(),
                vitrineMode,
                members: {
                    active: activeProfiles.length,
                    joinsMonth: currentMonth?.joins ?? 0,
                    leavesMonth: currentMonth?.leaves ?? 0,
                    retentionRate:
                        activeProfiles.length + archivedCount > 0
                            ? Math.round((activeProfiles.length / (activeProfiles.length + archivedCount)) * 100)
                            : 0,
                    onVacation,
                    trialsRunning: trialRunning,
                    trialsExpired: trialExpired,
                    growth,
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
                    guildActivity7d: weeklyActivity.reduce((sum, day) => sum + day.count, 0),
                    weeklyActivity,
                },
                records: {
                    topXp:
                        topXpMember && !vitrineMode
                            ? { name: displayName(topXpMember), value: topXpMember.xp ?? 0 }
                            : null,
                    oldest:
                        oldestMember && oldestDays !== null
                            ? { name: displayName(oldestMember), days: oldestDays }
                            : null,
                    recentMembers: recentMembers.map((member) => ({
                        name: displayName(member),
                        joinedAt: new Date(member.createdAt).toISOString(),
                        image: member.user?.image ?? null,
                    })),
                },
            },
        };
    } catch (error) {
        logger.error("[getDashboardKpis]", error);
        return { success: false, error: "Statistiques indisponibles" };
    }
}
