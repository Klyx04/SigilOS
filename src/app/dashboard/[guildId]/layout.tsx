import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/auth";
import { db } from "@/lib/prisma";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { TopNav } from "@/components/layout/top-nav";
import { NebulaClientWrapper } from "@/components/layout/nebula-client-wrapper";
import { GuildAccentStyle } from "@/components/layout/guild-accent-style";
import { getUserContext, getUserGuilds } from "@/server/actions/user-actions";
import { getGuildHeaderData } from "@/server/actions/guild-actions";

import { getGuildModules } from "@/server/actions/module-actions";
import { withSpan } from "@/lib/perf-span";
import { Suspense } from "react";
import { PresenceHeartbeat } from "./_components/presence-heartbeat";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { AccessDenied } from "@/components/layout/access-denied";
import { TelemetryTracker } from "@/components/telemetry/telemetry-tracker";


import { ValidatorInbox } from "./_components/validator-inbox";
import { PseudoWarningBanner } from "@/components/layout/pseudo-warning-banner";
import { AnnouncementBanner } from "@/components/announcement-banner";
import { GuildActivityStream } from "@/components/layout/guild-activity-stream";
import { GamesLiveWidget } from "@/components/shared/GamesLiveWidget";
import { ChangelogModal } from "@/components/changelog/changelog-modal";
import { ServiceReplyModal } from "@/components/services/service-reply-modal";
import { CommandMenu } from "@/components/layout/command-menu";
import { GalacticFooterGate } from "@/components/layout/galactic-footer-gate";
import { GameProvider } from "@/components/providers/GameProvider";
import { OnboardingWizard } from "@/components/dashboard/onboarding-wizard";
import { TourProvider } from "@/components/tour/tour-provider";
import { TourOverlay } from "@/components/tour/tour-overlay";
import { TourCompletion } from "@/components/tour/tour-completion";
import { DocDrawerProvider } from "@/components/doc/doc-drawer-context";
import { DocDrawer } from "@/components/doc/doc-drawer";
import { OnboardingBlockerModal } from "@/components/admin/onboarding-blocker-modal";
import { OnboardingNextStepsModal } from "@/components/admin/onboarding-next-steps-modal";
import { RushOverlayHost } from "./_components/rush-overlay-host";
import { DofusdexOverlayHost } from "./_components/dofusdex-overlay-host";

