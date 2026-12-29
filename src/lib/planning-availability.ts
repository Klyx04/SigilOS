/**
 * Planning — règles pures de dates, disponibilités et congés.
 *
 * Source unique partagée entre le calendrier de guilde, la heatmap de profil,
 * le rappel hebdomadaire et les server actions :
 *  - clé de semaine ISO normalisée `YYYY-WNN` (`getISOWeekYear` + padding) ;
 *  - lecture indexée de `GlobalAvailability` (template + override de semaine)
 *    sans refaire `Object.keys` à chaque cellule ;
 *  - congés avec date de fin optionnelle (absence ouverte) ;
 *  - résumés par jour / filtre membres ;
 *  - schéma Zod borné des disponibilités (plus de `z.any()`).
 */
import { getISOWeek, getISOWeekYear } from "date-fns";
import { z } from "zod";
import {
    DAYS_OF_WEEK,
    TIME_SLOTS,
    type AvailabilityMap,
    type DayOfWeek,
    type TimeSlot,
} from "./dofus-assets";

// -----------------------------------------------------------------------------
// SEMAINE ISO
// -----------------------------------------------------------------------------

/**
 * Clé de semaine ISO au format `YYYY-WNN` (année ISO, numéro sur 2 chiffres).
 *
 * Piège corrigé : `getYear` (année civile) combiné à `getISOWeek` produisait
 * `2027-W53` ou `2026-W1` aux frontières d'année, ce qui ne correspondait ni
 * à la heatmap ni au rappel hebdomadaire (`W01`).
 */
export function getWeekKey(date: Date): string {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
    return `${getISOWeekYear(date)}-W${String(getISOWeek(date)).padStart(2, "0")}`;
}

// -----------------------------------------------------------------------------
// DISPONIBILITÉS (lecture indexée)
// -----------------------------------------------------------------------------

const DAY_SET = new Set<string>(DAYS_OF_WEEK);
const SLOT_SET = new Set<string>(TIME_SLOTS);

export const EMPTY_SLOTS: readonly TimeSlot[] = Object.freeze([]);

export type AvailabilityIndex = {
    template: AvailabilityMap;
    weeks: Record<string, AvailabilityMap>;
    legacy: boolean;
};

function normalizeSlots(raw: unknown): TimeSlot[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<TimeSlot>();
    const slots: TimeSlot[] = [];
    for (const value of raw) {
        if (typeof value !== "string" || !SLOT_SET.has(value)) continue;
        const slot = value as TimeSlot;
        if (seen.has(slot)) continue;
        seen.add(slot);
        slots.push(slot);
        if (slots.length === TIME_SLOTS.length) break;
    }
    return slots;
}

function normalizeAvailabilityMap(raw: unknown): AvailabilityMap {
    const map: AvailabilityMap = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return map;
    const record = raw as Record<string, unknown>;
    for (const day of DAYS_OF_WEEK) {
        if (!(day in record)) continue;
        const slots = normalizeSlots(record[day]);
        if (slots.length > 0) map[day] = slots;
    }
    return map;
}

function isLegacyAvailabilityObject(raw: unknown): boolean {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    const record = raw as Record<string, unknown>;
    if ("template" in record || "weeks" in record || "dismissedWeek" in record || "dismissedAt" in record) {
        return false;
    }
    return Object.keys(record).some((key) => DAY_SET.has(key));
}

/** Indexe une disponibilité (legacy plate ou `GlobalAvailability`) une seule fois. */
export function buildAvailabilityIndex(raw: unknown): AvailabilityIndex {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return { template: {}, weeks: {}, legacy: false };
    }
    const record = raw as Record<string, unknown>;
    if (isLegacyAvailabilityObject(raw)) {
        return { template: normalizeAvailabilityMap(record), weeks: {}, legacy: true };
    }
    const template = normalizeAvailabilityMap(record.template);
    const weeks: Record<string, AvailabilityMap> = {};
    const weeksRaw = record.weeks;
    if (weeksRaw && typeof weeksRaw === "object" && !Array.isArray(weeksRaw)) {
        for (const [key, value] of Object.entries(weeksRaw as Record<string, unknown>)) {
            if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
            weeks[key] = normalizeAvailabilityMap(value);
        }
    }
    return { template, weeks, legacy: false };
}

