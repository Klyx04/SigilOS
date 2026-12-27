import { Suspense } from "react";
import { redirect } from "next/navigation";
import Image from "next/image";
import { getISOWeek, getYear } from "date-fns";

import { getUserContext } from "@/server/actions/user-actions";
import { getUserProfileSummary } from "@/server/actions/profile-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { hasFilledAvailability } from "@/lib/dofus-assets";
import { withSpan } from "@/lib/perf-span";

import { ContextLine } from "./_components/sections/context-line";
import { StatsSection } from "./_components/sections/stats-section";
import { TodaySection } from "./_components/sections/today-section";
import { PrioritySection } from "./_components/sections/priority-section";
import { AgendaSection } from "./_components/sections/agenda-section";
import { GroupsSection } from "./_components/sections/groups-section";
import { ActivitySection } from "./_components/sections/activity-section";
import { KpiSection } from "./_components/sections/kpi-section";
import {
    HeaderContextSkeleton,
    StatsSkeleton,
    TodaySkeleton,
    PrioritySkeleton,
    AgendaSkeleton,
    GroupsSkeleton,
    ActivitySkeleton,
    KpiSkeleton,
} from "./_components/sections/skeletons";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

import { AccessDenied } from "@/components/layout/access-denied";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { RecoveryBannerSpot } from "@/components/recovery-banner";
import { WelcomeModal } from "@/components/dashboard/welcome-modal";
import { MemberWelcomeModal } from "@/components/dashboard/member-welcome-modal";
import { DashboardAdminTourButton } from "@/components/tour/dashboard-admin-tour-button";
import { AvailabilityReminderPopup } from "@/components/dashboard/availability-reminder-popup";
import { GuildGettingStartedBanner } from "@/components/dashboard/guild-getting-started-banner";

