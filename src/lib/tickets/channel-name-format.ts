/**
 * 🏷️ **Formatage du nom de salon d'un ticket** — module **pur, sans aucun import**.
 *
 * Il existe séparément d'`embeds.ts` pour une raison mesurée : le **bot gateway**
 * (`services/discord-bot`) doit recalculer le nom d'un salon quand le demandeur change
 * de pseudo Discord, et il ne peut pas embarquer la chaîne d'imports d'`embeds.ts`
 * (formulaires, boutons, textes…). Une seule règle, deux consommateurs.
 */

/** Limite Discord pour un nom de salon. */
export const DISCORD_CHANNEL_NAME_MAX = 100;

/** Motif par défaut une fois le ticket fermé (`ticket-clos`). */
export const DEFAULT_CLOSED_CHANNEL_PATTERN = "ticket-clos";

/** Icône par défaut d'un ticket **ouvert** (préfixe emoji, jamais dupliqué). */
export const DEFAULT_OPEN_CHANNEL_ICON = "🎫";

/** Icône par défaut d'un ticket **fermé**. */
export const DEFAULT_CLOSED_CHANNEL_ICON = "🔒";

/** Motif par défaut d'un ticket mis en stand-by (emoji + texte lisible). */
export const DEFAULT_STANDBY_CHANNEL_PATTERN = "⏸️-standby-{num}";

export interface TicketChannelNameVars {
    number: number;
    user: string;
    journey: string;
}

/** Un préfixe emoji en tête de motif est conservé tel quel (le reste est slugifié). */
const LEADING_EMOJI =
    /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*)+/u;

function splitLeadingEmoji(pattern: string): { prefix: string; rest: string } {
    const trimmed = pattern.trim();
    const match = trimmed.match(LEADING_EMOJI);
    if (!match) return { prefix: "", rest: trimmed };
    let index = match[0].length;
    const separator = trimmed.slice(index).match(/^[-_\s]+/);
    let prefix = match[0];
    if (separator) {
        prefix += separator[0];
        index += separator[0].length;
    }
    return { prefix, rest: trimmed.slice(index) };
}

/** Tronque sans casser un emoji / une séquence ZWJ (budget en unités UTF-16 Discord). */
function truncateGraphemes(value: string, max: number): string {
    if (value.length <= max) return value;
    try {
        const segmenter = new Intl.Segmenter("fr", { granularity: "grapheme" });
        let out = "";
        for (const { segment } of segmenter.segment(value)) {
            if (out.length + segment.length > max) break;
            out += segment;
        }
        return out;
    } catch {
        return value.slice(0, max);
    }
}

/**
 * Nom de salon Discord : minuscules, `[a-z0-9-_]`, 100 caractères maximum.
 * `{num}` `{user}` `{journey}` (alias `{category}`) sont remplacés, puis le résultat
 * est assaini — un nom de parcours accentué ne casse pas la création du salon.
 * Un **préfixe emoji** (ex. `⏸️-standby-{num}`) est conservé ; seul le reste est slugifié.
 */
export function formatTicketChannelName(pattern: string, vars: TicketChannelNameVars): string {
    const { prefix, rest } = splitLeadingEmoji(pattern || "ticket-{num}");
    const filled = (rest || "ticket-{num}")
        .replace(/\{num\}/g, String(vars.number).padStart(4, "0"))
        .replace(/\{user\}/g, vars.user || "membre")
        .replace(/\{journey\}/g, vars.journey || "ticket")
        .replace(/\{category\}/g, vars.journey || "ticket");

    const slug = filled
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, "-")
        .replace(/-{2,}/g, "-")
        .replace(/^-+|-+$/g, "");

    const fallback = `ticket-${String(vars.number).padStart(4, "0")}`;
    const body = slug.length > 0 ? slug : fallback;
    return truncateGraphemes(`${prefix}${body}`, DISCORD_CHANNEL_NAME_MAX);
}

/**
 * Garantit l'**icône d'état** en tête d'un motif : si le staff a déjà mis un emoji
 * de tête, il est conservé tel quel ; sinon l'icône par défaut est préfixée.
 */
export function ensureTicketStateIcon(pattern: string, icon: string): string {
    const trimmed = pattern.trim();
    if (!trimmed) return icon;
    return LEADING_EMOJI.test(trimmed) ? trimmed : `${icon}-${trimmed}`;
}

/** Nom d'ouverture : motif du parcours, précédé de 🎫 s'il n'a pas déjà un emoji de tête. */
export function formatOpeningTicketChannelName(
    pattern: string | null | undefined,
    vars: TicketChannelNameVars
): string {
    const safe = (pattern ?? "").trim() || "ticket-{num}";
    return formatTicketChannelName(ensureTicketStateIcon(safe, DEFAULT_OPEN_CHANNEL_ICON), vars);
}

/** Nom du salon **une fois le ticket fermé** (`closedChannelPattern`, défaut `🔒-ticket-clos`). */
export function formatClosedTicketChannelName(
    pattern: string | null | undefined,
    vars: TicketChannelNameVars
): string {
    const safe = ensureTicketStateIcon(
        (pattern ?? "").trim() || DEFAULT_CLOSED_CHANNEL_PATTERN,
        DEFAULT_CLOSED_CHANNEL_ICON
    );
    return formatTicketChannelName(safe, vars);
}

/** Nom du salon **mis en stand-by** (`standbyChannelPattern`, défaut `⏸️-standby-{num}`). */
export function formatStandbyTicketChannelName(
    pattern: string | null | undefined,
    vars: TicketChannelNameVars
): string {
    const safe = (pattern ?? "").trim() || DEFAULT_STANDBY_CHANNEL_PATTERN;
    return formatTicketChannelName(safe, vars);
}

/**
 * Le motif contient-il le **pseudo du demandeur** (`{user}`) ?
 *
 * C'est la condition du renommage automatique : si le staff a construit le nom du salon
 * avec `{user}` (`ticket-{num}-{user}`), un changement de pseudo Discord doit suivre.
 * Un motif sans `{user}` (`ticket-{num}`, `ticket-clos`…) ne bouge jamais.
 */
export function ticketNameUsesCreator(pattern: string | null | undefined): boolean {
    return typeof pattern === "string" && /\{user\}/i.test(pattern);
}
