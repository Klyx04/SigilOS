import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import {
    fetchGuildChannels,
    invalidateDiscordCache,
    setGuildChannelPositions,
} from "@/server/discord";
import { computeTicketChannelOrder } from "@/lib/tickets/channel-order";

/**
 * 🎫 **Réordonne les salons de tickets d'une guilde** selon leur état (règle pure
 * `@/lib/tickets/channel-order`). Best-effort : un refus Discord (permission
 * `MANAGE_CHANNELS` manquante, 429…) est un `warn`, jamais une erreur de transition.
 *
 * Un seul PATCH batch par passe ; le cache des salons est invalidé avant/après pour
 * lire les positions réelles (le `fetchGuildChannels` global a un TTL de 60 s).
 */
export async function syncTicketChannelOrderForGuild(
    discordGuildId: string,
    prefetchedGuild?: { id: string } | null
): Promise<{ success: boolean; moved: number; error?: string }> {
    try {
        const guildId = prefetchedGuild === undefined
            ? (await db.guildConfig.findUnique({
                  where: { discordGuildId },
                  select: { id: true },
              }))?.id
            : prefetchedGuild?.id;
        if (!guildId) return { success: true, moved: 0 };

        const tickets = await db.ticketRecord.findMany({
            where: { guildId, discordChannelId: { not: null } },
            select: {
                discordChannelId: true,
                ticketNumber: true,
                status: true,
                standBy: true,
                priority: true,
            },
        });
        const orderTickets = tickets.flatMap((ticket) =>
            ticket.discordChannelId
                ? [
                      {
                          discordChannelId: ticket.discordChannelId,
                          ticketNumber: ticket.ticketNumber,
                          status: ticket.status,
                          standBy: ticket.standBy,
                          priority: ticket.priority,
                      },
                  ]
                : []
        );
        if (orderTickets.length === 0) return { success: true, moved: 0 };

        invalidateDiscordCache(`guild_channels:${discordGuildId}`);
        const channels = await fetchGuildChannels(discordGuildId);
        const updates = computeTicketChannelOrder({
            channels: channels.map((channel) => ({
                id: channel.id,
                position: Number.isFinite(channel.position) ? channel.position : 0,
                parentId: channel.parent_id ?? null,
            })),
            tickets: orderTickets,
        });
        if (updates.length === 0) return { success: true, moved: 0 };

        const applied = await setGuildChannelPositions(discordGuildId, updates);
        if (!applied.success) {
            logger.warn("[TicketChannelOrder] réordonnancement non appliqué", {
                discordGuildId,
                error: applied.error,
            });
            return { success: false, moved: 0, error: applied.error };
        }
        invalidateDiscordCache(`guild_channels:${discordGuildId}`);
        return { success: true, moved: updates.length };
    } catch (error) {
        logger.warn("[TicketChannelOrder] réordonnancement impossible", {
            discordGuildId,
            error: error instanceof Error ? error.message : String(error),
        });
        return {
            success: false,
            moved: 0,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}