export default async function DashboardPage({
    params,
}: {
    params: Promise<{ guildId: string }>;
}) {
    const { guildId } = await params;
    const user = await getUserContext(guildId);

    // ONBOARDING REDIRECT
    if (!user.isOnboardingComplete && user.isAdmin) {
        redirect(`/dashboard/${guildId}/admin/getting-started`);
    }

    // RBAC: Must be authenticated member of the guild
    if (!user.isAuthenticated || !user.isMember) {
        return <AccessDenied />;
    }

    // CAPACITY CHECK
    if (user.isCapacityFull) {
        return (
            <AccessDenied
                title="Guilde Pleine"
                message="Désolé, cette guilde a atteint sa capacité maximale sur SigilOS (350 membres)."
                variant="lock"
                action={<SignOutButton />}
            />
        );
    }

    // Seule la coquille (modales, rappel de disponibilités) a besoin de ces deux
    // lectures rapides. Tout le reste est streamé section par section ci-dessous.
    const [profileResult, availabilityModuleEnabled] = await Promise.all([
        withSpan("dashboard.page.getUserProfileSummary", "function", () => getUserProfileSummary(guildId)),
        withSpan("dashboard.page.isModuleEnabled", "function", () => isModuleEnabled(guildId, "availability")),
    ]);
    const profile = profileResult.success && profileResult.data ? profileResult.data : null;

    // Module Disponibilités — rappel hebdomadaire doux.
    // #183 — JAMAIS à la 1ère arrivée d'un NOUVEAU membre (`!profile.hasSeenWelcome`) :
    // le pop-up de bienvenue suffit à son arrivée ; le rappel hebdo reprend ensuite.
    // JAMAIS non plus si : onboarding en cours, module inactif, pas de permission,
    // semaine déjà remplie ou déjà dismissée cette semaine sur n'importe quel appareil.
    const now = new Date();
    const currentWeekKey = `${getYear(now)}-W${String(getISOWeek(now)).padStart(2, "0")}`;
    const profileAvail = (profile as any)?.availability as Record<string, any> | undefined;
    const isDismissedThisWeek = profileAvail?.dismissedWeek === currentWeekKey;

    const showAvailabilityReminder =
        user.isOnboardingComplete &&
        availabilityModuleEnabled &&
        !!user.canViewAvailability &&
        !!profile &&
        !!profile.hasSeenWelcome &&
        !isDismissedThisWeek &&
        !hasFilledAvailability(profileAvail);

    const todayLine = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    const canViewStaffKpis = !!(user.isAdmin || user.canManageMembers || user.canViewAuditLogs);

    return (
        <div
            {...DA_DASHBOARD_SCOPE}
            className="da-portal da-dashboard-page relative w-full min-h-full pb-20"
        >
            {/* Modals — séquence première arrivée : le wizard personnage passe
                TOUJOURS en premier (profil incomplet). La bienvenue n'apparaît
                qu'en finale, profil complet, sinon les deux modales bloquantes
                s'empilent (z-120). Le tour auto des modules attend lui aussi la
                fin de la bienvenue (hasSeenWelcome, cf. tour-provider). */}
            {user.isAdmin && profile && !profile.hasSeenWelcome && !user.hasPseudoIssue && !!user.classe && !!user.hasPreferredActivities && (
                <WelcomeModal guildId={guildId} show={true} />
            )}
            {!user.isAdmin && profile && !profile.hasSeenWelcome && !user.hasPseudoIssue && !!user.classe && !!user.hasPreferredActivities && (
                <MemberWelcomeModal
                    guildId={guildId}
                    guildName={user.guildName || "ta guilde"}
                    userName={profile.pseudoDofus || user.name || "Aventurier"}
                    show={true}
                />
            )}

            <div className="@container relative z-10 space-y-5">

                {/* P2 — Guilde orpheline : bannière de récupération */}
                <Suspense fallback={null}>
                    <RecoveryBannerSpot guildId={guildId} />
                </Suspense>

                {/* Bannière Checklist Getting-Started pour le Staff (épinglée / désépinglable) */}
                <GuildGettingStartedBanner
                    guildId={guildId}
                    guildName={user.guildName || "votre guilde"}
                    hasPseudo={!!user.pseudoDofus}
                    isAdmin={user.isAdmin}
                />

                <header className="da-dash-hero relative overflow-hidden rounded-[10px] border border-border bg-card px-4 py-4 sm:px-6 sm:py-5">
                    <div className="da-dash-hero-scene" aria-hidden="true">
                        <Image
                            src="/assets/illustrations/dashboard/entete-tableau-de-bord.webp"
                            alt=""
                            fill
                            sizes="(min-width: 1024px) 1100px, 100vw"
                            className="object-cover"
                            priority
                        />
                    </div>
                    <div className="relative z-10 flex flex-wrap items-end justify-between gap-4 sm:gap-6">
                        <div className="min-w-0">
                            <p className="text-xs font-medium text-muted-foreground capitalize">{todayLine}</p>
                            <h1 className="da-title mt-1 text-[clamp(1.75rem,4vw,2.5rem)]">
                                {user.guildName || "Tableau de bord"}
                            </h1>
                            <Suspense fallback={<HeaderContextSkeleton />}>
                                <ContextLine guildId={guildId} />
                            </Suspense>
                        </div>
                        <DashboardAdminTourButton isAdmin={user.isAdmin} />
                    </div>
                </header>

                {/* ── 1. BANDEAU HAUT : STATS + AUJOURD'HUI ─────────────── */}
                <div className="grid gap-4 @3xl:grid-cols-12">
                    <div className="@3xl:col-span-5 min-w-0">
                        <Suspense fallback={<StatsSkeleton />}>
                            <StatsSection guildId={guildId} hideDofusProgress={!!user.missionVitrineMode} />
                        </Suspense>
                    </div>
                    <div className="@3xl:col-span-7 min-w-0">
                        <Suspense fallback={<TodaySkeleton />}>
                            <TodaySection
                                guildId={guildId}
                                canViewPolls={!!user.canViewPolls}
                                showAvailabilityPrompt={showAvailabilityReminder}
                            />
                        </Suspense>
                    </div>
                </div>

                {/* ── 1 bis. TABLEAU DE BORD KPI (STAFF UNIQUEMENT) ─────── */}
                {canViewStaffKpis && (
                    <Suspense fallback={<KpiSkeleton />}>
                        <KpiSection guildId={guildId} />
                    </Suspense>
                )}

                {/* ── 2/3. RAID HERO OU INTELLIGENCE FOCUS ─────────────── */}
                <Suspense fallback={<PrioritySkeleton />}>
                    <PrioritySection guildId={guildId} user={user} />
                </Suspense>

                {/* ── 4/5/6. CORPS EN DEUX COLONNES ASYMÉTRIQUES ───────── */}
                <div className="grid gap-4 @4xl:grid-cols-12 @4xl:items-start">
                    <div className="@4xl:col-span-8 flex min-w-0 flex-col gap-4">
                        {/* Agenda de guilde */}
                        {user.canViewCalendar && (
                            <Suspense fallback={<AgendaSkeleton />}>
                                <AgendaSection guildId={guildId} />
                            </Suspense>
                        )}

                        {/* Groupes actifs */}
                        <Suspense fallback={<GroupsSkeleton />}>
                            <GroupsSection guildId={guildId} />
                        </Suspense>
                    </div>

                    <div className="@4xl:col-span-4 min-w-0">
                        {/* Flux de vie de la guilde */}
                        <Suspense fallback={<ActivitySkeleton />}>
                            <ActivitySection guildId={guildId} canViewLogs={!!user.canViewAuditLogs} />
                        </Suspense>
                    </div>
                </div>

            </div>

            {/* #Module Disponibilités — rappel hebdo (jamais à la 1ère arrivée d'un nouveau, #183) */}
            <AvailabilityReminderPopup guildId={guildId} enabled={showAvailabilityReminder} />
        </div>
    );
}
