"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { HeroHeader } from "./hero-header";
import { ClassDisplay } from "./class-display";
import { VacationMode } from "./vacation-mode";
import { AlignmentSection } from "./alignment-section";
import { LegendaryPetToggle } from "./legendary-pet-toggle";

/**
 * Perf : les onglets lourds (skins, builds, mules, planning, succès, réglages…) sont
 * chargés à la demande — le premier rendu du profil n'embarque plus ~250 Ko de JS.
 * Chaque onglet reste monté une seule fois par visite (`visitedTabs`).
 */
const TAB_LOADING = () => <div className="da-profil-skeleton h-48" aria-hidden="true" />;
const JobsGrid = dynamic(() => import("./jobs-grid").then((m) => m.JobsGrid), { ssr: false, loading: TAB_LOADING });
const AvailabilityHeatmap = dynamic(() => import("./availability-heatmap").then((m) => m.AvailabilityHeatmap), {
    ssr: false,
    loading: TAB_LOADING,
});
const AltPseudos = dynamic(() => import("./alt-pseudos").then((m) => m.AltPseudos), { ssr: false, loading: TAB_LOADING });
const BuildsCard = dynamic(() => import("./builds-card").then((m) => m.BuildsCard), { ssr: false, loading: TAB_LOADING });
const SuccessSync = dynamic(() => import("./success-sync").then((m) => m.SuccessSync), { ssr: false, loading: TAB_LOADING });
const UserSettings = dynamic(() => import("./user-settings").then((m) => m.UserSettings), { ssr: false, loading: TAB_LOADING });
const PresentationCard = dynamic(() => import("./presentation-card").then((m) => m.PresentationCard), {
    ssr: false,
    loading: TAB_LOADING,
});
const ProfileDofusTab = dynamic(() => import("./profile-dofus-tab").then((m) => m.ProfileDofusTab), {
    ssr: false,
    loading: TAB_LOADING,
});
const ProfileServicesTab = dynamic(() => import("./profile-services-tab").then((m) => m.ProfileServicesTab), {
    ssr: false,
    loading: TAB_LOADING,
});
const ProfileOcreTab = dynamic(() => import("./profile-ocre-tab").then((m) => m.ProfileOcreTab), {
    ssr: false,
    loading: TAB_LOADING,
});
const SkinLibrary = dynamic(() => import("./skin-library").then((m) => m.SkinLibrary), { ssr: false, loading: TAB_LOADING });
const LegendaryCrafting = dynamic(() => import("./legendary-crafting").then((m) => m.LegendaryCrafting), {
    ssr: false,
    loading: TAB_LOADING,
});
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { updateUserProfile, updateAvailability, updateVacationMode, deleteProfileAbsence, updateForgemagieStatus, updateAltPseudos } from "@/server/actions/profile-actions";
import { toast } from "sonner";
import { UserCircle, LayoutDashboard, Settings, ChevronLeft, ChevronRight, Palette } from "lucide-react";
import { DofusUiIcon, type DofusUiIconName } from "@/components/shared/dofus-ui-icon";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { AvailabilityMap, ForgemagieStatusId, GlobalAvailability } from "@/lib/dofus-assets";
import type { GlobalAvailabilityV2 } from "@/lib/planning-availability";
import type { AbsenceView, VacationSavePayload } from "@/components/profile/vacation-mode";
import { metierIds, type MetierEntry } from "@/lib/metiers";
import { useTour } from "@/components/tour/tour-provider";
import {
    DEFAULT_PROFILE_TAB,
    PROFILE_TABS,
    isProfileGroupEmpty,
    profileGroupOf,
    resolveProfileTab,
    type ProfileTabId,
} from "@/lib/profile-tabs";

/**
 * Onglet actif du profil : **une seule teinte d'accent** pour tout l'écran (`docs/RULES.md` § UI).
 * Les douze onglets portaient auparavant une couleur par domaine — neuf familles de palette
 * (`emerald`, `sky`, `amber`, `rose`, `yellow`, `fuchsia`, `orange`, `indigo`, `teal`) pour un seul
 * écran. Le verrou `tests/unit/profil-deslop-cliquet.test.ts` interdit le retour d'une classe de
 * palette en dur ici.
 */
const ACTIVE_TAB_CLASSES = "bg-accent/15 border-accent/30 text-accent ";
const ACTIVE_TAB_ICON_CLASSES = "text-accent";

