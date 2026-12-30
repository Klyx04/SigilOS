/**
 * Sondages de dates rattachés aux posts — service interne (sans `"use server"` :
 * jamais exposé au client). Le dashboard passe par
 * `src/server/actions/post-date-poll-actions.ts`, Discord par la route
 * d'interactions. Une seule source de vérité pour l'éligibilité, la publication
 * de l'embed, le vote, l'édition, la clôture et l'application de la date gagnante.
 */

import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getAppBaseUrl } from "@/lib/utils";
import {
    createThreadFromMessage,
    deleteChannelMessage,
    fetchChannel,
    sendChannelMessage,
    updateChannelMessage,
} from "@/server/discord";
import { getProgressBar, POLL_NUMBER_EMOJIS } from "@/server/polls/publish";
import { isDiscordSnowflake, isOutboxMessageId } from "@/lib/discord-ids";
import { DISCORD_DESCRIPTION_MAX, truncate } from "@/lib/discord/embed-limits";
import {
    POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH,
    POST_DATE_POLL_MIN_LEAD_MINUTES,
    POST_DATE_POLL_HORIZON_DAYS,
    POST_DATE_POLL_MAX_OPTIONS,
    POST_DATE_POLL_MIN_OPTIONS,
    buildPollMentionContent,
    canToggleMultipleVotes,
    canVoteOnPostDatePoll,
    computeAppliedPostDates,
    computePollWinners,
    isCalendarParticipantEligible,
    isDjParticipantEligible,
    normalizeDatePollOptions,
    resolveAvailablePollTargets,
    resolvePostPollExpiry,
    type PostPollSourceType,
} from "@/lib/polls/post-date-poll";
import { getMultiDungeons, isDjDungeonClosed, mergeMultiDungeonTargetDates } from "@/lib/dungeon-finder-utils";
import { isAgendaMirror } from "@/lib/agenda-mirror";
import { isKralamoureEvent } from "@/lib/calendar-event-images";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function postDatePollMessageKey(pollId: string): string {
    return `postdatepoll:msg:${pollId}`;
}

const POLL_INCLUDE = {
    guild: { select: { discordGuildId: true } },
    creator: {
        select: {
            id: true,
            userId: true,
            pseudoDofus: true,
            discordNickname: true,
            user: { select: { name: true, image: true } },
        },
    },
    event: {
        select: {
            id: true,
            title: true,
            type: true,
            creatorId: true,
            status: true,
            startDate: true,
            endDate: true,
            discordChannelId: true,
            discordMessageId: true,
            metadata: true,
        },
    },
    djPost: {
        select: {
            id: true,
            profileId: true,
            status: true,
            questName: true,
            dungeonsJson: true,
            discordChannelId: true,
            discordMessageId: true,
            dungeon: { select: { name: true } },
            profile: { select: { userId: true } },
        },
    },
    dreamRun: {
        select: {
            id: true,
            leaderId: true,
            status: true,
            difficulty: true,
            scheduledAt: true,
            discordChannelId: true,
            discordMessageId: true,
        },
    },
    options: {
        orderBy: { order: "asc" as const },
        include: {
            _count: { select: { votes: true } },
            votes: {
                orderBy: { createdAt: "asc" as const },
                take: 3,
                select: {
                    voter: {
                        select: {
                            pseudoDofus: true,
                            discordNickname: true,
                            user: { select: { name: true } },
                        },
                    },
                },
            },
        },
    },
} as const;

async function loadPollWithSource(pollId: string) {
    return (db as any).postDatePoll.findUnique({
        where: { id: pollId },
        include: POLL_INCLUDE,
    });
}

export interface PostDatePollSourceContext {
    type: PostPollSourceType;
    id: string;
    guildId: string;
    discordGuildId: string;
    title: string;
    creatorUserId: string;
    creatorProfileId: string;
    open: boolean;
    discordChannelId: string | null;
    discordMessageId: string | null;
    dashboardUrl: string;
    outboxMessageKey: string | null;
    dungeonIndex: number | null;
    dungeonLabel: string | null;
    eventStartDate: Date | null;
    eventEndDate: Date | null;
}

export function resolveSourceContextFromPoll(poll: any): PostDatePollSourceContext | null {
    if (!poll?.guild?.discordGuildId) return null;
    const discordGuildId = String(poll.guild.discordGuildId);

    if (poll.eventId && poll.event) {
        const event = poll.event;
        return {
            type: "CALENDAR_EVENT",
            id: event.id,
            guildId: poll.guildId,
            discordGuildId,
            title: event.title,
            creatorUserId: event.creatorId,
            creatorProfileId: "",
            open: event.status !== "CANCELLED" && event.status !== "COMPLETED",
            discordChannelId: event.discordChannelId ?? null,
            discordMessageId: event.discordMessageId ?? null,
            dashboardUrl: `/dashboard/${discordGuildId}/calendar?event=${event.id}`,
            outboxMessageKey: `calendar:msg:${event.id}`,
            dungeonIndex: null,
            dungeonLabel: null,
            eventStartDate: event.startDate ?? null,
            eventEndDate: event.endDate ?? null,
        };
    }

    if (poll.djPostId && poll.djPost) {
        const post = poll.djPost;
        const multi = getMultiDungeons(post.dungeonsJson);
        const dungeonIndex = poll.dungeonIndex ?? null;
        const dungeonLabel =
            dungeonIndex !== null && dungeonIndex !== undefined
                ? multi[dungeonIndex]?.name ?? null
                : post.dungeon?.name ?? null;
        return {
            type: "DJ_POST",
            id: post.id,
            guildId: poll.guildId,
            discordGuildId,
            title:
                post.questName ||
                dungeonLabel ||
                (multi.length > 0 ? "Session multi-donjons" : "Groupe"),
            creatorUserId: post.profile?.userId ?? poll.creator?.userId ?? "",
            creatorProfileId: post.profileId ?? "",
            open: post.status === "OPEN" || post.status === "FULL",
            discordChannelId: post.discordChannelId ?? null,
            discordMessageId: post.discordMessageId ?? null,
            dashboardUrl: `/dashboard/${discordGuildId}/donjons-et-quetes`,
            outboxMessageKey: null,
            dungeonIndex,
            dungeonLabel,
            eventStartDate: null,
            eventEndDate: null,
        };
    }

    if (poll.dreamRunId && poll.dreamRun) {
        const run = poll.dreamRun;
        return {
            type: "DREAM_RUN",
            id: run.id,
            guildId: poll.guildId,
            discordGuildId,
            title: `Run Songes ${String(run.difficulty ?? "").replace(/_/g, " ")}`.trim(),
            creatorUserId: run.leaderId,
            creatorProfileId: "",
            open: run.status === "RECRUITING" || run.status === "IN_PROGRESS",
            discordChannelId: run.discordChannelId ?? null,
            discordMessageId: run.discordMessageId ?? null,
            dashboardUrl: `/dashboard/${discordGuildId}/songes`,
            outboxMessageKey: null,
            dungeonIndex: null,
            dungeonLabel: null,
            eventStartDate: null,
            eventEndDate: null,
        };
    }

    return null;
}

