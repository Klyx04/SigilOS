/**
 * Bornes des entrées des routes API publiques (anti-dump / anti-abus).
 * Règles pures, testées dans `tests/unit/public-api-bounds.test.ts`.
 */

export const QUEST_SEARCH_DEFAULT_LIMIT = 8;
export const QUEST_SEARCH_MAX_LIMIT = 50;
export const SEARCH_QUERY_MAX_LENGTH = 100;
export const PROXY_IMAGE_URL_MAX_LENGTH = 2048;

/** Borne `limit` (quêtes) entre 1 et 50 ; une valeur non numérique retombe sur 8. */
export function clampQuestSearchLimit(raw: string | null): number {
    if (raw === null || raw.trim() === "") return QUEST_SEARCH_DEFAULT_LIMIT;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return QUEST_SEARCH_DEFAULT_LIMIT;
    return Math.min(Math.max(Math.trunc(parsed), 1), QUEST_SEARCH_MAX_LIMIT);
}

export function isSearchQueryTooLong(q: string): boolean {
    return q.length > SEARCH_QUERY_MAX_LENGTH;
}

export function isProxyImageUrlTooLong(url: string): boolean {
    return url.length > PROXY_IMAGE_URL_MAX_LENGTH;
}
