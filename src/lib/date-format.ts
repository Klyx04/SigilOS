/**
 * Formatage de dates **déterministe** pour les composants rendus en SSR puis
 * hydratés côté navigateur.
 *
 * Sans `timeZone` explicite, `Intl` et `date-fns` utilisent le fuseau du
 * processus : UTC sur le serveur, Europe/Paris (ou autre) dans le navigateur.
 * Près de minuit — et pour toute heure `HH:mm` — le texte serveur diffère du
 * texte client et React lève une erreur d'hydratation (#418 / JAVASCRIPT-NEXTJS-3C,
 * 3D, 1M). Toutes les dates affichées côté UI passent donc par ce module, avec
 * le fuseau de la guilde (`Europe/Paris`) et la locale `fr-FR` fixés.
 */
export const PARIS_TIME_ZONE = "Europe/Paris";
export const FR_DATE_LOCALE = "fr-FR";

export type DateInput = Date | string | number | null | undefined;

export function toValidDate(value: DateInput): Date | null {
    if (value === null || value === undefined || value === "") return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    const key = JSON.stringify(options);
    let formatter = formatterCache.get(key);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat(FR_DATE_LOCALE, options);
        formatterCache.set(key, formatter);
    }
    return formatter;
}

/** Formate une date en français dans le fuseau Europe/Paris (jamais celui du runtime). */
export function formatParisDate(
    value: DateInput,
    options: Intl.DateTimeFormatOptions = {},
): string {
    const date = toValidDate(value);
    if (!date) return "";
    return getFormatter({ ...options, timeZone: PARIS_TIME_ZONE }).format(date);
}

/** Heure `HH:mm` en français dans le fuseau Europe/Paris. */
export function formatParisTime(
    value: DateInput,
    options: Intl.DateTimeFormatOptions = {},
): string {
    return formatParisDate(value, { hour: "2-digit", minute: "2-digit", ...options });
}

export interface ParisDateTimeOptions {
    day?: "numeric" | "2-digit";
    month?: "numeric" | "2-digit" | "short" | "long";
    year?: "numeric" | "2-digit";
    /** `false` pour un libellé sans année (ex. « 31 décembre à 00:30 »). */
    withYear?: boolean;
}

/** Date + heure en français (« 31 décembre 2026 à 00:30 »), fuseau Europe/Paris. */
export function formatParisDateTime(
    value: DateInput,
    options: ParisDateTimeOptions = {},
): string {
    const date = toValidDate(value);
    if (!date) return "";
    const datePart = formatParisDate(date, {
        day: options.day ?? "numeric",
        month: options.month ?? "long",
        ...(options.withYear === false ? {} : { year: options.year ?? "numeric" }),
    });
    return `${datePart} à ${formatParisTime(date)}`;
}
