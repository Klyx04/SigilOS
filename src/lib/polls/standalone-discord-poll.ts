/**
 * Sondage libre Discord (`/sondage`) — règles **pures** de saisie et de bornes.
 *
 * Rien n'est publié sur le dashboard : la commande crée un embed avec boutons
 * dans le salon courant, stocké dans une table technique dédiée. Les votes
 * restent rattachés à un profil SigilOS (RBAC `community:access`).
 */

import { DURATION_PRESETS, resolveDurationHours } from "./scheduling";

export const DISCORD_POLL_TITLE_MIN_LENGTH = 3;
export const DISCORD_POLL_TITLE_MAX_LENGTH = 150;
export const DISCORD_POLL_DESCRIPTION_MAX_LENGTH = 2000;
export const DISCORD_POLL_OPTION_MIN_COUNT = 2;
export const DISCORD_POLL_OPTION_MAX_COUNT = 10;
export const DISCORD_POLL_OPTION_LABEL_MAX_LENGTH = 200;
export const DISCORD_POLL_DEFAULT_DURATION_HOURS = 48;
export const DISCORD_POLL_DURATION_PRESETS = DURATION_PRESETS;
export const DISCORD_POLL_CREATE_RATE = { max: 5, windowMs: 60_000 } as const;
export const DISCORD_POLL_CREATE_COOLDOWN_MS = 10 * 60 * 1000;
export const DISCORD_POLL_VOTE_RATE = { max: 30, windowMs: 60_000 } as const;

export type ParseOptionsResult = { ok: true; options: string[] } | { ok: false; error: string };

/** Nettoie une ligne d'option (retire puces `-`, `*`, `•`) sans toucher au texte. */
function cleanOptionLine(line: string): string {
    return line.replace(/^\s*[-*•]\s*/, "").trim();
}

/**
 * Parse le champ « options » de la modale : une option par ligne.
 * Vide ignoré, doublons (insensibles à la casse) écartés, 2 à 10 options,
 * libellé borné à 200 caractères.
 */
export function parseDiscordPollOptionsText(raw: string | null | undefined): ParseOptionsResult {
    const lines = String(raw ?? "")
        .split(/\r?\n/)
        .map(cleanOptionLine)
        .filter((line) => line.length > 0);

    const seen = new Set<string>();
    const options: string[] = [];
    for (const line of lines) {
        if (line.length > DISCORD_POLL_OPTION_LABEL_MAX_LENGTH) {
            return {
                ok: false,
                error: `Une option dépasse ${DISCORD_POLL_OPTION_LABEL_MAX_LENGTH} caractères.`,
            };
        }
        const key = line.toLocaleLowerCase("fr");
        if (seen.has(key)) continue;
        seen.add(key);
        options.push(line);
    }

    if (options.length < DISCORD_POLL_OPTION_MIN_COUNT) {
        return { ok: false, error: `Il faut au moins ${DISCORD_POLL_OPTION_MIN_COUNT} options (une par ligne).` };
    }
    if (options.length > DISCORD_POLL_OPTION_MAX_COUNT) {
        return { ok: false, error: `Maximum ${DISCORD_POLL_OPTION_MAX_COUNT} options.` };
    }
    return { ok: true, options };
}

export type DiscordPollInput = {
    title: string;
    optionsText: string;
    description?: string | null;
    durationHours?: number | null;
};

export type ValidatedDiscordPollInput =
    | {
          ok: true;
          title: string;
          description: string | null;
          options: string[];
          durationHours: number;
      }
    | { ok: false; error: string };

/** Validation complète de la modale `/sondage` (bornes + normalisation). */
export function validateDiscordPollInput(input: DiscordPollInput): ValidatedDiscordPollInput {
    const title = String(input.title ?? "").trim();
    if (title.length < DISCORD_POLL_TITLE_MIN_LENGTH || title.length > DISCORD_POLL_TITLE_MAX_LENGTH) {
        return {
            ok: false,
            error: `La question doit faire entre ${DISCORD_POLL_TITLE_MIN_LENGTH} et ${DISCORD_POLL_TITLE_MAX_LENGTH} caractères.`,
        };
    }
    const descriptionRaw = String(input.description ?? "").trim();
    if (descriptionRaw.length > DISCORD_POLL_DESCRIPTION_MAX_LENGTH) {
        return { ok: false, error: `Description trop longue (max ${DISCORD_POLL_DESCRIPTION_MAX_LENGTH} caractères).` };
    }
    const parsedOptions = parseDiscordPollOptionsText(input.optionsText);
    if (!parsedOptions.ok) return parsedOptions;
    const durationHours =
        resolveDurationHours(input.durationHours ?? DISCORD_POLL_DEFAULT_DURATION_HOURS, DISCORD_POLL_DEFAULT_DURATION_HOURS) ??
        DISCORD_POLL_DEFAULT_DURATION_HOURS;
    return {
        ok: true,
        title,
        description: descriptionRaw || null,
        options: parsedOptions.options,
        durationHours,
    };
}

/** Slash options `/sondage` : durée en heures (choices Discord) et votes multiples. */
export const DISCORD_POLL_DURATION_CHOICES = [
    { name: "24 heures", value: "24" },
    { name: "48 heures", value: "48" },
    { name: "7 jours", value: "168" },
    { name: "30 jours", value: "720" },
] as const;

export function parseDurationChoiceValue(value: unknown): number {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return DISCORD_POLL_DEFAULT_DURATION_HOURS;
    return resolveDurationHours(numeric, DISCORD_POLL_DEFAULT_DURATION_HOURS) ?? DISCORD_POLL_DEFAULT_DURATION_HOURS;
}

/** Fin du vote d'un sondage libre : `now + durée` bornée 1–720 h. */
export function resolveDiscordPollExpiry(now: Date, durationHours: number | null | undefined): Date {
    const hours =
        resolveDurationHours(durationHours ?? DISCORD_POLL_DEFAULT_DURATION_HOURS, DISCORD_POLL_DEFAULT_DURATION_HOURS) ??
        DISCORD_POLL_DEFAULT_DURATION_HOURS;
    return new Date(now.getTime() + hours * 60 * 60 * 1000);
}

/** Identifiant de modale `/sondage` : `dpoll:create:<heures>:<0|1>`. */
export function buildDiscordPollModalId(durationHours: number, allowMultipleVotes: boolean): string {
    return `dpoll:create:${durationHours}:${allowMultipleVotes ? "1" : "0"}`;
}

export function parseDiscordPollModalId(customId: string):
    | { ok: true; durationHours: number; allowMultipleVotes: boolean }
    | { ok: false } {
    const parts = customId.split(":");
    if (parts.length !== 4 || parts[0] !== "dpoll" || parts[1] !== "create") return { ok: false };
    const durationHours = parseDurationChoiceValue(parts[2]);
    if (parts[3] !== "0" && parts[3] !== "1") return { ok: false };
    return { ok: true, durationHours, allowMultipleVotes: parts[3] === "1" };
}