interface ProfileBentoGridProps {
    profile: {
        id: string;
        userId?: string;
        pseudoDofus?: string | null;
        classe?: string | null;
        classeSecondaires?: string[] | null;
        metiers?: string[] | MetierEntry[] | null;
        forgemagieStatus?: string | null;
        fmPriceClassic?: number | null;
        fmPriceTrans?: number | null;
        fmPriceExo?: number | null;
        availability?: GlobalAvailability | AvailabilityMap | null;
        vacationStart?: Date | null;
        vacationEnd?: Date | null;
        vacationNotify?: boolean;
        vacationReason?: string | null;
        absences?: AbsenceView[];
        metamobPseudo?: string | null;
        metamobVerified?: boolean;
        metamobLastSync?: Date | null;
        altPseudos?: string[] | null;
        dofusBookLinks?: { id: string; url: string; name: string; tags?: string[]; classId?: number; createdAt?: string | null; updatedAt?: string | null; previewData?: any }[] | null;
        successPoints?: number | null;
        lastLadderUpdate?: Date | null;
        notificationPrefs?: {
            missions?: boolean;
            songes?: boolean;
            events?: boolean;
            ladder?: boolean;
            polls?: boolean;
            admin_validations?: boolean;
        } | null;
        roleGrants?: any[];
        introduction?: string | null;
        objectifs?: string | null;
        preferredActivities?: string[] | null;
        discordContact?: string | null;
        activeServices?: any[];
        lastSeen?: string | Date | null;
        lastActivityAt?: string | Date | null;
        showPresence?: boolean;
        skins?: any[];
        alignment?: string | null;
        alignmentOrder?: string | null;
        alignmentLevel?: number | null;
        hasLegendaryPet?: boolean | null;
    };
    user: {
        name?: string | null;
        image?: string | null;
    };
    stats: {
        xp: number;
        weeklyXp: number;
        guildatons: number;
        missionsValidated: number;
        weeklyMissions: number;
        joinedAt: string | Date | null;
        lastActivity: { description: string; date: string | Date } | null;
        weeklyActivity: { week: string; submissions: number; validated: number }[];
        missionsByCategory: { category: string; count: number; validated: number }[];
        totalGuildMissions: number;
        discordStats?: {
            weekly: { messages: number; voice: number };
            monthly: { messages: number; voice: number };
            total: { messages: number; voice: number };
        };
    };
    guildId: string;
    discordNickname?: string | null;
    readOnly?: boolean;
    isAdmin?: boolean;
    permissions?: {
        canViewSonges?: boolean;
        canViewLadder?: boolean;
        canSyncLadder?: boolean;
        canManualSyncLadder?: boolean;
        canViewMissions?: boolean;
        missionVitrineMode?: boolean;
    };
    guildName?: string;
    dofusServerId?: string | null;
    roleName?: string;
    roleColor?: number;
    welcomeBadgeName?: string | null;
    isSuperAdmin?: boolean;
    hasAbsenceChannel?: boolean;
    initialTab?: string;
    /** Recherche initiale transmise à l'onglet Quête Ocre (`?tab=ocre&search=…`). */
    initialOcreSearch?: string;
    /** Salon Discord configuré pour les notifications d'échanges Ocre. */
    hasOcreChannel?: boolean;
    /** Module Disponibilités : masque l'onglet Planning (planning perso) quand inactif / sans RBAC. */
    canViewPlanning?: boolean;
}