export default async function DashboardLayout({
    children,
    params,
}: {
    children: React.ReactNode;
    params: Promise<{ guildId: string }>;
}) {
    const { guildId } = await params;

    // --- SECURITY: BASE AUTH CHECK ---
    const session = await auth();
    if (!session?.user) redirect("/");

    // SECURITY FIX: Detect expired Discord OAuth token (sessions immortelles)
    // The JWT callback marks sessions with error="DiscordTokenExpired" when token is expired
    if ((session as any).error === "DiscordTokenExpired") {
        redirect("/auth/signout?reason=token_expired");
    }

    // Promesse **streamée** vers `TopNav` : elle ne bloque pas la coquille, mais elle fait
    // partie de la transaction du layout — on la mesure pour ne pas l'oublier.
    const eventsPromise = withSpan("dashboard.layout.getUpcomingGuildEvents", "function", () =>
        import("@/server/actions/event-actions").then(mod => mod.getUpcomingGuildEvents(guildId)));
    
    // Mesure `perf-web` P1-1 : cinq spans nommés (constantes, jamais `guildId`) pour
    // savoir lequel des appels du layout porte les secondes de la navigation.
    const [user, guildData, userGuilds, modules, configRes] = await Promise.all([
        withSpan("dashboard.layout.getUserContext", "function", () => getUserContext(guildId)),
        withSpan("dashboard.layout.getGuildHeaderData", "function", () => getGuildHeaderData(guildId)),
        withSpan("dashboard.layout.getUserGuilds", "function", () => getUserGuilds()),
        withSpan("dashboard.layout.getGuildModules", "function", () => getGuildModules(guildId)),
        withSpan("dashboard.layout.getPlatformConfig", "function", () =>
            import("@/server/actions/platform-config-actions").then(mod => mod.getPlatformConfig()))
    ]);

    // --- MAINTENANCE : verrouille les dashboards loggés (le proxy réécrit les
    // requêtes neuves, mais une session déjà posée sur un dashboard ne repasse
    // pas forcément par lui dans sa fenêtre de cache). Lecture BDD directe,
    // sans cache : le dashboard bascule dès l'activation. Fail-open : BDD
    // injoignable → on laisse passer (le proxy garde son propre filet).
    // Aucune exception God ici : seule la route God reste accessible.
    const maintenanceOn = configRes.success && configRes.data ? (configRes.data as any).maintenanceMode === true : false;
    if (maintenanceOn) redirect("/maintenance");

    const headersList = await headers();
    const pathname = headersList.get("x-pathname") || "";

    // ── GUILD NOT WHITELISTED (getUserContext returns isAuthenticated:false for blocked guilds) ──
    if (!user.isAuthenticated) {
        // ── PLATFORM BAN (God) : cause **distincte** de la bêta fermée, donc message distinct.
        // Le contrôle est fait avant tout le reste dans `getUserContext` et à la connexion
        // (`src/auth.ts`) : aucune action de guilde ne peut le lever.
        if ((user as any).isPlatformBanned) {
            return (
                <AccessDenied
                    guildId={guildId}
                    title="Compte suspendu"
                    message="Ce compte est suspendu de la plateforme SigilOS : l'accès au tableau de bord est fermé, quelle que soit la guilde. Si vous pensez qu'il s'agit d'une erreur, contactez le support SigilOS."
                    banReason={(user as any).platformBanReason ?? null}
                    variant="ban"
                    action={<SignOutButton />}
                />
            );
        }
        return (
            <AccessDenied
                guildId={guildId}
                title="Bêta Fermée"
                message="L'accès à SigilOS est actuellement limité aux serveurs partenaires. Ce serveur n'est pas encore autorisé."
                variant="lock"
                action={<SignOutButton />}
            />
        );
    }

    // ── LIMITE DE GUILDES (LG-1/LG-2/LG-3, `docs/ROADMAP.md`) ──
    // Le serveur a refusé de créer le profil (garde G1) : on **dit** pourquoi, au lieu de laisser
    // l'écran générique « Bêta Fermée » qui ferait croire à un problème de whitelist.
    if ((user as any).guildLimitReached) {
        return (
            <AccessDenied
                guildId={guildId}
                title="Limite de guildes atteinte"
                message="Vous faites déjà partie du nombre maximum de guildes sur SigilOS. Quittez une guilde existante depuis le portail, puis revenez sur ce tableau de bord."
                variant="lock"
            />
        );
    }

    // ── SERVER DELETED: l'état de la **guilde** prime sur celui du profil ──
    // 🐛 Le texte promettait une déconnexion immédiate : faux. La session est au niveau **compte** ;
    // perdre une guilde ne déconnecte personne (seule la purge du compte à J+30 le fait).
    if ((user as any).isServerDeleted) {
        return (
            <AccessDenied
                title="Serveur Supprimé"
                message={`Le serveur Discord "${user.guildName}" a été supprimé ou retiré de SigilOS. Vos autres serveurs ne sont pas concernés. Le propriétaire peut demander une restauration au support pendant 30 jours. Si vous n'avez aucune autre guilde sur SigilOS, votre compte sera supprimé à la même échéance.`}
                variant="lock"
                countdownDate={(user as any).scheduledDeletion}
                action={<SignOutButton />}
            />
        );
    }

    // ── ARCHIVED: specific message to contact staff ──
    if ((user as any).isArchived) {
        return (
            <AccessDenied
                title="Compte Archivé"
                message={`Votre profil sur ${user.guildName} a été archivé par un administrateur. Contactez votre staff sur Discord pour demander votre réactivation.`}
                variant="archive"
                action={<SignOutButton variant="ghost" />}
                countdownDate={(user as any).scheduledDeletion}
                hasPendingReactivation={user.hasPendingReactivation}
            />
        );
    }

    // ── BANNED ──
    if ((user as any).isBanned) {
        // Option A (décision du 25/10/2026) : dire POURQUOI (motif du tombstone) et QUI peut
        // réintégrer — des **noms de rôles**, jamais des personnes. Best-effort : sans RBAC
        // configuré ou sans Discord, l'écran reste exactement celui d'avant (aucune erreur
        // ajoutée au refus, aucun ralentissement en cas de panne).
        let contactRoles: string[] = [];
        try {
            const { rolesGrantingMemberManagement } = await import("@/lib/permissions");
            const banGuild = await db.guildConfig.findUnique({
                where: { discordGuildId: guildId },
                select: { rolesMapping: true },
            });
            const reintegratorRoleIds = rolesGrantingMemberManagement(
                (banGuild?.rolesMapping as Record<string, string[]> | null) ?? null
            );
            if (reintegratorRoleIds.length > 0) {
                const { fetchGuildRoles } = await import("@/server/discord");
                const guildRoles = await fetchGuildRoles(guildId, { excludeManaged: false }).catch(
                    () => [] as { id: string; name: string }[]
                );
                const nameById = new Map(guildRoles.map((role) => [role.id, role.name]));
                contactRoles = [
                    ...new Set(
                        reintegratorRoleIds
                            .map((roleId) => nameById.get(roleId))
                            .filter((name): name is string => typeof name === "string" && name.length > 0)
                    ),
                ].slice(0, 4);
            }
        } catch {
            contactRoles = [];
        }

        return (
            <AccessDenied
                title="Membre exclu"
                message={`Votre accès au tableau de bord de ${user.guildName} a été révoqué. Contactez votre staff sur Discord si vous pensez qu'il s'agit d'une erreur.`}
                banReason={(user as any).banReason ?? null}
                contactRoles={contactRoles}
                variant="ban"
                action={<SignOutButton variant="ghost" />}
                countdownDate={(user as any).scheduledDeletion}
            />
        );
    }

    // ── TIMEOUT DISCORD (« Exclure temporairement ») — suspension temporaire ──
    if ((user as any).isTimedOut && !(user as any).isSuperAdmin) {
        return (
            <AccessDenied
                title="Accès Temporairement Suspendu"
                message={`Vous êtes temporairement exclu du serveur Discord ${user.guildName} (timeout). Votre accès au tableau de bord sera rétabli automatiquement à la fin de la sanction.`}
                variant="timeout"
                action={<SignOutButton variant="ghost" />}
                countdownLabel="Accès rétabli dans"
                expiredLabel="Accès disponible"
                countdownDate={(user as any).timedOutUntil}
            />
        );
    }

    // ── NOT A MEMBER ──
    if (!user.isMember) {
        return (
            <AccessDenied
                guildId={guildId}
                title="Accès Restreint"
                message={`Vous devez être membre du serveur Discord ${user.guildName} pour accéder à ce tableau de bord.`}
                variant="lock"
                action={<SignOutButton variant="ghost" />}
            />
        );
    }

    // ── ONBOARDING/CONFIGURATION COMPLIANCE GATEWAY ──
    if (!user.isOnboardingComplete && !user.isAdmin) {
        return (
            <AccessDenied
                title="Configuration en cours"
                message={`Le tableau de bord de ${user.guildName || "votre guilde"} est en cours de configuration par les administrateurs. Revenez très bientôt !`}
                variant="lock"
                action={<SignOutButton variant="ghost" />}
            />
        );
    }

    // ── ONBOARDING ADMIN : parcours sans échappatoire. Tant que la mise en
    // route n'est pas terminée, l'admin ne navigue que dans /admin/* (les 2
    // étapes obligatoires + modules) — fini la fuite vers le dashboard
    // membre. God exempté (inspection).
    if (!user.isOnboardingComplete && user.isAdmin && !(user as any).isSuperAdmin) {
        const { isOnboardingAllowedPath } = await import("@/lib/onboarding-gating");
        if (!isOnboardingAllowedPath(pathname, guildId)) {
            redirect(`/dashboard/${guildId}/admin/getting-started`);
        }
    }

    // ── NO DASHBOARD ACCESS (role-based) ──
    if (!user.canViewDashboard) {
        return (
            <AccessDenied
                title="Accès Non Autorisé"
                message={`Votre rôle Discord ne vous donne pas accès au tableau de bord de ${user.guildName}. Contactez un administrateur pour obtenir les permissions nécessaires.`}
                variant="lock"
                action={<SignOutButton variant="ghost" />}
            />
        );
    }

    if (user.isCapacityFull) {
        return (
            <AccessDenied
                title="Guilde Pleine"
                message="Désolé, cette guilde a atteint sa capacité maximale sur SigilOS (350 membres). Contactez un administrateur pour augmenter la limite."
                variant="lock"
                action={<SignOutButton />}
            />
        );
    }

    // ── PROFIL NON CONFIGURÉ : pas de balade sur le dashboard sans pseudo
    // Dofus (fini les fiches « PROFIL NON CONFIGURÉ » qui errent partout). Le
    // membre est renvoyé sur son profil, dont l'éditeur d'identité s'ouvre seul
    // (`?edit=identity`). God exempté (inspection) ; page profil exclue
    // (anti-boucle : `x-pathname` vide = pas de redirect, le wizard couvre) ;
    // sans accès au module profil, rien à configurer ici.
    if (
        user.isOnboardingComplete &&
        user.hasPseudoIssue &&
        !user.isSuperAdmin &&
        user.canViewProfile &&
        pathname &&
        !pathname.startsWith(`/dashboard/${guildId}/profile`)
    ) {
        redirect(`/dashboard/${guildId}/profile?edit=identity`);
    }

    // 2e modale (optionnel) : onboarding complet mais modules non configurés.
    // Requête légère (1 ligne) uniquement pour les admins concernés.
    // 🔁 22/09/2026 — la règle vit désormais dans `onboarding-gating` (`shouldPromptOptionalNextSteps`,
    // testée) : la liste de clés était **recopiée et périmée** ici (14 modules du registre manquants)
    // et `admin` (panneau de config, actif par construction) faisait échouer la condition, si bien
    // que la modale ne pouvait jamais s'afficher pour une guilde qui venait d'être activée.
    let showOptionalPrompt = false;
    if (user.isOnboardingComplete && user.isAdmin && !user.isSuperAdmin) {
        try {
            const { shouldPromptOptionalNextSteps } = await import("@/lib/onboarding-gating");
            const modulesRow = await db.guildConfig.findUnique({
                where: { discordGuildId: guildId },
                select: { modules: true },
            });
            showOptionalPrompt = shouldPromptOptionalNextSteps(
                ((modulesRow as any)?.modules ?? null) as Record<string, unknown> | null,
            );
        } catch { /* pas de prompt en cas de doute */ }
    }
    const needMandatoryOnboarding = !user.isOnboardingComplete && user.isDiscordAdmin && !user.isSuperAdmin;
    let blockerServers: Array<{ id: string; name: string; group: string }> = [];
    let blockerRoles: Array<{ id: string; name: string }> = [];
    // Modale bloquante des 2 étapes obligatoires (serveur + rôle dashboard:login).
    // Rendue par le layout = couvre TOUTES les pages du dashboard (console,
    // trackers, docs internes) : impossible de la contourner en naviguant.
    // Natifs Discord uniquement (l'action serveur l'exige) ; God exempté.
    if (needMandatoryOnboarding) {
        try {
            const { DOFUS_UNITY_SERVERS } = await import("@/lib/presentation-constants");
            const groupLabels: Record<string, string> = {
                epique: "Épique", monocompte: "Monocompte", classique: "Classique",
                pionnierMono: "Pionnier solo", pionnier: "Pionnier",
            };
            for (const [groupKey, list] of Object.entries(DOFUS_UNITY_SERVERS)) {
                for (const s of list as ReadonlyArray<{ name: string; id: number }>) {
                    blockerServers.push({ id: String(s.id), name: s.name, group: groupLabels[groupKey] || groupKey });
                }
            }
        } catch { /* liste vide = étape 1 avec message */ }
        try {
            const { fetchGuildRoles } = await import("@/server/discord");
            const allRoles = await fetchGuildRoles(guildId, { excludeManaged: false });
            blockerRoles = allRoles
                .filter((r: any) => r && r.id !== guildId && !r.managed && r.name)
                .map((r: any) => ({ id: r.id, name: r.name }));
        } catch { /* liste vide = consigne de créer un rôle */ }
    }

    return (
        <NebulaClientWrapper>
            <GameProvider>
            <TelemetryTracker />
            <DocDrawerProvider>
            <TourProvider guildId={guildId} modules={modules} user={user}>
                <div className="dashboard-tour">
                    <TourOverlay />
                    <TourCompletion guildId={guildId} />
                </div>
                {/* Global Slide-Over Doc Drawer */}
                <DocDrawer guildId={guildId} />
                {/* V2 Phase 0 — teinte de guilde posée sur le root EXISTANT du dashboard
                    (pas de div empilé, ne casse pas le flex h-screen) :
                    --guild-hue / --guild-chroma-* / --success-hue → --accent / --ring /
                    --success recalculés par les tokens GROK. Un seul mécanisme d'injection.
                    La teinte n'est plus choisissable par la guilde (onglet « Apparence »
                    retiré le 14/10/2026) : c'est la teinte par défaut du design system. */}
                <GuildAccentStyle
                    className="flex h-screen h-[100dvh] overflow-hidden bg-background font-sans selection:bg-primary/20 text-foreground fixed inset-0 dashboard-layout"
                >


                {/* 1. DESKTOP SIDEBAR (Fixed) */}
                <div data-tour="sidebar-root" className="dashboard-sidebar hidden lg:flex w-[var(--app-sidebar-width,280px)] flex-col fixed inset-y-0 z-50">
                    <AppSidebar
                        guildId={guildId}
                        user={user}
                        guildData={guildData}
                        userGuilds={userGuilds}
                        modules={modules}
                        className="h-full border-r border-border bg-surface"
                    />
                </div>

                {/* Silent Presence Update Hook */}
                <PresenceHeartbeat guildId={guildId} />

                {/* 2. MAIN CONTENT AREA */}
                <div className="flex-1 flex flex-col lg:pl-[var(--app-sidebar-width,280px)] h-full overflow-hidden">
                    {/* Top Navigation - Fixed at top of content area */}
                    <div className="dashboard-topnav flex-shrink-0 z-50 border-b border-border bg-background">
                        <TopNav
                            userId={user.id || ""}
                            sidebarProps={{ guildId, user, guildData, userGuilds, modules }}
                            eventsPromise={eventsPromise}
                        />
                    </div>

                    {/* Scrollable Main Content area */}
                    <main data-scroll-container="true" className="flex-1 overflow-y-auto overflow-x-hidden scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent [scrollbar-gutter:stable]">
                        <div className="relative z-10">
                            {/* System Announcement Banner */}
                            <Suspense fallback={null}>
                                <AnnouncementBanner />
                            </Suspense>

                            <div className="container max-w-[1536px] mx-auto p-4 sm:p-6 lg:p-8 pb-28 min-h-full flex flex-col">
                                {/* Pseudo issues (sync) banner — seulement si la page
                                    profil est réellement accessible (module actif),
                                    sinon le CTA mène à un mur Accès Restreint */}
                                {user.hasPseudoIssue && user.canViewProfile && (
                                    <PseudoWarningBanner guildId={guildId} pseudoDofus={user.pseudoDofus} />
                                )}

                                {/* Page Content */}
                                <div className="flex-1 animate-in fade-in duration-200">
                                    <Suspense fallback={<div className="h-full w-full bg-surface animate-pulse rounded-2xl min-h-[400px]" />}>
                                        {children}
                                    </Suspense>
                                </div>

                                {/* Pied de page compact — DANS la zone scrollable.
                                    Placé en frère de la colonne principale, il devenait
                                    un élément du `flex` racine (row) : il volait la largeur
                                    du contenu et empilait le footer public dans l'espace de
                                    guilde. Ici, il défile avec le contenu et reste masqué en
                                    vue plein écran (règle `body.*-fullscreen .dashboard-footer`). */}
                                <div className="dashboard-footer mt-10">
                                    <GalacticFooterGate />
                                </div>
                            </div>
                        </div>
                    </main>
                </div>

                {/* Validator Inbox - Fixed floating reminder for validators (all pages) */}
                <div className="fixed top-[76px] right-8 z-40 hidden md:block">
                    <Suspense fallback={null}>
                        <ValidatorInbox guildId={guildId} />
                    </Suspense>
                </div>

                {/* Guild Activity Stream — popup toasts only */}
                <GuildActivityStream guildId={guildId} />

                {/* Changelog Modal (Global Platform Updates) */}
                <ChangelogModal />

                {/* Global Service Dialogue Modal — visible sur toute page / refresh */}
                <ServiceReplyModal guildId={guildId} />

                {/* Overlay Rush persistant — survit à la navigation entre modules */}
                <RushOverlayHost />

                {/* Overlay DofusDex persistant (par Dofus, mode communautaire) */}
                <DofusdexOverlayHost />

                {/* Command Palette (Cmd+K) */}
                <CommandMenu guildId={guildId} user={user} />

                {/* Modale bloquante d'onboarding (2 étapes obligatoires) */}
                {needMandatoryOnboarding && (
                    <OnboardingBlockerModal guildId={guildId} servers={blockerServers} roles={blockerRoles} />
                )}

                {/* 2e modale (optionnel) : proposée une fois par navigateur */}
                {showOptionalPrompt && !needMandatoryOnboarding && (
                    <OnboardingNextStepsModal guildId={guildId} />
                )}

                {/* 4. Pied de page compact — rendu dans la zone scrollable (voir plus haut) */}

                {/* Forced Onboarding Wizard (Missing character pseudo, class or preferred activities) */}
                {/* Rapport beta onboarding : les ADMINS le voient aussi (avant, le
                    `!user.isAdmin` dispensait l'owner de valider son pseudo/classe
                    comme chaque nouveau). Gate sur `isOnboardingComplete` pour ne
                    jamais empiler ce wizard avec la modale bloquante obligatoire. */}
                {user.isOnboardingComplete && (user.hasPseudoIssue || !user.classe || !user.hasPreferredActivities) && (
                    <OnboardingWizard
                        guildId={guildId}
                        userName={user.name || "Aventurier"}
                        show={true}
                        initialStep={user.hasPseudoIssue ? 1 : !user.classe ? 2 : 3}
                        initialPseudo={user.pseudoDofus || ""}
                        requireActivities={!user.hasPreferredActivities}
                    />
                )}
            </GuildAccentStyle>
            </TourProvider>
            </DocDrawerProvider>
            </GameProvider>
        </NebulaClientWrapper>
    );
}
