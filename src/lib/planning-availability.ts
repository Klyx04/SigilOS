/**
 * Planning — règles pures de dates, disponibilités et congés.
 *
 * Source unique partagée entre le calendrier de guilde, la heatmap de profil,
 * le rappel hebdomadaire et les server actions :
 *  - clé de semaine ISO normalisée `YYYY-WNN` (`getISOWeekYear` + padding) ;
 *  - disponibilités v2 bornées (`{ version: 2, template, dates }`) : modèle
 *    hebdomadaire + overrides par date en plages horaires libres (pas de 30 min),
 *    avec lecture rétro-compatible du format v1 (`template`/`weeks` par créneaux
 *    de 6 h) et migration douce `migrateAvailabilityToV2` ;
 *  - purge des overrides de plus de 12 semaines ;
 *  - congés multiples (`absences`) avec date de fin optionnelle (absence ouverte) ;
 *  - résumés par jour / filtres membres (dont « aujourd'hui » et « ce soir ») ;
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
// DISPONIBILITÉS — PLAGES HORAIRES LIBRES (v2)
// -----------------------------------------------------------------------------

export const RANGE_STEP_MINUTES = 30;
export const MAX_RANGES_PER_DAY = 8;
export const MAX_DATE_OVERRIDES = 180;
export const MAX_OVERRIDE_WEEKS = 52;
export const PURGE_OLD_OVERRIDES_WEEKS = 12;

export type AvailabilityRange = {
    /** Minutes depuis minuit (00:00 = 0), multiples de 30. */
    start: number;
    /** Minutes depuis minuit, borne exclusive, <= 1440 (24:00). */
    end: number;
};

export type AvailabilityDayRanges = Partial<Record<DayOfWeek, AvailabilityRange[]>>;
export type AvailabilityDateOverrides = Record<string, AvailabilityRange[]>;

export type GlobalAvailabilityV2 = {
    version: 2;
    template?: AvailabilityDayRanges;
    /** Overrides par date locale `YYYY-MM-DD` (tableau vide = indisponible ce jour). */
    dates?: AvailabilityDateOverrides;
    dismissedWeek?: string;
    dismissedAt?: string;
};

/** Fenêtres des 4 créneaux historiques (minutes depuis minuit). */
export const TIME_SLOT_RANGES: Record<TimeSlot, AvailabilityRange> = {
    matin: { start: 6 * 60, end: 12 * 60 },
    midi: { start: 12 * 60, end: 18 * 60 },
    soir: { start: 18 * 60, end: 24 * 60 },
    nuit: { start: 0, end: 6 * 60 },
};

