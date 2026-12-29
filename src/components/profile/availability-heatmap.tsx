"use client";

import { useState, useCallback, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";
import { DAYS_OF_WEEK, TIME_SLOTS, type AvailabilityMap, type DayOfWeek, type TimeSlot, type GlobalAvailability } from "@/lib/dofus-assets";
import { useDebouncedCallback } from "use-debounce";
import { Clock, Sunrise, Sun, Moon, Sunset, ChevronLeft, ChevronRight, CalendarDays, Plane, type LucideIcon } from "lucide-react";
import { format, addWeeks, startOfWeek, endOfWeek, getISOWeek, getISOWeekYear } from "date-fns";
import { fr } from "date-fns/locale";
import { getWeekKey, isOnVacation } from "@/lib/planning-availability";
import { PLANNING_SLOTS, type PlanningSlotIconName } from "@/lib/planning-slots";

type SaveState = "idle" | "pending" | "saved" | "error";

interface AvailabilityHeatmapProps {
    availability?: GlobalAvailability | AvailabilityMap; // Accept both for compatibility
    onSave?: (availability: GlobalAvailability) => void | Promise<void>;
    readOnly?: boolean;
    vacationStart?: Date | null;
    vacationEnd?: Date | null;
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

export function AvailabilityHeatmap({
    availability = {},
    onSave,
    readOnly = false,
    vacationStart,
    vacationEnd
}: AvailabilityHeatmapProps) {
    // -------------------------------------------------------------------------
    // STATE: MIGRATION & DATA
    // -------------------------------------------------------------------------

    // Normalize input data to GlobalAvailability structure
    const initialData: GlobalAvailability = useMemo(() => {
        // Check if it's legacy data (simple map)
        const isLegacy = Object.keys(availability).some(k => DAYS_OF_WEEK.includes(k as any));

        if (isLegacy) {
            return {
                template: availability as AvailabilityMap,
                weeks: {}
            };
        }

        return (availability as GlobalAvailability).template ? (availability as GlobalAvailability) : { template: {}, weeks: {} };
    }, [availability]);

    const [globalData, setGlobalData] = useState<GlobalAvailability>(initialData);
    const [saveState, setSaveState] = useState<SaveState>("idle");
    const lastSavedDataRef = useRef<GlobalAvailability>(initialData);

    // Week Navigation State (0 = current week)
    const [weekOffset, setWeekOffset] = useState(0);
    const [hoveredSlot, setHoveredSlot] = useState<{ day: DayOfWeek, slot: TimeSlot } | null>(null);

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
        const dates: Record<DayOfWeek, Date> = {} as any;
        DAYS_OF_WEEK.forEach((day, idx) => {
            const date = new Date(currentMonday);
            date.setDate(currentMonday.getDate() + idx);
            dates[day] = date;
        });
        return dates;
    }, [currentMonday]);

    // -------------------------------------------------------------------------
    // LOGIC: GET & SET SLOTS
    // -------------------------------------------------------------------------

    // Get effective availability for current view
    // Priority: Specific Week > Template > Empty
    const currentWeekData = useMemo(() => {
        return globalData.weeks?.[currentWeekKey] ?? globalData.template ?? {};
    }, [globalData, currentWeekKey]);

    const hasWeekOverride = !!globalData.weeks?.[currentWeekKey];

    const isSlotActive = useCallback((day: DayOfWeek, slot: TimeSlot) => {
        return currentWeekData[day]?.includes(slot) ?? false;
    }, [currentWeekData]);

    const isVacation = useCallback((day: DayOfWeek) => {
        return isOnVacation({ vacationStart, vacationEnd }, weekDates[day]);
    }, [weekDates, vacationStart, vacationEnd]);

    const debouncedSave = useDebouncedCallback(async (data: GlobalAvailability) => {
        if (!onSave) {
            lastSavedDataRef.current = data;
            setSaveState("saved");
            return;
        }
        setSaveState("pending");
        try {
            await onSave(data);
            lastSavedDataRef.current = data;
            setSaveState("saved");
        } catch {
            // Rollback affiché : l'état revient à la dernière sauvegarde confirmée.
            setGlobalData(lastSavedDataRef.current);
            setSaveState("error");
        }
    }, 1000);

    const toggleSlot = (day: DayOfWeek, slot: TimeSlot) => {
        if (readOnly) return;
        if (isVacation(day)) return;
        if (isPast(day)) return; // Prevent editing past dates

        const existingWeekData = globalData.weeks?.[currentWeekKey];
        const baseData = existingWeekData ?? globalData.template ?? {};

        const currentSlots = baseData[day] || [];
        const newSlots = currentSlots.includes(slot)
            ? currentSlots.filter(s => s !== slot)
            : [...currentSlots, slot];

        const newWeekData = {
            ...baseData,
            [day]: newSlots
        };

        const newData: GlobalAvailability = {
            ...globalData,
            weeks: {
                ...(globalData.weeks ?? {}),
                [currentWeekKey]: newWeekData
            }
        };

        setGlobalData(newData);
        debouncedSave(newData);
    };

    const resetWeekToTemplate = () => {
        if (readOnly || !globalData.weeks?.[currentWeekKey]) return;
        const nextWeeks = { ...globalData.weeks };
        delete nextWeeks[currentWeekKey];
        const newData: GlobalAvailability = { ...globalData, weeks: nextWeeks };
        setGlobalData(newData);
        debouncedSave(newData);
    };

    // -------------------------------------------------------------------------
    // UI RENDER
    // -------------------------------------------------------------------------

    const isToday = (day: DayOfWeek) => {
        const today = new Date();
        const date = weekDates[day];
        return today.getDate() === date.getDate() &&
            today.getMonth() === date.getMonth() &&
            today.getFullYear() === date.getFullYear();
    };

    const isPast = (day: DayOfWeek) => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const date = new Date(weekDates[day]);
        date.setHours(0, 0, 0, 0);
        return date < today;
    };

    return (
        <div className="da-profil-panel p-4 sm:p-6 h-full flex flex-col relative overflow-hidden">

            {/* Header Controls */}
            <div className="flex flex-col sm:flex-row items-center justify-between mb-6 gap-4">
                <div className="flex items-center gap-2">
                    <Clock className="w-5 h-5 text-muted-foreground" />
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
                            {saveState === "pending" ? "Enregistrement…" : saveState === "saved" ? "Enregistré" : "Échec de sauvegarde"}
                        </span>
                    )}
                    {!readOnly && hasWeekOverride && (
                        <button
                            type="button"
                            onClick={resetWeekToTemplate}
                            className="px-2 py-1 text-caption font-medium rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground hover:bg-surface transition-colors"
                        >
                            Revenir au modèle
                        </button>
                    )}
                    <div className="flex items-center gap-2 bg-background/50 p-1 rounded-lg border border-border">
                        <button
                            onClick={() => setWeekOffset(prev => prev - 1)}
                            className="p-1.5 hover:bg-surface rounded-md text-muted-foreground hover:text-foreground transition-colors"
                            aria-label="Semaine précédente"
                        >
                            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <div className="px-2 text-xs font-medium text-foreground min-w-[140px] text-center flex items-center justify-center gap-2">
                            <CalendarDays className="w-3.5 h-3.5 opacity-70" />
                            {weekOffset === 0 ? "Cette semaine" : format(currentMonday, "d MMMM", { locale: fr }) + " - " + format(endOfWeek(currentMonday, { weekStartsOn: 1 }), "d MMMM", { locale: fr })}
                        </div>
                        <button
                            onClick={() => setWeekOffset(prev => prev + 1)}
                            className="p-1.5 hover:bg-surface rounded-md text-muted-foreground hover:text-foreground transition-colors"
                            aria-label="Semaine suivante"
                        >
                            <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </div>

            {/* Heatmap Grid */}
            <div className="flex-1 overflow-x-auto min-h-[220px] flex items-center justify-center">
                <div className="relative max-w-full">
                    <table className="w-full border-separate border-spacing-1 sm:border-spacing-1.5">
                        <thead>
                            <tr>
                                <th className="w-16 sm:w-24"></th>
                                {DAYS_OF_WEEK.map(day => {
                                    const date = weekDates[day];
                                    const isVacationDay = isVacation(day);

                                    return (
                                        <th key={day} className="text-center w-10 sm:w-14 pb-2 relative group">
                                            <div className={cn(
                                                "flex flex-col items-center gap-1 py-1 px-1 sm:px-2 rounded-lg transition-colors border",
                                                isToday(day)
                                                    ? "bg-primary/10 border-primary/30"
                                                    : "border-transparent",
                                                isVacationDay && "opacity-50 grayscale"
                                            )}>
                                                <span className={cn(
                                                    "text-[11px] sm:text-xs font-semibold uppercase tracking-wider",
                                                    isToday(day) ? "text-primary" : "text-muted-foreground"
                                                )}>
                                                    {DAY_LABELS[day]}
                                                </span>
                                                <span className={cn(
                                                    "text-base sm:text-lg font-bold",
                                                    isToday(day) ? "text-primary" : "text-muted-foreground"
                                                )}>
                                                    {date.getDate()}
                                                </span>
                                            </div>

                                            {/* Vacation Indicator Badge */}
                                            {isVacationDay && (
                                                <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-info/90 text-caption text-info-foreground font-bold px-1.5 py-0.5 rounded-full z-10 flex items-center gap-1">
                                                    <Plane className="w-2.5 h-2.5" />
                                                </div>
                                            )}
                                        </th>
                                    );
                                })}
                            </tr>
                        </thead>
                        <tbody>
                            {TIME_SLOTS.map(slot => {
                                const meta = PLANNING_SLOTS[slot];
                                const Icon = SLOT_ICONS[meta.icon];
                                return (
                                    <tr key={slot}>
                                        <td className="py-1 pr-1 sm:pr-3">
                                            <div className="flex items-center gap-1.5 sm:gap-2">
                                                <span className={cn("da-planning-slot da-planning-slot-text shrink-0", meta.tone)}>
                                                    <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
                                                </span>
                                                <div className="flex flex-col">
                                                    <span className="text-[11px] sm:text-xs font-medium text-muted-foreground">
                                                        {meta.label}
                                                    </span>
                                                    <span className="text-caption text-muted-foreground">
                                                        {meta.hours}
                                                    </span>
                                                </div>
                                            </div>
                                        </td>
                                        {DAYS_OF_WEEK.map(day => {
                                            const isActive = isSlotActive(day, slot);
                                            const isVacationDay = isVacation(day);
                                            const isPastDay = isPast(day);
                                            const isHovered = hoveredSlot?.day === day && hoveredSlot?.slot === slot;
                                            const activeTone = isActive && !isVacationDay && !isPastDay;

                                            return (
                                                <td key={`${day}-${slot}`} className="p-0 relative">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleSlot(day, slot)}
                                                        onMouseEnter={() => !readOnly && setHoveredSlot({ day, slot })}
                                                        onMouseLeave={() => !readOnly && setHoveredSlot(null)}
                                                        disabled={readOnly || isVacationDay || isPastDay}
                                                        aria-pressed={isActive}
                                                        aria-label={`${DAY_LABELS[day]} — ${meta.label} (${meta.hours})`}
                                                        className={cn(
                                                            "da-planning-heat-cell w-10 sm:w-14 h-11 rounded-lg transition-colors duration-150 relative overflow-hidden",
                                                            activeTone && "da-planning-slot",
                                                            activeTone && meta.tone,
                                                            !activeTone && !isVacationDay && !isPastDay && "da-planning-heat-idle",

                                                            // Hover States (Active Future)
                                                            !readOnly && !isVacationDay && !isPastDay && isHovered && "scale-105",

                                                            // Past State
                                                            isPastDay && "cursor-not-allowed opacity-30 grayscale brightness-50",

                                                            // Vacation State (High Contrast Fix)
                                                            isVacationDay && !isPastDay && "cursor-not-allowed opacity-70 da-planning-heat-vacation grayscale-0",
                                                            readOnly && "cursor-default"
                                                        )}
                                                    >
                                                        {/* Active Dot */}
                                                        <div className={cn(
                                                            "w-full h-full flex items-center justify-center transition-all",
                                                            isActive && !isVacationDay ? "opacity-100" : "opacity-0"
                                                        )}>
                                                            <div className={cn(
                                                                "da-planning-slot da-planning-slot-dot w-2.5 h-2.5 rounded-full",
                                                                meta.tone
                                                            )} />
                                                        </div>

                                                        {/* Vacation Strikethrough (Brighter Red) */}
                                                        {isVacationDay && (
                                                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                                                <div className="w-[140%] h-[2px] bg-danger/60 rotate-45 transform" />
                                                            </div>
                                                        )}
                                                    </button>
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Minimal Legend with Hours */}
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