/** Map jour → créneaux effective pour une semaine : override de semaine prioritaire, sinon modèle. */
export function getWeekAvailability(index: AvailabilityIndex, weekKey: string): AvailabilityMap {
    return index.weeks[weekKey] ?? index.template;
}

/** Créneaux d'un jour pour une semaine donnée (lecture O(1) sur l'index préparé). */
export function getAvailabilitySlots(
    index: AvailabilityIndex,
    day: DayOfWeek,
    weekKey: string,
): readonly TimeSlot[] {
    const map = getWeekAvailability(index, weekKey);
    return map[day] ?? EMPTY_SLOTS;
}

/** Raccourci hors composant : indexe puis lit un jour. */
export function availabilityForDay(
    rawAvailability: unknown,
    day: DayOfWeek,
    weekKey: string,
): readonly TimeSlot[] {
    return getAvailabilitySlots(buildAvailabilityIndex(rawAvailability), day, weekKey);
}

// -----------------------------------------------------------------------------
// CONGÉS (date de fin optionnelle = absence ouverte)
// -----------------------------------------------------------------------------

export type VacationWindow = {
    vacationStart?: Date | string | null;
    vacationEnd?: Date | string | null;
    vacationReason?: string | null;
};

export type PreparedVacation = {
    /** Timestamp du début de journée (00:00:00.000), ou null si pas de congé exploitable. */
    startDay: number | null;
    /** Timestamp de fin de journée (23:59:59.999), ou null si absence ouverte (sans fin). */
    endDay: number | null;
    /** Vrai quand `vacationStart` existe sans `vacationEnd` (congé sans date de fin). */
    openEnded: boolean;
    reason: string | null;
};