export function formatDateKey(date: Date): string {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export function isValidDateKey(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    return (
        date.getFullYear() === year &&
        date.getMonth() === month - 1 &&
        date.getDate() === day
    );
}

function isRangedStart(value: unknown): value is number {
    return (
        typeof value === "number" &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 24 * 60 - RANGE_STEP_MINUTES &&
        value % RANGE_STEP_MINUTES === 0
    );
}

function isRangedEnd(value: unknown): value is number {
    return (
        typeof value === "number" &&
        Number.isInteger(value) &&
        value >= RANGE_STEP_MINUTES &&
        value <= 24 * 60 &&
        value % RANGE_STEP_MINUTES === 0
    );
}

/** Fusionne chevauchements et plages adjacentes, borne le nombre de plages. */
export function mergeAvailabilityRanges(ranges: readonly AvailabilityRange[]): AvailabilityRange[] {
    const sorted = ranges
        .filter((range) => isRangedStart(range.start) && isRangedEnd(range.end) && range.end > range.start)
        .map((range) => ({ start: range.start, end: range.end }))
        .sort((a, b) => (a.start - b.start) || (a.end - b.end));
    const merged: AvailabilityRange[] = [];
    for (const range of sorted) {
        const last = merged[merged.length - 1];
        if (last && range.start <= last.end) {
            if (range.end > last.end) last.end = range.end;
            continue;
        }
        merged.push(range);
        if (merged.length >= MAX_RANGES_PER_DAY) break;
    }
    return merged;
}

/** Normalise une entrée inconnue en plages valides (accepte aussi les anciens créneaux). */
export function normalizeAvailabilityRanges(raw: unknown): AvailabilityRange[] {
    if (!Array.isArray(raw)) return [];
    const ranges: AvailabilityRange[] = [];
    for (const entry of raw) {
        if (typeof entry === "string" && TIME_SLOTS.includes(entry as TimeSlot)) {
            ranges.push({ ...TIME_SLOT_RANGES[entry as TimeSlot] });
            continue;
        }
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
        const candidate = entry as { start?: unknown; end?: unknown };
        if (isRangedStart(candidate.start) && isRangedEnd(candidate.end) && candidate.end > candidate.start) {
            ranges.push({ start: candidate.start, end: candidate.end });
        }
    }
    return mergeAvailabilityRanges(ranges);
}

/** Créneaux de 6 h couverts (au moins 30 min de recouvrement) par des plages libres. */
export function rangesToSlots(ranges: readonly AvailabilityRange[]): TimeSlot[] {
    if (ranges.length === 0) return [];
    const covered: TimeSlot[] = [];
    for (const slot of TIME_SLOTS) {
        const window = TIME_SLOT_RANGES[slot];
        const overlaps = ranges.some(
            (range) => range.start < window.end && range.end > window.start,
        );
        if (overlaps) covered.push(slot);
    }
    return covered;
}

/** Convertit un ensemble de créneaux historiques en plages libres fusionnées. */
export function slotsToRanges(slots: readonly TimeSlot[]): AvailabilityRange[] {
    return mergeAvailabilityRanges(slots.map((slot) => ({ ...TIME_SLOT_RANGES[slot] })));
}

function normalizeDayRangesMap(raw: unknown): AvailabilityDayRanges {
    const map: AvailabilityDayRanges = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return map;
    const record = raw as Record<string, unknown>;
    for (const day of DAYS_OF_WEEK) {
        if (!(day in record)) continue;
        const ranges = normalizeAvailabilityRanges(record[day]);
        if (ranges.length > 0) map[day] = ranges;
    }
    return map;
}

function normalizeDateRangesMap(raw: unknown): AvailabilityDateOverrides {
    const dates: AvailabilityDateOverrides = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return dates;
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
        if (!isValidDateKey(key)) continue;
        dates[key] = normalizeAvailabilityRanges(value);
    }
    return dates;
}

/** Convertit une map jour → créneaux (v1) en map jour → plages (v2). */
export function availabilityMapToRanges(map: AvailabilityMap | null | undefined): AvailabilityDayRanges {
    const result: AvailabilityDayRanges = {};
    if (!map) return result;
    for (const day of DAYS_OF_WEEK) {
        const slots = map[day];
        if (!slots || slots.length === 0) continue;
        const ranges = slotsToRanges(slots);
        if (ranges.length > 0) result[day] = ranges;
    }
    return result;
}

/** Map jour → créneaux dérivée d une map de plages (compatibilité affichage/agrégats). */
export function availabilityRangesToMap(map: AvailabilityDayRanges | null | undefined): AvailabilityMap {
    const result: AvailabilityMap = {};
    if (!map) return result;
    for (const day of DAYS_OF_WEEK) {
        const slots = rangesToSlots(map[day] ?? []);
        if (slots.length > 0) result[day] = slots;
    }
    return result;
}

/** Lundi (date locale) d'une semaine ISO `YYYY-WNN` (W1 = semaine du 4 janvier). */
export function parseWeekKeyMonday(weekKey: string): Date | null {
    const match = /^(\d{4})-W(0?[1-9]|[1-4]\d|5[0-3])$/.exec(weekKey);
    if (!match) return null;
    const year = Number(match[1]);
    const week = Number(match[2]);
    const jan4 = new Date(year, 0, 4);
    const offset = (jan4.getDay() + 6) % 7;
    const monday = new Date(year, 0, 4 - offset);
    monday.setDate(monday.getDate() + (week - 1) * 7);
    return monday;
}

/** Retire les overrides de dates antérieures à `now - 12 semaines`. */
export function purgeOldDateOverrides(
    dates: AvailabilityDateOverrides,
    now: Date = new Date(),
): AvailabilityDateOverrides {
    const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    cutoff.setDate(cutoff.getDate() - PURGE_OLD_OVERRIDES_WEEKS * 7);
    const cutoffKey = formatDateKey(cutoff);
    const kept: AvailabilityDateOverrides = {};
    for (const [key, ranges] of Object.entries(dates)) {
        if (key >= cutoffKey) kept[key] = ranges;
    }
    return kept;
}

