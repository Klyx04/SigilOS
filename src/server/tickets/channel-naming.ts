import { logger } from "@/lib/logger";
import { renameChannel } from "@/server/discord";
import {
    ticketClosedChannelName,
    ticketOpeningChannelName,
    ticketStandbyChannelName,
    type TicketChannelNamingInput,
} from "@/lib/tickets/channel-naming";

/**
 * 🏷️ Renommages Discord liés à l'état d'un ticket (clôture / stand-by / reprise /
 * réouverture). Les noms eux-mêmes sont calculés par la règle pure
 * `@/lib/tickets/channel-naming` ; ici, seulement l'appel Discord et le log.
 *
 * On passe par `renameChannel` (nom **brut**, raison d'audit) et non
 * `renameChannelDiscord` (qui slugifie et supprimerait un préfixe emoji `⏸️`).
 * Un échec ne fait **jamais** échouer la bascule d'état : c'est un `warn`.
 */

export type { TicketChannelNamingInput } from "@/lib/tickets/channel-naming";

async function renameTicketChannelTo(input: {
    discordChannelId: string | null | undefined;
    name: string;
    ticketId: string;
    reason: string;
    logLabel: string;
}): Promise<{ renamed: boolean; name?: string; error?: string }> {
    if (!input.discordChannelId) return { renamed: false };
    const ok = await renameChannel(input.discordChannelId, input.name, input.reason);
    if (!ok) {
        logger.warn("[TicketChannelNaming] renommage non appliqué", {
            ticketId: input.ticketId,
            step: input.logLabel,
            name: input.name,
        });
        return { renamed: false, name: input.name, error: "Renommage Discord refusé" };
    }
    return { renamed: true, name: input.name };
}

/** Renomme le salon à la clôture. Ne jette jamais : la clôture reste valide. */
export async function renameTicketChannelOnClose(input: {
    discordChannelId: string | null | undefined;
    naming: TicketChannelNamingInput;
    settingsJson: unknown;
    ticketId: string;
}): Promise<{ renamed: boolean; name?: string; error?: string }> {
    return renameTicketChannelTo({
        discordChannelId: input.discordChannelId,
        name: ticketClosedChannelName(input.naming, input.settingsJson),
        ticketId: input.ticketId,
        reason: "SigilOS · ticket fermé",
        logLabel: "close",
    });
}

/** Rétablit le nom d'ouverture à la réouverture. Ne jette jamais. */
export async function restoreTicketChannelNameOnReopen(input: {
    discordChannelId: string | null | undefined;
    naming: TicketChannelNamingInput;
    ticketId: string;
}): Promise<{ renamed: boolean; name?: string; error?: string }> {
    return renameTicketChannelTo({
        discordChannelId: input.discordChannelId,
        name: ticketOpeningChannelName(input.naming),
        ticketId: input.ticketId,
        reason: "SigilOS · ticket rouvert",
        logLabel: "reopen",
    });
}

/** Renomme le salon pendant la mise en stand-by. Ne jette jamais. */
export async function renameTicketChannelOnStandby(input: {
    discordChannelId: string | null | undefined;
    naming: TicketChannelNamingInput;
    settingsJson: unknown;
    ticketId: string;
}): Promise<{ renamed: boolean; name?: string; error?: string }> {
    return renameTicketChannelTo({
        discordChannelId: input.discordChannelId,
        name: ticketStandbyChannelName(input.naming, input.settingsJson),
        ticketId: input.ticketId,
        reason: "SigilOS · ticket mis en stand-by",
        logLabel: "standby",
    });
}

/** Rétablit le nom d'ouverture à la reprise. Ne jette jamais. */
export async function restoreTicketChannelNameOnStandby(input: {
    discordChannelId: string | null | undefined;
    naming: TicketChannelNamingInput;
    ticketId: string;
}): Promise<{ renamed: boolean; name?: string; error?: string }> {
    return renameTicketChannelTo({
        discordChannelId: input.discordChannelId,
        name: ticketOpeningChannelName(input.naming),
        ticketId: input.ticketId,
        reason: "SigilOS · ticket repris (fin de stand-by)",
        logLabel: "resume",
    });
}
