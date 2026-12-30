/**
 * Helpers internes des outils du copilote (vague 2c) — serveur uniquement.
 *
 * Aucune logique métier ici : normalisation de recherche, nettoyage/troncature
 * des chaînes issues de la base, validation des chemins internes et résolution
 * de l'identifiant interne de guilde (`GuildConfig.id`).
 */
import type { SearchIntent } from "@/lib/search/contract";
import { normalizeSearchText as normalizeSearchTextFr } from "@/lib/search/normalize";
import { db } from "@/lib/prisma";

const MAX_SEARCH_TERM_LENGTH = 120;
const ENTITY_DECODE_LIMIT = 256;

function decodeEntity(entity: string): string {
    const named: Record<string, string> = {
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
        nbsp: " ",
    };
    const key = entity.slice(1, -1).toLowerCase();
    if (key in named) return named[key];
    if (key.startsWith("#x")) {
        const code = Number.parseInt(key.slice(2), 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    }
    if (key.startsWith("#")) {
        const code = Number.parseInt(key.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    }
    return " ";
}

/** Normalise pour la recherche — délègue à la source unique `@/lib/search/normalize`. */
export function normalizeSearchText(value: string | null | undefined): string {
    return normalizeSearchTextFr(String(value ?? ""));
}

/** Retire un HTML borné (scripts, styles, balises, entités) sans l'interpréter. */
export function stripHtmlToText(value: string | null | undefined, maxInputLength = 50_000): string {
    const raw = String(value ?? "").slice(0, Math.max(0, maxInputLength));
    if (!raw) return "";
    return raw
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
        .replace(/<[^>]*>/g, " ")
        .replace(/&(?:#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity) =>
            entity.length <= ENTITY_DECODE_LIMIT ? decodeEntity(entity) : " ",
        )
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/** Tronque proprement une chaîne déjà nettoyée (jamais au-delà de `max`). */
export function truncateText(value: string | null | undefined, max: number): string {
    const clean = String(value ?? "").replace(/\s+/g, " ").trim();
    if (max <= 0 || !clean) return "";
    if (clean.length <= max) return clean;
    if (max === 1) return "…";
    return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Chaîne de base sûre pour une carte : HTML retiré, contrôle retiré, longueur bornée. */
export function sanitizeText(value: unknown, max: number): string {
    if (typeof value !== "string" && typeof value !== "number") return "";
    const plain = stripHtmlToText(String(value), Math.max(max * 8, 512));
    return truncateText(plain, max);
}

/** Distance de Levenshtein bornée (retourne vrai si `a` et `b` sont à ≤ `max`). */
export function isWithinEditDistance(a: string, b: string, max: number): boolean {
    if (a === b) return true;
    if (max <= 0) return false;
    if (Math.abs(a.length - b.length) > max) return false;
    const previous = new Array<number>(b.length + 1);
    const current = new Array<number>(b.length + 1);
    for (let j = 0; j <= b.length; j += 1) previous[j] = j;
    for (let i = 1; i <= a.length; i += 1) {
        current[0] = i;
        let rowMin = current[0];
        for (let j = 1; j <= b.length; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            const next = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
            current[j] = next;
            if (next < rowMin) rowMin = next;
        }
        if (rowMin > max) return false;
        for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
    }
    return previous[b.length] <= max;
}

/**
 * Score de pertinence normalisé (accents/casse/fautes simples).
 * 0 = pas de correspondance.
 */
export function scoreSearch(haystack: string | null | undefined, query: string | null | undefined): number {
    const h = normalizeSearchText(haystack);
    const q = normalizeSearchText(query);
    if (!h || !q) return 0;
    if (h === q) return 100;
    if (h.startsWith(q)) return 85;
    if (h.includes(q)) return 70;

    const hayTokens = h.split(" ").filter(Boolean);
    const queryTokens = q.split(" ").filter(Boolean);
    let fuzzyUsed = false;
    for (const token of queryTokens) {
        if (h.includes(token)) continue;
        const allowed = token.length >= 6 ? 2 : token.length >= 3 ? 1 : 0;
        const matched = allowed > 0 && hayTokens.some((word) => isWithinEditDistance(word, token, allowed));
        if (!matched) return 0;
        fuzzyUsed = true;
    }
    return fuzzyUsed ? 45 : 60;
}

/** Terme de recherche effectif : cible extraite par le routeur, sinon requête. */
export function resolveSearchTerm(intent: SearchIntent): string {
    const target = typeof intent?.filters?.target === "string" ? intent.filters.target.trim() : "";
    const fallback =
        typeof intent?.normalizedQuery === "string" && intent.normalizedQuery.trim()
            ? intent.normalizedQuery.trim()
            : typeof intent?.rawQuery === "string"
              ? intent.rawQuery.trim()
              : "";
    return (target || fallback)
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, MAX_SEARCH_TERM_LENGTH);
}

/** Plafond de cartes borné (jamais plus que `max`). */
export function clampLimit(limit: number, max = 8): number {
    const value = Number.isFinite(limit) ? Math.trunc(limit) : max;
    return Math.max(1, Math.min(value, max));
}

/** `take` Prisma borné pour récupérer quelques candidats avant tri en mémoire. */
export function candidateTake(limit: number): number {
    const safe = clampLimit(limit);
    return Math.min(Math.max(safe * 3, 12), 30);
}

/** Chemin interne uniquement (jamais d'URL externe, de protocole, de `//`, d'espace ou de contrôle). */
export function isInternalHref(href: string): boolean {
    if (typeof href !== "string" || href.length === 0 || href.length > 512) return false;
    if (!href.startsWith("/") || href.startsWith("//") || href.startsWith("/\\")) return false;
    if (href.includes("\\") || href.includes("://")) return false;
    return !/[\s\u0000-\u001f\u007f]/.test(href);
}

/** Résout l'identifiant interne `GuildConfig.id` depuis un id interne ou un snowflake Discord. */
export async function resolveGuildConfigId(guildId: string): Promise<string | null> {
    const candidate = String(guildId ?? "").trim();
    if (!candidate || candidate.length > 64) return null;
    const config = await db.guildConfig.findFirst({
        where: { OR: [{ id: candidate }, { discordGuildId: candidate }] },
        select: { id: true },
    });
    return config?.id ?? null;
}

/** Accès sûr à un champ JSON objet. */
export function asRecord(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
}
