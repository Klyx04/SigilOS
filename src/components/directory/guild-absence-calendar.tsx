"use client";

import { memo, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { DAYS_OF_WEEK, type DayOfWeek, type TimeSlot } from "@/lib/dofus-assets";
import { format, addWeeks, startOfWeek, endOfWeek, startOfMonth, differenceInWeeks, addMonths, isSameMonth } from "date-fns";
import { fr } from "date-fns/locale";
import {
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    Moon,
    Plane,
    Search,
    Sun,
    Sunrise,
    Sunset,
    type LucideIcon,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DiscordAvatarImage } from "@/components/shared/discord-avatar-image";
import { ClassIcon } from "@/components/shared/class-icon";
import Link from "next/link";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
    computeBestSlots,
    computeMemberWeekState,
    findAbsenceOnDate,
    getWeekKey,
    matchesMemberFilter,
    planningMemberName,
    planningMemberRole,
    preparePlanningMembers,
    summarizeDayStates,
    type DaySummary,
    type MemberFilter,
    type MemberWeekState,
    type PlanningMemberLike,
} from "@/lib/planning-availability";
import { PLANNING_SLOTS, PLANNING_SLOT_ORDER, type PlanningSlotIconName } from "@/lib/planning-slots";

const SLOT_ICONS: Record<PlanningSlotIconName, LucideIcon> = {
    sunrise: Sunrise,
    sun: Sun,
    sunset: Sunset,
    moon: Moon,
};

const DAY_SHORT: Record<DayOfWeek, string> = {
    lundi: "Lun",
    mardi: "Mar",
    mercredi: "Mer",
    jeudi: "Jeu",
    vendredi: "Ven",
    samedi: "Sam",
    dimanche: "Dim",
};

interface GuildAbsenceCalendarProps {
    members: PlanningMemberLike[];
    guildId: string;
    /** #91 — met en évidence la ligne de ce membre (l'utilisateur courant). */
    highlightProfileId?: string;
}

const PAGE_SIZE = 50;

type PlanningRow = {
    member: PlanningMemberLike;
    week: MemberWeekState;
    name: string;
    /** Motif d'absence par jour (absences multiples, null si privé/non renseigné). */
    absenceReasons: Partial<Record<DayOfWeek, string | null>>;
};

const MemberIdentity = memo(function MemberIdentity({
    member,
    guildId,
    highlighted,
}: {
    member: PlanningMemberLike;
    guildId: string;
    highlighted: boolean;
}) {
    const name = planningMemberName(member);
    return (
        <div className="flex min-w-0 items-center gap-2.5">
            <Avatar className="h-9 w-9 shrink-0 border border-border">
                <DiscordAvatarImage src={member.user?.image} />
                <AvatarFallback className="bg-surface text-xs font-bold text-muted-foreground">
                    {name.substring(0, 2).toUpperCase()}
                </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-1.5">
                    {member.classe && <ClassIcon classId={String(member.classe)} size={16} className="shrink-0" />}
                    <Link
                        href={`/dashboard/${guildId}/members/${encodeURIComponent(member.pseudoDofus || member.id)}`}
                        className="truncate text-xs font-semibold text-foreground transition-colors hover:text-info"
                    >
                        {name}
                    </Link>
                    {highlighted && (
                        <span className="da-planning-you shrink-0 px-1.5 py-0.5 text-[10px] font-semibold">
                            Vous
                        </span>
                    )}
                </div>
                <p className="truncate text-[11px] text-muted-foreground">{planningMemberRole(member)}</p>
            </div>
        </div>
    );
});

