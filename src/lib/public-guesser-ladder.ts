/**
 * Règles pures du classement public Sigil-Guesser (séparé des ladders de guilde).
 *
 * - Aucune notion de guilde : le classement public est global et pseudonyme.
 * - Tie-break déterministe : meilleur score desc, puis ancienneté du rang
 *   (`updatedAt` asc : le premier à avoir atteint le score passe devant), puis
 *   `guestId` asc pour une égalité totale.
 * - Bornes : top 20 exposé + rang personnel éventuel.
 * - Rétention : scores et rangs publics purgés après 90 jours sans activité.
 */

export const PUBLIC_GUESSER_LADDER_LIMIT = 20;
export const PUBLIC_GUESSER_RETENTION_DAYS = 90;
export const PUBLIC_GUESSER_RETENTION_MS = PUBLIC_GUESSER_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface PublicLadderSortable {
    guestId: string;
    bestScore: number;
    updatedAt: Date | string | number;
}

function toTimestamp(value: Date | string | number): number {
    if (value instanceof Date) return value.getTime();
    if (typeof value === "number") return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

export function comparePublicLadderEntries(
    a: PublicLadderSortable,
    b: PublicLadderSortable,
): number {
    const scoreDiff = (Number(b.bestScore) || 0) - (Number(a.bestScore) || 0);
    if (scoreDiff !== 0) return scoreDiff;
    const timeDiff = toTimestamp(a.updatedAt) - toTimestamp(b.updatedAt);
    if (timeDiff !== 0) return timeDiff;
    return String(a.guestId).localeCompare(String(b.guestId));
}

export function sortPublicLadderEntries<T extends PublicLadderSortable>(
    entries: T[],
    limit: number = PUBLIC_GUESSER_LADDER_LIMIT,
): T[] {
    const safeLimit = Number.isFinite(limit)
        ? Math.max(0, Math.min(Math.trunc(limit), PUBLIC_GUESSER_LADDER_LIMIT))
        : PUBLIC_GUESSER_LADDER_LIMIT;
    return [...entries].sort(comparePublicLadderEntries).slice(0, safeLimit);
}

/** Fenêtre de rétention calculée depuis `now` (timestamp ms). */
export function publicGuesserRetentionCutoff(now: number = Date.now()): Date {
    return new Date(now - PUBLIC_GUESSER_RETENTION_MS);
}

/** Borne la taille d'une page de classement public. */
export function clampPublicLadderLimit(limit: number): number {
    if (!Number.isFinite(limit)) return PUBLIC_GUESSER_LADDER_LIMIT;
    return Math.max(1, Math.min(Math.trunc(limit), PUBLIC_GUESSER_LADDER_LIMIT));
}