/**
 * Migration douce v1 → v2 : les 4 blocs de 6 h deviennent des plages libres,
 * les overrides hebdomadaires deviennent des overrides par date (7 jours de la
 * semaine ISO), puis les dates de plus de 12 semaines sont purgées.
 */
export function migrateAvailabilityToV2(
    raw: unknown,
    now: Date = new Date(),
): GlobalAvailabilityV2 {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return { version: 2, template: {}, dates: {} };
    }
    const record = raw as Record<string, unknown>;

    if (record.version === 2) {
        const result: GlobalAvailabilityV2 = {
            version: 2,
            template: normalizeDayRangesMap(record.template),
            dates: purgeOldDateOverrides(normalizeDateRangesMap(record.dates), now),
        };
        if (typeof record.dismissedWeek === "string" && record.dismissedWeek.length > 0) {
            result.dismissedWeek = record.dismissedWeek;
        }
        if (typeof record.dismissedAt === "string" && record.dismissedAt.length > 0) {
            result.dismissedAt = record.dismissedAt;
        }
        return result;
    }

    // Format plat legacy `{ lundi: ["matin"] }` ou `{ template, weeks }`.
    const isFlat = !("template" in record || "weeks" in record || "dismissedWeek" in record)
        && Object.keys(record).some((key) => DAYS_OF_WEEK.includes(key as DayOfWeek));
    const templateRaw = isFlat ? record : record.template;
    const template = availabilityMapToRanges(normalizeAvailabilityMap(templateRaw));

    const dates: AvailabilityDateOverrides = {};
    if (!isFlat && record.weeks && typeof record.weeks === "object" && !Array.isArray(record.weeks)) {
        for (const [weekKey, weekValue] of Object.entries(record.weeks as Record<string, unknown>)) {
            const monday = parseWeekKeyMonday(weekKey);
            if (!monday) continue;
            const weekMap = normalizeAvailabilityMap(weekValue);
            // Un override de semaine remplaçait tout le modèle : on matérialise
            // les 7 dates (y compris les jours vides) pour conserver la sémantique.
            for (let idx = 0; idx < 7; idx += 1) {
                const date = new Date(monday);
                date.setDate(monday.getDate() + idx);
                const day = DAYS_OF_WEEK[idx];
                dates[formatDateKey(date)] = slotsToRanges(weekMap[day] ?? []);
            }
        }
    }

    const purgedDates = purgeOldDateOverrides(dates, now);
    const result: GlobalAvailabilityV2 = {
        version: 2,
        template,
        dates: purgedDates,
    };
    if (!isFlat && typeof record.dismissedWeek === "string" && record.dismissedWeek.length > 0) {
        result.dismissedWeek = record.dismissedWeek;
    }
    if (!isFlat && typeof record.dismissedAt === "string" && record.dismissedAt.length > 0) {
        result.dismissedAt = record.dismissedAt;
    }
    return result;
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
    /** Format source : 1 = créneaux de 6 h (legacy/GlobalAvailability v1), 2 = plages libres. */
    version: 1 | 2;
    templateRanges: AvailabilityDayRanges;
    /** Overrides par date locale (v2 uniquement ; vide en v1). */
    datesRanges: AvailabilityDateOverrides;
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
    if (
        "template" in record ||
        "weeks" in record ||
        "dates" in record ||
        "version" in record ||
        "dismissedWeek" in record ||
        "dismissedAt" in record
    ) {
        return false;
    }
    return Object.keys(record).some((key) => DAY_SET.has(key));
}

function isV2AvailabilityObject(raw: unknown): boolean {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    const record = raw as Record<string, unknown>;
    return record.version === 2;
}