const SlotCell = memo(function SlotCell({
    vacation,
    slots,
    vacationReason,
}: {
    vacation: boolean;
    slots: readonly TimeSlot[];
    /** Motif d'absence du jour (déjà filtré côté serveur si `PRIVATE`). */
    vacationReason: string | null;
}) {
    if (vacation) {
        const label = vacationReason ? `En congés : ${vacationReason}` : "En congés";
        return (
            <div
                className="da-planning-absence flex h-full min-h-[44px] w-full flex-col items-center justify-center gap-0.5 px-1"
                role="img"
                aria-label={label}
                title={label}
            >
                <Plane className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="text-[10px] font-semibold">Absent</span>
                {vacationReason && (
                    <span className="max-w-full truncate text-[9px] text-muted-foreground">{vacationReason}</span>
                )}
            </div>
        );
    }
    if (slots.length === 0) {
        return (
            <div
                className="da-planning-empty flex h-full min-h-[44px] w-full items-center justify-center"
                title="Disponibilité non définie"
            >
                <span aria-hidden="true" className="text-[11px]">—</span>
                <span className="sr-only">Disponibilité non définie</span>
            </div>
        );
    }
    return (
        <div className="grid w-full max-w-[148px] grid-cols-2 gap-1">
            {slots.slice(0, 4).map((slot) => {
                const info = PLANNING_SLOTS[slot as TimeSlot];
                if (!info) return null;
                const Icon = SLOT_ICONS[info.icon];
                return (
                    <div
                        key={slot}
                        title={`${info.label} (${info.hours})`}
                        aria-label={`${info.label} (${info.hours})`}
                        role="img"
                        className={cn(
                            "da-planning-slot da-planning-slot-chip flex items-center justify-center gap-1 px-1 py-0.5",
                            info.tone,
                        )}
                    >
                        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate text-[10px] font-semibold">{info.shortLabel}</span>
                    </div>
                );
            })}
        </div>
    );
});

const DesktopRow = memo(function DesktopRow({
    row,
    guildId,
    highlighted,
    todayDays,
}: {
    row: PlanningRow;
    guildId: string;
    highlighted: boolean;
    todayDays: ReadonlySet<DayOfWeek>;
}) {
    return (
        <div
            className={cn(
                "da-planning-row grid grid-cols-[minmax(12rem,15rem)_repeat(7,minmax(0,1fr))] [content-visibility:auto] [contain-intrinsic-size:auto_64px]",
                highlighted && "da-planning-row--self",
            )}
        >
            <div className="flex min-w-0 items-center px-4 py-2.5">
                <MemberIdentity member={row.member} guildId={guildId} highlighted={highlighted} />
            </div>
            {DAYS_OF_WEEK.map((day) => {
                const dayState = row.week.days[day];
                return (
                    <div
                        key={day}
                        className={cn(
                            "da-planning-daycell flex min-w-0 items-center justify-center px-1.5 py-2",
                            todayDays.has(day) && "da-planning-daycell--today",
                        )}
                    >
                        <SlotCell
                            vacation={dayState.vacation}
                            slots={dayState.slots}
                            vacationReason={row.absenceReasons[day] ?? null}
                        />
                    </div>
                );
            })}
        </div>
    );
});

