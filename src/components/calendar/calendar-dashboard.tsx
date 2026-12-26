"use client";

/**
 * CalendarDashboard V2 - Premium Guild Calendar
 * Streamlined dashboard with grid/list toggle
 */

import { useRouter, useSearchParams } from "next/navigation";
import { useState, useEffect } from "react";
import {
    Calendar as CalendarIcon,
    Plus,
    LayoutGrid,
    Loader2,
    Filter,
    ChevronLeft,
    ChevronRight,
} from "lucide-react";
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, addMonths, subMonths, addWeeks, subWeeks, isBefore, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { DofusUiIcon } from "@/components/shared/dofus-ui-icon";
import { calendarEventTheme } from "@/lib/calendar-event-theme";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toast } from "sonner";
import {
    getCalendarEvents,
    getCalendarEventDetails,
    updateMyRegistrationClass,
    createCalendarEvent,
    deleteCalendarEvent,
    updateCalendarEvent,
    registerForEvent,
    unregisterFromEvent,
    publishEvent,
    completeEvent,
    completeRaidEvent,
    cancelCalendarEvent,
    undoCompleteRaidEvent,
    sendEventReminder,
    sendCalendarDiscordNotification,
    getDiscordRolesForCalendar,
    type GuildEventInput
} from "@/server/actions/calendar-actions";
import { getUserRaidEligibility } from "@/server/actions/kama-actions";
import { CalendarGrid } from "./calendar-grid";
import { EventDetailModal } from "./event-detail-modal";
import { EventCard } from "./event-card";
import { EventForm } from "./event-form";
import { cn } from "@/lib/utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export interface DiscordChannels {
    calendarNotifyChannelId?: string | null;
    raidNotifyChannelId?: string | null;
    raidGigalodonNotifyChannelId?: string | null;
    raidSanctuaireNotifyChannelId?: string | null;
}

interface CalendarDashboardProps {
    guildId: string;
    currentUserId: string;
    canManage: boolean;
    canManageRaid?: boolean;
    userPseudo?: string;
    discordChannels?: DiscordChannels;
    isAdmin?: boolean;
    /** Personnages Dofus du membre : raccourci « Mes personnages » des modales d'inscription. */
    myCharacters?: { main: string | null; secondaries: string[] };
    currentProfileId?: string;
}

type ViewMode = "grid";

interface DiscordRole {
    id: string;
    name: string;
    color?: number;
}

/** Types filtrables (dans l'ordre d'affichage) — libellés/couleurs via `calendarEventTheme`. */
const FILTER_TYPE_KEYS = ["RAID_OFFICIAL", "EVENT_GUILD", "SESSION_MISSIONS", "SORTIE_FARM", "DUNGEON_FARM", "SONGES_RUN"] as const;

