/**
 * Annuaire de guilde — règles pures de recherche, statut et tri.
 *
 * Une seule source pour la recherche accent-insensible, les filtres de statut
 * (en ligne, vacances, staff, essai, artisan) et le tri des cartes.
 */

export type DirectoryStatusFilter = "all" | "online" | "vacation" | "staff" | "trial" | "artisan";
export type DirectorySort = "alpha" | "classe" | "recent" | "activity";

export type DirectoryMemberLike = {
    pseudoDofus?: string | null;
    dofusPseudo?: string | null;
    displayName?: string | null;
    discordNickname?: string | null;
    classe?: string | null;
    user?: { name?: string | null } | null;
    altPseudos?: unknown;
    lastActivityAt?: string | Date | null;
    vacationStart?: string | Date | null;
    vacationEnd?: string | Date | null;
    createdAt?: string | Date | null;
    isAdmin?: boolean;
    isStaff?: boolean;
    trialValidated?: boolean;
    trialEndsAt?: string | Date | null;
    legendaryCrafts?: unknown;
};

const ONLINE_THRESHOLD_MS = 2 * 60 * 1000;

/** Minuscule, sans accents ni espaces superflus — pour comparer pseudos et recherches. */
export function normalizeDirectoryText(value: unknown): string {
    if (typeof value !== "string") return "";
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

function altPseudoStrings(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const values: string[] = [];
    for (const entry of raw) {
        if (typeof entry === "string") {
            values.push(entry);
            continue;
        }
        if (entry && typeof entry === "object") {
            const record = entry as Record<string, unknown>;
            if (typeof record.pseudo === "string") values.push(record.pseudo);
            if (typeof record.name === "string") values.push(record.name);
        }
    }
    return values;
}

export function memberDisplayName(member: DirectoryMemberLike): string {
    return (
        member.displayName ||
        member.pseudoDofus ||
        member.dofusPseudo ||
        member.discordNickname ||
        member.user?.name ||
        "Voyageur"
    );
}

/** Recherche accent-insensible : pseudo principal, mules, classe, surnom Discord, nom de compte. */
export function matchesDirectorySearch(member: DirectoryMemberLike, rawQuery: string): boolean {
    const query = normalizeDirectoryText(rawQuery);
    if (!query) return true;
    const haystack = [
        member.pseudoDofus,
        member.dofusPseudo,
        member.displayName,
        member.discordNickname,
        member.classe,
        member.user?.name,
        ...altPseudoStrings(member.altPseudos),
    ]
        .map((value) => normalizeDirectoryText(value))
        .filter(Boolean);
    return haystack.some((value) => value.includes(query));
}

function toMs(value: string | Date | null | undefined): number | null {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    const ms = date.getTime();
    return Number.isNaN(ms) ? null : ms;
}

export function isMemberOnVacation(member: DirectoryMemberLike, nowMs: number): boolean {
    const start = toMs(member.vacationStart);
    if (start === null || start > nowMs) return false;
    const end = toMs(member.vacationEnd);
    return end === null || end >= nowMs;
}

export function isMemberOnline(member: DirectoryMemberLike, nowMs: number): boolean {
    const last = toMs(member.lastActivityAt);
    return last !== null && nowMs - last >= 0 && nowMs - last < ONLINE_THRESHOLD_MS;
}

/** Absence déclarée mais pas encore commencée. */
export function isMemberUpcomingVacation(member: DirectoryMemberLike, nowMs: number): boolean {
    const start = toMs(member.vacationStart);
    return start !== null && start > nowMs;
}

export function isMemberOnTrial(member: DirectoryMemberLike, nowMs: number): boolean {
    if (member.trialValidated !== false || !member.trialEndsAt) return false;
    const ends = toMs(member.trialEndsAt);
    return ends !== null && ends >= nowMs;
}

export function matchesDirectoryStatus(
    member: DirectoryMemberLike,
    status: DirectoryStatusFilter,
    nowMs: number,
): boolean {
    switch (status) {
        case "online":
            // Aligné sur la carte : une absence en cours ou à venir prime sur « En ligne ».
            return (
                isMemberOnline(member, nowMs) &&
                !isMemberOnVacation(member, nowMs) &&
                !isMemberUpcomingVacation(member, nowMs)
            );
        case "vacation":
            return isMemberOnVacation(member, nowMs);
        case "staff":
            return Boolean(member.isStaff ?? member.isAdmin);
        case "trial":
            return isMemberOnTrial(member, nowMs);
        case "artisan":
            return Array.isArray(member.legendaryCrafts) && member.legendaryCrafts.length > 0;
        default:
            return true;
    }
}

/** Tri stable sans muter la liste d'origine. */
export function sortDirectoryMembers<T extends DirectoryMemberLike>(
    members: readonly T[],
    sort: DirectorySort,
): T[] {
    const list = [...members];
    const byName = (a: T, b: T) =>
        memberDisplayName(a).localeCompare(memberDisplayName(b), "fr", { sensitivity: "base" });
    switch (sort) {
        case "classe":
            return list.sort((a, b) => (a.classe || "zzz").localeCompare(b.classe || "zzz", "fr") || byName(a, b));
        case "recent":
            return list.sort((a, b) => (toMs(b.createdAt) ?? 0) - (toMs(a.createdAt) ?? 0) || byName(a, b));
        case "activity":
            return list.sort((a, b) => (toMs(b.lastActivityAt) ?? 0) - (toMs(a.lastActivityAt) ?? 0) || byName(a, b));
        case "alpha":
        default:
            return list.sort(byName);
    }
}