export function GuildAbsenceCalendar({ members, guildId, highlightProfileId }: GuildAbsenceCalendarProps) {
    const [weekOffset, setWeekOffset] = useState(0);
    const [search, setSearch] = useState("");
    const [memberFilter, setMemberFilter] = useState<MemberFilter>("ALL");
    const [mobileDay, setMobileDay] = useState<DayOfWeek>("lundi");
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const boardRef = useRef<HTMLDivElement>(null);

    // Pré-indexation unique : disponibilités + bornes de congés (jamais par cellule).
    const preparedMembers = useMemo(() => preparePlanningMembers(members), [members]);

    const currentMonday = useMemo(() => {
        const start = startOfWeek(new Date(), { weekStartsOn: 1 });
        return addWeeks(start, weekOffset);
    }, [weekOffset]);

    const currentWeekKey = useMemo(() => getWeekKey(currentMonday), [currentMonday]);

    const weekDates = useMemo(() => {
        const dates = {} as Record<DayOfWeek, Date>;
        DAYS_OF_WEEK.forEach((day, idx) => {
            const date = new Date(currentMonday);
            date.setDate(currentMonday.getDate() + idx);
            dates[day] = date;
        });
        return dates;
    }, [currentMonday]);

    const todayDays = useMemo(() => {
        const today = new Date();
        const days = new Set<DayOfWeek>();
        for (const day of DAYS_OF_WEEK) {
            const date = weekDates[day];
            if (
                today.getDate() === date.getDate() &&
                today.getMonth() === date.getMonth() &&
                today.getFullYear() === date.getFullYear()
            ) {
                days.add(day);
            }
        }
        return days;
    }, [weekDates]);

    const isToday = (date: Date) => {
        const today = new Date();
        return today.getDate() === date.getDate() && today.getMonth() === date.getMonth() && today.getFullYear() === date.getFullYear();
    };

    const todayDay = useMemo<DayOfWeek | null>(() => {
        const today = new Date();
        for (const day of DAYS_OF_WEEK) {
            const date = weekDates[day];
            if (
                today.getDate() === date.getDate() &&
                today.getMonth() === date.getMonth() &&
                today.getFullYear() === date.getFullYear()
            ) {
                return day;
            }
        }
        return null;
    }, [weekDates]);

    const { rows, total, vacationCount, availableCount, todayCount, tonightCount, summaries, bestSlots } = useMemo(() => {
        const term = search.trim().toLowerCase();
        const matched = preparedMembers.filter((entry) => {
            if (!term) return true;
            const member = entry.member;
            const haystack = `${planningMemberName(member)} ${member.classe || ""} ${planningMemberRole(member)}`.toLowerCase();
            return haystack.includes(term);
        });

        const enriched: PlanningRow[] = matched.map((entry) => {
            const absenceReasons: Partial<Record<DayOfWeek, string | null>> = {};
            for (const day of DAYS_OF_WEEK) {
                absenceReasons[day] = findAbsenceOnDate(entry, weekDates[day])?.reason ?? null;
            }
            return {
                member: entry.member,
                week: computeMemberWeekState(entry, weekDates, currentWeekKey),
                name: planningMemberName(entry.member).toLowerCase(),
                absenceReasons,
            };
        });

        const context = todayDay ? { day: todayDay } : undefined;
        const effectiveFilter: MemberFilter =
            (memberFilter === "TODAY" || memberFilter === "TONIGHT") && !todayDay ? "ALL" : memberFilter;
        const filtered = enriched.filter((row) => matchesMemberFilter(row.week, effectiveFilter, context));

        filtered.sort((a, b) => {
            if (a.week.hasVacation !== b.week.hasVacation) return a.week.hasVacation ? -1 : 1;
            return a.name.localeCompare(b.name);
        });

        const daySummaries = summarizeDayStates(filtered.map((row) => row.week));

        return {
            rows: filtered,
            total: enriched.length,
            vacationCount: enriched.filter((row) => row.week.hasVacation).length,
            availableCount: enriched.filter((row) => row.week.hasSlots).length,
            todayCount: enriched.filter((row) => matchesMemberFilter(row.week, "TODAY", context)).length,
            tonightCount: enriched.filter((row) => matchesMemberFilter(row.week, "TONIGHT", context)).length,
            summaries: daySummaries,
            bestSlots: computeBestSlots(filtered.map((row) => row.week), 3),
        };
    }, [preparedMembers, search, memberFilter, weekDates, currentWeekKey, todayDay]);

    const visibleRows = rows.slice(0, visibleCount);
    const remaining = rows.length - visibleRows.length;
    const mobileSummary: DaySummary = summaries[mobileDay];

    const handleBestSlotClick = (day: DayOfWeek) => {
        setMobileDay(day);
        boardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    return (
        <div ref={boardRef} className="space-y-4">
            <div className="da-planning-toolbar flex flex-col gap-3 p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <div className="relative w-full sm:w-64">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                            <Input
                                placeholder="Chercher un membre, une classe..."
                                aria-label="Chercher un membre"
                                value={search}
                                onChange={(e) => {
                                    setSearch(e.target.value);
                                    setVisibleCount(PAGE_SIZE);
                                }}
                                className="da-planning-search h-10 pl-9 text-xs"
                            />
                        </div>

                        <div className="da-planning-nav flex items-center gap-1 p-1">
                            <button
                                type="button"
                                onClick={() => setWeekOffset((prev) => prev - 4)}
                                className="da-planning-iconbtn inline-flex h-11 w-11 items-center justify-center transition-colors"
                                title="Semaine précédente (4)"
                                aria-label="Reculer d'un mois"
                            >
                                <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setWeekOffset((prev) => prev - 1)}
                                className="da-planning-iconbtn inline-flex h-11 w-11 items-center justify-center transition-colors"
                                title="Semaine précédente"
                                aria-label="Semaine précédente"
                            >
                                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                            </button>

                            <Popover>
                                <PopoverTrigger asChild>
                                    <button
                                        type="button"
                                        className="da-planning-weekbtn flex h-11 min-w-0 items-center justify-center gap-2 px-3 text-xs font-semibold transition-colors sm:min-w-[190px]"
                                        title="Choisir un mois"
                                    >
                                        <CalendarDays
                                            className={cn("h-4 w-4 shrink-0", weekOffset === 0 ? "da-planning-current" : "text-muted-foreground")}
                                            aria-hidden="true"
                                        />
                                        <span className="truncate">
                                            {weekOffset === 0
                                                ? "Cette semaine"
                                                : `${format(currentMonday, "d MMM", { locale: fr })} - ${format(endOfWeek(currentMonday, { weekStartsOn: 1 }), "d MMM yyyy", { locale: fr })}`}
                                        </span>
                                    </button>
                                </PopoverTrigger>
                                <PopoverContent className="w-[min(20rem,calc(100vw-2rem))] border-border bg-surface p-4" align="center">
                                    <p className="mb-3 text-[11px] font-semibold text-muted-foreground">Sauter vers un mois</p>
                                    <div className="grid grid-cols-2 gap-2">
                                        {[0, 1, 2, 3, 4, 5].map((monthAdd) => {
                                            const targetMonth = addMonths(new Date(), monthAdd);
                                            const active = isSameMonth(targetMonth, currentMonday);
                                            return (
                                                <button
                                                    key={monthAdd}
                                                    type="button"
                                                    onClick={() => {
                                                        const now = new Date();
                                                        const startOfTarget = startOfMonth(targetMonth);
                                                        const mondayOfTarget = startOfWeek(startOfTarget, { weekStartsOn: 1 });
                                                        const mondayOfNow = startOfWeek(now, { weekStartsOn: 1 });
                                                        setWeekOffset(differenceInWeeks(mondayOfTarget, mondayOfNow));
                                                    }}
                                                    className={cn(
                                                        "da-planning-month flex h-16 flex-col items-center justify-center px-2 text-center transition-colors",
                                                        active && "da-planning-month--active",
                                                    )}
                                                >
                                                    <span className="text-[11px] text-muted-foreground">{format(targetMonth, "yyyy")}</span>
                                                    <span className="text-xs font-semibold">{format(targetMonth, "MMMM", { locale: fr })}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setWeekOffset(0)}
                                        className="da-planning-reset mt-3 flex h-10 w-full items-center justify-center gap-2 text-xs font-semibold transition-colors"
                                    >
                                        <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
                                        Retour au présent
                                    </button>
                                </PopoverContent>
                            </Popover>

                            <button
                                type="button"
                                onClick={() => setWeekOffset((prev) => prev + 1)}
                                className="da-planning-iconbtn inline-flex h-11 w-11 items-center justify-center transition-colors"
                                title="Semaine suivante"
                                aria-label="Semaine suivante"
                            >
                                <ChevronRight className="h-5 w-5" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setWeekOffset((prev) => prev + 4)}
                                className="da-planning-iconbtn inline-flex h-11 w-11 items-center justify-center transition-colors"
                                title="Semaine suivante (4)"
                                aria-label="Avancer d'un mois"
                            >
                                <ChevronsRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer les membres">
                        {([
                            { key: "ALL", label: "Tous", count: total },
                            { key: "AVAILABLE", label: "Dispos cette semaine", count: availableCount },
                            { key: "VACATION", label: "En congés", count: vacationCount },
                            ...(todayDay
                                ? [
                                    { key: "TODAY", label: "Dispo aujourd'hui", count: todayCount },
                                    { key: "TONIGHT", label: "Dispo ce soir", count: tonightCount },
                                ]
                                : []),
                        ] as ReadonlyArray<{ key: MemberFilter; label: string; count: number }>).map((item) => (
                            <button
                                key={item.key}
                                type="button"
                                aria-pressed={memberFilter === item.key}
                                onClick={() => {
                                    setMemberFilter(item.key);
                                    setVisibleCount(PAGE_SIZE);
                                }}
                                className="da-planning-filter inline-flex h-10 items-center gap-1.5 px-3 text-xs font-semibold transition-colors"
                            >
                                {item.label}
                                <span className="text-[11px] text-muted-foreground">{item.count}</span>
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Bandeau « Meilleurs créneaux » : calculé en useMemo sur les lignes filtrées */}
            <section className="da-planning-best flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between" aria-label="Meilleurs créneaux de la semaine">
                <div className="min-w-0">
                    <h2 className="da-planning-best-title text-sm font-bold">Meilleurs créneaux</h2>
                    <p className="text-[11px] text-muted-foreground">Créneaux où le plus de membres affichés sont disponibles cette semaine.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {bestSlots.length === 0 ? (
                        <span className="text-xs text-muted-foreground">Aucune disponibilité renseignée sur les membres affichés.</span>
                    ) : (
                        bestSlots.map((item) => {
                            const meta = PLANNING_SLOTS[item.slot];
                            return (
                                <button
                                    key={`${item.day}-${item.slot}`}
                                    type="button"
                                    onClick={() => handleBestSlotClick(item.day)}
                                    className="da-planning-best-chip inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs transition-colors"
                                    title={`Voir ${DAY_SHORT[item.day]} — ${meta.label} (${meta.hours})`}
                                >
                                    <span className={cn("da-planning-slot da-planning-slot-dot h-2 w-2 shrink-0 rounded-full", meta.tone)} aria-hidden="true" />
                                    <span className="font-semibold">{DAY_SHORT[item.day]}</span>
                                    <span className="da-mono text-[11px]">{meta.shortHours}</span>
                                    <span className="da-planning-best-count text-[11px] font-semibold">{item.count} dispo</span>
                                </button>
                            );
                        })
                    )}
                </div>
            </section>

            {/* Vue mobile : un jour à la fois, aucun scroll horizontal */}
            <div className="space-y-3 lg:hidden">
                <div className="da-planning-daystrip grid grid-cols-7 gap-1 p-1.5" role="group" aria-label="Choisir un jour">
                    {DAYS_OF_WEEK.map((day) => {
                        const date = weekDates[day];
                        const active = mobileDay === day;
                        return (
                            <button
                                key={day}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setMobileDay(day)}
                                className="da-planning-daytab flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 py-1 text-center transition-colors"
                            >
                                <span className="text-[10px] font-semibold">{DAY_SHORT[day]}</span>
                                <span className={cn("text-sm font-bold", isToday(date) && "text-info")}>{format(date, "d")}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
                    <span className="font-semibold text-foreground">{format(weekDates[mobileDay], "EEEE d MMMM", { locale: fr })}</span>
                    <span className="da-planning-day-summary">
                        <span className="da-planning-day-summary-available">{mobileSummary.available} dispo</span>
                        <span aria-hidden="true"> · </span>
                        <span>{mobileSummary.absent} absent</span>
                    </span>
                </div>

                <div className="da-planning-board da-planning-mobile-list">
                    {visibleRows.map((row) => {
                        const member = row.member;
                        const dayState = row.week.days[mobileDay];
                        const highlighted = !!highlightProfileId && member.id === highlightProfileId;
                        return (
                            <div
                                key={member.id}
                                className={cn(
                                    "da-planning-mobile-row flex items-center justify-between gap-3 p-3 [content-visibility:auto] [contain-intrinsic-size:auto_64px]",
                                    highlighted && "da-planning-mobile-row--self",
                                )}
                            >
                                <div className="min-w-0 flex-1">
                                    <MemberIdentity member={member} guildId={guildId} highlighted={highlighted} />
                                </div>
                                <div className="w-24 shrink-0 sm:w-32">
                                    <SlotCell
                                        vacation={dayState.vacation}
                                        slots={dayState.slots}
                                        vacationReason={row.absenceReasons[mobileDay] ?? null}
                                    />
                                </div>
                            </div>
                        );
                    })}

                    {rows.length === 0 && (
                        <div className="p-8 text-center text-xs text-muted-foreground">
                            Aucun membre trouvé.
                        </div>
                    )}
                </div>
            </div>

            {/* Vue desktop : grille 7 jours dans le flux de la page (aucun scroll imbriqué) */}
            <div className="hidden da-planning-board lg:block">
                <div className="da-planning-board-head sticky top-0 z-10 grid grid-cols-[minmax(12rem,15rem)_repeat(7,minmax(0,1fr))]">
                    <div className="flex items-center px-4 py-3">
                        <span className="text-[11px] font-semibold text-muted-foreground">Membre</span>
                    </div>
                    {DAYS_OF_WEEK.map((day) => {
                        const date = weekDates[day];
                        const today = todayDays.has(day);
                        const summary = summaries[day];
                        return (
                            <div key={day} className={cn("da-planning-dayhead px-2 py-2.5 text-center", today && "da-planning-dayhead--today")}>
                                <div className="flex flex-col items-center gap-0.5">
                                    <span className={cn("text-[10px] font-semibold", today ? "text-info" : "text-muted-foreground")}>
                                        {DAY_SHORT[day]}
                                    </span>
                                    <span className="text-sm font-bold text-foreground">{format(date, "d MMM", { locale: fr })}</span>
                                    <span className="da-planning-day-summary text-[10px]">
                                        <span className="da-planning-day-summary-available">{summary.available} dispo</span>
                                        <span aria-hidden="true"> · </span>
                                        <span className="text-muted-foreground">{summary.absent} absent</span>
                                    </span>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {visibleRows.map((row) => {
                    const member = row.member;
                    return (
                        <DesktopRow
                            key={member.id}
                            row={row}
                            guildId={guildId}
                            highlighted={!!highlightProfileId && member.id === highlightProfileId}
                            todayDays={todayDays}
                        />
                    );
                })}

                {rows.length === 0 && (
                    <div className="p-8 text-center text-xs text-muted-foreground">Aucun membre trouvé.</div>
                )}
            </div>

            {remaining > 0 && (
                <div className="flex justify-center">
                    <button
                        type="button"
                        onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                        className="da-planning-more inline-flex h-10 items-center justify-center px-4 text-xs font-semibold transition-colors"
                    >
                        Afficher {Math.min(remaining, PAGE_SIZE)} membres de plus ({remaining} restants)
                    </button>
                </div>
            )}

            <div className="da-planning-legend flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-4 py-3 text-xs text-muted-foreground">
                {PLANNING_SLOT_ORDER.map((slot) => {
                    const info = PLANNING_SLOTS[slot];
                    const Icon = SLOT_ICONS[info.icon];
                    return (
                        <div key={slot} className="flex items-center gap-1.5">
                            <span className={cn("da-planning-slot da-planning-slot-chip flex h-5 w-5 items-center justify-center", info.tone)}>
                                <Icon className="h-3 w-3" aria-hidden="true" />
                            </span>
                            <span className="font-semibold text-foreground">{info.label}</span>
                            <span className="text-[11px] text-muted-foreground">({info.hours})</span>
                        </div>
                    );
                })}
                <span className="hidden h-4 w-px bg-border sm:block" />
                <div className="da-planning-absence flex items-center gap-1.5 px-1.5 py-0.5">
                    <Plane className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-semibold">Absent (congés)</span>
                </div>
                <div className="flex items-center gap-1.5 text-muted-foreground">
                    <span className="da-planning-empty flex h-5 w-5 items-center justify-center text-[11px]" aria-hidden="true">—</span>
                    <span>Non défini</span>
                </div>
            </div>
        </div>
    );
}