export function sourceFilter(sourceType: PostPollSourceType, sourceId: string): Record<string, string> {
    if (sourceType === "CALENDAR_EVENT") return { eventId: sourceId };
    if (sourceType === "DJ_POST") return { djPostId: sourceId };
    return { dreamRunId: sourceId };
}

/** Crée le sondage de dates (et ses options) après validation pure. */
export async function createPostDatePollRecord(input: {
    guildId: string;
    creatorProfileId: string;
    sourceType: PostPollSourceType;
    sourceId: string;
    dungeonIndex?: number | null;
    label?: string | null;
    options: unknown;
    allowMultipleVotes?: boolean;
    mentionParticipants?: boolean;
    durationHours?: number | null;
    now?: Date;
}): Promise<{ ok: true; pollId: string } | { ok: false; error: string }> {
    const now = input.now ?? new Date();
    const normalized = normalizeDatePollOptions(input.options, now);
    if (!normalized.ok) return { ok: false, error: normalized.error };
    const expiresAt = resolvePostPollExpiry(now, input.durationHours, normalized.options);
    const sourceFields =
        input.sourceType === "CALENDAR_EVENT"
            ? { eventId: input.sourceId }
            : input.sourceType === "DJ_POST"
              ? { djPostId: input.sourceId }
              : { dreamRunId: input.sourceId };
    const targetDungeonIndex =
        input.sourceType === "DJ_POST" && input.dungeonIndex !== undefined && input.dungeonIndex !== null
            ? input.dungeonIndex
            : null;

    try {
        // Relance à la volée : clôture les sondages expirés de la même cible avant d'en créer un nouveau.
        const stalePolls = await (db as any).postDatePoll.findMany({
            where: {
                guildId: input.guildId,
                ...sourceFields,
                dungeonIndex: targetDungeonIndex,
                status: "ACTIVE",
                expiresAt: { lte: now },
            },
            select: { id: true },
        });
        for (const stale of stalePolls as Array<{ id: string }>) {
            await closePostDatePollInternal(stale.id, "CLOSED").catch(() => null);
        }

        // Un seul sondage actif à la fois par cible (garde serveur, même en cas de course).
        const activePoll = await (db as any).postDatePoll.findFirst({
            where: {
                guildId: input.guildId,
                ...sourceFields,
                dungeonIndex: targetDungeonIndex,
                status: "ACTIVE",
                expiresAt: { gt: now },
            },
            select: { id: true },
        });
        if (activePoll) {
            return { ok: false, error: "Un sondage de dates est déjà en cours pour ce post." };
        }

        const created = await (db as any).postDatePoll.create({
            data: {
                guildId: input.guildId,
                creatorProfileId: input.creatorProfileId,
                ...sourceFields,
                dungeonIndex: targetDungeonIndex,
                label: input.label ? String(input.label).trim().slice(0, 120) || null : null,
                allowMultipleVotes: Boolean(input.allowMultipleVotes),
                mentionParticipants: Boolean(input.mentionParticipants),
                status: "ACTIVE",
                expiresAt,
                options: {
                    create: normalized.options.map((option, index) => ({
                        startsAt: option.startsAt,
                        label: option.label,
                        order: index,
                    })),
                },
            },
            select: { id: true },
        });
        return { ok: true, pollId: created.id };
    } catch (error) {
        logger.error("[PostDatePoll] création en échec", { error: String(error) });
        return { ok: false, error: "Impossible de créer le sondage de dates." };
    }
}

function formatEmbedDate(date: Date): string {
    return `<t:${Math.floor(date.getTime() / 1000)}:F>`;
}

function voterName(voter: any): string {
    const p = voter?.pseudoDofus?.trim?.();
    const d = voter?.discordNickname?.trim?.();
    const u = voter?.user?.name?.trim?.();
    return p || d || u || "Membre";
}

export interface PostDatePollEmbedResult {
    embedTitle: string;
    embedColor: number;
    embedDescription: string;
    embedFooter: string;
    embedAuthor?: { name: string; iconUrl?: string };
    components: any[];
}

/** Construit l'embed et les boutons d'un sondage de dates (exporté pour les tests). */
export function buildPostDatePollEmbed(input: {
    poll: any;
    source: PostDatePollSourceContext;
    discordGuildId: string;
}): PostDatePollEmbedResult {
    const { poll, source, discordGuildId } = input;
    const appUrl = getAppBaseUrl();
    const active = poll.status === "ACTIVE";
    const options = (poll.options ?? []) as any[];
    const totalVotes = options.reduce((sum, o) => sum + (o._count?.votes ?? 0), 0);

    const labelSuffix = source.dungeonLabel ? ` · ${source.dungeonLabel}` : "";
    const embedTitle = `📅 Sondage de dates — ${source.title}${labelSuffix}`.slice(0, 256);

    const lines = options.map((option, index) => {
        const count = option._count?.votes ?? 0;
        const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
        const emoji = POLL_NUMBER_EMOJIS[index] || `${index + 1}.`;
        const label = option.label ? ` — **${option.label}**` : "";
        const voters = (option.votes ?? []).map((v: any) => voterName(v.voter));
        const more = count - voters.length;
        const votersLine =
            voters.length > 0
                ? `\n👥 *${voters.join(", ")}${more > 0 ? ` +${more} autres` : ""}*`
                : "";
        return `${emoji} ${formatEmbedDate(new Date(option.startsAt))}${label}\n${getProgressBar(pct, 10)} \`${pct}%\` (${count} vote${count !== 1 ? "s" : ""})${votersLine}`;
    });

    const parts: string[] = [];
    parts.push(`> 📌 **${source.title}**${source.dungeonLabel ? ` — ${source.dungeonLabel}` : ""}`);
    parts.push(`\n**📊 Dates proposées :**\n${lines.join("\n\n")}`);

    const metadata: string[] = [];
    if (poll.expiresAt) {
        metadata.push(`⏰ **Fin du vote** — ${formatEmbedDate(new Date(poll.expiresAt))} (<t:${Math.floor(new Date(poll.expiresAt).getTime() / 1000)}:R>)`);
    }
    metadata.push(poll.allowMultipleVotes ? "✅ **Votes multiples** — Autorisés" : "👆 **Vote unique** — Un seul choix");
    metadata.push("🎯 **Vote réservé aux inscrits**");
    if (poll.mentionParticipants) metadata.push("🔔 **Inscrits mentionnés**");

    if (!active) {
        metadata.push(poll.status === "CANCELLED" ? "🚫 **Sondage annulé**" : "🔒 **Sondage clôturé**");
    }
    parts.push(`\n---\n${metadata.join(" · ")}`);

    if (poll.appliedOptionId) {
        const applied = options.find((o) => o.id === poll.appliedOptionId);
        if (applied) {
            parts.push(`\n✅ **Date retenue :** ${formatEmbedDate(new Date(applied.startsAt))}${applied.label ? ` — **${applied.label}**` : ""}`);
        }
    } else if (!active) {
        const winners = computePollWinners(
            options.map((o) => ({
                id: o.id,
                startsAt: new Date(o.startsAt),
                votes: o._count?.votes ?? 0,
            })),
        );
        if (winners.length === 0) {
            parts.push("\n*Aucun vote enregistré.*");
        } else {
            const labels = winners.map((w) => formatEmbedDate(w.startsAt));
            parts.push(`\n🏆 **Gagnant${winners.length > 1 ? "s" : ""} :** ${labels.join(" · ")}`);
        }
    } else {
        parts.push("\n*👉 Clique sur le bouton correspondant à ton choix pour voter !*");
    }

    const components: any[] = [];
    if (active && options.length > 0) {
        const buttons = options.map((option, index) => ({
            type: 2,
            style: 1,
            label: String(option.label || `Date ${index + 1}`).slice(0, 75),
            emoji: { name: POLL_NUMBER_EMOJIS[index] || "📅" },
            custom_id: `datepoll:vote:${option.id}`,
        }));
        const rows: any[][] = [];
        for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
        for (const row of rows.slice(0, 4)) components.push({ type: 1, components: row });
        const linkButton = {
            type: 2,
            style: 5,
            label: "Voir le post sur SigilOS",
            url: `${appUrl}${source.dashboardUrl}`,
        };
        if (components.length < 5) {
            components.push({ type: 1, components: [linkButton] });
        } else {
            components[components.length - 1].components.push(linkButton);
        }
    } else {
        const linkButton = {
            type: 2,
            style: 5,
            label: "Voir le post sur SigilOS",
            url: `${appUrl}${source.dashboardUrl}`,
        };
        components.push({ type: 1, components: [linkButton] });
    }

    void discordGuildId;
    return {
        embedTitle,
        embedColor: active ? 0x3b82f6 : 0x64748b,
        embedDescription: truncate(parts.join("\n"), DISCORD_DESCRIPTION_MAX),
        embedFooter: "SigilOS • Sondage de dates",
        embedAuthor: {
            name: `Sondé par ${voterName(poll.creator)}`,
            iconUrl: poll.creator?.user?.image || undefined,
        },
        components,
    };
}

