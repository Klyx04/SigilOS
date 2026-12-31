/**
 * Sondages libres Discord (`/poll`) — service interne, jamais exposé au client.
 * Les votes sont rattachés à un `UserProfile` (RBAC `community:access`) mais le
 * sondage n'apparaît **jamais** dans le dashboard `/sondages`.
 */

import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { sendChannelMessage, updateChannelMessage } from "@/server/discord";
import { getProgressBar, POLL_NUMBER_EMOJIS } from "@/server/polls/publish";
import { isDiscordSnowflake, isOutboxMessageId } from "@/lib/discord-ids";
import { discordFailureLevel, isDiscordMessageGoneError } from "@/lib/discord-api-errors";
import { DISCORD_DESCRIPTION_MAX, truncate } from "@/lib/discord/embed-limits";
import { computePollWinners } from "@/lib/polls/post-date-poll";
import {
    DISCORD_POLL_TITLE_MAX_LENGTH,
    resolveDiscordPollExpiry,
} from "@/lib/polls/standalone-discord-poll";

export function discordPollMessageKey(pollId: string): string {
    return `discordpoll:msg:${pollId}`;
}

const DISCORD_POLL_INCLUDE = {
    guild: { select: { discordGuildId: true } },
    creator: {
        select: {
            pseudoDofus: true,
            discordNickname: true,
            user: { select: { name: true, image: true } },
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

function pollVoterName(voter: any): string {
    const p = voter?.pseudoDofus?.trim?.();
    const d = voter?.discordNickname?.trim?.();
    const u = voter?.user?.name?.trim?.();
    return p || d || u || "Membre";
}

export function buildDiscordPollEmbed(poll: any): {
    embedTitle: string;
    embedColor: number;
    embedDescription: string;
    embedFooter: string;
    embedAuthor: { name: string; iconUrl?: string };
    components: any[];
} {
    const active = poll.status === "ACTIVE";
    const options = (poll.options ?? []) as any[];
    const totalVotes = options.reduce((sum, o) => sum + (o._count?.votes ?? 0), 0);

    const lines = options.map((option, index) => {
        const count = option._count?.votes ?? 0;
        const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
        const emoji = POLL_NUMBER_EMOJIS[index] || `${index + 1}.`;
        const voters = (option.votes ?? []).map((v: any) => pollVoterName(v.voter));
        const more = count - voters.length;
        const votersLine =
            voters.length > 0
                ? `\n👥 *${voters.join(", ")}${more > 0 ? ` +${more} autres` : ""}*`
                : "";
        return `${emoji} **${option.label}**\n${getProgressBar(pct, 10)} \`${pct}%\` (${count} vote${count !== 1 ? "s" : ""})${votersLine}`;
    });

    const parts: string[] = [];
    if (poll.description) {
        const cleaned = String(poll.description).replace(/<[^>]*>/g, " ").replace(/\r\n?/g, "\n").trim().slice(0, 1500);
        if (cleaned) parts.push(cleaned.split("\n").map((l) => (l.trim() ? `> ${l}` : ">")).join("\n"));
    }
    parts.push(`**📊 Choix :**\n${lines.join("\n\n")}`);

    const metadata: string[] = [];
    if (poll.expiresAt) {
        metadata.push(`⏰ **Fin du vote** — <t:${Math.floor(new Date(poll.expiresAt).getTime() / 1000)}:R>`);
    }
    metadata.push(poll.allowMultipleVotes ? "✅ **Votes multiples** — Autorisés" : "👆 **Vote unique** — Un seul choix");
    if (!active) metadata.push("🔒 **Sondage clôturé**");
    parts.push(`\n---\n${metadata.join(" · ")}`);

    if (!active) {
        const winners = computePollWinners(
            options.map((o) => ({
                id: o.id,
                startsAt: new Date(0),
                votes: o._count?.votes ?? 0,
            })),
        );
        if (winners.length === 0) {
            parts.push("\n*Aucun vote enregistré.*");
        } else {
            const labels = options.filter((o) => winners.some((w) => w.id === o.id)).map((o) => `**${o.label}**`);
            parts.push(`\n🏆 **Résultat :** ${labels.join(" · ")}`);
        }
    } else {
        parts.push("\n*👉 Clique sur le bouton correspondant à ton choix pour voter !*");
        parts.push("*Réservé aux membres SigilOS avec accès aux sondages.*");
    }

    const components: any[] = [];
    if (active && options.length > 0) {
        const buttons = options.map((option, index) => ({
            type: 2,
            style: 1,
            label: String(option.label).slice(0, 75),
            emoji: { name: POLL_NUMBER_EMOJIS[index] || "📊" },
            custom_id: `dpoll:vote:${option.id}`,
        }));
        for (let i = 0; i < buttons.length; i += 2) {
            components.push({ type: 1, components: buttons.slice(i, i + 2) });
        }
    }

    return {
        embedTitle: `📊 ${String(poll.title).toUpperCase()}`.slice(0, 256),
        embedColor: active ? 0x3b82f6 : 0x64748b,
        embedDescription: truncate(parts.join("\n"), DISCORD_DESCRIPTION_MAX),
        embedFooter: "SigilOS • Sondage",
        embedAuthor: {
            name: `Sondage lancé par ${pollVoterName(poll.creator)}`,
            iconUrl: poll.creator?.user?.image || undefined,
        },
        components,
    };
}

async function resolveDiscordPollMessageId(stored: string | null | undefined, pollId: string): Promise<string | null> {
    if (!stored) return null;
    if (isDiscordSnowflake(stored)) return stored;
    if (!isOutboxMessageId(stored)) return null;
    try {
        const { redis } = await import("@/lib/redis");
        const resolved = await redis.get(discordPollMessageKey(pollId));
        return isDiscordSnowflake(resolved) ? resolved : null;
    } catch {
        return null;
    }
}

export async function publishDiscordPoll(
    pollId: string,
    channelId?: string | null,
): Promise<"sent" | "updated" | "skipped" | "unresolved" | "failed"> {
    try {
        const poll = await (db as any).discordPoll.findUnique({
            where: { id: pollId },
            include: DISCORD_POLL_INCLUDE,
        });
        if (!poll) return "skipped";
        const embed = buildDiscordPollEmbed(poll);

        if (poll.discordMessageId && poll.discordChannelId) {
            const realMessageId = await resolveDiscordPollMessageId(poll.discordMessageId, poll.id);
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
                await (db as any).discordPoll
                    .update({ where: { id: poll.id }, data: { discordMessageId: realMessageId } })
                    .catch(() => null);
            }
            return "updated";
        }

        if (!channelId) return "skipped";
        const messageId = await sendChannelMessage(channelId, "", {
            embedTitle: embed.embedTitle,
            embedColor: embed.embedColor,
            embedDescription: embed.embedDescription,
            embedFooter: embed.embedFooter,
            embedAuthor: embed.embedAuthor,
            components: embed.components,
            storeMessageIdKey: discordPollMessageKey(poll.id),
            storeMessageIdTTL: 30 * 24 * 3600,
        });
        if (!messageId) return "failed";
        await (db as any).discordPoll.update({
            where: { id: poll.id },
            data: { discordChannelId: channelId, discordMessageId: messageId },
        });
        return "sent";
    } catch (error) {
        const message = String(error);
        // Salon/message supprimé (404) ou refus Discord classé exploitation : pas
        // une panne produit → `warn`. Un 401/erreur inconnue reste `error`.
        if (isDiscordMessageGoneError(error) || discordFailureLevel(error) === "warn") {
            logger.warn("[DiscordPoll] publication ignorée (salon/message introuvable ou refus Discord)", {
                error: message,
            });
        } else {
            logger.error("[DiscordPoll] publication en échec", { error: message });
        }
        return "failed";
    }
}

/** Crée et publie un sondage libre Discord dans le salon/fil d'invocation. */
export async function createAndPublishDiscordPoll(input: {
    guildId: string;
    creatorProfileId: string;
    title: string;
    description: string | null;
    options: string[];
    allowMultipleVotes: boolean;
    durationHours: number;
    channelId: string;
    now?: Date;
}): Promise<{ success: true; pollId: string } | { success: false; error: string }> {
    const now = input.now ?? new Date();
    const expiresAt = resolveDiscordPollExpiry(now, input.durationHours);
    let pollId: string | null = null;
    try {
        const created = await (db as any).discordPoll.create({
            data: {
                guildId: input.guildId,
                creatorProfileId: input.creatorProfileId,
                title: input.title.slice(0, DISCORD_POLL_TITLE_MAX_LENGTH),
                description: input.description,
                allowMultipleVotes: input.allowMultipleVotes,
                status: "ACTIVE",
                expiresAt,
                options: {
                    create: input.options.map((label, index) => ({ label, order: index })),
                },
            },
            select: { id: true },
        });
        pollId = created.id;
        const outcome = await publishDiscordPoll(created.id, input.channelId);
        if (outcome !== "sent") {
            await (db as any).discordPoll.delete({ where: { id: created.id } }).catch(() => null);
            return { success: false, error: "Impossible de publier le sondage dans ce salon." };
        }
        return { success: true, pollId: created.id };
    } catch (error) {
        logger.error("[DiscordPoll] création en échec", { error: String(error) });
        if (pollId) await (db as any).discordPoll.delete({ where: { id: pollId } }).catch(() => null);
        return { success: false, error: "Erreur lors de la création du sondage." };
    }
}

export async function voteOnDiscordPoll(input: {
    pollId?: string | null;
    optionId: string;
    voterProfileId: string;
}): Promise<{ success: boolean; error?: string; action?: "voted" | "removed" }> {
    try {
        let pollId = input.pollId || null;
        if (!pollId) {
            const optionRow = await (db as any).discordPollOption.findUnique({
                where: { id: input.optionId },
                select: { pollId: true },
            });
            pollId = optionRow?.pollId ?? null;
        }
        if (!pollId) return { success: false, error: "Option introuvable." };
        const poll = await (db as any).discordPoll.findUnique({
            where: { id: pollId },
            include: { options: { select: { id: true } } },
        });
        if (!poll) return { success: false, error: "Sondage introuvable." };
        if (!(poll.options ?? []).some((o: any) => o.id === input.optionId)) {
            return { success: false, error: "Option introuvable." };
        }
        if (poll.status !== "ACTIVE") return { success: false, error: "Ce sondage est clôturé." };

        const profile = await (db as any).userProfile.findFirst({
            where: { id: input.voterProfileId, guildId: poll.guildId, status: "ACTIVE" },
            select: { id: true },
        });
        if (!profile) return { success: false, error: "Profil introuvable ou inactif dans cette guilde." };

        if (new Date(poll.expiresAt).getTime() <= Date.now()) {
            await closeDiscordPollInternal(poll.id).catch(() => null);
            return { success: false, error: "Ce sondage a expiré." };
        }

        const existing = await (db as any).discordPollVote.findUnique({
            where: {
                optionId_voterProfileId: {
                    optionId: input.optionId,
                    voterProfileId: input.voterProfileId,
                },
            },
            select: { id: true },
        });
        if (existing) {
            await (db as any).discordPollVote.delete({ where: { id: existing.id } });
            void publishDiscordPoll(poll.id).catch(() => null);
            return { success: true, action: "removed" };
        }
        if (!poll.allowMultipleVotes) {
            await (db as any).discordPollVote.deleteMany({
                where: {
                    voterProfileId: input.voterProfileId,
                    option: { pollId: poll.id },
                },
            });
        }
        await (db as any).discordPollVote.create({
            data: { optionId: input.optionId, voterProfileId: input.voterProfileId },
        });
        void publishDiscordPoll(poll.id).catch(() => null);
        return { success: true, action: "voted" };
    } catch (error) {
        logger.error("[DiscordPoll] vote en échec", { error: String(error) });
        return { success: false, error: "Erreur lors du vote." };
    }
}

async function closeDiscordPollInternal(pollId: string): Promise<boolean> {
    const updated = await (db as any).discordPoll.updateMany({
        where: { id: pollId, status: "ACTIVE" },
        data: { status: "CLOSED", closedAt: new Date() },
    });
    if (updated.count > 0) {
        await publishDiscordPoll(pollId).catch(() => null);
    }
    return updated.count > 0;
}

/** Cron close-old-polls : fige les sondages libres expirés (résultats, boutons retirés). */
export async function autoCloseExpiredDiscordPolls(now: Date = new Date()): Promise<{ closed: number }> {
    const expired = await (db as any).discordPoll.findMany({
        where: { status: "ACTIVE", expiresAt: { lte: now } },
        select: { id: true },
        take: 200,
    });
    let closed = 0;
    for (const poll of expired) {
        const touched = await (db as any).discordPoll.updateMany({
            where: { id: poll.id, status: "ACTIVE" },
            data: { status: "CLOSED", closedAt: now },
        });
        if (touched.count > 0) {
            closed++;
            await publishDiscordPoll(poll.id).catch(() => null);
        }
    }
    return { closed };
}
