"use client";

import { useState, useCallback, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";
import { DAYS_OF_WEEK, TIME_SLOTS, type AvailabilityMap, type DayOfWeek, type TimeSlot, type GlobalAvailability } from "@/lib/dofus-assets";
import { Clock, Sunrise, Sun, Moon, Sunset, ChevronLeft, ChevronRight, CalendarDays, Plane, Plus, Trash2, RotateCcw, Save, Undo2, type LucideIcon } from "lucide-react";
import { format, addWeeks, startOfWeek, endOfWeek, getISOWeek, getISOWeekYear } from "date-fns";
import { fr } from "date-fns/locale";
import {
    MAX_RANGES_PER_DAY,
    RANGE_STEP_MINUTES,
    TIME_SLOT_RANGES,
    buildAvailabilityIndex,
    formatDateKey,
    getAvailabilityRangesForDate,
    getWeekKey,
    isOnVacation,
    mergeAvailabilityRanges,
    migrateAvailabilityToV2,
    normalizeAvailabilityRanges,
    rangesToSlots,
    type AbsenceWindow,
    type AvailabilityRange,
    type GlobalAvailabilityV2,
} from "@/lib/planning-availability";
import { PLANNING_SLOTS, type PlanningSlotIconName } from "@/lib/planning-slots";

type SaveState = "idle" | "pending" | "saved" | "error";
type EditScope = "week" | "template";

interface AvailabilityHeatmapProps {
    availability?: GlobalAvailability | AvailabilityMap; // Accept both for compatibility
    onSave?: (availability: GlobalAvailabilityV2) => void | Promise<void>;
    readOnly?: boolean;
    vacationStart?: Date | null;
    vacationEnd?: Date | null;
    absences?: readonly AbsenceWindow[];
}

const SLOT_ICONS: Record<PlanningSlotIconName, LucideIcon> = {
    sunrise: Sunrise,
    sun: Sun,
    sunset: Sunset,
    moon: Moon,
};

const DAY_LABELS: Record<DayOfWeek, string> = {
    lundi: "Lun",
    mardi: "Mar",
    mercredi: "Mer",
    jeudi: "Jeu",
    vendredi: "Ven",
    samedi: "Sam",
    dimanche: "Dim",
};

const DAY_FULL_LABELS: Record<DayOfWeek, string> = {
    lundi: "Lundi",
    mardi: "Mardi",
    mercredi: "Mercredi",
    jeudi: "Jeudi",
    vendredi: "Vendredi",
    samedi: "Samedi",
    dimanche: "Dimanche",
};

function formatMinutes(minutes: number): string {
    if (minutes >= 24 * 60) return "24:00";
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function parseTimeInput(value: string, isEnd: boolean): number | null {
    const match = /^(\d{2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours < 0 || hours > 23 || (minutes !== 0 && minutes !== 30)) return null;
    if (isEnd && hours === 0 && minutes === 0) return 24 * 60;
    return hours * 60 + minutes;
}

/** Retire l'intervalle du créneau d'une plage (sans descendre sous 30 min). */
function subtractRange(ranges: readonly AvailabilityRange[], window: AvailabilityRange): AvailabilityRange[] {
    const next: AvailabilityRange[] = [];
    for (const range of ranges) {
        if (range.end <= window.start || range.start >= window.end) {
            next.push(range);
            continue;
        }
        if (range.start < window.start) {
            next.push({ start: range.start, end: window.start });
        }
        if (range.end > window.end) {
            next.push({ start: window.end, end: range.end });
        }
    }
    return normalizeAvailabilityRanges(next);
}

function toggleSlotRange(ranges: readonly AvailabilityRange[], slot: TimeSlot): AvailabilityRange[] {
    const window = TIME_SLOT_RANGES[slot];
    const covered = rangesToSlots(ranges).includes(slot);
    if (covered) return subtractRange(ranges, window);
    return mergeAvailabilityRanges([...ranges, { ...window }]);
}

export function AvailabilityHeatmap({
    availability = {},
    onSave,
    readOnly = false,
    vacationStart,
    vacationEnd,
    absences
}: AvailabilityHeatmapProps) {
    // -------------------------------------------------------------------------
    // STATE: MIGRATION & DATA
    // -------------------------------------------------------------------------

    // Normalisation v2 (migration douce v1 → v2 + purge > 12 semaines), calculée une fois.
    const initialData: GlobalAvailabilityV2 = useMemo(
        () => migrateAvailabilityToV2(availability),
        [availability],
    );

    const [globalData, setGlobalData] = useState<GlobalAvailabilityV2>(initialData);
    const [saveState, setSaveState] = useState<SaveState>("idle");
    const [dirty, setDirty] = useState(false);
    const lastSavedDataRef = useRef<GlobalAvailabilityV2>(initialData);

    // Week Navigation State (0 = current week)
    const [weekOffset, setWeekOffset] = useState(0);
    const [editScope, setEditScope] = useState<EditScope>("week");
    const [hoveredSlot, setHoveredSlot] = useState<{ day: DayOfWeek; slot: TimeSlot } | null>(null);
    const [drafts, setDrafts] = useState<Partial<Record<DayOfWeek, { start: string; end: string }>>>({});

    // -------------------------------------------------------------------------
    // HELPERS: DATE & KEYS
    // -------------------------------------------------------------------------

    // Get current view's reference date (Monday of the selected week)
    const currentMonday = useMemo(() => {
        const now = new Date();
        const start = startOfWeek(now, { weekStartsOn: 1 }); // Monday
        return addWeeks(start, weekOffset);
    }, [weekOffset]);

    // Clé de semaine ISO canonique : "YYYY-WNN" (année ISO + padding)
    const currentWeekKey = useMemo(() => getWeekKey(currentMonday), [currentMonday]);

    // Get actual dates for headers
    const weekDates = useMemo(() => {
        const dates = {} as Record<DayOfWeek, Date>;
        DAYS_OF_WEEK.forEach((day, idx) => {
            const date = new Date(currentMonday);
            date.setDate(currentMonday.getDate() + idx);
            dates[day] = date;
        });
        return dates;
    }, [currentMonday]);

    const weekDateKeys = useMemo(
        () => DAYS_OF_WEEK.map((day) => formatDateKey(weekDates[day])),
        [weekDates],
    );

    const hasWeekOverride = useMemo(
        () => weekDateKeys.some((key) => Object.prototype.hasOwnProperty.call(globalData.dates ?? {}, key)),
        [globalData.dates, weekDateKeys],
    );

    const hasDateOverride = useCallback(
        (day: DayOfWeek) => Object.prototype.hasOwnProperty.call(globalData.dates ?? {}, formatDateKey(weekDates[day])),
        [globalData.dates, weekDates],
    );

    // -------------------------------------------------------------------------
    // LOGIC: GET & SET SLOTS / PLAGES
    // -------------------------------------------------------------------------

    const getRangesForDay = useCallback((day: DayOfWeek): readonly AvailabilityRange[] => {
        if (editScope === "template") {
            return globalData.template?.[day] ?? [];
        }
        const index = buildAvailabilityIndex(globalData);
        return getAvailabilityRangesForDate(index, weekDates[day]);
    }, [editScope, globalData, weekDates]);

    const isSlotActive = useCallback((day: DayOfWeek, slot: TimeSlot) => {
        return rangesToSlots(getRangesForDay(day)).includes(slot);
    }, [getRangesForDay]);

    const isVacation = useCallback((day: DayOfWeek) => {
        return isOnVacation({ vacationStart, vacationEnd, absences }, weekDates[day]);
    }, [weekDates, vacationStart, vacationEnd, absences]);

    const isToday = (day: DayOfWeek) => {
        const today = new Date();
        const date = weekDates[day];
        return today.getDate() === date.getDate() &&
            today.getMonth() === date.getMonth() &&
            today.getFullYear() === date.getFullYear();
    };

    const isPast = (day: DayOfWeek) => {
        if (editScope === "template") return false;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const date = new Date(weekDates[day]);
        date.setHours(0, 0, 0, 0);
        return date < today;
    };

    const markDirty = (next: GlobalAvailabilityV2) => {
        setGlobalData(next);
        setDirty(true);
        if (saveState === "saved" || saveState === "error") setSaveState("idle");
    };

    const setDayRanges = (day: DayOfWeek, ranges: readonly AvailabilityRange[]) => {
        if (readOnly) return;
        if (editScope === "template") {
            const normalized = normalizeAvailabilityRanges(ranges);
            const nextTemplate = { ...(globalData.template ?? {}) };
            if (normalized.length > 0) nextTemplate[day] = normalized;
            else delete nextTemplate[day];
            markDirty({ ...globalData, template: nextTemplate });
            return;
        }
        const dateKey = formatDateKey(weekDates[day]);
        const normalized = normalizeAvailabilityRanges(ranges);
        markDirty({
            ...globalData,
            dates: { ...(globalData.dates ?? {}), [dateKey]: normalized },
        });
    };

    const toggleSlot = (day: DayOfWeek, slot: TimeSlot) => {
        if (readOnly) return;
        if (editScope === "week" && (isVacation(day) || isPast(day))) return;
        const current = getRangesForDay(day);
        setDayRanges(day, toggleSlotRange(current, slot));
    };

    const removeRange = (day: DayOfWeek, range: AvailabilityRange) => {
        if (readOnly) return;
        if (editScope === "week" && (isVacation(day) || isPast(day))) return;
        const current = getRangesForDay(day);
        const next = normalizeAvailabilityRanges(
            current.filter((item) => !(item.start === range.start && item.end === range.end)),
        );
        setDayRanges(day, next);
    };

    const getDraft = (day: DayOfWeek) => drafts[day] ?? { start: "18:00", end: "20:00" };

    const setDraftField = (day: DayOfWeek, field: "start" | "end", value: string) => {
        setDrafts((prev) => ({
            ...prev,
            [day]: { ...(prev[day] ?? { start: "18:00", end: "20:00" }), [field]: value },
        }));
    };

    const parsedDraft = (day: DayOfWeek): AvailabilityRange | null => {
        const draft = getDraft(day);
        const start = parseTimeInput(draft.start, false);
        const end = parseTimeInput(draft.end, true);
        if (start == null || end == null) return null;
        if (end <= start) return null;
        if (start % RANGE_STEP_MINUTES !== 0 || end % RANGE_STEP_MINUTES !== 0) return null;
        return { start, end };
    };

    const addRange = (day: DayOfWeek) => {
        if (readOnly) return;
        if (editScope === "week" && (isVacation(day) || isPast(day))) return;
        const range = parsedDraft(day);
        if (!range) return;
        const current = getRangesForDay(day);
        const merged = mergeAvailabilityRanges([...current, range]);
        if (merged.length > MAX_RANGES_PER_DAY) return;
        setDayRanges(day, merged);
    };

    const persist = async (data: GlobalAvailabilityV2) => {
        if (!onSave) {
            lastSavedDataRef.current = data;
            setDirty(false);
            setSaveState("saved");
            return;
        }
        setSaveState("pending");
        try {
            await onSave(data);
            lastSavedDataRef.current = data;
            setDirty(false);
            setSaveState("saved");
        } catch {
            // Les modifications restent à l'écran pour réessayer (aucune perte silencieuse).
            setSaveState("error");
        }
    };

    const resetWeekToTemplate = async () => {
        if (readOnly || !globalData.dates) return;
        const nextDates = { ...globalData.dates };
        for (const key of weekDateKeys) delete nextDates[key];
        const nextData: GlobalAvailabilityV2 = { ...globalData, dates: nextDates };
        markDirty(nextData);
        await persist(nextData);
    };

    const handleSave = async () => {
        if (readOnly) return;
        await persist(globalData);
    };

    const handleCancelEdits = () => {
        if (!dirty) return;
        setGlobalData(lastSavedDataRef.current);
        setDirty(false);
        setSaveState("idle");
    };

    // -------------------------------------------------------------------------
    // UI RENDER
    // -------------------------------------------------------------------------

    return (
        <div className="da-profil-panel p-4 sm:p-6 h-full flex flex-col relative overflow-hidden">

            {/* Header Controls */}
            <div className="flex flex-col sm:flex-row items-center justify-between mb-6 gap-4">
                <div className="flex items-center gap-2">
                    <Clock className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
                    <div>
                        <h3 className="text-sm font-medium text-foreground">Disponibilités</h3>
                        <p className="text-xs text-muted-foreground">
                            Semaine {getISOWeek(currentMonday)} • Année {getISOWeekYear(currentMonday)}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                    {!readOnly && saveState !== "idle" && (
                        <span
                            aria-live="polite"
                            className={cn(
                                "text-caption",
                                saveState === "error" ? "text-danger" : saveState === "saved" ? "text-success" : "text-muted-foreground",
                            )}
                        >
                            {saveState === "pending" ? "Enregistrement…" : saveState === "saved" ? "Enregistré" : "Échec de sauvegarde — réessayez"}
                        </span>
                    )}
                    {!readOnly && dirty && (
                        <>
                            <button
                                type="button"
                                onClick={handleCancelEdits}
                                className="px-2 py-1 text-caption font-medium rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground hover:bg-surface transition-colors inline-flex items-center gap-1"
                            >
                                <Undo2 className="w-3 h-3" aria-hidden="true" />
                                Annuler
                            </button>
                            <button
                                type="button"
                                onClick={handleSave}
                                disabled={saveState === "pending"}
                                className="px-2.5 py-1 text-caption font-semibold rounded-lg border border-border bg-info text-info-foreground hover:bg-info/90 transition-colors inline-flex items-center gap-1 disabled:opacity-50"
                            >
                                <Save className="w-3 h-3" aria-hidden="true" />
                                Enregistrer
                            </button>
                        </>
                    )}
                    {!readOnly && hasWeekOverride && (
                        <button
                            type="button"
                            onClick={() => { void resetWeekToTemplate(); }}
                            aria-label="Reprendre le modèle (réinitialiser la semaine)"
                            title="Reprendre le modèle / réinitialiser la semaine"
                            className="px-2 py-1 text-caption font-medium rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground hover:bg-surface transition-colors inline-flex items-center gap-1"
                        >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            Revenir au modèle
                        </button>
                    )}
                    <div className="flex items-center gap-2 bg-background/50 p-1 rounded-lg border border-border">
                        <button
                            type="button"
                            onClick={() => setWeekOffset(prev => prev - 1)}
                            className="p-1.5 hover:bg-surface rounded-md text-muted-foreground hover:text-foreground transition-colors"
                            aria-label="Semaine précédente"
                        >
                            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <div
                            className="px-2 text-xs font-medium text-foreground min-w-[140px] text-center flex items-center justify-center gap-2"
                            title={currentWeekKey}
                            data-week={currentWeekKey}
                        >
                            <CalendarDays className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
                            {weekOffset === 0 ? "Cette semaine" : format(currentMonday, "d MMMM", { locale: fr }) + " - " + format(endOfWeek(currentMonday, { weekStartsOn: 1 }), "d MMMM", { locale: fr })}
                        </div>
                        <button
                            type="button"
                            onClick={() => setWeekOffset(prev => prev + 1)}
                            className="p-1.5 hover:bg-surface rounded-md text-muted-foreground hover:text-foreground transition-colors"
                            aria-label="Semaine suivante"
                        >
                            <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </div>

            {/* Scope Switcher: exceptions datées vs modèle hebdomadaire */}
            {!readOnly && (
                <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="inline-flex w-full gap-1 rounded-lg border border-border bg-background/50 p-1 sm:w-auto" role="group" aria-label="Périmètre d'édition">
                        <button
                            type="button"
                            aria-pressed={editScope === "week"}
                            onClick={() => setEditScope("week")}
                            className={cn(
                                "flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-none",
                                editScope === "week" ? "bg-info/15 text-info" : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            Cette semaine
                        </button>
                        <button
                            type="button"
                            aria-pressed={editScope === "template"}
                            onClick={() => setEditScope("template")}
                            className={cn(
                                "flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-none",
                                editScope === "template" ? "bg-info/15 text-info" : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            Modèle hebdo
                        </button>
                    </div>
                    <p className="text-caption text-muted-foreground">
                        {editScope === "week"
                            ? "Modifier un jour crée une exception pour cette date. « Revenir au modèle » l'efface."
                            : "Semaine type appliquée à toutes les dates sans exception."}
                    </p>
                </div>
            )}

            {/* Grille de saisie horaire : plages libres (pas de 30 min) + raccourcis 4 créneaux */}
            <div className="flex-1">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {DAYS_OF_WEEK.map((day) => {
                        const date = weekDates[day];
                        const ranges = getRangesForDay(day);
                        const isVacationDay = editScope === "week" && isVacation(day);
                        const isPastDay = editScope === "week" && isPast(day);
                        const locked = readOnly || isVacationDay || isPastDay;
                        const overridden = editScope === "week" && hasDateOverride(day);
                        const draft = getDraft(day);
                        const draftValid = parsedDraft(day) != null;
                        const draftValue = getDraft(day);

                        return (
                            <div
                                key={day}
                                className={cn(
                                    "rounded-lg border border-border bg-background/40 p-2.5",
                                    isToday(day) && editScope === "week" && "border-primary/30 bg-primary/5",
                                    overridden && "border-info/30",
                                    isVacationDay && "opacity-80",
                                )}
                                data-day={day}
                                data-scope={editScope}
                            >
                                <div className="mb-2 flex items-center justify-between gap-1">
                                    <div className="min-w-0">
                                        <div className={cn("text-[11px] font-semibold uppercase tracking-wide", isToday(day) ? "text-primary" : "text-muted-foreground")}>
                                            {DAY_LABELS[day]}
                                        </div>
                                        <div className="text-base font-bold text-foreground">
                                            {editScope === "template" ? "Type" : date.getDate()}
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-end gap-1">
                                        {overridden && (
                                            <span className="rounded-md bg-info/10 px-1.5 py-0.5 text-[10px] font-semibold text-info">
                                                Exception
                                            </span>
                                        )}
                                        {isVacationDay && (
                                            <span className="rounded-md bg-info/10 px-1.5 py-0.5 text-[10px] font-semibold text-info inline-flex items-center gap-1" aria-label={`${DAY_FULL_LABELS[day]} en congés`}>
                                                <Plane className="w-2.5 h-2.5" aria-hidden="true" />
                                                Absent
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Raccourcis 4 créneaux historiques (aria-pressed) */}
                                <div className="grid grid-cols-4 gap-1" role="group" aria-label={`Créneaux rapides ${DAY_FULL_LABELS[day]}`}>
                                    {TIME_SLOTS.map((slot) => {
                                        const meta = PLANNING_SLOTS[slot];
                                        const Icon = SLOT_ICONS[meta.icon];
                                        const isActive = isSlotActive(day, slot);
                                        const isHovered = hoveredSlot?.day === day && hoveredSlot?.slot === slot;
                                        const activeTone = isActive && !isVacationDay && !isPastDay;
                                        return (
                                            <button
                                                key={slot}
                                                type="button"
                                                onClick={() => toggleSlot(day, slot)}
                                                onMouseEnter={() => !locked && setHoveredSlot({ day, slot })}
                                                onMouseLeave={() => !locked && setHoveredSlot(null)}
                                                disabled={locked}
                                                aria-pressed={isActive}
                                                aria-label={`${DAY_FULL_LABELS[day]} — ${meta.label} (${meta.hours})`}
                                                title={`${meta.label} (${meta.hours})`}
                                                className={cn(
                                                    "da-planning-heat-cell h-9 rounded-lg transition-colors duration-150 relative overflow-hidden inline-flex items-center justify-center",
                                                    activeTone && "da-planning-slot",
                                                    activeTone && meta.tone,
                                                    !activeTone && !isVacationDay && !isPastDay && "da-planning-heat-idle",
                                                    !locked && isHovered && "scale-105",
                                                    (isPastDay || isVacationDay) && "cursor-not-allowed opacity-50",
                                                    readOnly && "cursor-default",
                                                )}
                                            >
                                                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Plages horaires libres */}
                                <ul className="mt-2 flex flex-wrap gap-1" aria-label={`Plages de ${DAY_FULL_LABELS[day]}`}>
                                    {ranges.length === 0 && (
                                        <li className="text-caption text-muted-foreground">Aucune plage</li>
                                    )}
                                    {ranges.map((range) => (
                                        <li
                                            key={`${range.start}-${range.end}`}
                                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-1.5 py-1 text-[11px] text-foreground"
                                        >
                                            <span className="da-mono">{formatMinutes(range.start)}–{formatMinutes(range.end)}</span>
                                            {!locked && (
                                                <button
                                                    type="button"
                                                    onClick={() => removeRange(day, range)}
                                                    aria-label={`Supprimer la plage ${formatMinutes(range.start)} à ${formatMinutes(range.end)} de ${DAY_FULL_LABELS[day]}`}
                                                    className="rounded p-0.5 text-muted-foreground hover:text-danger transition-colors"
                                                >
                                                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                                                </button>
                                            )}
                                        </li>
                                    ))}
                                </ul>

                                {/* Ajout d'une plage libre */}
                                {!locked && (
                                    <div className="mt-2 flex flex-col gap-1.5">
                                        <div className="flex items-center gap-1">
                                            <label className="sr-only" htmlFor={`range-start-${day}`}>Début {DAY_FULL_LABELS[day]}</label>
                                            <input
                                                id={`range-start-${day}`}
                                                type="time"
                                                step={1800}
                                                value={draftValue.start}
                                                onChange={(e) => setDraftField(day, "start", e.target.value)}
                                                className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-1.5 text-[11px] text-foreground"
                                            />
                                            <span className="text-caption text-muted-foreground" aria-hidden="true">→</span>
                                            <label className="sr-only" htmlFor={`range-end-${day}`}>Fin {DAY_FULL_LABELS[day]}</label>
                                            <input
                                                id={`range-end-${day}`}
                                                type="time"
                                                step={1800}
                                                value={draft.end}
                                                onChange={(e) => setDraftField(day, "end", e.target.value)}
                                                className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-1.5 text-[11px] text-foreground"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => addRange(day)}
                                                disabled={!draftValid || ranges.length >= MAX_RANGES_PER_DAY}
                                                aria-label={`Ajouter la plage ${draft.start} à ${draft.end} pour ${DAY_FULL_LABELS[day]}`}
                                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:opacity-40"
                                            >
                                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                            </button>
                                        </div>
                                        {!draftValid && (
                                            <p className="text-[10px] text-danger">Horaires invalides (fin &gt; début, pas de 30 min).</p>
                                        )}
                                    </div>
                                )}
                                {isVacationDay && (
                                    <p className="mt-2 text-caption text-muted-foreground">Jour couvert par une absence.</p>
                                )}
                                {isPastDay && editScope === "week" && (
                                    <p className="mt-2 text-caption text-muted-foreground">Jour passé non modifiable.</p>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Legend with Hours */}
            <div className="flex flex-wrap items-center justify-center gap-4 mt-6 pt-4 border-t border-border text-caption text-muted-foreground">
                {TIME_SLOTS.map(slot => {
                    const meta = PLANNING_SLOTS[slot];
                    const Icon = SLOT_ICONS[meta.icon];
                    return (
                        <div key={slot} className="flex items-center gap-1.5">
                            <span className={cn("da-planning-slot da-planning-slot-dot w-2 h-2 rounded-full", meta.tone)} aria-hidden="true" />
                            <span className={cn("da-planning-slot da-planning-slot-text", meta.tone)}>
                                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                            <span>{meta.label} ({meta.hours})</span>
                        </div>
                    );
                })}
                <div className="flex items-center gap-1.5 ml-2 text-info"><Plane className="w-3.5 h-3.5" aria-hidden="true" /> <span>Absent (Congés)</span></div>
            </div>
        </div>
    );
}