async function resolveOutboxSnowflake(stored: string | null | undefined, outboxKey?: string | null): Promise<string | null> {
    if (!stored) return null;
    if (isDiscordSnowflake(stored)) return stored;
    if (!isOutboxMessageId(stored) || !outboxKey) return null;
    try {
        const { redis } = await import("@/lib/redis");
        const resolved = await redis.get(outboxKey);
        return isDiscordSnowflake(resolved) ? resolved : null;
    } catch {
        return null;
    }
}

/**
 * Publie (ou met à jour) l'embed Discord d'un sondage de dates dans le fil/canal
 * du post. En salon textuel, un fil est créé sur le message du post (réutilisé
 * pour les sondages suivants du même post). Repli documenté si le fil ne peut pas
 * être créé : message dans le salon du post.
 */
export async function publishPostDatePollToDiscord(
    pollId: string,
): Promise<"sent" | "updated" | "skipped" | "unresolved" | "failed"> {
    try {
        const poll = await loadPollWithSource(pollId);
        if (!poll) return "skipped";
        if (poll.status === "CANCELLED") return "skipped";
        const source = resolveSourceContextFromPoll(poll);
        if (!source) return "skipped";
        if (!source.discordChannelId) return "skipped";

        const embed = buildPostDatePollEmbed({ poll, source, discordGuildId: source.discordGuildId });

        if (poll.discordMessageId && poll.discordChannelId) {
            const realMessageId = await resolveOutboxSnowflake(
                poll.discordMessageId,
                postDatePollMessageKey(poll.id),
            );
            if (!realMessageId) return "unresolved";
            const ok = await updateChannelMessage(poll.discordChannelId, realMessageId, "", {
                embedTitle: embed.embedTitle,
                embedColor: embed.embedColor,
                embedDescription: embed.embedDescription,
                embedFooter: embed.embedFooter,
                embedAuthor: embed.embedAuthor,
                components: embed.components,
            });
            if (!ok) return "failed";
            if (realMessageId !== poll.discordMessageId) {
                await (db as any).postDatePoll
                    .update({ where: { id: poll.id }, data: { discordMessageId: realMessageId } })
                    .catch(() => null);
            }
            return "updated";
        }

        let targetChannelId = source.discordChannelId;
        const postChannel = await fetchChannel(source.discordChannelId).catch(() => null);
        const postIsThread = Boolean(postChannel && [10, 11, 12].includes(postChannel.type));

        if (!postIsThread) {
            // Réutilise le fil déjà créé pour un autre sondage de ce post (multi-donjons).
            const { sourceType, sourceId } = sourceIdentityFromPoll(poll);
            const sibling = await (db as any).postDatePoll.findFirst({
                where: {
                    guildId: poll.guildId,
                    id: { not: poll.id },
                    discordChannelId: { not: null },
                    ...sourceFilter(sourceType, sourceId),
                },
                select: { discordChannelId: true },
            });
            if (sibling?.discordChannelId && sibling.discordChannelId !== source.discordChannelId) {
                const siblingChannel = await fetchChannel(sibling.discordChannelId).catch(() => null);
                if (siblingChannel && [10, 11, 12].includes(siblingChannel.type)) {
                    targetChannelId = sibling.discordChannelId;
                }
            }
            if (targetChannelId === source.discordChannelId) {
                const postMessageId = await resolveOutboxSnowflake(
                    source.discordMessageId,
                    source.outboxMessageKey,
                );
                if (!postMessageId) {
                    // Repli : message dans le salon du post (pas de fil sur un ID outbox non résolu).
                    targetChannelId = source.discordChannelId;
                } else {
                    const threadName = `Sondage de dates — ${source.title}${source.dungeonLabel ? ` · ${source.dungeonLabel}` : ""}`.slice(0, 100);
                    // Fil créé sur le message du post en salon textuel. Échec ⇒ repli
                    // documenté : message du sondage dans le salon du post.
                    targetChannelId =
                        (await createThreadFromMessage(
                            source.discordChannelId,
                            postMessageId,
                            threadName,
                        ))?.id ?? source.discordChannelId;
                }
            }
        }

        const mentionContent = poll.mentionParticipants
            ? await resolvePollMentionContent(poll, source)
            : null;
        const messageId = await sendChannelMessage(targetChannelId, "", {
            embedTitle: embed.embedTitle,
            embedColor: embed.embedColor,
            embedDescription: embed.embedDescription,
            embedFooter: embed.embedFooter,
            embedAuthor: embed.embedAuthor,
            components: embed.components,
            ...(mentionContent ? { mentionContent } : {}),
            storeMessageIdKey: postDatePollMessageKey(poll.id),
            storeMessageIdTTL: 30 * 24 * 3600,
        });
        if (!messageId) return "failed";

        await (db as any).postDatePoll.update({
            where: { id: poll.id },
            data: { discordChannelId: targetChannelId, discordMessageId: messageId },
        });
        return "sent";
    } catch (error) {
        logger.error("[PostDatePoll] publication Discord en échec", { error: String(error) });
        return "failed";
    }
}