/** Indexe une disponibilité (legacy plate, GlobalAvailability v1 ou v2) une seule fois. */
export function buildAvailabilityIndex(raw: unknown): AvailabilityIndex {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return {
            template: {},
            weeks: {},
            legacy: false,
            version: 1,
            templateRanges: {},
            datesRanges: {},
        };
    }
    const record = raw as Record<string, unknown>;

    if (isV2AvailabilityObject(record)) {
        const templateRanges = normalizeDayRangesMap(record.template);
        return {
            template: availabilityRangesToMap(templateRanges),
            weeks: {},
            legacy: false,
            version: 2,
            templateRanges,
            datesRanges: normalizeDateRangesMap(record.dates),
        };
    }

    if (isLegacyAvailabilityObject(raw)) {
        const template = normalizeAvailabilityMap(record);
        return {
            template,
            weeks: {},
            legacy: true,
            version: 1,
            templateRanges: availabilityMapToRanges(template),
            datesRanges: {},
        };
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
    return {
        template,
        weeks,
        legacy: false,
        version: 1,
        templateRanges: availabilityMapToRanges(template),
        datesRanges: {},
    };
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

/** Plages effectives d'une date (priorité override de date v2 > semaine v1 > modèle). */
export function getAvailabilityRangesForDate(
    index: AvailabilityIndex,
    date: Date,
): readonly AvailabilityRange[] {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return [];
    const day = DAYS_OF_WEEK[(date.getDay() + 6) % 7];
    if (index.version === 2) {
        const key = formatDateKey(date);
        if (Object.prototype.hasOwnProperty.call(index.datesRanges, key)) {
            return index.datesRanges[key] ?? [];
        }
        return index.templateRanges[day] ?? [];
    }
    return slotsToRanges(getAvailabilitySlots(index, day, getWeekKey(date)));
}

/** Vrai si le jour porte un override de date v2. */
export function hasDateOverride(index: AvailabilityIndex, date: Date): boolean {
    if (index.version !== 2) return false;
    const key = formatDateKey(date);
    return Object.prototype.hasOwnProperty.call(index.datesRanges, key);
}

/** Créneaux d'un jour pour une date précise (override de date v2 respecté). */
export function getAvailabilitySlotsForDate(
    index: AvailabilityIndex,
    day: DayOfWeek,
    date: Date,
    weekKey: string = getWeekKey(date),
): readonly TimeSlot[] {
    if (index.version === 2) {
        const key = formatDateKey(date);
        if (Object.prototype.hasOwnProperty.call(index.datesRanges, key)) {
            return rangesToSlots(index.datesRanges[key] ?? []);
        }
        return index.template[day] ?? EMPTY_SLOTS;
    }
    return getAvailabilitySlots(index, day, weekKey);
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
// CONGÉS (date de fin optionnelle = absence ouverte, absences multiples)
// -----------------------------------------------------------------------------

export type VacationWindow = {
    vacationStart?: Date | string | null;
    vacationEnd?: Date | string | null;
    vacationReason?: string | null;
    /** Absences multiples (table `ProfileAbsence`) ; prioritaire si non vide. */
    absences?: readonly AbsenceWindow[] | null;
};

export type AbsenceWindow = {
    id?: string;
    startDate?: Date | string | null;
    endDate?: Date | string | null;
    reason?: string | null;
    visibility?: string | null;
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

function prepareDateRange(
    rawStart: Date | string | null | undefined,
    rawEnd: Date | string | null | undefined,
    reason: string | null,
): PreparedVacation {
    if (!hasRawValue(rawStart)) {
        return { startDay: null, endDay: null, openEnded: false, reason };
    }
    const start = parseDateValue(rawStart);
    if (!start) {
        return { startDay: null, endDay: null, openEnded: false, reason };
    }
    start.setHours(0, 0, 0, 0);

    // Date de fin absente / vide → absence ouverte (VacationMode « noEndDate »).
    if (!hasRawValue(rawEnd)) {
        return { startDay: start.getTime(), endDay: null, openEnded: true, reason };
    }
    const end = parseDateValue(rawEnd);
    if (!end) {
        // Fin corrompue : fail-closed, aucune absence n'est affichée.
        return { startDay: null, endDay: null, openEnded: false, reason };
    }
    end.setHours(23, 59, 59, 999);
    return { startDay: start.getTime(), endDay: end.getTime(), openEnded: false, reason };
}

/** Pré-calcule les bornes de congé d'un membre (une fois par membre, pas par cellule). */
export function prepareVacation(member: VacationWindow): PreparedVacation {
    return prepareDateRange(member.vacationStart, member.vacationEnd, member.vacationReason ?? null);
}

/** Prépare une absence (table `ProfileAbsence`). */
export function prepareAbsence(absence: AbsenceWindow): PreparedVacation {
    return prepareDateRange(absence.startDate, absence.endDate, absence.reason ?? null);
}

/** Liste préparée des absences d'un membre (multi-absences sinon repli legacy). */
export function prepareAbsences(member: VacationWindow): PreparedVacation[] {
    if (Array.isArray(member.absences)) {
        const prepared = member.absences
            .map((absence) => prepareAbsence(absence))
            .filter((absence) => absence.startDay != null);
        if (prepared.length > 0) return prepared;
    }
    const legacy = prepareVacation(member);
    return legacy.startDay != null ? [legacy] : [];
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

/** Vrai si le membre est en congé à cette date (une des absences, fin null = ouverte). */
export function isOnVacation(member: VacationWindow, date: Date): boolean {
    return prepareAbsences(member).some((absence) => isDateInVacation(absence, date));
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
    absences?: readonly AbsenceWindow[] | null;
    user?: { name?: string | null; image?: string | null } | null;
};

export type PreparedPlanningMember<T extends PlanningMemberLike = PlanningMemberLike> = {
    member: T;
    availability: AvailabilityIndex;
    vacation: PreparedVacation;
    /** Absences préparées (multi ou repli legacy). */
    absences: PreparedVacation[];
};

export function preparePlanningMember<T extends PlanningMemberLike>(member: T): PreparedPlanningMember<T> {
    const availability = buildAvailabilityIndex(member.availability);
    const absences = prepareAbsences(member);
    const vacation = absences[0] ?? prepareVacation(member);
    return {
        member,
        availability,
        vacation,
        absences,
    };
}

export function preparePlanningMembers<T extends PlanningMemberLike>(
    members: readonly T[],
): PreparedPlanningMember<T>[] {
    return members.map(preparePlanningMember);
}

/** Absence couvrant une date donnée (pour le motif affiché dans la grille). */
export function findAbsenceOnDate(
    prepared: PreparedPlanningMember,
    date: Date,
): PreparedVacation | null {
    for (const absence of prepared.absences) {
        if (isDateInVacation(absence, date)) return absence;
    }
    return null;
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
        const date = weekDates[day];
        const vacation = prepared.absences.some((absence) => isDateInVacation(absence, date));
        const slots = vacation
            ? EMPTY_SLOTS
            : getAvailabilitySlotsForDate(prepared.availability, day, date, weekKey);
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

export type MemberFilter = "ALL" | "AVAILABLE" | "VACATION" | "TODAY" | "TONIGHT";

export type MemberFilterContext = {
    /** Jour « aujourd'hui » (uniquement si la semaine affichée contient aujourd'hui). */
    day?: DayOfWeek;
};

export function matchesMemberFilter(
    state: Pick<MemberWeekState, "hasVacation" | "hasSlots" | "days">,
    filter: MemberFilter,
    context?: MemberFilterContext,
): boolean {
    if (filter === "VACATION") return state.hasVacation;
    if (filter === "AVAILABLE") return state.hasSlots;
    if (filter === "TODAY" || filter === "TONIGHT") {
        // Fail-closed : sans jour courant dans la semaine affichée, personne ne matche.
        if (!context?.day) return false;
        const dayState = state.days?.[context.day];
        if (!dayState || dayState.vacation) return false;
        if (filter === "TODAY") return dayState.slots.length > 0;
        return dayState.slots.includes("soir");
    }
    return true;
}

// -----------------------------------------------------------------------------
// ABSENCES MULTIPLES — bornes & helpers d'équilibre
// -----------------------------------------------------------------------------

export const MAX_PROFILE_ABSENCES = 20;

/** Nombre maximal d'absences atteint ? (refus fail-closed côté action). */
export function canAddProfileAbsence(currentCount: number): boolean {
    if (!Number.isFinite(currentCount)) return false;
    return Math.floor(currentCount) < MAX_PROFILE_ABSENCES;
}

/**
 * Sélectionne l'absence représentative à recopier dans les colonnes legacy
 * `UserProfile.vacation*` (compatibilité Rush/agenda/accueil) : en cours >
 * prochaine > la plus récente.
 */
export function pickRepresentativeAbsence<T extends {
    startDate: Date | string;
    endDate: Date | string | null;
}>(absences: readonly T[], now: Date = new Date()): T | null {
    if (absences.length === 0) return null;
    const nowMs = now.getTime();
    const prepared = absences
        .map((absence) => {
            const start = parseDateValue(absence.startDate);
            const endRaw = hasRawValue(absence.endDate) ? parseDateValue(absence.endDate) : null;
            return { absence, start, end: endRaw, openEnded: !hasRawValue(absence.endDate) };
        })
        .filter((entry): entry is { absence: T; start: Date; end: Date | null; openEnded: boolean } => !!entry.start);

    if (prepared.length === 0) return absences[0] ?? null;

    const active = prepared.find((entry) => {
        const startMs = entry.start.getTime();
        if (startMs > nowMs) return false;
        if (entry.openEnded) return true;
        if (!entry.end) return true;
        const end = new Date(entry.end);
        end.setHours(23, 59, 59, 999);
        return end.getTime() >= nowMs;
    });
    if (active) return active.absence;

    const upcoming = prepared
        .filter((entry) => entry.start.getTime() > nowMs)
        .sort((a, b) => a.start.getTime() - b.start.getTime());
    if (upcoming.length > 0) return upcoming[0].absence;

    const past = prepared.sort((a, b) => b.start.getTime() - a.start.getTime());
    return past[0].absence;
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

const dateKeySchema = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide")
    .refine(isValidDateKey, "Date invalide");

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

/** Plage horaire libre : bornes en minutes, pas de 30 min, fin > début. */
export const availabilityRangeSchema = z
    .strictObject({
        start: z.number().int().min(0).max(24 * 60 - RANGE_STEP_MINUTES),
        end: z.number().int().min(RANGE_STEP_MINUTES).max(24 * 60),
    })
    .refine((range) => range.start % RANGE_STEP_MINUTES === 0 && range.end % RANGE_STEP_MINUTES === 0, {
        message: "Les horaires doivent être sur un pas de 30 minutes",
    })
    .refine((range) => range.end > range.start, {
        message: "La fin doit être postérieure au début",
    });

const rangesSchema = z
    .array(availabilityRangeSchema)
    .max(MAX_RANGES_PER_DAY, "Trop de plages horaires pour un jour");

const rangesMapSchema = z.strictObject({
    lundi: rangesSchema.optional(),
    mardi: rangesSchema.optional(),
    mercredi: rangesSchema.optional(),
    jeudi: rangesSchema.optional(),
    vendredi: rangesSchema.optional(),
    samedi: rangesSchema.optional(),
    dimanche: rangesSchema.optional(),
});

const dateOverridesSchema = z
    .record(dateKeySchema, rangesSchema)
    .refine((dates) => {
        const keys = Object.keys(dates);
        if (keys.length > MAX_DATE_OVERRIDES) return false;
        const weeks = new Set<string>();
        for (const key of keys) {
            const [year, month, day] = key.split("-").map(Number);
            weeks.add(getWeekKey(new Date(year, month - 1, day)));
            if (weeks.size > MAX_OVERRIDE_WEEKS) return false;
        }
        return true;
    }, {
        message: "Trop d'overrides de dates ou de semaines personnalisées",
    });

/** Modèle JSON v2 : modèle hebdomadaire + overrides par date en plages libres. */
export const availabilityV2Schema = z.strictObject({
    version: z.literal(2),
    template: rangesMapSchema.optional(),
    dates: dateOverridesSchema.optional(),
    dismissedWeek: weekKeySchema.optional(),
    dismissedAt: z.string().max(64).optional(),
});

/** Au-delà d'un an de personnalisations par semaine, on refuse l'entrée. */
const MAX_CUSTOM_WEEKS = 52;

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
 *  - format v2 (`{ version: 2, template, dates }`) ;
 *  - format `GlobalAvailability` v1 (`{ template, weeks?, dismissedWeek?, dismissedAt? }`) ;
 *  - format plat legacy (`{ lundi: ["matin"], ... }`).
 * Objets stricts : aucune clé arbitraire, aucun jour / créneau inconnu.
 */
export const availabilityInputSchema = z.union([
    availabilityV2Schema,
    globalAvailabilitySchema,
    availabilityMapSchema,
]);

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

/** Bornes raisonnables d'une date d'absence (année 2020 → 2100). */
export function isAbsenceDateWithinBounds(value?: string | Date | null): boolean {
    if (!hasRawValue(value)) return false;
    const date = parseDateValue(value);
    if (!date) return false;
    const year = date.getUTCFullYear();
    return year >= 2020 && year <= 2100;
}
