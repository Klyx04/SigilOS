export interface LadderLikeEntry {
    userId: string;
    bestScore: number;
}

/** Profil ACTIVE minimal d'un membre de la guilde pour enrichir un classement. */
export interface GuildLadderMemberProfile {
    userId: string;
    pseudoDofus?: string | null;
    discordNickname?: string | null;
    user?: { name?: string | null; image?: string | null } | null;
}

export interface GuildLadderMemberDisplay {
    userName: string;
    userAvatar: string | null;
}

/**
 * Prix d'affichage d'un membre dans un classement : pseudo de guilde courant
 * (puis surnom Discord, puis nom de compte), et avatar Discord courant.
 */
export function buildGuildLadderMemberDisplay(
    profile: GuildLadderMemberProfile,
    fallbackName?: string | null,
): GuildLadderMemberDisplay {
    const userName =
        profile.pseudoDofus?.trim() ||
        profile.discordNickname?.trim() ||
        profile.user?.name?.trim() ||
        fallbackName?.trim() ||
        "Membre";
    return {
        userName,
        userAvatar: profile.user?.image ?? null,
    };
}

export function indexGuildLadderMembers(
    profiles: GuildLadderMemberProfile[],
    fallbackNames?: Map<string, string | null>,
): Map<string, GuildLadderMemberDisplay> {
    const byUserId = new Map<string, GuildLadderMemberDisplay>();
    for (const profile of profiles) {
        if (!profile?.userId || byUserId.has(profile.userId)) continue;
        byUserId.set(
            profile.userId,
            buildGuildLadderMemberDisplay(profile, fallbackNames?.get(profile.userId)),
        );
    }
    return byUserId;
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