/**
 * Résout les snowflakes Discord des inscrits au post pour les mentionner à la
 * publication du sondage. Inscrits uniquement (pas la file d'attente) :
 *  · calendrier/raid : REGISTERED + CONFIRMED ;
 *  · DJ/Quêtes : ACCEPTED (filtré par donjon pour un post multi) ;
 *  · Songes : membres de la run.
 */
async function resolvePollMentionContent(poll: any, source: PostDatePollSourceContext): Promise<string | null> {
    try {
        let userIds: string[] = [];
        if (source.type === "CALENDAR_EVENT") {
            const rows = await (db as any).eventParticipant.findMany({
                where: { eventId: source.id, status: { in: ["REGISTERED", "CONFIRMED"] } },
                select: { userId: true },
            });
            userIds = rows.map((row: any) => String(row.userId));
        } else if (source.type === "DJ_POST") {
            const dungeonIndex = poll.dungeonIndex ?? null;
            const rows = await (db as any).djSearchParticipant.findMany({
                where: {
                    postId: source.id,
                    status: "ACCEPTED",
                    ...(dungeonIndex != null
                        ? { OR: [{ dungeonIndex }, { dungeonIndex: null }] }
                        : {}),
                },
                select: { userId: true },
            });
            userIds = rows.map((row: any) => String(row.userId));
        } else {
            const rows = await (db as any).dreamRunMember.findMany({
                where: { runId: source.id },
                select: { userId: true },
            });
            userIds = rows.map((row: any) => String(row.userId));
        }
        const uniqueUserIds = [...new Set(userIds.filter(Boolean))];
        if (uniqueUserIds.length === 0) return null;
        const accounts = await (db as any).account.findMany({
            where: { userId: { in: uniqueUserIds }, provider: "discord" },
            select: { providerAccountId: true },
        });
        return buildPollMentionContent(accounts.map((account: any) => account.providerAccountId));
    } catch (error) {
        logger.warn("[PostDatePoll] résolution des mentions en échec", { error: String(error) });
        return null;
    }
}

function sourceIdentityFromPoll(poll: any): { sourceType: PostPollSourceType; sourceId: string } {
    if (poll.eventId) return { sourceType: "CALENDAR_EVENT", sourceId: poll.eventId };
    if (poll.djPostId) return { sourceType: "DJ_POST", sourceId: poll.djPostId };
    return { sourceType: "DREAM_RUN", sourceId: poll.dreamRunId };
}

/** Publie tous les sondages de dates d'un post qui ne le sont pas encore. */
export async function publishPostDatePollsForSource(
    sourceType: PostPollSourceType,
    sourceId: string,
): Promise<{ published: number; failed: number }> {
    const polls = await (db as any).postDatePoll.findMany({
        where: {
            ...sourceFilter(sourceType, sourceId),
            status: "ACTIVE",
            OR: [{ discordMessageId: null }, { discordMessageId: "" }],
        },
        select: { id: true },
        orderBy: [{ dungeonIndex: "asc" }, { createdAt: "asc" }],
    });
    let published = 0;
    let failed = 0;
    for (const poll of polls) {
        const outcome = await publishPostDatePollToDiscord(poll.id);
        if (outcome === "sent") published++;
        else if (outcome === "failed") failed++;
        else if (outcome === "unresolved") {
            logger.warn("[PostDatePoll] embed non publié : ID de message non résolu (outbox)", {
                pollId: poll.id,
            });
        }
    }
    return { published, failed };
}

async function resolveVoterForPoll(
    poll: any,
    source: PostDatePollSourceContext,
    voterProfileId: string,
): Promise<{ profile: { id: string; userId: string } | null; isCreator: boolean; isEligibleParticipant: boolean }> {
    const profile = await (db as any).userProfile.findFirst({
        where: { id: voterProfileId, guildId: poll.guildId, status: "ACTIVE" },
        select: { id: true, userId: true },
    });
    if (!profile) return { profile: null, isCreator: false, isEligibleParticipant: false };

    // Créateur **du post** uniquement (pas le staff qui a ajouté le sondage après coup).
    const isCreator =
        (source.type === "DJ_POST" && source.creatorProfileId === voterProfileId) ||
        Boolean(source.creatorUserId && source.creatorUserId === profile.userId);

    let eligible = false;
    if (source.type === "CALENDAR_EVENT") {
        const row = await (db as any).eventParticipant.findUnique({
            where: { eventId_userId: { eventId: source.id, userId: profile.userId } },
            select: { status: true },
        });
        eligible = isCalendarParticipantEligible(row?.status);
    } else if (source.type === "DJ_POST") {
        if (source.creatorProfileId === voterProfileId) {
            eligible = true;
        } else {
            const row = await (db as any).djSearchParticipant.findFirst({
                where: {
                    postId: source.id,
                    profileId: voterProfileId,
                    dungeonIndex: poll.dungeonIndex ?? null,
                },
                select: { status: true },
            });
            eligible = isDjParticipantEligible(row?.status);
        }
    } else {
        const row = await (db as any).dreamRunMember.findUnique({
            where: { runId_userId: { runId: source.id, userId: profile.userId } },
            select: { id: true },
        });
        eligible = Boolean(row) || source.creatorUserId === profile.userId;
    }

    return { profile, isCreator, isEligibleParticipant: eligible };
}

export function postDatePollGateError(reason?: string): string {
    if (reason === "closed") return "Ce sondage est clôturé.";
    if (reason === "expired") return "Ce sondage a expiré.";
    if (reason === "source_closed") return "Ce post est clôturé ou annulé.";
    return "Ce sondage est réservé aux inscrits du post.";
}

/** Vote (dashboard ou bouton Discord) : toggle, changement d'option en vote unique. */
export async function voteOnPostDatePoll(input: {
    pollId?: string | null;
    optionId: string;
    voterProfileId: string;
}): Promise<{ success: boolean; error?: string; action?: "voted" | "removed" }> {
    try {
        let pollId = input.pollId || null;
        if (!pollId) {
            const optionRow = await (db as any).postDatePollOption.findUnique({
                where: { id: input.optionId },
                select: { pollId: true },
            });
            pollId = optionRow?.pollId ?? null;
        }
        if (!pollId) return { success: false, error: "Option introuvable." };
        const poll = await loadPollWithSource(pollId);
        if (!poll) return { success: false, error: "Sondage introuvable." };
        const option = (poll.options ?? []).find((o: any) => o.id === input.optionId);
        if (!option) return { success: false, error: "Option introuvable." };
        const source = resolveSourceContextFromPoll(poll);
        if (!source) return { success: false, error: "Post introuvable." };

        const voter = await resolveVoterForPoll(poll, source, input.voterProfileId);
        if (!voter.profile) return { success: false, error: "Profil introuvable ou inactif dans cette guilde." };

        const gate = canVoteOnPostDatePoll({
            poll: { status: poll.status, expiresAt: poll.expiresAt },
            sourceOpen: source.open,
            isCreator: voter.isCreator,
            isEligibleParticipant: voter.isEligibleParticipant,
        });
        if (!gate.allowed) {
            if (gate.reason === "expired") {
                await closePostDatePollInternal(poll.id, "CLOSED").catch(() => null);
            }
            return { success: false, error: postDatePollGateError(gate.reason) };
        }

        const existing = await (db as any).postDatePollVote.findUnique({
            where: {
                optionId_voterProfileId: {
                    optionId: option.id,
                    voterProfileId: voter.profile.id,
                },
            },
            select: { id: true },
        });

        if (existing) {
            await (db as any).postDatePollVote.delete({ where: { id: existing.id } });
            void publishPostDatePollToDiscord(poll.id).catch(() => null);
            return { success: true, action: "removed" };
        }

        if (!poll.allowMultipleVotes) {
            await (db as any).postDatePollVote.deleteMany({
                where: {
                    voterProfileId: voter.profile.id,
                    option: { pollId: poll.id },
                },
            });
        }
        await (db as any).postDatePollVote.create({
            data: { optionId: option.id, voterProfileId: voter.profile.id },
        });
        void publishPostDatePollToDiscord(poll.id).catch(() => null);
        return { success: true, action: "voted" };
    } catch (error) {
        logger.error("[PostDatePoll] vote en échec", { error: String(error) });
        return { success: false, error: "Erreur lors du vote." };
    }
}

