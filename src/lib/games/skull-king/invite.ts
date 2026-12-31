/**
 * Invitation Discord d'un salon Skull King — construction pure et testable.
 *
 * Le message ne mentionne personne (`allowed_mentions.parse = []`, aucun
 * `@everyone`/`@here`), ne contient aucune donnee personnelle (ni joueur, ni
 * pseudo) et pointe vers la page du jeu avec `?room=<code>`. Le bouton est un
 * lien Discord (style 5) : il ouvre le lobby directement dans le navigateur.
 */

export const SKULL_KING_INVITE_TITLE = "Le Roi des Crânes — salon ouvert";
export const SKULL_KING_INVITE_BUTTON_LABEL = "Rejoindre le salon";
export const SKULL_KING_INVITE_FOOTER = "SigilOS · Mini-jeux";

/** Couleur d'embed ambre/gouache discrete (decimal Discord). */
export const SKULL_KING_INVITE_COLOR = 0xc98a2b;

const MAX_GUILD_NAME_LENGTH = 64;
const MAX_BUTTON_URL_LENGTH = 512;

export interface SkullKingInviteMessageInput {
    guildId: string;
    roomId: string;
    baseUrl: string;
    guildName?: string | null;
}

export interface SkullKingInviteActionRow {
    type: 1;
    components: Array<{
        type: 2;
        style: 5;
        label: string;
        url: string;
    }>;
}

export interface SkullKingInviteMessage {
    content: "";
    embeds: Array<{
        title: string;
        description: string;
        color: number;
        footer: { text: string };
    }>;
    components: SkullKingInviteActionRow[];
    allowed_mentions: { parse: [] };
}

/** Nettoie un nom de guilde : pas de mention, pas de markdown, longueur bornee. */
export function sanitizeInviteGuildName(raw: string | null | undefined): string {
    if (!raw) return "";
    return raw
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/@(everyone|here)/gi, " ")
        .replace(/[\\*_~`|>\[\]()#]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, MAX_GUILD_NAME_LENGTH)
        .trim();
}

/** Construit le lien direct vers le lobby (`?room=` encode, base sans slash final). */
export function buildSkullKingInviteUrl(input: {
    baseUrl: string;
    guildId: string;
    roomId: string;
}): string {
    const base = input.baseUrl.trim().replace(/\/+$/, "");
    if (!base) throw new Error("Origine d'application manquante");
    const guildId = input.guildId.trim();
    const roomId = input.roomId.trim();
    if (!guildId || !roomId) throw new Error("Identifiants de guilde ou de salon manquants");
    const url = `${base}/dashboard/${encodeURIComponent(guildId)}/mini-jeux/skull-king?room=${encodeURIComponent(roomId)}`;
    if (url.length > MAX_BUTTON_URL_LENGTH) {
        throw new Error("Lien d'invitation trop long");
    }
    return url;
}

/** Message Discord complet (embed + bouton lien) pour un salon nouvellement cree. */
export function buildSkullKingInviteMessage(input: SkullKingInviteMessageInput): SkullKingInviteMessage {
    const url = buildSkullKingInviteUrl(input);
    const guildName = sanitizeInviteGuildName(input.guildName);
    const intro = guildName ? `**${guildName}** — ` : "";
    const description =
        `${intro}Un salon du Roi des Crânes vient d'être ouvert. ` +
        "Clique sur « Rejoindre le salon » pour entrer dans le lobby.";

    return {
        content: "",
        embeds: [
            {
                title: SKULL_KING_INVITE_TITLE,
                description,
                color: SKULL_KING_INVITE_COLOR,
                footer: { text: SKULL_KING_INVITE_FOOTER },
            },
        ],
        components: [
            {
                type: 1,
                components: [
                    {
                        type: 2,
                        style: 5,
                        label: SKULL_KING_INVITE_BUTTON_LABEL,
                        url,
                    },
                ],
            },
        ],
        allowed_mentions: { parse: [] },
    };
}
