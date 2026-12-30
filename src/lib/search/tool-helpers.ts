/**
 * Helpers purs partagés par les outils serveur « guilde » du copilote de recherche.
 *
 * Aucune requête, aucun accès Prisma, aucun import serveur : uniquement des
 * fonctions déterministes (normalisation, tolérance aux fautes simple, bornes,
 * dates françaises, nettoyage HTML du règlement, fenêtres de période).
 */
import { COPILOT_LIMITS } from "@/lib/search/contract";

/** Plafond de cartes effectif d'un outil : jamais plus de `perDomainCards`, jamais 0. */
export function clampToolLimit(limit: number): number {
    const raw = Number.isFinite(limit) ? Math.floor(limit) : COPILOT_LIMITS.perDomainCards;
    return Math.min(Math.max(1, raw), COPILOT_LIMITS.perDomainCards);
}

/** Vrai si le signal d'annulation est déjà annulé (aucune requête à lancer). */
export function isSignalAborted(signal?: AbortSignal | null): boolean {
    try {
        return !!signal?.aborted;
    } catch {
        return true;
    }
}

/** Nettoie une chaîne issue de la base : contrôle retiré, espaces resserrés, longueur bornée. */
export function truncateText(value: string | null | undefined, max: number): string {
    if (typeof value !== "string" || max <= 0) return "";
    // Retire les caractères de contrôle sauf espaces, puis resserre les blancs.
    const clean = value
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    if (clean.length <= max) return clean;
    if (max === 1) return "…";
    return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Normalisation FR de recherche : minuscules, sans accents, alphanumérique uniquement. */
export function normalizeForSearch(value: string | null | undefined): string {
    if (typeof value !== "string") return "";
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

function tokenize(value: string): string[] {
    const normalized = normalizeForSearch(value);
    return normalized ? normalized.split(" ") : [];
}

/** Distance de Levenshtein bornée (petites chaînes uniquement). */
export function levenshteinDistance(a: string, b: string): number {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const prev = new Array<number>(b.length + 1);
    const cur = new Array<number>(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
        cur[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        }
        for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
    }
    return prev[b.length];
}

function tokenMatches(queryToken: string, hayToken: string): boolean {
    if (!queryToken || !hayToken) return false;
    if (hayToken === queryToken) return true;
    if (queryToken.length >= 3 && hayToken.includes(queryToken)) return true;
    if (hayToken.length >= 3 && queryToken.includes(hayToken) && hayToken.length >= 3) return true;
    const threshold = queryToken.length >= 7 ? 2 : queryToken.length >= 4 ? 1 : 0;
    if (threshold === 0) return false;
    if (Math.abs(queryToken.length - hayToken.length) > threshold) return false;
    return levenshteinDistance(queryToken, hayToken) <= threshold;
}

/**
 * Correspondance texte tolérante aux fautes simples et aux accents :
 * phrase entière incluse, ou chaque mot de la requête retrouvé (sous-chaîne ou
 * distance d'édition bornée) dans l'un des champs.
 */
export function matchesSearchText(
    query: string | null | undefined,
    fields: ReadonlyArray<string | null | undefined>,
): boolean {
    const queryTokens = tokenize(query ?? "");
    if (queryTokens.length === 0) return true;
    const normalizedFields = fields.map((field) => normalizeForSearch(field ?? ""));
    const haystack = normalizedFields.filter(Boolean).join(" ");
    if (!haystack) return false;
    const normalizedQuery = queryTokens.join(" ");
    if (haystack.includes(normalizedQuery)) return true;
    const hayTokens = haystack.split(" ").filter(Boolean);
    return queryTokens.every((qToken) => hayTokens.some((hToken) => tokenMatches(qToken, hToken)));
}

/** Extrait les chaînes d'une valeur JSON (professions, etc.) pour la recherche texte. */
export function flattenJsonText(value: unknown, maxDepth = 2): string {
    const out: string[] = [];
    const walk = (node: unknown, depth: number) => {
        if (out.length >= 40 || depth > maxDepth || node == null) return;
        if (typeof node === "string") {
            const trimmed = node.trim();
            if (trimmed) out.push(trimmed.slice(0, 120));
            return;
        }
        if (typeof node === "number" || typeof node === "boolean") {
            out.push(String(node));
            return;
        }
        if (Array.isArray(node)) {
            for (const item of node.slice(0, 20)) walk(item, depth + 1);
            return;
        }
        if (typeof node === "object") {
            for (const item of Object.values(node as Record<string, unknown>).slice(0, 20)) {
                walk(item, depth + 1);
            }
        }
    };
    walk(value, 0);
    return out.join(" ");
}

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Paris",
});

const DATE_FORMATTER = new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Paris",
});

/** Date + heure formatées en français (fuseau Europe/Paris). */
export function formatDateTimeFr(value: Date | string | null | undefined): string {
    if (value == null) return "";
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    try {
        return DATE_TIME_FORMATTER.format(date).replace(",", "");
    } catch {
        return "";
    }
}

/** Date seule formatée en français (jj/mm/aaaa). */
export function formatDateFr(value: Date | string | null | undefined): string {
    if (value == null) return "";
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    try {
        return DATE_FORMATTER.format(date);
    } catch {
        return "";
    }
}

const HTML_ENTITIES: Record<string, string> = {
    nbsp: " ",
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    hellip: "…",
    mdash: "—",
    ndash: "–",
    rsquo: "’",
    lsquo: "‘",
    laquo: "«",
    raquo: "»",
    eacute: "é",
    egrave: "è",
    agrave: "à",
    ccedil: "ç",
};

