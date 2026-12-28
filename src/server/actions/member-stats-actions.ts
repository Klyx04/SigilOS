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
            select: {
                id: true,
                missionVitrineMode: true,
                modules: {
                    select: {
                        missions: true,
                        donjons: true,
                        calendar: true,
                        songes: true,
                        polls: true,
                        services: true,
                        ocre: true,
                        marche: true,
                    },
                },
            },
        });
        if (!guild) return { success: false, error: "Guilde introuvable" };

        const mods = guild.modules;
        const vitrineMode = Boolean(guild.missionVitrineMode);
        const missionsActive = (mods?.missions ?? true) && !vitrineMode;
        const donjonsActive = mods?.donjons ?? true;
        const calendarActive = mods?.calendar ?? true;
        const songesActive = mods?.songes ?? true;
        const pollsActive = mods?.polls ?? true;
        const servicesActive = mods?.services ?? true;
        const ocreActive = mods?.ocre ?? true;
        const marketActive = mods?.marche ?? false;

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
                    services: null,
                    ocreTrades: null,
                    marketListings: null,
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
            servicesProvided,
            servicesRequested,
            ocreSent,
            ocreReceived,
            marketListings,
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
            donjonsActive
                ? db.djSearchPost.count({
                      where: {
                          guildId: guild.id,
                          profileId: profile.id,
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            donjonsActive
                ? db.djSearchParticipant.count({
                      where: {
                          profileId: profile.id,
                          post: { guildId: guild.id },
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            calendarActive
                ? db.guildEvent.count({
                      where: {
                          guildId: guild.id,
                          creatorId: profile.userId,
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            calendarActive
                ? db.eventParticipant.count({
                      where: {
                          userId: profile.userId,
                          event: { guildId: guild.id },
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            songesActive
                ? db.dreamRunMember.count({
                      where: {
                          userId: profile.userId,
                          run: { guildId: guild.id },
                          ...(sinceFilter ? { joinedAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            pollsActive
                ? db.pollVote.count({
                      where: {
                          voterId: profile.id,
                          option: { poll: { guildId: guild.id } },
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            pollsActive
                ? db.postDatePollVote.count({
                      where: {
                          voterProfileId: profile.id,
                          option: { poll: { guildId: guild.id } },
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            pollsActive
                ? db.discordPollVote.count({
                      where: {
                          voterProfileId: profile.id,
                          option: { poll: { guildId: guild.id } },
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            servicesActive
                ? db.guildLoan.count({
                      where: {
                          guildId: guild.id,
                          lenderId: profile.id,
                          ...(sinceFilter ? { lentAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            servicesActive
                ? db.guildLoan.count({
                      where: {
                          guildId: guild.id,
                          borrowerId: profile.id,
                          ...(sinceFilter ? { lentAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            servicesActive
                ? db.serviceRequest.count({
                      where: {
                          guildId: guild.id,
                          providerProfileId: profile.id,
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            servicesActive
                ? db.serviceRequest.count({
                      where: {
                          guildId: guild.id,
                          clientProfileId: profile.id,
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            ocreActive
                ? db.ocreTradeRequest.count({
                      where: {
                          guildId: guild.id,
                          requesterId: profile.id,
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            ocreActive
                ? db.ocreTradeRequest.count({
                      where: {
                          guildId: guild.id,
                          targetId: profile.id,
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            marketActive
                ? db.marketListing.count({
                      where: {
                          guildId: guild.id,
                          profileId: profile.id,
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            missionsActive
                ? db.kamaDonation.aggregate({
                      where: {
                          guildId: guild.id,
                          profileId: profile.id,
                          status: "VALIDATED",
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                      _count: { _all: true },
                      _sum: { amount: true },
                  })
                : Promise.resolve(null),
            missionsActive
                ? db.achievementSubmission.count({
                      where: {
                          guildId: guild.id,
                          profileId: profile.id,
                          status: "VALIDATED",
                          ...(sinceFilter ? { createdAt: sinceFilter } : {}),
                      },
                  })
                : Promise.resolve(null),
            calendarActive && canViewRaidPresence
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
                    xp: missionsActive ? profile.xp : null,
                    contributionPoints: profile.contributionPoints,
                    guildatons: missionsActive ? profile.guildatons : null,
                    achievementPoints: profile.successPoints ?? profile.achievementPoints ?? 0,
                    entraidePoints: profile.entraidePoints > 0 ? profile.entraidePoints : null,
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
                dj: donjonsActive ? { created: djCreated ?? 0, joined: djJoined ?? 0 } : null,
                events: calendarActive ? { created: eventsCreated ?? 0, joined: eventsJoined ?? 0 } : null,
                dreamRunsJoined: songesActive ? (dreamRunsJoined ?? 0) : null,
                polls: pollsActive
                    ? {
                          classic: classicPollVotes ?? 0,
                          postDates: postDatePollVotes ?? 0,
                          discordPolls: discordPollVotes ?? 0,
                          total: summarizeMemberPollVotes({
                              classic: classicPollVotes ?? 0,
                              postDates: postDatePollVotes ?? 0,
                              discordPolls: discordPollVotes ?? 0,
                          }),
                      }
                    : null,
                loans: servicesActive ? { given: loansGiven ?? 0, received: loansReceived ?? 0 } : null,
                services: servicesActive ? { provided: servicesProvided ?? 0, requested: servicesRequested ?? 0 } : null,
                ocreTrades: ocreActive ? { sent: ocreSent ?? 0, received: ocreReceived ?? 0 } : null,
                marketListings: marketActive ? (marketListings ?? 0) : null,
                kamaDonations:
                    missionsActive && kamaAgg
                        ? {
                              count: kamaAgg._count._all,
                              totalAmount: kamaAgg._sum.amount ?? 0,
                          }
                        : null,
                achievementSubmissions: missionsActive ? (achievementSubmissions ?? 0) : null,
                raidPresence,
            },
        };
    } catch (error) {
        logger.error("[getMemberActivityReport]", error);
        return { success: false, error: "Statistiques indisponibles" };
    }
}
