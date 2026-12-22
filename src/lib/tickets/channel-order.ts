/**
 * 🎫 Tickets — **ordre des salons par état** (règle pure, aucun I/O).
 *
 * Demande user du 23/12/2026 : les salons de tickets doivent se ranger tout seuls
 * dans leur catégorie Discord selon leur état. Ordre retenu (du haut vers le bas) :
 *   1. `OPEN` — à prendre en charge (les urgents d'abord) ;
 *   2. `CLAIMED` / `PENDING_USER` — en traitement ;
 *   3. stand-by (`standBy` non nul, superposé au statut) ;
 *   4. fermés / résolus / refusés — en bas.
 *
 * Dans un même rang : priorité décroissante, puis ancienneté (`ticketNumber`
 * croissant), puis id de salon pour un ordre déterministe. Les salons non-tickets
 * d'une catégorie gardent leur ordre relatif devant les tickets.
 */

import { isTicketStandByActive } from "./standby";

export type TicketChannelOrderTicket = {
    discordChannelId: string;
    ticketNumber: number;
    status: string;
    standBy?: unknown;
    priority?: number | null;
};

export type TicketChannelOrderChannel = {
    id: string;
    position: number;
    parentId?: string | null;
};

export type TicketChannelPositionUpdate = {
    id: string;
    position: number;
};

export function ticketChannelStateRank(ticket: {
    status: string;
    standBy?: unknown;
}): number {
    if (isTicketStandByActive(ticket.standBy)) return 2;
    const status = String(ticket.status || "").toUpperCase();
    if (status === "OPEN") return 0;
    if (status === "CLAIMED" || status === "PENDING_USER") return 1;
    return 3;
}

/** Trie les tickets d'une même catégorie dans l'ordre d'affichage attendu. */
export function sortTicketChannelsForState<T extends TicketChannelOrderTicket>(
    tickets: readonly T[]
): T[] {
    return [...tickets].sort(
        (a, b) =>
            ticketChannelStateRank(a) - ticketChannelStateRank(b) ||
            (b.priority ?? 0) - (a.priority ?? 0) ||
            a.ticketNumber - b.ticketNumber ||
            a.discordChannelId.localeCompare(b.discordChannelId)
    );
}

/**
 * Calcule les positions cibles Discord à partir des salons réels et des tickets
 * de la guilde. Retourne uniquement les catégories qui contiennent au moins un
 * salon de ticket ET dont l'ordre change (un seul PATCH batch côté appelant).
 */
export function computeTicketChannelOrder(input: {
    channels: readonly TicketChannelOrderChannel[];
    tickets: readonly TicketChannelOrderTicket[];
}): TicketChannelPositionUpdate[] {
    const ticketByChannel = new Map<string, TicketChannelOrderTicket>();
    for (const ticket of input.tickets) {
        if (ticket.discordChannelId) ticketByChannel.set(ticket.discordChannelId, ticket);
    }
    if (ticketByChannel.size === 0) return [];

    const byParent = new Map<string, TicketChannelOrderChannel[]>();
    for (const channel of input.channels) {
        const parentKey = channel.parentId ?? "";
        const list = byParent.get(parentKey) ?? [];
        list.push(channel);
        byParent.set(parentKey, list);
    }

    const updates: TicketChannelPositionUpdate[] = [];
    for (const channels of byParent.values()) {
        const ticketChannels: TicketChannelOrderTicket[] = [];
        for (const channel of channels) {
            const ticket = ticketByChannel.get(channel.id);
            if (ticket) ticketChannels.push(ticket);
        }
        if (ticketChannels.length === 0) continue;

        const orderedTickets = sortTicketChannelsForState(ticketChannels);
        const ticketRank = new Map<string, number>();
        orderedTickets.forEach((ticket, index) => ticketRank.set(ticket.discordChannelId, index));

        const nonTicket = channels
            .filter((channel) => !ticketByChannel.has(channel.id))
            .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
        const ticketRows = channels
            .filter((channel) => ticketByChannel.has(channel.id))
            .sort(
                (a, b) =>
                    (ticketRank.get(a.id) ?? 0) - (ticketRank.get(b.id) ?? 0) ||
                    a.id.localeCompare(b.id)
            );
        const ordered = [...nonTicket, ...ticketRows];
        let changed = false;
        ordered.forEach((channel, index) => {
            if (channel.position !== index) changed = true;
        });
        if (!changed) continue;
        ordered.forEach((channel, index) => {
            updates.push({ id: channel.id, position: index });
        });
    }
    return updates;
}