function parseDateValue(value: Date | string | null | undefined): Date | null {
    if (value == null || value === "") return null;
    const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function hasRawValue(value: Date | string | null | undefined): boolean {
    return value != null && value !== "";
}

/** Pré-calcule les bornes de congé d'un membre (une fois par membre, pas par cellule). */
export function prepareVacation(member: VacationWindow): PreparedVacation {
    const reason = member.vacationReason ?? null;
    if (!hasRawValue(member.vacationStart)) {
        return { startDay: null, endDay: null, openEnded: false, reason };
    }
    const start = parseDateValue(member.vacationStart);
    if (!start) {
        return { startDay: null, endDay: null, openEnded: false, reason };
    }
    start.setHours(0, 0, 0, 0);

    // Date de fin absente / vide → absence ouverte (VacationMode « noEndDate »).
    if (!hasRawValue(member.vacationEnd)) {
        return { startDay: start.getTime(), endDay: null, openEnded: true, reason };
    }
    const end = parseDateValue(member.vacationEnd);
    if (!end) {
        // Fin corrompue : fail-closed, aucune absence n'est affichée.
        return { startDay: null, endDay: null, openEnded: false, reason };
    }
    end.setHours(23, 59, 59, 999);
    return { startDay: start.getTime(), endDay: end.getTime(), openEnded: false, reason };
}

/** Vrai si la date tombe dans la fenêtre de congé préparée (bornes inclusives, jour entier). */
export function isDateInVacation(prepared: PreparedVacation, date: Date): boolean {
    if (prepared.startDay == null) return false;
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
    const d = new Date(date);
    d.setHours(12, 0, 0, 0);
    const time = d.getTime();
    if (time < prepared.startDay) return false;
    if (prepared.endDay == null) return true;
    return time <= prepared.endDay;
}

/** Raccourci : le membre est-il en congé à cette date ? (fin null = absence ouverte) */
export function isOnVacation(member: VacationWindow, date: Date): boolean {
    return isDateInVacation(prepareVacation(member), date);
}

// -----------------------------------------------------------------------------
// MEMBRES : PRÉPARATION, SEMAINE, RÉSUMÉS, FILTRE
// -----------------------------------------------------------------------------

export type PlanningMemberLike = {
    id: string;
    pseudoDofus?: string | null;
    discordNickname?: string | null;
    classe?: string | null;
    discordRoleName?: string | null;
    roleName?: string | null;
    availability?: unknown;
    vacationStart?: Date | string | null;
    vacationEnd?: Date | string | null;
    vacationReason?: string | null;
    user?: { name?: string | null; image?: string | null } | null;
};

export type PreparedPlanningMember<T extends PlanningMemberLike = PlanningMemberLike> = {
    member: T;
    availability: AvailabilityIndex;
    vacation: PreparedVacation;
};

export function preparePlanningMember<T extends PlanningMemberLike>(member: T): PreparedPlanningMember<T> {
    return {
        member,
        availability: buildAvailabilityIndex(member.availability),
        vacation: prepareVacation(member),
    };
}

export function preparePlanningMembers<T extends PlanningMemberLike>(
    members: readonly T[],
): PreparedPlanningMember<T>[] {
    return members.map(preparePlanningMember);
}

export function planningMemberName(member: PlanningMemberLike): string {
    return member.pseudoDofus || member.discordNickname || member.user?.name || "Membre";
}

export function planningMemberRole(member: PlanningMemberLike): string {
    return member.roleName || member.discordRoleName || "Membre";
}

export type MemberDayState = {
    vacation: boolean;
    slots: readonly TimeSlot[];
};

export type MemberWeekState = {
    days: Record<DayOfWeek, MemberDayState>;
    hasVacation: boolean;
    hasSlots: boolean;
};

/** Calcule en une passe les 7 jours d'un membre pour la semaine affichée. */
export function computeMemberWeekState(
    prepared: PreparedPlanningMember,
    weekDates: Record<DayOfWeek, Date>,
    weekKey: string,
): MemberWeekState {
    const days = {} as Record<DayOfWeek, MemberDayState>;
    let hasVacation = false;
    let hasSlots = false;
    for (const day of DAYS_OF_WEEK) {
        const vacation = isDateInVacation(prepared.vacation, weekDates[day]);
        const slots = vacation ? EMPTY_SLOTS : getAvailabilitySlots(prepared.availability, day, weekKey);
        days[day] = { vacation, slots };
        if (vacation) hasVacation = true;
        else if (slots.length > 0) hasSlots = true;
    }
    return { days, hasVacation, hasSlots };
}

export type DaySummary = {
    available: number;
    absent: number;
};

/** Résumé dispo / absent par jour, calculé une seule fois sur les lignes filtrées. */
export function summarizeDayStates(
    states: readonly Pick<MemberWeekState, "days">[],
): Record<DayOfWeek, DaySummary> {
    const summaries = {} as Record<DayOfWeek, DaySummary>;
    for (const day of DAYS_OF_WEEK) {
        let available = 0;
        let absent = 0;
        for (const state of states) {
            const dayState = state.days[day];
            if (dayState.vacation) absent += 1;
            else if (dayState.slots.length > 0) available += 1;
        }
        summaries[day] = { available, absent };
    }
    return summaries;
}

export type BestSlot = {
    day: DayOfWeek;
    slot: TimeSlot;
    /** Nombre de membres disponibles sur ce créneau (hors congés). */
    count: number;
};

/**
 * Meilleurs créneaux de la semaine, en une passe O(n) sur les états préparés :
 * compte chaque créneau coché par les membres affichés (les congés ne comptent
 * jamais), puis retourne les `limit` premiers (départage stable jour → créneau).
 */
export function computeBestSlots(
    states: readonly Pick<MemberWeekState, "days">[],
    limit = 3,
): BestSlot[] {
    const dayCount = DAYS_OF_WEEK.length;
    const slotCount = TIME_SLOTS.length;
    const counts = new Array<number>(dayCount * slotCount).fill(0);

    for (const state of states) {
        for (let dayIdx = 0; dayIdx < dayCount; dayIdx += 1) {
            const dayState = state.days[DAYS_OF_WEEK[dayIdx]];
            if (!dayState || dayState.vacation) continue;
            for (const slot of dayState.slots) {
                const slotIdx = TIME_SLOTS.indexOf(slot);
                if (slotIdx === -1) continue;
                counts[dayIdx * slotCount + slotIdx] += 1;
            }
        }
    }

    const results: BestSlot[] = [];
    for (let dayIdx = 0; dayIdx < dayCount; dayIdx += 1) {
        for (let slotIdx = 0; slotIdx < slotCount; slotIdx += 1) {
            const count = counts[dayIdx * slotCount + slotIdx];
            if (count <= 0) continue;
            results.push({
                day: DAYS_OF_WEEK[dayIdx],
                slot: TIME_SLOTS[slotIdx],
                count,
            });
        }
    }

    results.sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        const dayDiff = DAYS_OF_WEEK.indexOf(a.day) - DAYS_OF_WEEK.indexOf(b.day);
        if (dayDiff !== 0) return dayDiff;
        return TIME_SLOTS.indexOf(a.slot) - TIME_SLOTS.indexOf(b.slot);
    });

    const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 3;
    return results.slice(0, safeLimit);
}

