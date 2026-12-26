/**
 * Accès salon d'une commande slash — règle pure, additive et consciente des fils.
 *
 * Aujourd'hui le contrôle compare l'ID brut du salon (`payload.channel_id`) à
 * `GuildSlashCommandPermission.channelIds` : dans un fil, l'ID est celui du fil,
 * jamais le salon parent, donc une commande autorisée sur un forum est refusée
 * dans ses fils. De plus, les salons créés **après** la configuration (fils de
 * posts DJ/Songes/calendrier) ne peuvent pas y figurer.
 *
 * Règle retenue :
 * - aucun salon déclaré (`channelIds` vide) ⇒ autorisé partout ;
 * - salon explicitement déclaré ⇒ autorisé ;
 * - fil dont le salon parent est déclaré ⇒ autorisé ;
 * - canal/fil d'un post (option `allowPostChannels`, réservée aux commandes qui
 *   la demandent, ex. `/sondage`) ⇒ autorisé même hors liste.
 */

export interface SlashChannelAccessInput {
    allowedChannelIds: readonly string[] | null | undefined;
    channelId: string | null | undefined;
    parentChannelId?: string | null;
    isPostChannel?: boolean;
    allowPostChannels?: boolean;
}

export function isSlashCommandChannelAllowed(input: SlashChannelAccessInput): boolean {
    const allowed = Array.isArray(input.allowedChannelIds)
        ? input.allowedChannelIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
        : [];
    if (allowed.length === 0) return true;
    if (!input.channelId) return false;
    if (allowed.includes(input.channelId)) return true;
    if (input.parentChannelId && allowed.includes(input.parentChannelId)) return true;
    if (input.allowPostChannels && input.isPostChannel) return true;
    return false;
}

/** Types de salons proposés dans les sélecteurs de commandes : texte, annonce, forum. */
export const SLASH_COMMAND_PICKER_CHANNEL_TYPES = [0, 5, 15] as const;
