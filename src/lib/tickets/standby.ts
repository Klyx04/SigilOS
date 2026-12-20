/**
 * ⏸️ Tickets — **mise en stand-by** (module pur : aucun import serveur).
 *
 * Le stand-by est un **état superposé** au ticket : il ne change ni `status`, ni le
 * preneur en charge, ni les permissions du salon. `TicketRecord.standBy` vaut `NULL`
 * quand le ticket est actif ; toute valeur non nulle le met en pause (fail-closed :
 * une valeur corrompue reste une pause, jamais un faux « actif »).
 *
 * Même contrat que `src/lib/group-standby.ts` (borné, sans caractère de contrôle),
 * avec l'acteur Discord car la bascule vient de Discord **et** du dashboard.
 */

import { ticketLabel, type TicketLang } from "./ticket-texts";

export const TICKET_STAND_BY_MAX_NAME = 64;
export const TICKET_STAND_BY_MAX_DISCORD_ID = 24;

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;
const HAS_CONTROL_CHAR = /[\u0000-\u001f\u007f]/;

export type TicketStandByState = {
    /** Horodatage ISO de la mise en pause. */
    at: string;
    /** Flocon Discord de l'auteur (nullable : compte dashboard sans Discord lié). */
    byDiscordId: string | null;
    /** Pseudo figé à la pause. */
    byName: string;
};

function cleanText(value: unknown, max: number): string | null {
    if (typeof value !== "string") return null;
    const flat = value.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim();
    if (!flat) return null;
    return flat.slice(0, max);
}

function cleanDiscordId(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!/^\d{15,21}$/.test(trimmed)) return null;
    if (trimmed.length > TICKET_STAND_BY_MAX_DISCORD_ID) return null;
    return trimmed;
}

function toIso(value: unknown): string | null {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    if (typeof value !== "string" || !value.trim()) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Valeur à écrire en base (`null` si l'horodatage est inexploitable). */
export function buildTicketStandBy(input: {
    at: Date | string;
    byDiscordId?: string | null;
    byName?: string | null;
}): TicketStandByState | null {
    const at = toIso(input.at);
    if (!at) return null;
    const byDiscordId = cleanDiscordId(input.byDiscordId);
    const byName = cleanText(input.byName, TICKET_STAND_BY_MAX_NAME) ?? "Staff";
    return { at, byDiscordId, byName };
}

/** Pause relue : forme stricte, sinon `null` (ne lève jamais). */
export function readTicketStandBy(raw: unknown): TicketStandByState | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    const at = toIso(record.at);
    const byName = cleanText(record.byName, TICKET_STAND_BY_MAX_NAME);
    const rawId = record.byDiscordId;
    const byDiscordId =
        rawId === null || rawId === undefined ? null : cleanDiscordId(rawId);
    if (rawId !== null && rawId !== undefined && byDiscordId === null) return null;
    if (!at || !byName) return null;
    return { at, byDiscordId, byName };
}

/**
 * Fail-closed : toute valeur non nulle compte comme une pause, même illisible.
 * Seul `null` / `undefined` (colonne SQL NULL) signifie « actif ».
 */
export function isTicketStandByActive(raw: unknown): boolean {
    return raw !== null && raw !== undefined;
}

/** Auteur affichable (`null` si illisible). */
export function ticketStandByAuthorName(raw: unknown): string | null {
    return readTicketStandBy(raw)?.byName ?? null;
}

/**
 * Ligne d'embed : « ⏸️ **Mis en stand-by par X** · <t:…:R> ». `null` si actif.
 * Une valeur corrompue affiche « auteur inconnu » sans inventer de date.
 */
export function ticketStandByEmbedLine(raw: unknown, lang: TicketLang = "fr"): string | null {
    if (!isTicketStandByActive(raw)) return null;
    const state = readTicketStandBy(raw);
    const isEn = lang === "en";
    if (!state) {
        return isEn
            ? "⏸️ **On hold** — unknown author"
            : "⏸️ **Mis en stand-by** — auteur inconnu";
    }
    const startTs = Math.floor(new Date(state.at).getTime() / 1000);
    if (!Number.isFinite(startTs)) {
        return isEn
            ? "⏸️ **On hold** — unknown author"
            : "⏸️ **Mis en stand-by** — auteur inconnu";
    }
    return isEn
        ? `⏸️ **On hold by ${state.byName}** · <t:${startTs}:R>`
        : `⏸️ **Mis en stand-by par ${state.byName}** · <t:${startTs}:R>`;
}

/** Libellé du bouton : « Reprendre » en pause, « Stand-by » sinon. */
export function ticketStandByButtonLabel(raw: unknown, lang: TicketLang = "fr"): string {
    return isTicketStandByActive(raw) ? ticketLabel("resume", lang) : ticketLabel("standby", lang);
}