function decodeHtmlEntities(input: string): string {
    return input
        .replace(/&#(x[0-9a-f]+|\d+);/gi, (match, raw: string) => {
            try {
                const code = raw.toLowerCase().startsWith("x")
                    ? Number.parseInt(raw.slice(1), 16)
                    : Number.parseInt(raw, 10);
                if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return " ";
                return String.fromCodePoint(code);
            } catch {
                return " ";
            }
        })
        .replace(/&([a-z]+);/gi, (match, name: string) => HTML_ENTITIES[name.toLowerCase()] ?? " ");
}

/**
 * Convertit du HTML en texte lisible, borné : retire `script`/`style` et les
 * balises via un scanner (pas de regex gourmande), décode les entités, resserre
 * les espaces. Le résultat est du texte brut, jamais du HTML.
 */
export function stripHtmlToText(html: string | null | undefined, maxLength = 600): string {
    if (typeof html !== "string" || !html) return "";
    const lower = html.toLowerCase();
    let out = "";
    let i = 0;
    while (i < html.length && out.length <= maxLength * 4) {
        const ch = html[i];
        if (ch === "<") {
            const end = html.indexOf(">", i + 1);
            if (end !== -1) {
                const rawTag = html.slice(i + 1, end).trim();
                const closing = rawTag.startsWith("/");
                const nameMatch = /^\/?\s*([a-z0-9]+)/i.exec(rawTag);
                const tagName = nameMatch ? nameMatch[1].toLowerCase() : "";
                if (!closing && (tagName === "script" || tagName === "style")) {
                    const closeMarker = `</${tagName}`;
                    const closeIdx = lower.indexOf(closeMarker, end + 1);
                    if (closeIdx !== -1) {
                        const closeEnd = html.indexOf(">", closeIdx);
                        i = closeEnd !== -1 ? closeEnd + 1 : html.length;
                    } else {
                        i = html.length;
                    }
                    out += " ";
                    continue;
                }
                out += " ";
                i = end + 1;
                continue;
            }
        }
        out += ch;
        i++;
    }
    const decoded = decodeHtmlEntities(out);
    return truncateText(decoded, maxLength);
}

export type EventPeriodWindow = {
    /** Bornes sur `startDate`. */
    startGte?: Date;
    startLte?: Date;
    /** Bornes sur `endDate`. */
    endGte?: Date;
    endLte?: Date;
    order: "asc" | "desc";
};

function startOfDay(date: Date): Date {
    const copy = new Date(date);
    copy.setHours(0, 0, 0, 0);
    return copy;
}

function endOfDay(date: Date): Date {
    const copy = new Date(date);
    copy.setHours(23, 59, 59, 999);
    return copy;
}

function addDays(date: Date, days: number): Date {
    const copy = new Date(date);
    copy.setDate(copy.getDate() + days);
    return copy;
}

function parseDateBound(raw: string | null | undefined, endOfDayWhenDateOnly: boolean): Date | null {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    // Date seule YYYY-MM-DD : bornée au début ou à la fin de journée locale.
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        const [y, m, d] = trimmed.split("-").map((part) => Number.parseInt(part, 10));
        if (!y || !m || !d) return null;
        const date = new Date(y, m - 1, d);
        if (Number.isNaN(date.getTime())) return null;
        return endOfDayWhenDateOnly ? endOfDay(date) : startOfDay(date);
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Fenêtre de dates pour `GuildEvent` selon la période relative du routeur
 * (`today`, `tomorrow`, `week`, `weekend`, `upcoming`, `ongoing`, `past`) et les
 * bornes explicites `dateFrom`/`dateTo`. Un événement est retenu s'il chevauche
 * la fenêtre (bornes `startDate` / `endDate`).
 */
export function resolveEventPeriodWindow(
    period: string | null | undefined,
    dateFrom: string | null | undefined,
    dateTo: string | null | undefined,
    now: Date = new Date(),
): EventPeriodWindow {
    const current = new Date(now);
    const window: EventPeriodWindow = { order: "asc" };

    const applyOverlap = (from: Date | null, to: Date | null) => {
        if (from) window.endGte = from;
        if (to) window.startLte = to;
    };

    switch (period) {
        case "today": {
            const from = startOfDay(current);
            const to = endOfDay(current);
            applyOverlap(from, to);
            break;
        }
        case "tomorrow": {
            const from = startOfDay(addDays(current, 1));
            const to = endOfDay(addDays(current, 1));
            applyOverlap(from, to);
            break;
        }
        case "week": {
            const day = current.getDay(); // 0 = dimanche
            const daysUntilSunday = day === 0 ? 0 : 7 - day;
            const from = startOfDay(current);
            const to = endOfDay(addDays(current, daysUntilSunday));
            applyOverlap(from, to);
            break;
        }
        case "weekend": {
            const day = current.getDay();
            let saturday: Date;
            if (day === 0) saturday = addDays(current, -1);
            else if (day === 6) saturday = current;
            else saturday = addDays(current, 6 - day);
            const from = startOfDay(saturday);
            const to = endOfDay(addDays(saturday, 1));
            applyOverlap(from, to);
            break;
        }
        case "ongoing": {
            window.startLte = current;
            window.endGte = current;
            break;
        }
        case "past": {
            window.endLte = current;
            window.order = "desc";
            break;
        }
        case "upcoming":
        default: {
            window.endGte = current;
            break;
        }
    }

    const from = parseDateBound(dateFrom, false);
    const to = parseDateBound(dateTo, true);
    if (from) {
        window.endGte = window.endGte && window.endGte > from ? window.endGte : from;
    }
    if (to) {
        window.startLte = window.startLte && window.startLte < to ? window.startLte : to;
    }

    return window;
}