export async function getPostDatePollManageFlags(
    pollId: string,
    actor: {
        userId: string;
        profileId?: string | null;
        isAdmin?: boolean;
        canManageCalendar?: boolean;
        canManageRaid?: boolean;
        canManageFinder?: boolean;
        canManageSonges?: boolean;
    },
): Promise<boolean> {
    const poll = await loadPollWithSource(pollId);
    if (!poll) return false;
    const source = resolveSourceContextFromPoll(poll);
    if (!source) return false;
    if (actor.isAdmin) return true;
    if (actor.profileId && (poll.creatorProfileId === actor.profileId || source.creatorProfileId === actor.profileId)) {
        return true;
    }
    if (source.creatorUserId && source.creatorUserId === actor.userId) return true;
    if (source.type === "CALENDAR_EVENT") {
        if (actor.canManageCalendar) return true;
        // Un raid officiel suit la règle RAID_OFFICER ; les autres events la gestion calendrier.
        return Boolean(actor.canManageRaid && poll.event?.type === "RAID_OFFICIAL");
    }
    if (source.type === "DJ_POST") return Boolean(actor.canManageFinder);
    return Boolean(actor.canManageSonges);
}

export interface PostDatePollActor {
    userId: string;
    profileId?: string | null;
    isAdmin?: boolean;
    canManageCalendar?: boolean;
    canManageRaid?: boolean;
    canManageFinder?: boolean;
    canManageSonges?: boolean;
}

export type PostDatePollSourceState =
    | { exists: false }
    | {
          exists: true;
          canManage: boolean;
          sourceOpen: boolean;
          targets: Array<{ dungeonIndex: number | null; label: string | null }>;
      };

/**
 * État d'un post source pour créer un sondage de dates **a posteriori** :
 * existence, garde de gestion (créateur ou staff du module), post encore ouvert,
 * et cibles encore disponibles (un donjon sans sondage pour un post DJ multi).
 */
export async function getPostDatePollSourceState(
    sourceType: PostPollSourceType,
    sourceId: string,
    internalGuildId: string,
    discordGuildId: string,
    actor: PostDatePollActor,
): Promise<PostDatePollSourceState> {
    // Seuls les sondages ACTIFS non expirés bloquent leur cible : un sondage clos,
    // annulé ou expiré peut être relancé immédiatement par le lead.
    const existing = await (db as any).postDatePoll.findMany({
        where: { guildId: internalGuildId, ...sourceFilter(sourceType, sourceId) },
        select: { dungeonIndex: true, status: true, expiresAt: true },
    });
    const now = new Date();
    const isTargetAvailable = (dungeonIndex: number | null) =>
        resolveAvailablePollTargets(
            [{ dungeonIndex }],
            existing as Array<{ dungeonIndex?: number | null; status: string; expiresAt: Date | string }>,
            now,
        ).length > 0;

    if (sourceType === "CALENDAR_EVENT") {
        const event = await db.guildEvent.findFirst({
            where: { id: sourceId, guildId: internalGuildId },
            select: { creatorId: true, type: true, status: true, metadata: true },
        });
        if (!event) return { exists: false };
        if (isAgendaMirror(event.metadata)) {
            return { exists: true, canManage: false, sourceOpen: true, targets: [] };
        }
        // Un événement Kralamoure vit sur Metamob (inscriptions externes) : aucun
        // sondage de dates ne peut y être ouvert, même par un admin.
        if (isKralamoureEvent(event.type, event.metadata)) {
            return { exists: true, canManage: false, sourceOpen: false, targets: [] };
        }
        const sourceOpen = event.status !== "CANCELLED" && event.status !== "COMPLETED";
        const isCreator = event.creatorId === actor.userId;
        const canManage = Boolean(
            actor.isAdmin ||
                isCreator ||
                (event.type === "RAID_OFFICIAL"
                    ? actor.canManageRaid || actor.canManageCalendar
                    : actor.canManageCalendar),
        );
        const targets = isTargetAvailable(null) ? [{ dungeonIndex: null, label: null }] : [];
        return { exists: true, canManage, sourceOpen, targets };
    }

    if (sourceType === "DJ_POST") {
        const post = await (db as any).djSearchPost.findFirst({
            where: { id: sourceId, guildId: internalGuildId },
            select: {
                profileId: true,
                status: true,
                dungeonsJson: true,
                dungeon: { select: { name: true } },
                profile: { select: { userId: true } },
            },
        });
        if (!post) return { exists: false };
        const sourceOpen = post.status === "OPEN" || post.status === "FULL";
        const isCreator =
            (actor.profileId && post.profileId === actor.profileId) ||
            (actor.userId && post.profile?.userId === actor.userId);
        const canManage = Boolean(actor.isAdmin || isCreator || actor.canManageFinder);
        const multi = getMultiDungeons(post.dungeonsJson);
        let targets: Array<{ dungeonIndex: number | null; label: string | null }> = [];
        if (multi.length > 0) {
            multi.forEach((entry: any, index: number) => {
                if (isDjDungeonClosed(entry)) return;
                if (!isTargetAvailable(index)) return;
                targets.push({ dungeonIndex: index, label: entry.name ?? null });
            });
        } else if (isTargetAvailable(null)) {
            targets = [{ dungeonIndex: null, label: post.dungeon?.name ?? null }];
        }
        return { exists: true, canManage, sourceOpen, targets };
    }

    const run = await (db as any).dreamRun.findFirst({
        where: { id: sourceId, guildId: { in: [internalGuildId, discordGuildId] } },
        select: { leaderId: true, status: true },
    });
    if (!run) return { exists: false };
    const sourceOpen = run.status === "RECRUITING" || run.status === "IN_PROGRESS";
    const canManage = Boolean(actor.isAdmin || run.leaderId === actor.userId || actor.canManageSonges);
    const targets = isTargetAvailable(null) ? [{ dungeonIndex: null, label: null }] : [];
    return { exists: true, canManage, sourceOpen, targets };
}

export interface PostDatePollViewerEligibility {
    eligible: boolean;
    isCreator: boolean;
    sourceOpen: boolean;
}

