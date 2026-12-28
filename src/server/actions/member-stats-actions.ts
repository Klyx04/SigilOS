"use server";

import { z } from "zod";
import { auth } from "@/auth";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getUserContext } from "@/server/actions/user-actions";
import {
    memberStatsSinceDate,
    summarizeMemberPollVotes,
    type MemberActivityReport,
    type MemberStatsPeriod,
} from "@/lib/member-stats";

const subjectSchema = z
    .object({
        profileId: z.string().trim().min(1).max(64).nullable().optional(),
        discordId: z.string().trim().regex(/^\d{5,25}$/).nullable().optional(),
    })
    .refine((value) => Boolean(value.profileId || value.discordId), {
        message: "Membre cible manquant",
    });

const periodSchema = z.enum(["7d", "30d", "90d", "all"]).default("30d");

/**
 * Rapport d'activité consolidé d'un membre (staff uniquement, guilde cloisonnée).
 * Les présences raid restent réservées à `isAdmin || canManageRaid` (même garde
 * que l'onglet Présences).
 */
export async function getMemberActivityReport(
    guildId: string,
    rawSubject: unknown,
    rawPeriod: MemberStatsPeriod = "30d",
): Promise<{ success: boolean; error?: string; data?: MemberActivityReport }> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };
    if (!guildId) return { success: false, error: "Guilde manquante" };

    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember || (!ctx.isAdmin && !ctx.canManageMembers)) {
        return { success: false, error: "Accès réservé au staff" };
    }

    const parsedSubject = subjectSchema.safeParse(rawSubject);
    if (!parsedSubject.success) {
        return { success: false, error: parsedSubject.error.issues[0]?.message || "Membre invalide" };
    }
    const parsedPeriod = periodSchema.safeParse(rawPeriod);
    const period: MemberStatsPeriod = parsedPeriod.success ? parsedPeriod.data : "30d";
    const since = memberStatsSinceDate(period);
    const sinceFilter = since ? { gte: since } : undefined;
    const canViewRaidPresence = Boolean(ctx.isAdmin || ctx.canManageRaid);

    try {
        const guild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guild) return { success: false, error: "Guilde introuvable" };

        const { profileId, discordId } = parsedSubject.data;

        if (!profileId && discordId) {
            const activity = await db.discordMemberActivity.findUnique({
                where: { guildId_discordId: { guildId: guild.id, discordId } },
                select: {
                    messagesTotal: true,
                    voiceSecondsTotal: true,
                    firstSeenAt: true,
                    lastSeenAt: true,
                },
            });
            return {
                success: true,
                data: {
                    period,
                    sinceAt: since ? since.toISOString() : null,
                    source: "discordOnly",
                    lastSeenAt: null,
                    lastActivityAt: activity?.lastSeenAt ? activity.lastSeenAt.toISOString() : null,
                    counters: null,
                    discord: {
                        messagesTotal: activity?.messagesTotal ?? 0,
                        voiceMinutesTotal: activity ? Math.round(activity.voiceSecondsTotal / 60) : 0,
                        repliesTotal: null,
                        reactionsReceivedTotal: null,
                        streamMinutesTotal: null,
                        firstSeenAt: activity?.firstSeenAt ? activity.firstSeenAt.toISOString() : null,
                        lastSeenAt: activity?.lastSeenAt ? activity.lastSeenAt.toISOString() : null,
                    },
                    dj: null,
                    events: null,
                    dreamRunsJoined: null,
                    polls: null,
                    loans: null,
                    kamaDonations: null,
                    achievementSubmissions: null,
                    raidPresence: null,
                },
            };
        }

        const profile = await db.userProfile.findFirst({
            where: { id: profileId!, guildId: guild.id },
            select: {
                id: true,
                userId: true,
                xp: true,
                contributionPoints: true,
                guildatons: true,
                achievementPoints: true,
                successPoints: true,
                entraidePoints: true,
                discordVoiceTimeTotal: true,
                discordMessageCountTotal: true,
                discordRepliesTotal: true,
                discordReactionsReceivedTotal: true,
                discordVoiceStreamTimeTotal: true,
                lastSeen: true,
                lastActivityAt: true,
                user: {
                    select: {
                        accounts: {
                            where: { provider: "discord" },
                            select: { providerAccountId: true },
                            take: 1,
                        },
                    },
                },
            },
        });
        if (!profile) return { success: false, error: "Membre introuvable dans cette guilde" };

        const resolvedDiscordId = profile.user?.accounts?.[0]?.providerAccountId ?? discordId ?? null;

        const [
            memberActivity,
            djCreated,
            djJoined,
            eventsCreated,
            eventsJoined,
            dreamRunsJoined,
            classicPollVotes,
            postDatePollVotes,
            discordPollVotes,
            loansGiven,
            loansReceived,
            kamaAgg,
            achievementSubmissions,
            raidGroups,
        ] = await Promise.all([
            resolvedDiscordId
                ? db.discordMemberActivity.findUnique({
                      where: { guildId_discordId: { guildId: guild.id, discordId: resolvedDiscordId } },
                      select: {
                          messagesTotal: true,
                          voiceSecondsTotal: true,
                          firstSeenAt: true,
                          lastSeenAt: true,
                      },
                  })
                : Promise.resolve(null),
            db.djSearchPost.count({
                where: {
                    guildId: guild.id,
                    profileId: profile.id,
                    ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                },
            }),
            db.djSearchParticipant.count({
                where: {
                    profileId: profile.id,
                    post: { guildId: guild.id },
                    ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                },
            }),
            db.guildEvent.count({
                where: {
                    guildId: guild.id,
                    creatorId: profile.userId,
                    ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                },
            }),
            db.eventParticipant.count({
                where: {
                    userId: profile.userId,
                    event: { guildId: guild.id },
                    ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                },
            }),
            db.dreamRunMember.count({
                where: {
                    userId: profile.userId,
                    run: { guildId: guild.id },
                    ...(sinceFilter ? { joinedAt: sinceFilter } : {}),
                },
            }),
            db.pollVote.count({
                where: {
                    voterId: profile.id,
                    option: { poll: { guildId: guild.id } },
                    ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                },
            }),
            db.postDatePollVote.count({
                where: {
                    voterProfileId: profile.id,
                    option: { poll: { guildId: guild.id } },
                    ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                },
            }),
            db.discordPollVote.count({
                where: {
                    voterProfileId: profile.id,
                    option: { poll: { guildId: guild.id } },
                    ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                },
            }),
            db.guildLoan.count({
                where: {
                    guildId: guild.id,
                    lenderId: profile.id,
                    ...(sinceFilter ? { lentAt: sinceFilter } : {}),
                },
            }),
            db.guildLoan.count({
                where: {
                    guildId: guild.id,
                    borrowerId: profile.id,
                    ...(sinceFilter ? { lentAt: sinceFilter } : {}),
                },
            }),
            db.kamaDonation.aggregate({
                where: {
                    guildId: guild.id,
                    profileId: profile.id,
                    status: "VALIDATED",
                    ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                },
                _count: { _all: true },
                _sum: { amount: true },
            }),
            db.achievementSubmission.count({
                where: {
                    guildId: guild.id,
                    profileId: profile.id,
                    status: "VALIDATED",
                    ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                },
            }),
            canViewRaidPresence
                ? db.raidPresence.groupBy({
                      by: ["status"],
                      where: {
                          guildId: guild.id,
                          userId: profile.userId,
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                      _count: { _all: true },
                  })
                : Promise.resolve(null),
        ]);

        let raidPresence: MemberActivityReport["raidPresence"] = null;
        if (raidGroups) {
            const byStatus = new Map<string, number>();
            for (const row of raidGroups) {
                byStatus.set(row.status, row._count._all);
            }
            raidPresence = {
                present: byStatus.get("PRESENT") ?? 0,
                warned: byStatus.get("PREVENU") ?? 0,
                excused: byStatus.get("EXCUSE") ?? 0,
                noShow: byStatus.get("NO_SHOW") ?? 0,
            };
        }

        const voiceFromActivity = memberActivity ? Math.round(memberActivity.voiceSecondsTotal / 60) : 0;

        return {
            success: true,
            data: {
                period,
                sinceAt: since ? since.toISOString() : null,
                source: "profile",
                lastSeenAt: profile.lastSeen ? profile.lastSeen.toISOString() : null,
                lastActivityAt: profile.lastActivityAt ? profile.lastActivityAt.toISOString() : null,
                counters: {
                    xp: profile.xp,
                    contributionPoints: profile.contributionPoints,
                    guildatons: profile.guildatons,
                    achievementPoints: profile.successPoints ?? profile.achievementPoints ?? 0,
                    entraidePoints: profile.entraidePoints,
                },
                discord: {
                    messagesTotal: Math.max(profile.discordMessageCountTotal, memberActivity?.messagesTotal ?? 0),
                    voiceMinutesTotal: Math.max(profile.discordVoiceTimeTotal, voiceFromActivity),
                    repliesTotal: profile.discordRepliesTotal,
                    reactionsReceivedTotal: profile.discordReactionsReceivedTotal,
                    streamMinutesTotal: profile.discordVoiceStreamTimeTotal,
                    firstSeenAt: memberActivity?.firstSeenAt ? memberActivity.firstSeenAt.toISOString() : null,
                    lastSeenAt: memberActivity?.lastSeenAt ? memberActivity.lastSeenAt.toISOString() : null,
                },
                dj: { created: djCreated, joined: djJoined },
                events: { created: eventsCreated, joined: eventsJoined },
                dreamRunsJoined,
                polls: {
                    classic: classicPollVotes,
                    postDates: postDatePollVotes,
                    discordPolls: discordPollVotes,
                    total: summarizeMemberPollVotes({
                        classic: classicPollVotes,
                        postDates: postDatePollVotes,
                        discordPolls: discordPollVotes,
                    }),
                },
                loans: { given: loansGiven, received: loansReceived },
                kamaDonations: {
                    count: kamaAgg._count._all,
                    totalAmount: kamaAgg._sum.amount ?? 0,
                },
                achievementSubmissions,
                raidPresence,
            },
        };
    } catch (error) {
        logger.error("[getMemberActivityReport]", error);
        return { success: false, error: "Statistiques indisponibles" };
    }
}
