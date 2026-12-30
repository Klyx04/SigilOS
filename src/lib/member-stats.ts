/**
 * Statistiques membre (Lot 1 de `PLAN-STATS-MEMBRE.md`) — règles pures partagées.
 *
 * Un seul endroit pour les périodes (7j / 30j / 90j / tout), les libellés et les
 * calculs de synthèse, sans dépendance serveur ni DB.
 */

export const MEMBER_STATS_PERIODS = [
    { id: "7d", label: "7 j", days: 7 },
    { id: "30d", label: "30 j", days: 30 },
    { id: "90d", label: "90 j", days: 90 },
    { id: "all", label: "Tout", days: null },
] as const;

export type MemberStatsPeriod = (typeof MEMBER_STATS_PERIODS)[number]["id"];

const PERIOD_DAYS = new Map<MemberStatsPeriod, number | null>(
    MEMBER_STATS_PERIODS.map((p) => [p.id, p.days]),
);

const DAY_MS = 86_400_000;

export function isMemberStatsPeriod(value: unknown): value is MemberStatsPeriod {
    return typeof value === "string" && PERIOD_DAYS.has(value as MemberStatsPeriod);
}

/** Date plancher pour filtrer les événements sur la période (`null` = tout). */
export function memberStatsSinceDate(period: MemberStatsPeriod, now: Date = new Date()): Date | null {
    const days = PERIOD_DAYS.get(period) ?? null;
    if (days === null) return null;
    return new Date(now.getTime() - days * DAY_MS);
}

/** Somme sûre des votes sur les 3 sources de sondages (jamais de `NaN`). */
export function summarizeMemberPollVotes(counts: {
    classic?: number | null;
    postDates?: number | null;
    discordPolls?: number | null;
}): number {
    const safe = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
    return safe(counts.classic) + safe(counts.postDates) + safe(counts.discordPolls);
}

export type MemberActivityReport = {
    period: MemberStatsPeriod;
    sinceAt: string | null;
    source: "profile" | "discordOnly";
    lastSeenAt: string | null;
    lastActivityAt: string | null;
    counters: {
        xp: number | null;
        contributionPoints: number;
        guildatons: number | null;
        achievementPoints: number;
        entraidePoints: number | null;
    } | null;
    discord: {
        messagesTotal: number;
        voiceMinutesTotal: number;
        repliesTotal: number | null;
        reactionsReceivedTotal: number | null;
        streamMinutesTotal: number | null;
        firstSeenAt: string | null;
        lastSeenAt: string | null;
    };
    dj: { created: number; joined: number } | null;
    events: { created: number; joined: number } | null;
    dreamRunsJoined: number | null;
    polls: { classic: number; postDates: number; discordPolls: number; total: number } | null;
    loans: { given: number; received: number } | null;
    services: { provided: number; requested: number } | null;
    ocreTrades: { sent: number; received: number } | null;
    marketListings: number | null;
    kamaDonations: { count: number; totalAmount: number } | null;
    achievementSubmissions: number | null;
    /** Réservé aux rôles `isAdmin` ou `canManageRaid` (`null` sinon). */
    raidPresence: { present: number; warned: number; excused: number; noShow: number } | null;
};