/**
 * Éligibilité de l'utilisateur courant pour PLUSIEURS sondages déjà chargés
 * (UI dashboard) : le profil est lu une seule fois, la participation par source
 * aussi — plus de rechargement complet du sondage par ligne (N+1).
 */
export async function getPostDatePollViewerEligibilities(
    polls: any[],
    voterProfileId: string | null | undefined,
): Promise<Map<string, PostDatePollViewerEligibility>> {
    const result = new Map<string, PostDatePollViewerEligibility>();
    if (polls.length === 0) return result;
    const entries = polls.map((poll) => ({ poll, source: resolveSourceContextFromPoll(poll) }));
    if (!voterProfileId) {
        for (const { poll } of entries) {
            result.set(poll.id, { eligible: false, isCreator: false, sourceOpen: false });
        }
        return result;
    }

    const profile = await (db as any).userProfile.findFirst({
        where: { id: voterProfileId, guildId: polls[0].guildId, status: "ACTIVE" },
        select: { id: true, userId: true },
    });
    if (!profile) {
        for (const { poll, source } of entries) {
            result.set(poll.id, {
                eligible: false,
                isCreator: false,
                sourceOpen: source?.open ?? false,
            });
        }
        return result;
    }

    // Une seule lecture de participation par source (tous les sondages d'un post
    // partagent la même source), jamais une requête par sondage.
    const sourceDataCache = new Map<string, unknown>();
    const loadSourceParticipation = async (source: PostDatePollSourceContext) => {
        const key = `${source.type}:${source.id}`;
        if (sourceDataCache.has(key)) return sourceDataCache.get(key);
        let data: unknown;
        if (source.type === "CALENDAR_EVENT") {
            data = await (db as any).eventParticipant.findUnique({
                where: { eventId_userId: { eventId: source.id, userId: profile.userId } },
                select: { status: true },
            });
        } else if (source.type === "DJ_POST") {
            data = await (db as any).djSearchParticipant.findMany({
                where: { postId: source.id, profileId: voterProfileId },
                select: { status: true, dungeonIndex: true },
            });
        } else {
            data = await (db as any).dreamRunMember.findUnique({
                where: { runId_userId: { runId: source.id, userId: profile.userId } },
                select: { id: true },
            });
        }
        sourceDataCache.set(key, data);
        return data;
    };

    for (const { poll, source } of entries) {
        if (!source) {
            result.set(poll.id, { eligible: false, isCreator: false, sourceOpen: false });
            continue;
        }
        const isCreator =
            (source.type === "DJ_POST" && source.creatorProfileId === voterProfileId) ||
            Boolean(source.creatorUserId && source.creatorUserId === profile.userId);

        let eligible = false;
        if (source.type === "CALENDAR_EVENT") {
            const row = (await loadSourceParticipation(source)) as { status?: string | null } | null;
            eligible = isCalendarParticipantEligible(row?.status);
        } else if (source.type === "DJ_POST") {
            if (source.creatorProfileId === voterProfileId) {
                eligible = true;
            } else {
                const rows = (await loadSourceParticipation(source)) as Array<{
                    status?: string | null;
                    dungeonIndex?: number | null;
                }>;
                const row = (rows ?? []).find(
                    (candidate) => (candidate.dungeonIndex ?? null) === (poll.dungeonIndex ?? null),
                );
                eligible = isDjParticipantEligible(row?.status);
            }
        } else {
            const row = await loadSourceParticipation(source);
            eligible = Boolean(row) || source.creatorUserId === profile.userId;
        }

        result.set(poll.id, {
            eligible: Boolean(isCreator || eligible),
            isCreator,
            sourceOpen: source.open,
        });
    }
    return result;
}

/** Éligibilité de l'utilisateur courant à un sondage (UI dashboard). */
export async function getPostDatePollViewerEligibility(
    pollId: string,
    voterProfileId: string | null | undefined,
): Promise<PostDatePollViewerEligibility> {
    if (!voterProfileId) return { eligible: false, isCreator: false, sourceOpen: false };
    const poll = await loadPollWithSource(pollId);
    if (!poll) return { eligible: false, isCreator: false, sourceOpen: false };
    const map = await getPostDatePollViewerEligibilities([poll], voterProfileId);
    return map.get(poll.id) ?? { eligible: false, isCreator: false, sourceOpen: false };
}

/**
 * Édition du sondage (créateur/staff) : ajout de dates futures, retrait d'une
 * option **sans vote**, changement de libellé, solo↔multiple figé dès le premier
 * vote, durée/expiration.
 */
