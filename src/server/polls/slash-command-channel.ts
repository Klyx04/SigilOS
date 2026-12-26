/**
 * Accès salon des commandes slash (serveur) — complète la règle pure
 * `isSlashCommandChannelAllowed` avec les résolutions réseau/DB :
 * - parent d'un fil (`fetchChannel.parent_id`) ;
 * - canal/fil créé par un post (GuildEvent / DjSearchPost / DreamRun / sondage).
 *
 * Fail-closed : une lecture impossible n'autorise rien. Les cas « aucun salon
 * déclaré » et « salon explicitement déclaré » ne déclenchent aucune requête.
 */

import { db } from "@/lib/prisma";
import { fetchChannel } from "@/server/discord";
import { isSlashCommandChannelAllowed } from "@/lib/discord/slash-channel-access";

export async function resolveSlashChannelParent(channelId: string): Promise<string | null> {
    try {
        const channel = await fetchChannel(channelId);
        if (!channel) return null;
        if ([10, 11, 12].includes(channel.type)) return channel.parent_id ?? null;
        return null;
    } catch {
        return null;
    }
}

export async function isPostDiscordChannelForGuild(
    discordGuildId: string,
    internalGuildId: string,
    channelId: string,
): Promise<boolean> {
    if (!channelId || !internalGuildId) return false;
    try {
        const [event, djPost, dreamRun, poll] = await Promise.all([
            db.guildEvent.count({ where: { discordChannelId: channelId, guildId: internalGuildId } }),
            (db as any).djSearchPost.count({ where: { discordChannelId: channelId, guildId: internalGuildId } }),
            (db as any).dreamRun.count({
                where: { discordChannelId: channelId, guildId: { in: [internalGuildId, discordGuildId] } },
            }),
            (db as any).postDatePoll.count({
                where: { discordChannelId: channelId, guildId: internalGuildId },
            }),
        ]);
        return event + djPost + dreamRun + poll > 0;
    } catch {
        return false;
    }
}

export async function isSlashChannelAllowedForCommand(input: {
    channelIds: readonly string[] | null | undefined;
    commandName: string;
    discordGuildId: string;
    internalGuildId: string;
    channelId: string;
}): Promise<boolean> {
    const allowedChannelIds = Array.isArray(input.channelIds)
        ? input.channelIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
        : [];
    if (allowedChannelIds.length === 0) return true;
    if (!input.channelId) return false;
    // Déjà autorisé par la liste : aucune résolution réseau/DB nécessaire.
    if (isSlashCommandChannelAllowed({ allowedChannelIds, channelId: input.channelId })) return true;

    // Les autres commandes gardent la règle historique (comparaison exacte) — pas de
    // requête réseau/DB supplémentaire ni de changement de comportement hors `/poll`.
    if (input.commandName !== "poll") return false;

    const parentChannelId = await resolveSlashChannelParent(input.channelId);
    if (
        isSlashCommandChannelAllowed({
            allowedChannelIds,
            channelId: input.channelId,
            parentChannelId,
            allowPostChannels: false,
        })
    ) {
        return true;
    }

    const isPostChannel = await isPostDiscordChannelForGuild(
        input.discordGuildId,
        input.internalGuildId,
        input.channelId,
    );
    return isSlashCommandChannelAllowed({
        allowedChannelIds,
        channelId: input.channelId,
        parentChannelId,
        isPostChannel,
        allowPostChannels: true,
    });
}