export function ProfileBentoGrid({
    profile,
    user,
    stats,
    guildId,
    discordNickname,
    readOnly = false,
    isAdmin = false,
    permissions = {},
    guildName,
    dofusServerId,
    roleName = "Membre",
    roleColor = 0,
    welcomeBadgeName,
    isSuperAdmin = false,
    hasAbsenceChannel = false,
    initialTab: initialTabProp,
    initialOcreSearch,
    hasOcreChannel = false,
    canViewPlanning = true,
}: ProfileBentoGridProps) {
    const [localProfile, setLocalProfile] = useState(profile);
    const [mounted, setMounted] = useState(false);
    const searchParams = useSearchParams();
    useEffect(() => setMounted(true), []);

    /**
     * Le serveur est la **vérité** : si l'identité change côté props (enregistrement, navigation,
     * rafraîchissement), le state local suit. Sans ça, un `useState(profile)` initialisé une seule
     * fois pouvait afficher indéfiniment une valeur que la base n'a plus — ou l'inverse (mesure du
     * 30/10/2026, « je rouvre la page et ça revient à “Configurer mon identité” »).
     * On ne synchronise **que** l'identité : les autres champs édités localement ne sont pas écrasés.
     */
    useEffect(() => {
        setLocalProfile((prev) =>
            prev.pseudoDofus === profile.pseudoDofus && prev.classe === profile.classe
                ? prev
                : { ...prev, pseudoDofus: profile.pseudoDofus, classe: profile.classe }
        );
    }, [profile.pseudoDofus, profile.classe]);
    // Un lien périmé (`?tab=artisanat`) atterrit dans son groupe, jamais sur un onglet fantôme.
    const initialTab = resolveProfileTab(initialTabProp || searchParams.get("tab"));
    const [activeTab, setActiveTab] = useState<ProfileTabId>(initialTab);
    const tabsScrollRef = useRef<HTMLDivElement>(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);

    const updateScrollState = useCallback(() => {
        const el = tabsScrollRef.current;
        if (!el) return;
        setCanScrollLeft(el.scrollLeft > 4);
        setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    }, []);

    useEffect(() => {
        const el = tabsScrollRef.current;
        if (!el) return;
        updateScrollState();
        el.addEventListener("scroll", updateScrollState, { passive: true });
        const ro = new ResizeObserver(updateScrollState);
        ro.observe(el);
        return () => {
            el.removeEventListener("scroll", updateScrollState);
            ro.disconnect();
        };
    }, [updateScrollState]);

    const scrollTabs = useCallback((dir: "left" | "right") => {
        const el = tabsScrollRef.current;
        if (!el) return;
        el.scrollBy({ left: dir === "left" ? -160 : 160, behavior: "smooth" });
    }, []);

    const { tourPhase, activeStepData } = useTour();

    // Synchronize activeTab with onboarding tour phase & active step target
    useEffect(() => {
        if (tourPhase !== "profile" || !activeStepData?.target) return;
        const target = activeStepData.target;
        // `[data-tour="profile-tab-metiers"]` → `metiers` → groupe « Personnages ».
        if (target.includes("profile-tab-")) {
            const section = target.split("profile-tab-")[1].replace(/[^a-z]/g, "");
            setActiveTab(resolveProfileTab(section));
            return;
        }
        // Le tutoriel vise aussi des blocs de contenu (`profile-planning`), pas seulement des onglets.
        if (target.includes("profile-planning")) setActiveTab(profileGroupOf("planning") ?? DEFAULT_PROFILE_TAB);
        else setActiveTab(DEFAULT_PROFILE_TAB);
    }, [activeStepData, tourPhase]);

    /**
     * Constat beta « tes préférences KO » — le bandeau d'onglets est
     * **défilable horizontalement** (`overflow-x-auto` + onglets `min-w-max`) :
     * l'onglet « Réglages » (`[data-tour="profile-tab-settings"]`), dernier de la
     * liste, vit **hors du cadre visible** sur un écran normal. Le spotlight de
     * l'étape « Tes préférences » encadrait donc… du vide (le tutoriel semblait
     * pointer nulle part).
     *
     * On amène l'onglet visé dans le cadre dès que l'étape change. L'overlay relit
     * la position à chaque frame : le spotlight suit le défilement.
     */
    useEffect(() => {
        if (tourPhase !== "profile" || !activeStepData) return;
        const target = activeStepData.target;
        if (!target.includes("profile-tab-")) return;

        // Deux rAF : on attend le re-rendu déclenché par `setActiveTab` ci-dessus.
        let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
                const strip = tabsScrollRef.current;
                const tabElement = document.querySelector<HTMLElement>(target);
                if (!strip || !tabElement) return;

                const stripRect = strip.getBoundingClientRect();
                const tabRect = tabElement.getBoundingClientRect();
                // Déjà entièrement visible → rien à faire.
                if (tabRect.left >= stripRect.left && tabRect.right <= stripRect.right) return;

                const delta = tabRect.left - stripRect.left - (stripRect.width - tabRect.width) / 2;
                strip.scrollTo({ left: strip.scrollLeft + delta, behavior: "smooth" });
            });
        });

        return () => cancelAnimationFrame(frame);
    }, [activeStepData, tourPhase]);

    // Default permissions to true if not provided (internal consistency)
    const { 
        canViewSonges = true, 
        canViewLadder = true, 
        canSyncLadder = false,
        // #137 — fail-closed : sans valeur fournie, la capture OCR (Manuel) reste masquée.
        canManualSyncLadder = false,
    } = permissions;

    const [visitedTabs, setVisitedTabs] = useState<Set<string>>(new Set([initialTab]));

    useEffect(() => {
        setVisitedTabs(prev => {
            if (prev.has(activeTab)) return prev;
            return new Set(prev).add(activeTab);
        });
    }, [activeTab]);

    // Change d'onglet depuis l'URL (retour arrière, lien partagé) : les anciennes clés sont résolues.
    useEffect(() => {
        const tab = searchParams.get("tab");
        if (tab) setActiveTab(resolveProfileTab(tab));
    }, [searchParams]);

    const displayName = discordNickname || profile.pseudoDofus || "Voyageur";

    // Compute empty section flags for readOnly mode (hide tabs/sections that have no data)
    const isEmpty: Record<string, boolean> = {
        combat: readOnly && (!localProfile.dofusBookLinks || localProfile.dofusBookLinks.length === 0),
        skins: readOnly && (!localProfile.skins || localProfile.skins.length === 0),
        mules: readOnly && (!localProfile.altPseudos || localProfile.altPseudos.length === 0),
        achievements: readOnly && !localProfile.successPoints,
        metiers: readOnly && (!localProfile.metiers || localProfile.metiers.length === 0),
        artisanat: readOnly && (!localProfile.metiers || localProfile.metiers.length === 0) && !localProfile.hasLegendaryPet,
        planning: readOnly && (
            (!localProfile.availability || Object.keys(localProfile.availability).length === 0) &&
            !localProfile.vacationStart &&
            !localProfile.vacationEnd &&
            (localProfile.absences?.length ?? 0) === 0
        ),
        metamob: readOnly && !localProfile.metamobPseudo,
        alignment: readOnly && (!localProfile.alignment || localProfile.alignment === "neutre") && !localProfile.alignmentOrder,
    };

    // Horloge montée côté client uniquement : SSR et premier rendu client identiques (zéro #418).
    const now = mounted ? new Date() : null;
    const startDate = localProfile.vacationStart ? new Date(localProfile.vacationStart) : null;
    const endDate = localProfile.vacationEnd ? new Date(localProfile.vacationEnd) : null;

    const isUpcoming = Boolean(now && startDate && startDate > now);
    const isOnVacation = Boolean(now && startDate && startDate <= now && (!endDate || endDate >= now));

    // canEdit logic: Édition autorisée uniquement sur son propre profil (readOnly === false).
    const canEdit = !readOnly;
    const targetUserId = undefined;

    /**
     * Un groupe n'est proposé que s'il porte au moins une section visible. Les trois rustines
     * d'origine (module Disponibilités inactif, vitrine des missions, lien `?tab=` périmé) sont
     * remplacées par **une** garde — sans elle, on affiche un contenu sans onglet actif.
     */
    const hasServices = !readOnly || !!(localProfile as any).activeServices?.length;
    const visibleTabs = PROFILE_TABS.filter((tab) => {
        if (tab.id === "reglages" && !canEdit) return false;
        if (tab.id === "planning" && !canViewPlanning && !hasServices) return false;
        return !isProfileGroupEmpty(tab.id, isEmpty);
    });
    const visibleTabIds = visibleTabs.map((tab) => tab.id).join(",");

    useEffect(() => {
        if (!visibleTabIds.split(",").includes(activeTab)) setActiveTab(DEFAULT_PROFILE_TAB);
    }, [activeTab, visibleTabIds]);

    /** Changeur d'onglet qui accepte les **anciennes** clés (`SuccessSync` renvoie `overview`). */
    const changeTab = useCallback((tab: string) => setActiveTab(resolveProfileTab(tab)), []);

    // Handlers
    const handleClassSave = async (mainClass: string, pseudo: string) => {
        // L'état optimiste sert à l'affichage immédiat ; il est **annulé** si le serveur refuse.
        const previous = { classe: localProfile.classe, pseudoDofus: localProfile.pseudoDofus };
        setLocalProfile(prev => ({
            ...prev,
            classe: mainClass,
            pseudoDofus: pseudo
        }));

        const res = await updateUserProfile({
            guildId,
            classe: mainClass,
            // classeSecondaires: [], // Reset/Clear secondary classes
            pseudoDofus: pseudo,
            targetUserId
        });

        if (res.success) {
            toast.success("Profil mis à jour");
            return { success: true };
        }

        // Défaut mesuré le 30/10/2026 : sans ce retour arrière, l'écran gardait la valeur refusée
        // (l'utilisateur croyait avoir enregistré) et un rafraîchissement la faisait « disparaître ».
        setLocalProfile(prev => ({ ...prev, ...previous }));
        return { success: false, error: res.error || "La sauvegarde a échoué." };
    };

    const handleJobsSave = async (jobs: MetierEntry[]) => {
        setLocalProfile(prev => ({ ...prev, metiers: jobs }));
        const res = await updateUserProfile({
            guildId,
            metiers: jobs,
            targetUserId
        });
        if (res.success) {
            toast.success("Métiers mis à jour");
        } else {
            toast.error(res.error || "Erreur");
        }
    };

    const handleForgemagieStatusSave = async (status: ForgemagieStatusId) => {
        setLocalProfile(prev => ({ ...prev, forgemagieStatus: status }));
        const res = await updateForgemagieStatus({ guildId, status, targetUserId });
        if (res.success) {
            toast.success("Statut Forgemagie mis à jour");
        } else {
            toast.error(res.error || "Erreur");
        }
    };

    const handleAvailabilitySave = async (availability: GlobalAvailabilityV2) => {
        const previous = localProfile.availability;
        setLocalProfile(prev => ({ ...prev, availability: availability as any }));
        const res = await updateAvailability({ guildId, availability, targetUserId });
        if (res.success) {
            setLocalProfile(prev => ({ ...prev, availability: availability as any }));
            toast.success("Disponibilités mises à jour");
        } else {
            setLocalProfile(prev => ({ ...prev, availability: previous as any }));
            toast.error(res.error || "Erreur");
            throw new Error(res.error || "Erreur");
        }
    };

    const handleVacationSave = async (data: VacationSavePayload) => {
        const res = await updateVacationMode({
            guildId,
            absenceId: data.absenceId,
            vacationStart: data.start?.toISOString() ?? null,
            vacationEnd: data.noEndDate ? null : (data.end?.toISOString() ?? null),
            vacationNotify: data.notify,
            vacationReason: data.reason ?? null,
            absenceVisibility: data.visibility ?? "GUILD",
            mode: data.mode,
            targetUserId
        });
        if (res.success) {
            if (res.data) {
                setLocalProfile(prev => ({
                    ...prev,
                    absences: res.data!.absences,
                    vacationStart: res.data!.vacationStart ? new Date(res.data!.vacationStart) : null,
                    vacationEnd: res.data!.vacationEnd ? new Date(res.data!.vacationEnd) : null,
                    vacationReason: res.data!.vacationReason,
                    vacationNotify: data.notify,
                }));
            }
            toast.success("Absence mise à jour");
        } else {
            const message = res.error || "Erreur";
            toast.error(message);
            throw new Error(message);
        }
    };

    const handleVacationDelete = async (absenceId: string) => {
        const res = await deleteProfileAbsence({ guildId, absenceId, targetUserId });
        if (res.success) {
            if (res.data) {
                setLocalProfile(prev => ({
                    ...prev,
                    absences: res.data!.absences,
                    vacationStart: res.data!.vacationStart ? new Date(res.data!.vacationStart) : null,
                    vacationEnd: res.data!.vacationEnd ? new Date(res.data!.vacationEnd) : null,
                    vacationReason: res.data!.vacationReason,
                }));
            }
            toast.success("Absence supprimée");
        } else {
            const message = res.error || "Erreur";
            toast.error(message);
            throw new Error(message);
        }
    };

    const handleAltPseudosSave = async (altPseudos: any[]) => {
        const res = await updateAltPseudos({ guildId, altPseudos, targetUserId });
        if (res.success) {
            setLocalProfile(prev => ({ ...prev, altPseudos }));
        } else {
            toast.error(res.error || "Erreur lors de la sauvegarde");
            throw new Error(res.error); // Allow component to handle error
        }
    };

    const handlePresenceToggle = async (enabled: boolean) => {
        setLocalProfile(prev => ({ ...prev, showPresence: enabled }));
        const res = await updateUserProfile({ guildId, showPresence: enabled, targetUserId });
        if (res.success) {
            toast.success(enabled ? "Visibilité de l'activité activée" : "Visibilité de l'activité désactivée");
        } else {
            toast.error(res.error || "Erreur");
        }
    };

    const handleAlignmentSave = async (data: { alignment: string | null; alignmentOrder: string | null; alignmentLevel: number }) => {
        setLocalProfile(prev => ({
            ...prev,
            alignment: data.alignment,
            alignmentOrder: data.alignmentOrder,
            alignmentLevel: data.alignmentLevel
        }));

        const res = await updateUserProfile({
            guildId,
            alignment: data.alignment,
            alignmentOrder: data.alignmentOrder,
            alignmentLevel: data.alignmentLevel,
            targetUserId
        });

        if (res.success) {
            toast.success("Alignement mis à jour");
        } else {
            toast.error(res.error || "Erreur lors de la sauvegarde");
        }
    };

    const handleNotificationPrefsSave = (prefs: any) => {
        setLocalProfile(prev => ({
            ...prev,
            notificationPrefs: {
                ...(prev.notificationPrefs || {}),
                ...prefs
            }
        }));
    };

    return (
        <div className="flex flex-col gap-4">
            {/* En-tête du profil */}
            <div data-tour="profile-header">
                <HeroHeader
                    avatarUrl={user.image}
                    displayName={displayName}
                    roleColor={roleColor}
                    isOnVacation={isOnVacation}
                    isUpcomingVacation={isUpcoming}
                    vacationStart={startDate}
                    vacationEnd={endDate}
                    joinedAt={stats.joinedAt}
                    canViewMissions={permissions.canViewMissions}
                    canViewLadder={canViewLadder}
                    guildName={guildName}
                    sigilRoles={localProfile.roleGrants || []}
                    discordRoleName={roleName}
                    discordRoleColor={roleColor}
                    welcomeBadgeName={welcomeBadgeName}
                    shareSlug={encodeURIComponent(localProfile.pseudoDofus || profile.id)}
                    guildId={guildId}
                    readOnly={readOnly}
                />
            </div>

            {/* Sigma 2026 Sleek Glass Navigation Bar */}
            <Tabs value={activeTab} onValueChange={changeTab} className="w-full space-y-5">
                <div className="sticky top-20 z-30 w-full min-w-0 relative">
                    {/* Scroll shadow + arrow — left */}
                    <div className={cn(
                        "absolute left-0 top-0 bottom-0 z-10 flex items-center pl-1 pointer-events-none transition-opacity duration-200",
                        canScrollLeft ? "opacity-100" : "opacity-0"
                    )}>
                        <button
                            aria-label="Faire défiler vers la gauche"
                            onClick={() => scrollTabs("left")}
                            className="da-profil-tabs-arrow pointer-events-auto"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                    </div>

                    <div
                        ref={tabsScrollRef}
                        className="da-profil-tabs w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    >
                        <TabsList className="bg-transparent inline-flex flex-row items-center gap-1 h-auto justify-start border-none min-w-max p-0">
                        {(() => {
                            // iconType: 'dofus' = DofusUiIcon asset, 'lucide' = composant Lucide
                            type TabDef = {
                                id: string;
                                label: string;
                            } & (
                                | { iconType: 'dofus'; dofusIcon: DofusUiIconName }
                                | { iconType: 'lucide'; LucideIcon: React.ElementType }
                                | { iconType: 'none' }
                            );

                            /**
                             * Six onglets (P3) : la liste, les libellés et l'appartenance des treize
                             * sections vivent dans `src/lib/profile-tabs.ts` (règle pure, testée).
                             * Ici, l'icône seulement — et une seule teinte d'accent pour tous.
                             */
                            const TAB_ICONS: Record<
                                ProfileTabId,
                                | { iconType: 'dofus'; dofusIcon: DofusUiIconName }
                                | { iconType: 'lucide'; LucideIcon: React.ElementType }
                                | { iconType: 'none' }
                            > = {
                                synthese: { iconType: "lucide", LucideIcon: UserCircle },
                                presentation: { iconType: "lucide", LucideIcon: LayoutDashboard },
                                equipement: { iconType: "dofus", dofusIcon: "dungeon" },
                                skins: { iconType: "lucide", LucideIcon: Palette },
                                dofusdex: { iconType: "dofus", dofusIcon: "quest" },
                                ocre: { iconType: "none" },
                                personnages: { iconType: "dofus", dofusIcon: "player" },
                                planning: { iconType: "dofus", dofusIcon: "calendar" },
                                reglages: { iconType: "lucide", LucideIcon: Settings },
                            };
                            const ALL_TABS: TabDef[] = visibleTabs.map((tab) => ({
                                id: tab.id,
                                label: tab.label,
                                ...TAB_ICONS[tab.id],
                            }));

                            return ALL_TABS.map((tab) => {
                                const isActive = activeTab === tab.id;
                                return (
                                    <TabsTrigger
                                        key={tab.id}
                                        value={tab.id}
                                        data-tour={`profile-tab-${tab.id}`}
                                        className={cn(
                                            "da-profil-tab relative flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold tracking-wide transition-colors border cursor-pointer shrink-0 select-none",
                                            isActive
                                                ? ACTIVE_TAB_CLASSES
                                                : "bg-transparent border-transparent text-muted-foreground hover:text-foreground hover:bg-elevated"
                                        )}
                                    >
                                        {tab.iconType === 'dofus' ? (
                                            <DofusUiIcon
                                                name={tab.dofusIcon}
                                                size={14}
                                                className={cn("transition-opacity", isActive ? "opacity-100" : "opacity-50")}
                                            />
                                        ) : tab.iconType === 'lucide' ? (
                                            <tab.LucideIcon className={cn("w-3.5 h-3.5 transition-colors shrink-0", isActive ? ACTIVE_TAB_ICON_CLASSES : "text-muted-foreground/60")} />
                                        ) : null}
                                        <span>{tab.label}</span>
                                    </TabsTrigger>
                                );
                            });
                        })()}
                    </TabsList>
                    </div>

                    {/* Scroll shadow + arrow — right */}
                    <div className={cn(
                        "absolute right-0 top-0 bottom-0 z-10 flex items-center pr-1 pointer-events-none transition-opacity duration-200",
                        canScrollRight ? "opacity-100" : "opacity-0"
                    )}>
                        <button
                            aria-label="Faire défiler vers la droite"
                            onClick={() => scrollTabs("right")}
                            className="da-profil-tabs-arrow pointer-events-auto"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {/* Main Content Area (Full Width) */}
                <div className="min-w-0 space-y-6">
                {/* SYNTHÈSE : identité, ocre, alignement, points de succès */}
                <TabsContent value="synthese" className="da-profil-tabpanel">
                    <div id="profile-edit-section" className="flex flex-col gap-4">
                        {/* Classes */}
                        <div data-tour="profile-class">
                            <ClassDisplay
                                pseudoDofus={localProfile.pseudoDofus}
                                mainClass={localProfile.classe}
                                onSave={handleClassSave}
                                readOnly={!canEdit}
                                guildId={guildId}
                            />
                        </div>

                        {/* Alignment & Order */}
                        {!isEmpty.alignment && (
                            <AlignmentSection
                                alignment={localProfile.alignment}
                                alignmentOrder={localProfile.alignmentOrder}
                                alignmentLevel={localProfile.alignmentLevel}
                                onSave={handleAlignmentSave}
                                readOnly={!canEdit}
                            />
                        )}

                        {visitedTabs.has("synthese") && (
                            <SuccessSync
                                pseudoDofus={localProfile.pseudoDofus}
                                guildId={guildId}
                                dofusServerId={dofusServerId}
                                successPoints={localProfile.successPoints}
                                lastUpdate={localProfile.lastLadderUpdate}
                                readOnly={!canEdit}
                                onTabChange={changeTab}
                                onSuccess={(points) => {
                                    setLocalProfile(prev => ({
                                        ...prev,
                                        successPoints: points,
                                        lastLadderUpdate: new Date()
                                    }));
                                }}
                                canSyncLadder={canSyncLadder}
                                canManualSyncLadder={canManualSyncLadder}
                            />
                        )}
                    </div>
                </TabsContent>

                {/* PRÉSENTATION */}
                <TabsContent value="presentation" className="da-profil-tabpanel">
                    {visitedTabs.has("presentation") && (
                        <PresentationCard
                            introduction={localProfile.introduction || ""}
                            objectifs={localProfile.objectifs || ""}
                            preferredActivities={localProfile.preferredActivities || []}
                            discordContact={localProfile.discordContact || ""}
                            onSave={(data) => setLocalProfile(prev => ({
                                ...prev,
                                introduction: data.introduction,
                                objectifs: data.objectifs,
                                preferredActivities: data.preferredActivities,
                                discordContact: data.discordContact,
                            }))}
                            readOnly={!canEdit}
                            guildId={guildId}
                            displayName={displayName}
                            targetUserId={targetUserId}
                        />
                    )}
                </TabsContent>

                {/* DOFUSDEX */}
                <TabsContent value="dofusdex" className="da-profil-tabpanel min-h-[60vh]">
                    {visitedTabs.has("dofusdex") && (
                        <ProfileDofusTab
                            guildId={guildId}
                            profileId={localProfile.id}
                            readOnly={!canEdit}
                        />
                    )}
                </TabsContent>

                {/* ÉQUIPEMENT (builds) */}
                <TabsContent value="equipement" className="da-profil-tabpanel">
                    {visitedTabs.has("equipement") && (
                        <div className="w-full">
                            <BuildsCard
                                links={localProfile.dofusBookLinks as any || []}
                                onSave={(links) => setLocalProfile(prev => ({ ...prev, dofusBookLinks: links }))}
                                readOnly={!canEdit}
                                guildId={guildId}
                                targetUserId={targetUserId}
                                author={{
                                    id: localProfile.id,
                                    name: user.name || localProfile.pseudoDofus || "Membre",
                                    image: user.image || null,
                                }}
                            />
                        </div>
                    )}
                </TabsContent>

                {/* QUÊTE OCRE (registre Metamob + progression + échanges) */}
                <TabsContent value="ocre" className="da-profil-tabpanel min-h-[60vh]">
                    {visitedTabs.has("ocre") && (
                        <ProfileOcreTab
                            guildId={guildId}
                            readOnly={!canEdit}
                            isAdmin={isAdmin}
                            metamobPseudo={profile.metamobPseudo}
                            metamobVerified={profile.metamobVerified}
                            metamobLastSync={profile.metamobLastSync}
                            hasOcreChannel={hasOcreChannel}
                            initialSearch={initialOcreSearch}
                        />
                    )}
                </TabsContent>

                {/* SKINS */}
                <TabsContent value="skins" className="da-profil-tabpanel">
                    {visitedTabs.has("skins") && (
                        <div className="w-full">
                            <SkinLibrary
                                initialSkins={localProfile.skins || []}
                                guildId={guildId}
                                readOnly={!canEdit}
                                profileId={localProfile.id}
                                author={{
                                    id: localProfile.id,
                                    name: user.name || localProfile.pseudoDofus || "Membre",
                                    image: user.image || null,
                                }}
                            />
                        </div>
                    )}
                </TabsContent>

                {/* MULES & MÉTIERS */}
                <TabsContent value="personnages" className="da-profil-tabpanel space-y-8">
                    {visitedTabs.has("personnages") && (
                        <>
                            <div className="w-full">
                                <AltPseudos
                                    altPseudos={localProfile.altPseudos as any || []}
                                    onSave={handleAltPseudosSave}
                                    readOnly={!canEdit}
                                    guildId={guildId}
                                />
                            </div>
                            <JobsGrid
                                jobs={localProfile.metiers || []}
                                forgemagieStatus={(localProfile.forgemagieStatus as ForgemagieStatusId) || "UNAVAILABLE"}
                                onSaveJobs={handleJobsSave}
                                onSaveForgemagieStatus={handleForgemagieStatusSave}
                                readOnly={!canEdit}
                            />
                            <div className="space-y-8">
                                <LegendaryCrafting
                                    guildId={guildId}
                                    profileId={localProfile.id}
                                    metiers={metierIds(localProfile.metiers)}
                                    readOnly={!canEdit}
                                />
                                {/* #69 — en lecture seule, la « Croquette Légendaire » n'apparaît QUE si
                                    le joueur l'a activée dans son profil (pas de bloc mort « Service non
                                    disponible » pour les autres). Côté éditable (profil perso), toujours visible. */}
                                {(canEdit || localProfile.hasLegendaryPet) && (
                                    <div className="border-t border-border pt-8">
                                        <LegendaryPetToggle
                                            guildId={guildId}
                                            initialValue={localProfile.hasLegendaryPet ?? false}
                                            readOnly={!canEdit}
                                        />
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </TabsContent>

                {/* PLANNING & SERVICES */}
                <TabsContent value="planning" className="da-profil-tabpanel space-y-6">
                    {hasServices && visitedTabs.has("planning") && (
                        <ProfileServicesTab
                            guildId={guildId}
                            activeServices={(localProfile as any).activeServices || []}
                            readOnly={!canEdit}
                        />
                    )}
                    {/* Fail-closed : le groupe « Planning & services » peut être ouvert pour Services
                        seul, donc la permission se vérifie **dans** le contenu, pas sur l'onglet. */}
                    {canViewPlanning && visitedTabs.has("planning") && (
                        <>
                            {/* #4 — Lien vers l'agenda de guilde depuis le planning perso */}
                            <div className="da-profil-panel flex items-center justify-between gap-4 flex-wrap p-4">
                                <div className="space-y-0.5">
                                    <h3 className="da-profil-subtitle">Mon planning perso</h3>
                                    <p className="text-caption text-muted-foreground">Vos créneaux de jeu et vos absences, pour la planification des événements.</p>
                                </div>
                                <Link
                                    href={`/dashboard/${guildId}/planning`}
                                    className="da-profil-btn da-profil-btn-main"
                                >
                                    <DofusUiIcon name="calendar" size={16} />
                                    Planning de Guilde
                                </Link>
                            </div>

                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                                <div className="lg:col-span-2" data-tour="profile-planning">
                                    <AvailabilityHeatmap
                                        availability={localProfile.availability || {}}
                                        onSave={handleAvailabilitySave}
                                        readOnly={!canEdit}
                                        vacationStart={localProfile.vacationStart}
                                        vacationEnd={localProfile.vacationEnd}
                                        absences={localProfile.absences ?? []}
                                    />
                                </div>
                                <div>
                                    <VacationMode
                                        vacationStart={localProfile.vacationStart}
                                        vacationEnd={localProfile.vacationEnd}
                                        vacationNotify={localProfile.vacationNotify}
                                        vacationReason={localProfile.vacationReason}
                                        absences={localProfile.absences ?? []}
                                        onSave={handleVacationSave}
                                        onDelete={handleVacationDelete}
                                        readOnly={!canEdit}
                                        guildId={guildId}
                                        pseudo={displayName}
                                        profileId={profile.id}
                                        hasAbsenceChannel={hasAbsenceChannel}
                                    />
                                </div>
                            </div>
                        </>
                    )}
                </TabsContent>

                {/* SETTINGS TAB */}
                {canEdit && (
                    <TabsContent value="reglages" className="da-profil-tabpanel">
                        {visitedTabs.has("reglages") && (
                            <UserSettings
                                guildId={guildId}
                                guildName={guildName || "la guilde"}
                                profileId={profile.id}
                                notificationPrefs={localProfile.notificationPrefs as any}
                                onNotificationPrefsSave={handleNotificationPrefsSave}
                                showPresence={localProfile.showPresence ?? true}
                                onPresenceToggle={handlePresenceToggle}
                                isAdmin={isAdmin}
                                targetUserId={targetUserId}
                            />
                        )}
                    </TabsContent>
                )}
                </div>
            </Tabs>
        </div>
    );
}