export function CalendarDashboard({ guildId, currentUserId, canManage, canManageRaid, userPseudo, discordChannels, isAdmin = false, myCharacters, currentProfileId: propsProfileId }: CalendarDashboardProps) {
    // Créer un événement : gestionnaire du calendrier (tous types) ou officier de raid (raids seuls).
    // Le formulaire et le serveur appliquent la même règle (`canCreateCalendarEventType`).
    const canCreateEvent = canManage || Boolean(canManageRaid);
    const [displayMode] = useState<ViewMode>("grid");
    const [gridType, setGridType] = useState<"week" | "month">("week");
    // Chantier #87/#88 : `new Date()` en SSR (serveur UTC) vs client (Europe/Paris) peut
    // changer le jour affiché → on initialise null et on ne calcule « aujourd'hui » qu'après
    // montage (hydratation déterministe, plus d'erreur React #418 sur /calendar).
    const [currentDate, setCurrentDate] = useState<Date | null>(null);

    useEffect(() => {
        setCurrentDate(new Date());
    }, []);

    const [events, setEvents] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [prefilledDate, setPrefilledDate] = useState<Date | null>(null);
    const [editingEvent, setEditingEvent] = useState<any>(null);

    // Event detail modal
    const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
    const [selectedEvent, setSelectedEvent] = useState<any>(null);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [hasMetamobKey, setHasMetamobKey] = useState(false);
    const [currentProfileId, setCurrentProfileId] = useState<string | undefined>(propsProfileId);

    useEffect(() => {
        if (propsProfileId) {
            setCurrentProfileId(propsProfileId);
        }
    }, [propsProfileId]);

    // Discord roles for notifications
    const [discordRoles, setDiscordRoles] = useState<DiscordRole[]>([]);
    const [everyoneAllowed, setEveryoneAllowed] = useState<boolean>(false);

    // Filter state
    const [selectedFilter, setSelectedFilter] = useState<string | "ALL">("ALL");
    const [showFilters, setShowFilters] = useState(false);

    // Day events modal (click on "+N" badge)
    const [selectedDayEvents, setSelectedDayEvents] = useState<{ date: Date; events: any[] } | null>(null);

    // Raid eligibility (kamas gate)
    const [raidEligibility, setRaidEligibility] = useState<{
        isEligible: boolean;
        totalDonated: number;
        raidRequireKamaDonation?: boolean;
        requiredKamas?: number;
        purpleKamasCost?: number;
    } | null>(null);

    // Dynamic counts for filters
    const typeCounts = events.reduce((acc, e) => {
        acc[e.type] = (acc[e.type] || 0) + 1;
        return acc;
    }, {} as Record<string, number>);

    // Filter and group events
    const filteredEvents = events.filter(e => selectedFilter === "ALL" || e.type === selectedFilter)
        .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());

    // Group by date for List View
    const groupedEvents = filteredEvents.reduce((groups, event) => {
        const start = event.startDate ? new Date(event.startDate) : null;
        if (!start || isNaN(start.getTime())) return groups;
        
        const dateKey = format(start, "yyyy-MM-dd");
        if (!groups[dateKey]) groups[dateKey] = [];
        groups[dateKey].push(event);
        return groups;
    }, {} as Record<string, any[]>);

    const sortedDates = Object.keys(groupedEvents).sort();

    const fetchEvents = async () => {
        if (!currentDate) return;
        setLoading(true);

        // Fetch events for the entire month (works for both week and month views)
        const monthStart = startOfMonth(currentDate);
        const monthEnd = endOfMonth(currentDate);
        // Also include previous and next week for week view edge cases
        const start = startOfWeek(subWeeks(monthStart, 1), { weekStartsOn: 1 });
        const end = endOfWeek(addWeeks(monthEnd, 1), { weekStartsOn: 1 });

        const result = await getCalendarEvents(guildId, start, end);
        if (result.success) {
            setEvents(result.events || []);
        } else {
            toast.error(result.error);
        }
        setLoading(false);
    };

    const fetchEventDetails = async (eventId: string) => {
        setLoadingDetail(true);
        const result = await getCalendarEventDetails(guildId, eventId);
        if (result.success && result.event) {
            setSelectedEvent(result.event);
            setHasMetamobKey(!!(result as any).hasMetamobKey);
            if ((result as any).currentProfileId) {
                setCurrentProfileId((result as any).currentProfileId);
            }
        } else {
            toast.error(result.error || "Impossible de charger l'événement");
        }
        setLoadingDetail(false);
    };

    useEffect(() => {
        fetchEvents();
        // Fetch Discord roles: calendrier pour un gestionnaire, rôles raid pour un officier seul.
        const rolesRequest = canManage
            ? getDiscordRolesForCalendar(guildId)
            : canManageRaid
                ? getDiscordRolesForCalendar(guildId, true)
                : null;
        if (rolesRequest) {
            rolesRequest.then(res => {
                setDiscordRoles(res.roles || []);
                setEveryoneAllowed(res.everyoneAllowed || false);
            });
        }
        // Fetch raid kamas eligibility for the current user
        getUserRaidEligibility(guildId).then(res => {
            if (res.success) {
                setRaidEligibility({
                    isEligible: res.isEligible ?? false,
                    totalDonated: res.totalDonated ?? 0,
                    raidRequireKamaDonation: res.raidRequireKamaDonation,
                    requiredKamas: res.requiredKamas,
                    purpleKamasCost: res.purpleKamasCost,
                });
            }
        });
    }, [currentDate, guildId, canManage, canManageRaid]);

    const searchParams = useSearchParams();

    // Auto-open event detail modal if ?event= ID parameter is present in URL
    useEffect(() => {
        const eventIdFromUrl = searchParams.get("event");
        if (eventIdFromUrl) {
            setSelectedEventId(eventIdFromUrl);
        }
    }, [searchParams]);

    useEffect(() => {
        if (selectedEventId) {
            fetchEventDetails(selectedEventId);
        } else {
            setSelectedEvent(null);
        }
    }, [selectedEventId]);

    const handleCreate = async (data: GuildEventInput) => {
        const result = await createCalendarEvent(guildId, data);
        if (result.success) {
            if ((result as any).discordError) {
                toast.warning(`Événement créé, mais la publication Discord a échoué : ${(result as any).discordError}`);
            } else {
                toast.success("Événement créé !");
            }
            setIsCreateOpen(false);
            fetchEvents();
        } else {
            toast.error(result.error);
        }
    };

    const handleUpdate = async (data: GuildEventInput) => {
        const result = await updateCalendarEvent(guildId, editingEvent.id, data);
        if (result.success) {
            toast.success("Événement modifié !");
            setEditingEvent(null);
            fetchEvents();
            if (selectedEventId === editingEvent.id) {
                fetchEventDetails(editingEvent.id);
            }
        } else {
            toast.error(result.error);
        }
    };

    const handleDelete = async () => {
        if (!selectedEventId) return;
        const result = await deleteCalendarEvent(guildId, selectedEventId);
        if (result.success) {
            toast.success("Événement supprimé");
            // Clear both event data AND selection simultaneously to prevent
            // the modal from rendering with stale/deleted event data (hydration error)
            setSelectedEvent(null);
            setSelectedEventId(null);
            fetchEvents();
        } else {
            toast.error(result.error);
        }
    };

    const handleRegister = async (data?: { classe?: string; comment?: string }) => {
        if (!selectedEventId) return;
        const result = await registerForEvent(guildId, selectedEventId, data);
        if (result.success) {
            if ((result as any).isReserve) {
                const msg = (result as any).reserveMessage;
                toast.success(msg ? `Ajouté à la file d'attente — ${msg}` : "Ajouté à la file d'attente !");
            } else {
                toast.success("Inscription réussie !");
            }
            fetchEventDetails(selectedEventId);
            fetchEvents();
        } else {
            toast.error(result.error);
        }
    };

    const handleUnregister = async () => {
        if (!selectedEventId) return;
        const result = await unregisterFromEvent(guildId, selectedEventId);
        if (result.success) {
            toast.success("Désinscription effectuée");
            fetchEventDetails(selectedEventId);
            fetchEvents();
        } else {
            toast.error(result.error);
        }
    };

    /**
     * Change MA classe sur un événement depuis le site — même règle serveur que le menu
     * classe Discord (`updateRegistrationClass`). Une valeur vide efface la classe choisie :
     * le profil Dofus reprend alors la main à l'affichage.
     */
    const handleMyClassChange = async (classe: string) => {
        if (!selectedEventId) return;
        const result = await updateMyRegistrationClass(guildId, selectedEventId, classe);
        if (result.success) {
            toast.success(classe ? `Classe mise à jour : ${classe}` : "Classe effacée");
            fetchEventDetails(selectedEventId);
            fetchEvents();
        } else {
            toast.error(result.error || "Erreur lors du changement de classe");
        }
    };

    const handleQuickRespond = async (eventId: string, status: "GOING" | "MAYBE" | "DECLINED") => {
        if (status === "MAYBE") {
            toast.info("L'option 'Peut-être' sera disponible prochainement");
        }

        // Find event to check status (using participants or attendees field depending on what's returned)
        const event = events.find(e => e.id === eventId);
        // Note: event object form fetchEvents usually has 'attendees' mapped from 'participants'
        const isRegistered = event?.attendees?.some((a: any) => a.userId === currentUserId);

        if (status === "GOING") {
            if (isRegistered) {
                const result = await unregisterFromEvent(guildId, eventId);
                if (result.success) {
                    toast.success("Désinscription effectuée");
                } else {
                    toast.error(result.error);
                }
            } else {
                const result = await registerForEvent(guildId, eventId);
                if (result.success) {
                    // @ts-ignore - isReserve is present on success
                    toast.success(result.isReserve ? "Ajouté à la file d'attente" : "Inscription validée !");
                } else {
                    toast.error(result.error);
                }
            }
        }

        fetchEvents();
    };

    const handlePublish = async () => {
        if (!selectedEventId) return;
        const result = await publishEvent(guildId, selectedEventId);
        if (result.success) {
            toast.success("Événement publié !");
            fetchEventDetails(selectedEventId);
            fetchEvents();
        } else {
            toast.error(result.error);
        }
    };

    const handleComplete = async () => {
        if (!selectedEventId) return;

        // Check if this is a raid with completion data from the modal
        const isRaid = selectedEvent?.type === "RAID_OFFICIAL";
        const raidData = (window as any).__raidCompletionData;

        if (isRaid && raidData) {
            delete (window as any).__raidCompletionData;
            const result = await completeRaidEvent(guildId, selectedEventId, raidData);
            if (result.success) {
                const noShows = "noShows" in result && typeof result.noShows === "number" ? result.noShows : 0;
                toast.success(
                    `Raid clôturé ! ${result.rewarded} joueur(s) récompensé(s)`
                    + (result.score ? ` — Score : ${result.score}` : "")
                    + (noShows > 0 ? ` — ${noShows} no-show${noShows > 1 ? "s" : ""} enregistré${noShows > 1 ? "s" : ""}` : ""),
                );
                fetchEventDetails(selectedEventId);
                fetchEvents();
            } else {
                toast.error(result.error);
            }
        } else {
            const result = await completeEvent(guildId, selectedEventId);
            if (result.success) {
                toast.success("Événement terminé !");
                fetchEventDetails(selectedEventId);
                fetchEvents();
            } else {
                toast.error(result.error);
            }
        }
    };

    const handleSendReminder = async (roleId?: string) => {
        if (!selectedEventId) return { success: false, error: "Aucun événement" };
        return await sendEventReminder(guildId, selectedEventId, roleId);
    };

    const handleShareDiscord = async (roleId?: string) => {
        if (!selectedEventId) return { success: false, error: "Aucun événement" };
        return await sendCalendarDiscordNotification(guildId, selectedEventId, roleId);
    };

    const handleCancel = async () => {
        if (!selectedEventId) return;
        const result = await cancelCalendarEvent(guildId, selectedEventId);
        if (result.success) {
            toast.success("Événement annulé");
            setSelectedEvent(null);
            setSelectedEventId(null);
            fetchEvents();
        } else {
            toast.error(result.error);
        }
    };

    const handleUndoComplete = async () => {
        if (!selectedEventId) return;
        const result = await undoCompleteRaidEvent(guildId, selectedEventId);
        if (result.success) {
            toast.success(`Clôture annulée ! ${result.refunded} joueur(s) remboursé(s).`);
            fetchEventDetails(selectedEventId);
            fetchEvents();
        } else {
            toast.error(result.error);
        }
    };

    const handleEventClick = (eventId: string) => {
        setSelectedEventId(eventId);
    };

    const handleDayEventsClick = (date: Date, events: any[]) => {
        setSelectedDayEvents({ date, events });
    };

    const handleDayClick = (date: Date) => {
        if (!canCreateEvent) return;
        if (isBefore(startOfDay(date), startOfDay(new Date()))) {
            toast.error("Impossible de créer un événement sur un jour passé.");
            return;
        }
        setPrefilledDate(date);
        setIsCreateOpen(true);
    };

    // Hydratation déterministe (#87/#88) : le calendrier ne se monte qu'après
    // initialisation de « aujourd'hui » côté client.
    if (currentDate === null) {
        return (
            <div className="p-12 text-center text-muted-foreground font-medium">
                Chargement du calendrier...
            </div>
        );
    }

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal space-y-6">
            {/* ============ STABLE HEADER ============ */}
            <div className="space-y-6 mb-8">
                <div className="relative overflow-hidden rounded-lg border border-border bg-background/50 p-6">
                    <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                        <div className="flex items-center gap-5">
                            <div className="relative h-12 w-12 md:h-14 md:w-14 rounded-lg bg-surface flex items-center justify-center border border-border shrink-0">
                                <CalendarIcon className="h-6 w-6 md:h-7 md:w-7 text-warning" />
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-2xl md:text-3xl font-bold text-foreground truncate">Agenda</h2>
                                <p className="text-muted-foreground text-xs md:text-sm mt-1">
                                    {filteredEvents.length} événements programmés
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-3">
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setShowFilters(!showFilters)}
                                className="h-9 px-3 rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-surface transition-all"
                            >
                                <Filter className={cn("h-4 w-4 mr-1.5", selectedFilter !== "ALL" && "text-warning")} />
                                Filtres
                                {selectedFilter !== "ALL" && (
                                    <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-warning" />
                                )}
                            </Button>

                            {canCreateEvent && (
                                <Button
                                    data-tour="calendar-create"
                                    onClick={() => setIsCreateOpen(true)}
                                    className="h-9 px-4 rounded-lg bg-warning/15 text-warning hover:bg-warning/25 border border-warning/30 font-bold text-xs transition-colors"
                                >
                                    <Plus className="h-4 w-4 mr-1.5" />
                                    Nouvel évent
                                </Button>
                            )}
                        </div>
                    </div>
                </div>

                {/* Filters Bar (Improved Aesthetics) */}
                {showFilters && (
                    <div className="flex items-center gap-3 overflow-x-auto pb-4 scrollbar-hide duration-300" data-tour="calendar-events">
                        <button
                            onClick={() => setSelectedFilter("ALL")}
                            className={cn(
                                "flex items-center gap-2 h-8 px-3.5 rounded-full text-xs font-medium transition-all shrink-0",
                                selectedFilter === "ALL"
                                    ? "bg-surface text-foreground border border-border"
                                    : "bg-surface/60 text-muted-foreground border border-border hover:border-border hover:text-foreground"
                            )}
                        >
                            Tous
                            <span className={cn(
                                "px-1.5 py-0.5 rounded-full text-caption font-bold",
                                selectedFilter === "ALL" ? "bg-elevated text-foreground" : "bg-elevated text-muted-foreground"
                            )}>
                                {events.length}
                            </span>
                        </button>

                        {FILTER_TYPE_KEYS.map((type) => {
                            const config = calendarEventTheme(type);
                            const count = typeCounts[type] || 0;
                            const isActive = selectedFilter === type;

                            return (
                                <button
                                    key={type}
                                    onClick={() => setSelectedFilter(isActive ? "ALL" : type)}
                                    className={cn(
                                        "flex items-center gap-2 h-8 px-3.5 rounded-full text-xs font-medium transition-all shrink-0",
                                        isActive
                                            ? cn(config.color, "bg-surface border border-border")
                                            : "bg-surface/60 text-muted-foreground border border-border hover:border-border hover:text-foreground"
                                    )}
                                >
                                    <DofusUiIcon name={config.picto} size={14} />
                                    {config.shortLabel}
                                    <span className={cn(
                                        "px-1.5 py-0.5 rounded-full text-caption font-bold",
                                        isActive ? "bg-elevated" : "bg-elevated text-muted-foreground"
                                    )}>
                                        {count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* ============ COMPACT PERIOD BAR ============ */}
            <div className="flex items-center justify-between gap-4 px-4 py-2.5 rounded-lg bg-surface/40 border border-border">
                <div className="flex items-center gap-3">
                    <DofusUiIcon name="calendar" size={16} />
                    <h3 className="text-base font-bold capitalize text-foreground">
                        {format(currentDate, "MMMM yyyy", { locale: fr })}
                        <span className="ml-2 text-xs font-semibold text-muted-foreground normal-case">
                            {gridType === "week" ? `Semaine ${format(currentDate, "I")}` : "Mois"}
                        </span>
                    </h3>
                </div>

                <div className="flex items-center gap-2">
                    {/* Week/Month segment control */}
                    <div className="flex bg-surface border border-border rounded-lg p-0.5" data-tour="calendar-view">
                        <button
                            onClick={() => setGridType("week")}
                            className={cn(
                                "px-3 py-1 rounded-md text-caption font-semibold transition-all",
                                gridType === "week" ? "bg-surface text-foreground" : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            Semaine
                        </button>
                        <button
                            onClick={() => setGridType("month")}
                            className={cn(
                                "px-3 py-1 rounded-md text-caption font-semibold transition-all",
                                gridType === "month" ? "bg-surface text-foreground" : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            Mois
                        </button>
                    </div>

                    {/* Nav */}
                    <div className="flex bg-surface border border-border rounded-lg p-0.5">
                        <button
                            onClick={() => {
                                const date = gridType === "week" ? subWeeks(currentDate, 1) : subMonths(currentDate, 1);
                                setCurrentDate(date);
                            }}
                            className="p-1.5 hover:bg-surface rounded-md transition-all active:scale-95"
                            title="Précédent"
                        >
                            <ChevronLeft className="h-4 w-4 text-foreground" />
                        </button>
                        <button
                            onClick={() => setCurrentDate(new Date())}
                            className="px-3 py-1 text-caption font-semibold text-muted-foreground hover:text-foreground rounded-md hover:bg-surface transition-all"
                        >
                            Aujourd'hui
                        </button>
                        <button
                            onClick={() => {
                                const date = gridType === "week" ? addWeeks(currentDate, 1) : addMonths(currentDate, 1);
                                setCurrentDate(date);
                            }}
                            className="p-1.5 hover:bg-surface rounded-md transition-all active:scale-95"
                            title="Suivant"
                        >
                            <ChevronRight className="h-4 w-4 text-foreground" />
                        </button>
                    </div>
                </div>
            </div>

            {/* ============ MAIN CONTENT AREA ============ */}
            <div className="min-h-[500px]">
                {loading ? (
                <div className="flex flex-col items-center justify-center py-24 space-y-4">
                    <div className="relative">
                        <div className="h-16 w-16 rounded-full bg-surface flex items-center justify-center">
                            <CalendarIcon className="h-8 w-8 text-muted-foreground" />
                        </div>
                        <Loader2 className="absolute -top-1 -right-1 h-6 w-6 text-success animate-spin" />
                    </div>
                    <p className="text-muted-foreground text-sm">Chargement de l'agenda...</p>
                </div>
            ) : (
                // ============ GRID VIEW ============
                <CalendarGrid
                    events={filteredEvents}
                    currentDate={currentDate}
                    onDateChange={setCurrentDate}
                    onEventClick={handleEventClick}
                    onDayClick={handleDayClick}
                    onDayEventsClick={handleDayEventsClick}
                    canManage={canCreateEvent}
                    viewMode={gridType}
                    onViewModeChange={setGridType}
                />
            )}
        </div>

        <Dialog 
                open={isCreateOpen} 
                onOpenChange={(open) => {
                    setIsCreateOpen(open);
                    if (!open) setPrefilledDate(null);
                }}
            >
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    draggable
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal max-h-[90dvh] w-[min(95vw,48rem)] max-w-2xl gap-0 overflow-hidden p-0"
                >
                    <div className="da-modal-head pr-10">
                        <DialogTitle className="da-modal-title">
                            Créer un événement
                        </DialogTitle>
                        <DialogDescription className="da-modal-sub mt-0.5">
                            Remplissez les informations pour créer un nouvel événement de guilde.
                        </DialogDescription>
                    </div>
                    <div className="da-modal-body">
                        <EventForm
                            guildId={guildId}
                            onSubmit={handleCreate}
                            discordChannels={discordChannels}
                            canManageCalendar={canManage}
                            canManageRaid={canManageRaid}
                            userPseudo={userPseudo}
                            initialData={prefilledDate ? { startDate: prefilledDate } : undefined}
                            discordRoles={discordRoles}
                        />
                    </div>
                </DialogContent>
            </Dialog>

            {/* ============ DETAIL MODAL ============ */}
            <EventDetailModal
                event={selectedEvent}
                open={!!selectedEventId}
                onOpenChange={(open) => {
                    if (!open) {
                        setSelectedEventId(null);
                        // Optional: Clear URL param
                        const url = new URL(window.location.href);
                        url.searchParams.delete("event");
                        window.history.replaceState({}, "", url);
                    }
                }}
                currentUserId={currentUserId}
                currentProfileId={currentProfileId}
                guildId={guildId}
                canManage={canManage}
                canManageRaid={canManageRaid}
                isAdmin={isAdmin}
                discordChannels={discordChannels}
                discordRoles={discordRoles}
                everyoneAllowed={everyoneAllowed}
                hasMetamobKey={hasMetamobKey}
                raidEligibility={raidEligibility}
                myCharacters={myCharacters}
                onMyClassChange={handleMyClassChange}
                onRegister={handleRegister}
                onUnregister={handleUnregister}
                onEdit={() => {
                    setEditingEvent(selectedEvent);
                    setSelectedEventId(null);
                }}
                onDelete={handleDelete}
                onCancel={handleCancel}
                onPublish={handlePublish}
                onComplete={handleComplete}
                onUndoComplete={handleUndoComplete}
                onSendReminder={handleSendReminder}
                onShareDiscord={handleShareDiscord}
                onRefresh={() => {
                    fetchEvents();
                    if (selectedEventId) {
                        fetchEventDetails(selectedEventId);
                    }
                }}
            />

            {/* ============ DAY EVENTS MODAL (via +N badge) ============ */}
            <Dialog open={!!selectedDayEvents} onOpenChange={(open) => !open && setSelectedDayEvents(null)}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal max-h-[80dvh] w-[min(95vw,32rem)] max-w-lg gap-0 overflow-hidden p-0"
                >
                    <div className="da-modal-head pr-10">
                        <DialogTitle className="da-modal-title flex items-center gap-2">
                            <CalendarIcon className="h-5 w-5 text-warning" />
                            {selectedDayEvents ? format(selectedDayEvents.date, "EEEE d MMMM", { locale: fr }) : ""}
                        </DialogTitle>
                        <DialogDescription className="da-modal-sub mt-0.5">
                            {selectedDayEvents ? `${selectedDayEvents.events.length} événement(s) ce jour-là` : ""}
                        </DialogDescription>
                    </div>

                    <div className="da-modal-body space-y-3">
                        {selectedDayEvents?.events.map((ev) => (
                            <EventCard
                                key={ev.id}
                                event={ev}
                                currentUserId={currentUserId}
                                onRespond={() => {}}
                                canManage={canManage}
                                variant="list"
                            />
                        ))}
                    </div>
                </DialogContent>
            </Dialog>

            {/* ============ EDIT DIALOG ============ */}
            <Dialog open={!!editingEvent} onOpenChange={(open) => !open && setEditingEvent(null)}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    draggable
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal max-h-[90dvh] w-[min(95vw,48rem)] max-w-2xl gap-0 overflow-hidden p-0"
                >
                    <div className="da-modal-head pr-10">
                        <DialogTitle className="da-modal-title">
                            Modifier l'événement
                        </DialogTitle>
                        <DialogDescription className="da-modal-sub mt-0.5">
                            Modifiez les informations de l'événement.
                        </DialogDescription>
                    </div>
                    <div className="da-modal-body">
                        {editingEvent && (
                            <EventForm
                                guildId={guildId}
                                initialData={{
                                    ...editingEvent,
                                    // Classe du créateur sur CET événement (participant) : point de
                                    // départ du sélecteur. Sans elle, l'édition repartirait du main.
                                    creatorClass:
                                        (editingEvent as any).participants?.find(
                                            (p: any) => p.userId === currentUserId
                                        )?.classe ?? null,
                                }}
                                onSubmit={handleUpdate}
                                discordChannels={discordChannels}
                                canManageCalendar={canManage || editingEvent.creator?.id === currentUserId}
                                canManageRaid={canManageRaid}
                                userPseudo={userPseudo}
                                discordRoles={discordRoles}
                            />
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
