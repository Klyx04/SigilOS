"use client";

import { memo, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { DAYS_OF_WEEK, TIME_SLOTS, type DayOfWeek, type TimeSlot } from "@/lib/dofus-assets";
import { format, addWeeks, startOfWeek, endOfWeek, startOfMonth, differenceInWeeks, addMonths, isSameMonth } from "date-fns";
import { fr } from "date-fns/locale";
import {
    AlertCircle,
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
    computeMemberWeekState,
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

const SLOT_INFO: Record<TimeSlot, { icon: LucideIcon; label: string; shortLabel: string; hours: string; color: string; bg: string; border: string }> = {
    matin: { icon: Sunrise, label: "Matin", shortLabel: "Mat.", hours: "06h - 12h", color: "text-warning", bg: "bg-warning/10", border: "border-warning/25" },
    midi: { icon: Sun, label: "Après-midi", shortLabel: "Aprem", hours: "12h - 18h", color: "text-warning", bg: "bg-warning/5", border: "border-warning/20" },
    soir: { icon: Sunset, label: "Soirée", shortLabel: "Soir", hours: "18h - 00h", color: "text-info", bg: "bg-info/10", border: "border-info/25" },
    nuit: { icon: Moon, label: "Nuit", shortLabel: "Nuit", hours: "00h - 06h", color: "text-info", bg: "bg-info/5", border: "border-info/20" },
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
                        <span className="shrink-0 rounded-lg border border-success/30 bg-success/15 px-1.5 py-0.5 text-[10px] font-semibold text-success">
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
    vacationReason: string | null;
}) {
    if (vacation) {
        return (
            <div
                className="flex h-full min-h-[44px] w-full flex-col items-center justify-center gap-0.5 rounded-lg border border-info/20 bg-info/10"
                title={vacationReason ? `En congés : ${vacationReason}` : "En congés"}
            >
                <Plane className="h-3.5 w-3.5 text-info" aria-hidden="true" />
                <span className="text-[10px] font-semibold text-info">Absent</span>
            </div>
        );
    }
    if (slots.length === 0) {
        return (
            <div
                className="flex h-full min-h-[44px] w-full items-center justify-center rounded-lg border border-dashed border-border text-muted-foreground"
                title="Disponibilité non définie"
            >
                <AlertCircle className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
            </div>
        );
    }
    return (
        <div className="grid w-full max-w-[148px] grid-cols-2 gap-1">
            {slots.slice(0, 4).map((slot) => {
                const info = SLOT_INFO[slot as TimeSlot];
                if (!info) return null;
                const Icon = info.icon;
                return (
                    <div
                        key={slot}
                        title={`${info.label} (${info.hours})`}
                        className={cn("flex items-center justify-center gap-1 rounded-lg border px-1 py-0.5", info.bg, info.border)}
                    >
                        <Icon className={cn("h-3 w-3 shrink-0", info.color)} aria-hidden="true" />
                        <span className={cn("truncate text-[10px] font-semibold", info.color)}>{info.shortLabel}</span>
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
    const vacationReason = row.member.vacationReason ?? null;
    return (
        <div
            className={cn(
                "grid grid-cols-[minmax(12rem,15rem)_repeat(7,minmax(0,1fr))] border-b border-border last:border-b-0 [content-visibility:auto] [contain-intrinsic-size:auto_64px]",
                highlighted ? "bg-success/5" : "hover:bg-elevated/50",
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
                            "flex min-w-0 items-center justify-center border-l border-border px-1.5 py-2",
                            todayDays.has(day) && "bg-info/5",
                        )}
                    >
                        <SlotCell vacation={dayState.vacation} slots={dayState.slots} vacationReason={vacationReason} />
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

    const { rows, total, vacationCount, availableCount, summaries } = useMemo(() => {
        const term = search.trim().toLowerCase();
        const matched = preparedMembers.filter((entry) => {
            if (!term) return true;
            const member = entry.member;
            const haystack = `${planningMemberName(member)} ${member.classe || ""} ${planningMemberRole(member)}`.toLowerCase();
            return haystack.includes(term);
        });

        const enriched: PlanningRow[] = matched.map((entry) => ({
            member: entry.member,
            week: computeMemberWeekState(entry, weekDates, currentWeekKey),
            name: planningMemberName(entry.member).toLowerCase(),
        }));

        const filtered = enriched.filter((row) => matchesMemberFilter(row.week, memberFilter));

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
            summaries: daySummaries,
        };
    }, [preparedMembers, search, memberFilter, weekDates, currentWeekKey]);

    const visibleRows = rows.slice(0, visibleCount);
    const remaining = rows.length - visibleRows.length;
    const mobileSummary: DaySummary = summaries[mobileDay];

    return (
        <div className="space-y-4">
            <div className="da-planning-toolbar flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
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
                                className="h-10 border-border bg-background pl-9 text-xs text-foreground"
                            />
                        </div>

                        <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-1">
                            <button
                                type="button"
                                onClick={() => setWeekOffset((prev) => prev - 4)}
                                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
                                title="Semaine précédente (4)"
                                aria-label="Reculer d'un mois"
                            >
                                <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setWeekOffset((prev) => prev - 1)}
                                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
                                title="Semaine précédente"
                                aria-label="Semaine précédente"
                            >
                                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                            </button>

                            <Popover>
                                <PopoverTrigger asChild>
                                    <button
                                        type="button"
                                        className="flex h-11 min-w-0 items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold text-foreground transition-colors hover:bg-elevated sm:min-w-[190px]"
                                        title="Choisir un mois"
                                    >
                                        <CalendarDays className={cn("h-4 w-4 shrink-0", weekOffset === 0 ? "text-info" : "text-muted-foreground")} aria-hidden="true" />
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
                                                        "flex h-16 flex-col items-center justify-center rounded-lg border px-2 text-center transition-colors",
                                                        active
                                                            ? "border-info/40 bg-info/10 text-foreground"
                                                            : "border-border bg-background text-muted-foreground hover:border-border-strong hover:text-foreground",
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
                                        className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-border bg-background text-xs font-semibold text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                                    >
                                        <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
                                        Retour au présent
                                    </button>
                                </PopoverContent>
                            </Popover>

                            <button
                                type="button"
                                onClick={() => setWeekOffset((prev) => prev + 1)}
                                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
                                title="Semaine suivante"
                                aria-label="Semaine suivante"
                            >
                                <ChevronRight className="h-5 w-5" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setWeekOffset((prev) => prev + 4)}
                                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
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
                        ] as const).map((item) => (
                            <button
                                key={item.key}
                                type="button"
                                aria-pressed={memberFilter === item.key}
                                onClick={() => {
                                    setMemberFilter(item.key);
                                    setVisibleCount(PAGE_SIZE);
                                }}
                                className={cn(
                                    "inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors",
                                    memberFilter === item.key
                                        ? "border-border-strong bg-elevated text-foreground"
                                        : "border-border bg-surface text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {item.label}
                                <span className="text-[11px] text-muted-foreground">{item.count}</span>
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Vue mobile : un jour à la fois, aucun scroll horizontal */}
            <div className="space-y-3 lg:hidden">
                <div className="grid grid-cols-7 gap-1 rounded-lg border border-border bg-surface p-1.5" role="group" aria-label="Choisir un jour">
                    {DAYS_OF_WEEK.map((day) => {
                        const date = weekDates[day];
                        const active = mobileDay === day;
                        return (
                            <button
                                key={day}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setMobileDay(day)}
                                className={cn(
                                    "flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-center transition-colors",
                                    active
                                        ? "border-info/40 bg-info/10 text-foreground"
                                        : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                                )}
                            >
                                <span className="text-[10px] font-semibold">{DAY_SHORT[day]}</span>
                                <span className={cn("text-sm font-bold", isToday(date) && "text-info")}>{format(date, "d")}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
                    <span className="font-semibold text-foreground">{format(weekDates[mobileDay], "EEEE d MMMM", { locale: fr })}</span>
                    <span>
                        {mobileSummary.available} dispo · {mobileSummary.absent} absent
                    </span>
                </div>

                <div className="space-y-2">
                    {visibleRows.map((row) => {
                        const member = row.member;
                        const dayState = row.week.days[mobileDay];
                        const highlighted = !!highlightProfileId && member.id === highlightProfileId;
                        return (
                            <div
                                key={member.id}
                                className={cn(
                                    "flex items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3 [content-visibility:auto] [contain-intrinsic-size:auto_64px]",
                                    highlighted && "border-success/40 bg-success/5",
                                )}
                            >
                                <div className="min-w-0 flex-1">
                                    <MemberIdentity member={member} guildId={guildId} highlighted={highlighted} />
                                </div>
                                <div className="w-32 shrink-0">
                                    <SlotCell
                                        vacation={dayState.vacation}
                                        slots={dayState.slots}
                                        vacationReason={member.vacationReason ?? null}
                                    />
                                </div>
                            </div>
                        );
                    })}
                </div>

                {rows.length === 0 && (
                    <div className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-xs text-muted-foreground">
                        Aucun membre trouvé.
                    </div>
                )}
            </div>

            {/* Vue desktop : grille 7 jours dans le flux de la page (aucun scroll imbriqué) */}
            <div className="hidden rounded-lg border border-border bg-surface lg:block">
                <div className="sticky top-0 z-10 grid grid-cols-[minmax(12rem,15rem)_repeat(7,minmax(0,1fr))] rounded-t-lg border-b border-border bg-surface">
                    <div className="flex items-center px-4 py-3">
                        <span className="text-[11px] font-semibold text-muted-foreground">Membre</span>
                    </div>
                    {DAYS_OF_WEEK.map((day) => {
                        const date = weekDates[day];
                        const today = todayDays.has(day);
                        const summary = summaries[day];
                        return (
                            <div key={day} className={cn("border-l border-border px-2 py-2.5 text-center", today && "bg-info/5")}>
                                <div className="flex flex-col items-center gap-0.5">
                                    <span className={cn("text-[10px] font-semibold", today ? "text-info" : "text-muted-foreground")}>
                                        {DAY_SHORT[day]}
                                    </span>
                                    <span className="text-sm font-bold text-foreground">{format(date, "d MMM", { locale: fr })}</span>
                                    <span className="text-[10px] text-muted-foreground">
                                        {summary.available} dispo · {summary.absent} absent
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
                        className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-surface px-4 text-xs font-semibold text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                    >
                        Afficher {Math.min(remaining, PAGE_SIZE)} membres de plus ({remaining} restants)
                    </button>
                </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-lg border border-border bg-surface px-4 py-3 text-xs text-muted-foreground">
                {TIME_SLOTS.map((slot) => {
                    const info = SLOT_INFO[slot];
                    const Icon = info.icon;
                    return (
                        <div key={slot} className="flex items-center gap-1.5">
                            <span className={cn("flex h-5 w-5 items-center justify-center rounded-lg border", info.bg, info.border)}>
                                <Icon className={cn("h-3 w-3", info.color)} aria-hidden="true" />
                            </span>
                            <span className="font-semibold text-foreground">{info.label}</span>
                            <span className="text-[11px] text-muted-foreground">({info.hours})</span>
                        </div>
                    );
                })}
                <span className="hidden h-4 w-px bg-border sm:block" />
                <div className="flex items-center gap-1.5 text-info">
                    <Plane className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-semibold">Absent (congés)</span>
                </div>
                <div className="flex items-center gap-1.5 text-muted-foreground">
                    <AlertCircle className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                    <span>Non défini</span>
                </div>
            </div>
        </div>
    );
}
