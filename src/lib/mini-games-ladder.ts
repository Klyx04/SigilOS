export interface LadderLikeEntry {
    userId: string;
    bestScore: number;
}

/** Ordre déterministe : meilleur score décroissant, puis userId croissant. */
export function compareLadderEntries(a: LadderLikeEntry, b: LadderLikeEntry): number {
    const scoreDiff = (Number(b.bestScore) || 0) - (Number(a.bestScore) || 0);
    if (scoreDiff !== 0) return scoreDiff;
    return String(a.userId).localeCompare(String(b.userId));
}

export function sortLadderEntries<T extends LadderLikeEntry>(entries: T[], limit = 10): T[] {
    return [...entries].sort(compareLadderEntries).slice(0, Math.max(0, limit));
}

/**
 * Moyenne cumulative simple : `previousAverage` est la moyenne des
 * `previousCount` parties précédentes, `newValue` la valeur de la nouvelle partie.
 */
export function computeCumulativeAverage(
    previousAverage: number,
    previousCount: number,
    newValue: number,
): number {
    const count =
        Number.isFinite(previousCount) && previousCount > 0 ? Math.trunc(previousCount) : 0;
    const avg = Number.isFinite(previousAverage) ? previousAverage : 0;
    const value = Number.isFinite(newValue) ? newValue : 0;
    return (avg * count + value) / (count + 1);
}
