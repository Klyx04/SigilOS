/**
 * Dashboard — règles pures des KPI de guilde (staff).
 *
 * Aucune I/O : les buckets mensuels/hebdomadaires, la répartition des classes et
 * le remplissage des groupes sont calculés ici pour être testés sans base.
 */

const MONTHS_SHORT_FR = [
    "janv.",
    "févr.",
    "mars",
    "avr.",
    "mai",
    "juin",
    "juil.",
    "août",
    "sept.",
    "oct.",
    "nov.",
    "déc.",
] as const;

const WEEKDAYS_SHORT_FR = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."] as const;

export type DashboardMonthlyGrowth = {
    key: string;
    label: string;
    joins: number;
    leaves: number;
    delta: number;
};

export type DashboardProfileStamp = {
    /** Date de création du profil, repli si `joinedAt` n'est pas fourni. */
    createdAt: Date | string;
    /** Date d'arrivée réelle en guilde (saisie manuelle, Discord, sinon création). */
    joinedAt?: Date | string | null;
    archivedAt?: Date | string | null;
};

function toDate(value: Date | string): Date | null {
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function monthKeyUTC(date: Date): string {
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function dayKeyUTC(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/**
 * Croissance mensuelle sur `months` mois (mois courant inclus, en UTC) :
 * arrivées = `joinedAt ?? createdAt`, départs = `archivedAt` + `extraLeaves`
 * (départs Discord suivis par le bot). Un profil sans date valide est ignoré
 * (jamais compté dans un mois inventé).
 */
export function buildMonthlyGrowth(
    stamps: readonly DashboardProfileStamp[],
    now: Date = new Date(),
    months = 6,
    options?: { extraLeaves?: readonly (Date | string | null | undefined)[] },
): DashboardMonthlyGrowth[] {
    const safeMonths = Math.max(1, Math.min(24, Math.floor(months)));
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const buckets: DashboardMonthlyGrowth[] = [];

    for (let offset = safeMonths - 1; offset >= 0; offset -= 1) {
        const d = new Date(Date.UTC(year, month - offset, 1));
        buckets.push({
            key: monthKeyUTC(d),
            label: MONTHS_SHORT_FR[d.getUTCMonth()],
            joins: 0,
            leaves: 0,
            delta: 0,
        });
    }

    const byKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
    for (const stamp of stamps) {
        const joined = toDate(stamp.joinedAt ?? stamp.createdAt);
        if (joined) {
            const bucket = byKey.get(monthKeyUTC(joined));
            if (bucket) bucket.joins += 1;
        }
        if (stamp.archivedAt) {
            const archived = toDate(stamp.archivedAt);
            if (archived) {
                const bucket = byKey.get(monthKeyUTC(archived));
                if (bucket) bucket.leaves += 1;
            }
        }
    }
    for (const value of options?.extraLeaves ?? []) {
        if (!value) continue;
        const left = toDate(value);
        if (!left) continue;
        const bucket = byKey.get(monthKeyUTC(left));
        if (bucket) bucket.leaves += 1;
    }

    for (const bucket of buckets) bucket.delta = bucket.joins - bucket.leaves;
    return buckets;
}

export type DashboardClassShare = {
    classe: string;
    count: number;
    share: number;
};

/**
 * Répartition des classes des membres actifs. Les classes vides deviennent
 * « Inconnu », les classes au-delà du top `max` sont regroupées dans « Autres ».
 */
export function buildClassDistribution(
    classes: readonly (string | null | undefined)[],
    options: { max?: number } = {},
): { total: number; entries: DashboardClassShare[] } {
    const max = Math.max(1, Math.min(12, Math.floor(options.max ?? 6)));
    const total = classes.length;
    if (total === 0) return { total: 0, entries: [] };

    const counts = new Map<string, number>();
    for (const raw of classes) {
        const clean = typeof raw === "string" ? raw.trim() : "";
        const label = clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : "Inconnu";
        counts.set(label, (counts.get(label) ?? 0) + 1);
    }

    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"));
    const top = sorted.slice(0, max);
    const restCount = sorted.slice(max).reduce((sum, [, count]) => sum + count, 0);
    if (restCount > 0) top.push(["Autres", restCount]);

    return {
        total,
        entries: top.map(([classe, count]) => ({
            classe,
            count,
            share: Math.round((count / total) * 100),
        })),
    };
}

export function summarizeGroupFill(
    groups: readonly { participantsCount: number; maxMembers: number }[],
): { activeGroups: number; filledSeats: number; totalSeats: number; fillRate: number } {
    let filledSeats = 0;
    let totalSeats = 0;
    for (const group of groups) {
        const max = Number.isFinite(group.maxMembers) ? Math.max(0, group.maxMembers) : 0;
        const participants = Number.isFinite(group.participantsCount) ? Math.max(0, group.participantsCount) : 0;
        if (max > 0) {
            filledSeats += Math.min(participants, max);
            totalSeats += max;
        }
    }
    return {
        activeGroups: groups.length,
        filledSeats,
        totalSeats,
        fillRate: totalSeats > 0 ? Math.round((filledSeats / totalSeats) * 100) : 0,
    };
}

export type DashboardWeeklyActivity = {
    key: string;
    label: string;
    count: number;
};

/** Activité des 7 derniers jours (aujourd'hui inclus), en UTC. */
export function buildWeeklyActivity(
    stamps: readonly { createdAt: Date | string }[],
    now: Date = new Date(),
): DashboardWeeklyActivity[] {
    const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const days: DashboardWeeklyActivity[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
        const d = new Date(todayStart - offset * 24 * 60 * 60 * 1000);
        days.push({
            key: dayKeyUTC(d),
            label: WEEKDAYS_SHORT_FR[d.getUTCDay()],
            count: 0,
        });
    }
    const byKey = new Map(days.map((day) => [day.key, day]));
    for (const stamp of stamps) {
        const date = toDate(stamp.createdAt);
        if (!date) continue;
        const bucket = byKey.get(dayKeyUTC(date));
        if (bucket) bucket.count += 1;
    }
    return days;
}

/** Heures vocales lisibles (« 20 h », « 1 h 30 », « 0 h »). */
export function formatVoiceHours(seconds: number): string {
    const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    let hours = Math.floor(safe / 3600);
    let minutes = Math.round((safe % 3600) / 60);
    if (minutes === 60) {
        hours += 1;
        minutes = 0;
    }
    if (hours === 0) return minutes > 0 ? `${minutes} min` : "0 h";
    return minutes > 0 ? `${hours} h ${String(minutes).padStart(2, "0")}` : `${hours} h`;
}