export async function updatePostDatePoll(input: {
    pollId: string;
    options: Array<{ id?: string; startsAt: Date | string; label?: string | null }>;
    allowMultipleVotes?: boolean;
    durationHours?: number | null;
    now?: Date;
}): Promise<{ success: boolean; error?: string }> {
    try {
        const now = input.now ?? new Date();
        const poll = await (db as any).postDatePoll.findUnique({
            where: { id: input.pollId },
            include: {
                options: {
                    orderBy: { order: "asc" },
                    include: { _count: { select: { votes: true } } },
                },
            },
        });
        if (!poll) return { success: false, error: "Sondage introuvable." };
        if (poll.status !== "ACTIVE") return { success: false, error: "Impossible de modifier un sondage clôturé ou annulé." };

        if (!Array.isArray(input.options)) return { success: false, error: "Options de dates invalides." };
        if (input.options.length < POST_DATE_POLL_MIN_OPTIONS || input.options.length > POST_DATE_POLL_MAX_OPTIONS) {
            return { success: false, error: `Propose entre ${POST_DATE_POLL_MIN_OPTIONS} et ${POST_DATE_POLL_MAX_OPTIONS} dates.` };
        }

        const existingById = new Map<string, any>((poll.options ?? []).map((o: any) => [o.id, o]));
        const totalVotes = (poll.options ?? []).reduce((sum: number, o: any) => sum + (o._count?.votes ?? 0), 0);
        if (input.allowMultipleVotes !== undefined && !canToggleMultipleVotes(totalVotes > 0) && input.allowMultipleVotes !== poll.allowMultipleVotes) {
            return { success: false, error: "Impossible de changer solo/multiple une fois que des votes existent." };
        }

        const seenIds = new Set<string>();
        const seenMinutes = new Set<number>();
        const keptExistingIds = new Set<string>();
        const nextOptions: Array<{ id?: string; startsAt: Date; label: string | null }> = [];

        for (const raw of input.options) {
            const startsAt = raw.startsAt instanceof Date ? raw.startsAt : new Date(String(raw.startsAt ?? ""));
            if (Number.isNaN(startsAt.getTime())) return { success: false, error: "Une des dates proposées est invalide." };
            const diffMinutes = (startsAt.getTime() - now.getTime()) / MINUTE_MS;
            const existing = raw.id ? existingById.get(raw.id) : null;
            if (raw.id) {
                if (!existing) return { success: false, error: "Option introuvable dans ce sondage." };
                if (seenIds.has(raw.id)) return { success: false, error: "Option dupliquée." };
                seenIds.add(raw.id);
                keptExistingIds.add(raw.id);
                const hasVotes = (existing._count?.votes ?? 0) > 0;
                if (hasVotes && existing.startsAt.getTime() !== startsAt.getTime()) {
                    return { success: false, error: "Impossible de modifier l'horaire d'une date déjà votée." };
                }
                if (!hasVotes && diffMinutes < POST_DATE_POLL_MIN_LEAD_MINUTES) {
                    return { success: false, error: `Les dates proposées doivent être au moins ${POST_DATE_POLL_MIN_LEAD_MINUTES} minutes dans le futur.` };
                }
            } else if (diffMinutes < POST_DATE_POLL_MIN_LEAD_MINUTES) {
                return { success: false, error: `Les dates proposées doivent être au moins ${POST_DATE_POLL_MIN_LEAD_MINUTES} minutes dans le futur.` };
            }
            if (startsAt.getTime() - now.getTime() > POST_DATE_POLL_HORIZON_DAYS * DAY_MS) {
                return { success: false, error: `Les dates proposées ne peuvent pas dépasser ${POST_DATE_POLL_HORIZON_DAYS} jours.` };
            }
            const bucket = Math.floor(startsAt.getTime() / MINUTE_MS);
            if (seenMinutes.has(bucket)) return { success: false, error: "Deux dates proposées tombent sur le même créneau." };
            seenMinutes.add(bucket);

            const rawLabel = typeof raw.label === "string" ? raw.label.trim() : "";
            if (rawLabel.length > POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH) {
                return { success: false, error: `Libellé trop long (max ${POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH} caractères).` };
            }
            nextOptions.push({ id: existing?.id, startsAt, label: rawLabel || null });
        }

        for (const existing of poll.options ?? []) {
            if (keptExistingIds.has(existing.id)) continue;
            if ((existing._count?.votes ?? 0) > 0) {
                return { success: false, error: "Impossible de supprimer une date qui a déjà reçu des votes." };
            }
        }

        nextOptions.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

        const removedIds = (poll.options ?? [])
            .filter((o: any) => !keptExistingIds.has(o.id))
            .map((o: any) => o.id as string);

        const baseExpiresAt =
            input.durationHours !== undefined
                ? resolvePostPollExpiry(now, input.durationHours, nextOptions)
                : new Date(poll.expiresAt);
        const earliestOptionMs = Math.min(...nextOptions.map((o) => o.startsAt.getTime()));
        const nextExpiresAt =
            earliestOptionMs < baseExpiresAt.getTime() ? new Date(earliestOptionMs) : baseExpiresAt;

        await (db as any).$transaction(async (tx: any) => {
            if (removedIds.length > 0) {
                await tx.postDatePollOption.deleteMany({ where: { id: { in: removedIds }, pollId: poll.id } });
            }
            for (let index = 0; index < nextOptions.length; index++) {
                const option = nextOptions[index];
                if (option.id) {
                    await tx.postDatePollOption.update({
                        where: { id: option.id },
                        data: { startsAt: option.startsAt, label: option.label, order: index },
                    });
                } else {
                    await tx.postDatePollOption.create({
                        data: { pollId: poll.id, startsAt: option.startsAt, label: option.label, order: index },
                    });
                }
            }
            await tx.postDatePoll.update({
                where: { id: poll.id },
                data: {
                    ...(input.allowMultipleVotes !== undefined ? { allowMultipleVotes: input.allowMultipleVotes } : {}),
                    expiresAt: nextExpiresAt,
                },
            });
        });

        await publishPostDatePollToDiscord(poll.id).catch(() => null);
        return { success: true };
    } catch (error) {
        logger.error("[PostDatePoll] édition en échec", { error: String(error) });
        return { success: false, error: "Erreur lors de la modification du sondage." };
    }
}

async function closePostDatePollInternal(
    pollId: string,
    status: "CLOSED" | "CANCELLED",
    opts: { removeMessage?: boolean } = {},
): Promise<boolean> {
    const poll = await (db as any).postDatePoll.findUnique({
        where: { id: pollId },
        select: { id: true, status: true, discordChannelId: true, discordMessageId: true },
    });
    if (!poll) return false;
    if (poll.status === "ACTIVE") {
        const updated = await (db as any).postDatePoll.updateMany({
            where: { id: pollId, status: "ACTIVE" },
            data: { status, closedAt: new Date() },
        });
        if (updated.count === 0 && status === "CLOSED") {
            // déjà close par une course : on rafraîchit quand même l'embed ci-dessous
        }
    }

    if (opts.removeMessage && poll.discordChannelId && poll.discordMessageId) {
        await deleteChannelMessage(
            poll.discordChannelId,
            poll.discordMessageId,
            postDatePollMessageKey(pollId),
        ).catch(() => false);
        await (db as any).postDatePoll
            .update({ where: { id: pollId }, data: { discordChannelId: null, discordMessageId: null } })
            .catch(() => null);
    } else {
        await publishPostDatePollToDiscord(pollId).catch(() => null);
    }
    return true;
}

/** Clôture manuelle (créateur/staff) : embed figé avec les résultats, boutons retirés. */
export async function closePostDatePoll(pollId: string): Promise<{ success: boolean; error?: string }> {
    const poll = await (db as any).postDatePoll.findUnique({
        where: { id: pollId },
        select: { id: true, status: true },
    });
    if (!poll) return { success: false, error: "Sondage introuvable." };
    if (poll.status === "CANCELLED") return { success: false, error: "Ce sondage est annulé." };
    if (poll.status === "CLOSED") return { success: true };
    await closePostDatePollInternal(pollId, "CLOSED");
    return { success: true };
}

/** Clôture/retrait des sondages d'un post (clôture, annulation, suppression). */
export async function closePostDatePollsForSource(
    sourceType: PostPollSourceType,
    sourceId: string,
    opts: { removeMessages?: boolean; dungeonIndex?: number | null } = {},
): Promise<number> {
    const polls = await (db as any).postDatePoll.findMany({
        where: {
            ...sourceFilter(sourceType, sourceId),
            ...(sourceType === "DJ_POST" && opts.dungeonIndex !== undefined
                ? { dungeonIndex: opts.dungeonIndex }
                : {}),
        },
        select: { id: true },
    });
    for (const poll of polls) {
        if (opts.removeMessages) {
            await closePostDatePollInternal(poll.id, "CANCELLED", { removeMessage: true });
        } else {
            await closePostDatePollInternal(poll.id, "CLOSED");
        }
    }
    return polls.length;
}

