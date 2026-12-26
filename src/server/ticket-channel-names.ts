import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { fetchChannel, listGuildMembers, renameChannel } from "@/server/discord";
import { ticketNameUsesCreator } from "@/lib/tickets/channel-name-format";
import { isTicketStandByActive } from "@/lib/tickets/standby";
import { ticketOpeningChannelName, ticketStandbyChannelName } from "@/lib/tickets/channel-naming";

/**
 * 🏷️ **Renommage des salons de tickets** quand le demandeur change de pseudo Discord.
 *
 * Demande user du 25/10/2026 : « si on rename Discord quelqu'un qui a ouvert un ticket,
 * et que la balise de l'utilisateur a été setup par un staff dans le module ticket, le nom
 * du salon généré doit changer tout seul ».
 *
 * Choix d'architecture (mesuré) : le **bot gateway** est un paquet compilé à part dont
 * l'image Docker **ne copie pas `src/`** — il ne peut donc pas importer la règle de
 * nommage. Le rattrapage se fait **côté application**, dans le cron `sync-members`
 * (toutes les 30 min), qui itère déjà les guildes : une seule règle
 * (`formatTicketChannelName`), un seul endroit qui écrit.
 *
 * Garanties :
 *  - on ne touche qu'aux tickets **ouverts** (un salon fermé s'appelle `ticket-clos`) ;
 *  - on ne renomme **que** si le motif contient `{user}` (un `ticket-{num}` reste stable) ;
 *  - on ne renomme **que** si le nom mémorisé du demandeur est périmé → un renommage
 *    manuel par le staff n'est pas écrasé à chaque passage.
 */
export async function syncTicketChannelNamesForGuild(
    discordGuildId: string,
    prefetchedGuild?: { id: string } | null
): Promise<{ checked: number; renamed: number; updated: number }> {
    const result = { checked: 0, renamed: 0, updated: 0 };

    const guildId = prefetchedGuild === undefined
        ? (await db.guildConfig.findUnique({
              where: { discordGuildId },
              select: { id: true },
          }))?.id
        : prefetchedGuild?.id;
    if (!guildId) return result;

    const tickets = await db.ticketRecord.findMany({
        where: {
            guildId,
            status: "OPEN",
            discordChannelId: { not: null },
        },
        select: {
            id: true,
            ticketNumber: true,
            discordChannelId: true,
            creatorDiscordId: true,
            creatorDiscordName: true,
            standBy: true,
            category: { select: { name: true } },
            journey: { select: { name: true, namingPattern: true } },
        },
    });
    if (tickets.length === 0) return result;
    const ticketConfig = await db.ticketGuildConfig.findUnique({
        where: { guildId },
        select: { settingsJson: true },
    });

    // Noms Discord **frais** (le bot met aussi `discordNickname` à jour, mais une panne
    // d'intent ne doit pas figer le rattrapage : on lit la source).
    const members = await listGuildMembers(discordGuildId, 1000).catch(() => []);
    const nameByDiscordId = new Map<string, string>();
    for (const member of members) {
        const id = String(member?.user?.id ?? "");
        if (!id) continue;
        nameByDiscordId.set(id, String(member.nick || member.user.global_name || member.user.username || id));
    }

    for (const ticket of tickets) {
        result.checked += 1;

        const freshName = nameByDiscordId.get(ticket.creatorDiscordId);
        if (!freshName) continue;
        // Pseudo inchangé ⇒ on ne fait rien (préserve un renommage manuel du staff).
        if (freshName === ticket.creatorDiscordName) continue;

        const naming = {
            ticketNumber: ticket.ticketNumber,
            creatorDiscordName: freshName,
            journey: ticket.journey
                ? { name: ticket.journey.name, namingPattern: ticket.journey.namingPattern }
                : null,
            category: ticket.category ? { name: ticket.category.name } : null,
        };
        let renameFailed = false;

        // Un ticket en stand-by garde son motif stand-by (sinon le nom d'ouverture
        // écraserait la pause au moindre changement de pseudo).
        if (isTicketStandByActive(ticket.standBy)) {
            if (ticket.discordChannelId) {
                const standbyName = ticketStandbyChannelName(naming, ticketConfig?.settingsJson);
                try {
                    const channel = await fetchChannel(ticket.discordChannelId);
                    if (channel && channel.name !== standbyName) {
                        const renamed = await renameChannel(
                            ticket.discordChannelId,
                            standbyName,
                            "SigilOS · pseudo Discord du demandeur mis à jour"
                        );
                        if (renamed) result.renamed += 1;
                        else renameFailed = true;
                    }
                } catch (error) {
                    renameFailed = true;
                    logger.warn("[ticket-channel-names] renommage stand-by impossible", { err: String(error) });
                }
            }
        } else {
            const pattern = ticket.journey?.namingPattern || "ticket-{num}";
            if (ticket.discordChannelId && ticketNameUsesCreator(pattern)) {
                const nextName = ticketOpeningChannelName(naming);
                try {
                    const channel = await fetchChannel(ticket.discordChannelId);
                    if (channel && channel.name !== nextName) {
                        const renamed = await renameChannel(
                            ticket.discordChannelId,
                            nextName,
                            "SigilOS · pseudo Discord du demandeur mis à jour"
                        );
                        if (renamed) result.renamed += 1;
                        else renameFailed = true;
                    }
                } catch (error) {
                    renameFailed = true;
                    logger.warn("[ticket-channel-names] renommage impossible", { err: String(error) });
                }
            }
        }

        // ⚠️ On n'avance le nom mémorisé qu'une fois le salon à jour : si Discord a
        // refusé (ou échoué) le renommage, la passe suivante voit encore l'écart et
        // réessaie — indispensable quand le pseudo change plusieurs fois de suite.
        if (renameFailed) continue;
        await db.ticketRecord
            .update({ where: { id: ticket.id }, data: { creatorDiscordName: freshName } })
            .catch(() => null);
        result.updated += 1;
    }

    return result;
}