export type MemberFilter = "ALL" | "AVAILABLE" | "VACATION";

export function matchesMemberFilter(
    state: Pick<MemberWeekState, "hasVacation" | "hasSlots">,
    filter: MemberFilter,
): boolean {
    if (filter === "VACATION") return state.hasVacation;
    if (filter === "AVAILABLE") return state.hasSlots;
    return true;
}

// -----------------------------------------------------------------------------
// VALIDATION (Zod borné)
// -----------------------------------------------------------------------------

/**
 * Clé de semaine ISO : accepte `2026-W03` (format canonique) et `2026-W3`
 * (anciennes données enregistrées avant le padding) ; refuse W00 / W54 / clé libre.
 */
const weekKeySchema = z
    .string()
    .regex(/^\d{4}-W(?:0?[1-9]|[1-4]\d|5[0-3])$/, "Clé de semaine invalide");

const slotsSchema = z.array(z.enum(TIME_SLOTS)).max(TIME_SLOTS.length, "Trop de créneaux");

const availabilityMapSchema = z.strictObject({
    lundi: slotsSchema.optional(),
    mardi: slotsSchema.optional(),
    mercredi: slotsSchema.optional(),
    jeudi: slotsSchema.optional(),
    vendredi: slotsSchema.optional(),
    samedi: slotsSchema.optional(),
    dimanche: slotsSchema.optional(),
});

/** Au-delà d'un an de personnalisations par semaine, on refuse l'entrée. */
const MAX_CUSTOM_WEEKS = 60;

const globalAvailabilitySchema = z.strictObject({
    template: availabilityMapSchema.optional(),
    weeks: z
        .record(weekKeySchema, availabilityMapSchema)
        .refine((weeks) => Object.keys(weeks).length <= MAX_CUSTOM_WEEKS, {
            message: "Trop de semaines personnalisées",
        })
        .optional(),
    dismissedWeek: weekKeySchema.optional(),
    dismissedAt: z.string().max(64).optional(),
});

/**
 * Entrée `availability` d'`updateAvailability` :
 *  - format `GlobalAvailability` (`{ template, weeks?, dismissedWeek?, dismissedAt? }`) ;
 *  - format plat legacy (`{ lundi: ["matin"], ... }`).
 * Objets stricts : aucune clé arbitraire, aucun jour / créneau inconnu.
 */
export const availabilityInputSchema = z.union([globalAvailabilitySchema, availabilityMapSchema]);

/**
 * Bornes de dates de congé :
 *  - `start` vide + `end` vide → OK (effacement) ;
 *  - `end` vide avec `start` renseigné → OK (absence ouverte) ;
 *  - `end` sans `start` → refusé ;
 *  - `end < start` → refusé ; `end === start` → accepté (journée unique).
 */
export function isVacationRangeValid(
    start?: string | Date | null,
    end?: string | Date | null,
): boolean {
    if (!hasRawValue(start)) return !hasRawValue(end);
    const startDate = parseDateValue(start);
    if (!startDate) return false;
    if (!hasRawValue(end)) return true;
    const endDate = parseDateValue(end);
    if (!endDate) return false;
    return endDate.getTime() >= startDate.getTime();
}