/** Applique la date gagnante (choisie parmi les ex æquo) au post source. */
export async function applyPostDatePollWinner(input: {
    pollId: string;
    optionId: string;
    now?: Date;
}): Promise<{ success: boolean; error?: string }> {
    try {
        const now = input.now ?? new Date();
        const poll = await loadPollWithSource(input.pollId);
        if (!poll) return { success: false, error: "Sondage introuvable." };
        if (poll.status === "CANCELLED") return { success: false, error: "Ce sondage est annulé." };
        if (poll.status !== "CLOSED") return { success: false, error: "Clôture le sondage avant d'appliquer la date gagnante." };
        if (poll.appliedAt) return { success: false, error: "Une date a déjà été appliquée à ce sondage." };
        const source = resolveSourceContextFromPoll(poll);
        if (!source) return { success: false, error: "Post introuvable." };

        const options = (poll.options ?? []) as any[];
        const winners = computePollWinners(
            options.map((o) => ({
                id: o.id,
                startsAt: new Date(o.startsAt),
                votes: o._count?.votes ?? 0,
            })),
        );
        if (winners.length === 0) return { success: false, error: "Aucun vote : aucune date gagnante à appliquer." };
        const chosen = winners.find((w) => w.id === input.optionId);
        if (!chosen) return { success: false, error: "Choisis une date à égalité du meilleur score." };

        // Garde d'état dans le WHERE : deux clics simultanés ne peuvent pas appliquer
        // deux dates différentes (le perdant reçoit un refus, son post n'est pas modifié).
        const claim = await (db as any).postDatePoll.updateMany({
            where: { id: poll.id, status: "CLOSED", appliedAt: null },
            data: { appliedAt: now, appliedOptionId: chosen.id },
        });
        if (claim.count !== 1) {
            return { success: false, error: "Une date a déjà été appliquée à ce sondage." };
        }
        const releaseClaim = async () => {
            await (db as any).postDatePoll
                .updateMany({
                    where: { id: poll.id, appliedAt: now, appliedOptionId: chosen.id },
                    data: { appliedAt: null, appliedOptionId: null },
                })
                .catch(() => null);
        };

        try {
            if (source.type === "CALENDAR_EVENT") {
                const applied = computeAppliedPostDates({
                    startDate: source.eventStartDate ?? chosen.startsAt,
                    endDate: source.eventEndDate,
                    winnerStart: chosen.startsAt,
                    now,
                });
                if (!applied.ok) {
                    await releaseClaim();
                    return { success: false, error: applied.error };
                }
                await (db as any).guildEvent.update({
                    where: { id: source.id },
                    data: {
                        startDate: applied.startDate,
                        ...(applied.endDate ? { endDate: applied.endDate } : {}),
                    },
                });
                const { refreshDiscordEventEmbed } = await import("@/server/calendar-service");
                await refreshDiscordEventEmbed(source.discordGuildId, source.id).catch(() => null);
            } else if (source.type === "DJ_POST") {
                if (chosen.startsAt.getTime() <= now.getTime()) {
                    await releaseClaim();
                    return { success: false, error: "La date gagnante est déjà passée : modifie la date du post à la main." };
                }
                const djPost = await (db as any).djSearchPost.findUnique({
                    where: { id: source.id },
                    select: { id: true, dungeonsJson: true, targetDate: true },
                });
                if (!djPost) {
                    await releaseClaim();
                    return { success: false, error: "Post introuvable." };
                }
                if (poll.dungeonIndex !== null && poll.dungeonIndex !== undefined) {
                    const items = getMultiDungeons(djPost.dungeonsJson);
                    const updates = items.map((_: unknown, index: number) =>
                        index === poll.dungeonIndex ? { targetDate: chosen.startsAt } : {},
                    );
                    await (db as any).djSearchPost.update({
                        where: { id: source.id },
                        data: { dungeonsJson: mergeMultiDungeonTargetDates(djPost.dungeonsJson, updates) },
                    });
                } else {
                    await (db as any).djSearchPost.update({
                        where: { id: source.id },
                        data: { targetDate: chosen.startsAt },
                    });
                }
            } else {
                if (chosen.startsAt.getTime() <= now.getTime()) {
                    await releaseClaim();
                    return { success: false, error: "La date gagnante est déjà passée : modifie la date du post à la main." };
                }
                await (db as any).dreamRun.update({
                    where: { id: source.id },
                    data: { scheduledAt: chosen.startsAt },
                });
                const { updateDiscordRunEmbed } = await import("@/server/songes-service");
                await updateDiscordRunEmbed(source.discordGuildId, source.id).catch(() => null);
                const { syncSongesMirror } = await import("@/server/agenda-mirror-sync");
                await syncSongesMirror(source.discordGuildId, source.id).catch(() => null);
            }
        } catch (error) {
            await releaseClaim();
            throw error;
        }

        await publishPostDatePollToDiscord(poll.id).catch(() => null);
        return { success: true };
    } catch (error) {
        logger.error("[PostDatePoll] application de la date en échec", { error: String(error) });
        return { success: false, error: "Erreur lors de l'application de la date gagnante." };
    }
}

/** Variante par utilisateur : résout le profil de la guilde puis retire ses votes. */
export async function removePostDatePollVotesForUser(
    sourceType: PostPollSourceType,
    sourceId: string,
    userId: string | null | undefined,
    guildIdOrDiscordId: string | null | undefined,
    opts: { dungeonIndex?: number | null } = {},
): Promise<void> {
    if (!userId || !guildIdOrDiscordId) return;
    try {
        const guild = await db.guildConfig.findFirst({
            where: { OR: [{ id: guildIdOrDiscordId }, { discordGuildId: guildIdOrDiscordId }] },
            select: { id: true },
        });
        if (!guild) return;
        const profile = await db.userProfile.findFirst({
            where: { userId, guildId: guild.id },
            select: { id: true },
        });
        if (!profile) return;
        await removePostDatePollVotesForVoter(sourceType, sourceId, profile.id, opts);
    } catch (error) {
        logger.warn("[PostDatePoll] résolution du profil sorti en échec", { error: String(error) });
    }
}

/** Retire les votes d'un membre qui quitte / est retiré d'un post. */
export async function removePostDatePollVotesForVoter(
    sourceType: PostPollSourceType,
    sourceId: string,
    voterProfileId: string,
    opts: { dungeonIndex?: number | null } = {},
): Promise<void> {
    try {
        const polls = await (db as any).postDatePoll.findMany({
            where: {
                ...sourceFilter(sourceType, sourceId),
                ...(sourceType === "DJ_POST" && opts.dungeonIndex !== undefined
                    ? { dungeonIndex: opts.dungeonIndex }
                    : {}),
            },
            select: { id: true },
        });
        if (polls.length === 0) return;
        const pollIds = polls.map((p: any) => p.id);
        await (db as any).postDatePollVote.deleteMany({
            where: {
                voterProfileId,
                option: { pollId: { in: pollIds } },
            },
        });
        for (const poll of polls) {
            void publishPostDatePollToDiscord(poll.id).catch(() => null);
        }
    } catch (error) {
        logger.warn("[PostDatePoll] purge des votes d'un membre sorti en échec", { error: String(error) });
    }
}

/** Cron `close-old-polls` : clôture les sondages de dates expirés. */
export async function autoCloseExpiredPostDatePolls(now: Date = new Date()): Promise<{ closed: number }> {
    const expired = await (db as any).postDatePoll.findMany({
        where: { status: "ACTIVE", expiresAt: { lte: now } },
        select: { id: true },
        take: 200,
    });
    let closed = 0;
    for (const poll of expired) {
        const ok = await closePostDatePollInternal(poll.id, "CLOSED");
        if (ok) closed++;
    }
    return { closed };
}
