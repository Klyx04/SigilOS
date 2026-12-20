import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/prisma";
import { cn } from "@/lib/utils";
import {
    Shield,
    Activity,
    Database,
    Sparkles,
    Layers,
    MapPin,
    Trophy,
    Gamepad2,
    Book
} from "lucide-react";
import {
    isSuperAdmin,
    getActiveScopes,
    getAccessibleBricks,
    getOcrApiStats,
    getAllowedGuilds
} from "@/server/actions/super-admin-actions";
import {
    getSoftDeletedGuilds,
    getSoftDeletedProfiles,
    getArchivedProfiles,
    getPlatformBans,
    getActiveGuilds,
} from "@/server/actions/god-lifecycle-actions";
import { GuildTable } from "./components/guild-table";
import { GodDashboardClient } from "./god-dashboard-client";
import { AnnouncementPanel } from "./components/announcement-panel";
import { StorageOverviewPanel } from "@/components/admin/storage-overview-panel";
import { TicketDashboard } from "./components/ticket-dashboard";
import GameDataInterface from "@/components/admin/GameDataInterface";

import { OverviewTabs } from "./components/overview-tabs";
import { GodLoadingSkeleton } from "./ui";
import { SystemHealthDashboard } from "./components/system-health-dashboard";
import { BlacklistSection } from "./components/blacklist-section";
import { GuildAreaSwitch } from "./components/guild-area-switch";
import { VisitorsPanel } from "./components/visitors-panel";
import { parseGodVisitorsQuery, type GodVisitorsRawQuery } from "@/lib/god-visitors";
import { getSystemAnnouncement } from "@/server/actions/announcement-actions";
import { Suspense } from "react";
import { WorkerTester } from "./components/worker-tester";
import { getPlatformConfig } from "@/server/actions/god-mini-games-actions";
import { getTelemetryStats } from "@/server/actions/telemetry-actions";
import { TelemetryDashboard } from "./components/telemetry-dashboard";
import { CronStatusTabs } from "./components/cron-status-tabs";
import { GodSlashCommandsPanel } from "./components/god-slash-commands-panel";
import { getGodRoute } from "@/lib/god-route";


export default async function SuperAdminPage(props: {
    searchParams: Promise<{
        tab?: string;
        vue?: string;
        task?: string;
        q?: string;
        page?: string;
        consent?: string;
        serverId?: string;
        visiteur?: string;
    }>;
}) {
    // 🔄 P2 — Correspondance tab → brickId (registre `god-bricks.ts`), pour
    // vérifier l'accès d'un sous-god via `getAccessibleBricks` (source de vérité).
    // Fail-closed : tout tab SANS brique listée ici est refusé aux sous-gods.
    const TAB_TO_BRICK: Record<string, string> = {
        overview: "overview",
        telemetry: "telemetry",
        "game-data": "game-data",
        "mini-games": "mini-games",
        modules: "modules",
        guilds: "guilds",
        infrastructure: "infrastructure",
        "cron-status": "infrastructure",
        storage: "storage",
        notifications: "notifications",
        tickets: "tickets",
    };
    // 🔄 R1/P2 — Résout la cible d'atterrissage la plus pertinente pour un sub-god.
    // Priorité : briques accessibles (PIM), puis scopes globaux. Chaque cible pointe
    // vers une page/tab réellement existant. /god/delegates est interdit aux sous-gods.
    function resolveGodLanding(scopes: string[], bricks: string[], godRoute: string): string {
        // Mapping brique accessible → cible (dans l'ordre de priorité d'affichage)
        const BRICK_TARGETS: Array<{ brick: string; target: string }> = [
            { brick: "guilds", target: `${godRoute}?tab=guilds` },
            { brick: "game-data", target: `${godRoute}?tab=game-data` },
            { brick: "tickets", target: `${godRoute}?tab=tickets` },
            { brick: "docs", target: `${godRoute}/docs` },
            { brick: "game-data-quetes", target: `${godRoute}/quetes-dofus` },
            { brick: "game-data-rush", target: `${godRoute}/rush-sylvestre` },
        ];
        // 1) Une brique accessible (grant PIM) → sa cible
        for (const t of BRICK_TARGETS) {
            if (bricks.includes(t.brick)) return t.target;
        }
        // 2) Fallback sur un scope global → cible (rétro-compat)
        const SCOPE_TARGETS: Array<{ scope: string | null; target: string }> = [
            { scope: "guilds", target: `${godRoute}?tab=guilds` },
            { scope: "game-data", target: `${godRoute}?tab=game-data` },
            { scope: "users", target: `${godRoute}?tab=tickets` },
        ];
        for (const fb of SCOPE_TARGETS) {
            if (fb.scope && scopes.includes(fb.scope)) return fb.target;
        }
        return "/"; // fail-closed : aucune brique/scope exploitable → sortie
    }

    const godRoute = getGodRoute();

    const session = await auth();
    if (!session?.user?.id) {
        redirect("/");
    }

    // Accepte super-admin ET tout sub-god avec au moins un scope actif OU une brique accessible.
    const isAdmin = await isSuperAdmin();
    const activeScopes = await getActiveScopes();
    const accessibleBricks = await getAccessibleBricks(session.user.id);
    if (activeScopes.length === 0 && accessibleBricks.length === 0) {
        // Log failed GOD attempt (uniquement si on n'a AUCUN scope)
        if (session.user.id) {
            const { logAdminAccessDenied } = await import("@/server/actions/audit-actions");
            const firstGuild = await db.guildConfig.findFirst({ select: { discordGuildId: true } });
            if (firstGuild) {
                await logAdminAccessDenied(firstGuild.discordGuildId, "/god");
            }
        }
        redirect("/");
    }

    const resolvedSearchParams = await props.searchParams;
    const requestedTab = resolvedSearchParams.tab || "overview";
    // Sous-vue « Visiteurs » (V3, 16/11/2026) : **super-admin seulement**. La brique
    // `guilds` reste ouverte aux sous-gods ; la liste des visiteurs, non. Un sous-god
    // qui force `?vue=visiteurs` retombe sur la vue Guildes (fail-closed, pas d'erreur).
    const guildArea = resolvedSearchParams.vue === "visiteurs" && isAdmin ? "visiteurs" : "guilds";
    const visitorsRaw: GodVisitorsRawQuery = {
        q: resolvedSearchParams.q,
        page: resolvedSearchParams.page,
        consent: resolvedSearchParams.consent,
        serverId: resolvedSearchParams.serverId,
        visiteur: resolvedSearchParams.visiteur,
    };
    // 🧭 G11 — **une seule porte** pour les journaux : l'ancien onglet `security`
    // affichait le même `AuditLog` que `/god/logs`. Des liens existent (menu God,
    // favoris du staff) ⇒ on **redirige**, on ne supprime jamais la route à sec.
    if (requestedTab === "security") redirect(`${godRoute}/logs`);
    let tab = requestedTab;

    // 🔄 P2 — Guard fail-closed STRICT (fix #108) : un sous-god n'accède à un onglet
    // QUE si la BRIQUE correspondante est réellement accessible (getAccessibleBricks
    // respecte déjà subGodAccess + scope→brique). Avant : on testait les scopes bruts,
    // ce qui laissait un sous-god scope "game-data"/"logs" ouvrir des onglets super-admin
    // (mini-games, security) par URL directe → fuite de surface.
    if (!isAdmin) {
        const brickId = TAB_TO_BRICK[requestedTab] || requestedTab;
        const hasBrick = accessibleBricks.includes(brickId);
        if (!hasBrick) {
            redirect(resolveGodLanding(activeScopes, accessibleBricks, godRoute));
        }
    }

    // 🔄 R1 — Les lectures lourdes ne sont exécutées QUE pour le tab "guilds"
    // (scope-gated). Les autres tabs chargent leurs données dans leurs composants.
    let resolvedData: any = {
        platformBans: [], softDeletedGuilds: [], softDeletedProfiles: [],
        archivedProfiles: [], activeGuilds: [], ghostUsers: [], unauthorizedConnections: []
    };
    if (tab === "guilds" || tab === "security") {
        const { getGhostUsers, getUnauthorizedBotConnections } = await import("@/server/actions/super-admin-actions");
        const [softDeletedGuilds, softDeletedProfiles, archivedProfiles, platformBans, activeGuilds, ghostUsers, unauthorizedConnections] = await Promise.allSettled([
            getSoftDeletedGuilds(),
            getSoftDeletedProfiles(),
            getArchivedProfiles(),
            getPlatformBans(),
            getActiveGuilds(),
            getGhostUsers(),
            getUnauthorizedBotConnections()
        ]);
        const settled = (p: PromiseSettledResult<any>) => p.status === "fulfilled" ? p.value : [];
        resolvedData = {
            softDeletedGuilds: settled(softDeletedGuilds),
            softDeletedProfiles: settled(softDeletedProfiles),
            archivedProfiles: settled(archivedProfiles),
            platformBans: settled(platformBans),
            activeGuilds: settled(activeGuilds),
            ghostUsers: settled(ghostUsers),
            unauthorizedConnections: settled(unauthorizedConnections)
        };
    }

    return (
        <div className="flex-1 flex flex-col min-h-0">
            <Suspense fallback={
                <div className="flex flex-1 items-center justify-center py-20">
                    <div className="flex flex-col items-center gap-3">
                        <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-accent" />
                        <span className="text-sm text-muted-foreground">Chargement du panneau…</span>
                    </div>
                </div>
            }>
                <GodDashboardClient activeTab={tab}>
                    {tab === "overview" && (
                        <div className="space-y-8">
                            {/* Bandeau compact — une phrase, un horodatage, un lien. */}
                            <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                        <Activity className="h-4 w-4 text-accent" aria-hidden />
                                        <p className="text-xs text-muted-foreground">Exploitation SigilOS</p>
                                    </div>
                                    <h1 className="mt-1 text-xl font-semibold text-foreground">Pilotage</h1>
                                    <p className="mt-1 text-sm text-muted-foreground">
                                        Santé des services, annonces et synchronisation — sans détour.
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                                    <span>
                                        Dernière lecture :{" "}
                                        {new Intl.DateTimeFormat("fr-FR", {
                                            hour: "2-digit",
                                            minute: "2-digit",
                                            timeZone: "Europe/Paris",
                                        }).format(new Date())}
                                    </span>
                                    <a
                                        href={`${godRoute}/logs`}
                                        className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground hover:bg-elevated"
                                    >
                                        Journaux
                                    </a>
                                </div>
                            </div>

                            <OverviewTabs
                                communication={
                                    <Suspense fallback={<GodLoadingSkeleton rows={4} />}>
                                        <AnnouncementServer />
                                    </Suspense>
                                }
                                worker={
                                    <Suspense fallback={<GodLoadingSkeleton rows={4} />}>
                                        <WorkerTester />
                                    </Suspense>
                                }
                            />
                        </div>
                    )}

                    {tab === "guilds" && (
                        <div className="space-y-6">
                            <GuildAreaSwitch active={guildArea} godRoute={godRoute} />

                            {guildArea === "visiteurs" ? (
                                <Suspense fallback={<TableLoading />}>
                                    <VisitorsServer raw={visitorsRaw} />
                                </Suspense>
                            ) : (
                                <div className="space-y-10">
                                    <Suspense fallback={<TableLoading />}>
                                        <GuildsServer isReadOnly={!isAdmin} />
                                    </Suspense>

                                    <BlacklistSection bans={resolvedData.platformBans as any} />
                                </div>
                            )}
                        </div>
                    )}

                    {tab === "storage" && (
                        <div className="space-y-12">
                            <div className="space-y-4 pb-12 border-b border-border">
                                <h1 className="text-3xl sm:text-5xl md:text-7xl font-bold text-foreground tracking-tight">Stockage & Captures</h1>
                                <p className="text-muted-foreground text-base md:text-lg font-medium">Espace disque par guilde : missions, kamas, prêts, succès et fichiers orphelins.</p>
                            </div>
                            <div className="w-full animate-in fade-in duration-300">
                                <StorageOverviewPanel />
                            </div>
                        </div>
                    )}

                    {tab === "infrastructure" && (
                        <div className="space-y-12">
                            <div className="space-y-4 pb-12 border-b border-border">
                                <h1 className="text-2xl sm:text-3xl font-semibold text-foreground tracking-tight">Système & Infrastructure</h1>
                                <p className="text-sm text-muted-foreground max-w-3xl">Santé des services, métriques Prometheus et configuration globale.</p>
                            </div>

                            {(resolvedSearchParams as any).sub === "STORAGE" ? (
                                <div className="w-full animate-in fade-in duration-300">
                                    <StorageOverviewPanel />
                                </div>
                            ) : (
                                <>
                                    <SystemHealthDashboard />
                                    <Suspense fallback={<div className="animate-pulse bg-surface h-64 rounded-xl" />}>
                                        <PlatformConfigServer />
                                    </Suspense>

                                    <div className="rounded-xl border border-border bg-surface p-5">
                                        <Suspense fallback={<div className="animate-pulse bg-surface h-32 rounded-xl" />}>
                                            <OcrStatsServer />
                                        </Suspense>
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {/* 🧭 G11 — l'onglet `security` est **redirigé** vers `/god/logs` en tête
                        de page (une seule porte : les journaux y vivent en 5 onglets). Rien à
                        monter ici : garder un second panneau recréerait le doublon supprimé. */}

                    {tab === "tickets" && (
                        <div className="space-y-6">
                            <div className="space-y-2 border-b border-border pb-5">
                                <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Support</h1>
                                <p className="text-sm text-muted-foreground md:text-base">Gestion centralisée des tickets Discord et retours utilisateurs.</p>
                            </div>
                            <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-surface/50" />}>
                                <TicketsServer />
                            </Suspense>
                        </div>
                    )}

                    {tab === "notifications" && (
                        <div className="space-y-12">
                            <div className="space-y-4 pb-12 border-b border-border">
                                <h1 className="text-3xl sm:text-5xl md:text-7xl font-bold text-foreground tracking-tight">Alertes</h1>
                                <p className="text-muted-foreground text-base md:text-lg font-medium">Rapports d'automatisation, sauvegardes et status VPS.</p>
                            </div>
                            <Suspense fallback={<div className="animate-pulse bg-surface/10 h-96 rounded-xl" />}>
                                <NotificationsServer />
                            </Suspense>
                        </div>
                    )}

                    {tab === "cron-status" && (
                        <div className="space-y-8">
                            <div className="space-y-3 pb-8 border-b border-border">
                                <h1 className="text-3xl sm:text-5xl font-semibold text-foreground tracking-tight">Tâches CRON</h1>
                                <p className="text-muted-foreground text-sm md:text-base font-medium">
                                    Statut des scripts automatisés du VPS — dernière exécution, succès/échec,
                                    logs en direct et journal des 10 dernières exécutions par tâche.
                                </p>
                            </div>
                            <CronStatusTabs
                                initialView={resolvedSearchParams.vue === "journal" || resolvedSearchParams.vue === "ladder" ? "journal" : "overview"}
                                initialTask={resolvedSearchParams.task ?? null}
                            />
                        </div>
                    )}

                    {tab === "modules" && (
                        <Suspense fallback={<GodLoadingSkeleton rows={4} />}>
                            <PlatformModulesServer />
                        </Suspense>
                    )}

                    {tab === "slash-commands" && (
                        <div className="space-y-8">
                            <GodSlashCommandsPanel />
                        </div>
                    )}

                    {tab === "game-data" && (
                        <div className="space-y-12">
                            <div className="space-y-3 pb-8 border-b border-border">
                                <h1 className="text-3xl sm:text-5xl font-semibold text-foreground tracking-tight">Game Data Engine</h1>
                                <p className="text-muted-foreground text-sm md:text-base font-medium">Synchronisez et orchestrez les données de référence du monde des Douze pour SigilOS.</p>
                            </div>

                            {/* Quick Stats Grid */}
                            <Suspense fallback={
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
                                    {[...Array(4)].map((_, i) => <div key={i} className="bg-surface h-24 rounded-xl border border-border" />)}
                                </div>
                            }>
                                <GameDataStatsServer />
                            </Suspense>

                            <Suspense fallback={<div className="animate-pulse bg-surface h-96 rounded-xl border border-border" />}>
                                <GameDataInterface />
                            </Suspense>

                            {/* Les zones saisonnières/événementielles vivent désormais dans l'éditeur
                                « Zones » (ZoneManager) : un seul écran pour les zones, les sources
                                DofusDB/client et les événements. */}

                            {/* Avis de recherche : **éditeur** de l'interface Game Data (onglet « Avis de
                                recherche » des Éditeurs) — plus de route dédiée ni de carte d'accès :
                                une seule porte d'entrée par outil. */}
                        </div>
                    )}

                    {tab === "telemetry" && (
                        <div className="space-y-12">
                            <Suspense fallback={
                                <div className="flex-1 flex items-center justify-center bg-background py-20">
                                    <div className="flex flex-col items-center gap-6">
                                        <div className="w-16 h-16 border-4 border-accent/20 border-t-violet-500 rounded-full animate-spin" />
                                        <span className="text-caption font-semibold text-muted-foreground uppercase tracking-wide animate-pulse">Chargement de la télémétrie...</span>
                                    </div>
                                </div>
                            }>
                                <TelemetryServer />
                            </Suspense>
                        </div>
                    )}
                </GodDashboardClient>

            </Suspense>
        </div>
    );
}

async function OcrStatsServer() {
    try {
        const ocrStats = await getOcrApiStats();
        return (
            <div className="bg-surface/10 border border-border rounded-xl p-8  group hover:bg-surface/20 transition-all">
                <h3 className="text-xs font-semibold text-muted-foreground mb-8 uppercase tracking-wide flex items-center gap-3">
                    <div className="w-1.5 h-1.5 rounded-full bg-info animate-pulse" />
                    OCR Core Engine
                </h3>
                <div className="grid grid-cols-2 gap-8">
                    <div className="space-y-1">
                        <div className="text-4xl font-semibold text-info tracking-tighter">{ocrStats.todayTotal}</div>
                        <div className="text-caption font-semibold text-muted-foreground uppercase tracking-wide">24h Cycle</div>
                    </div>
                    <div className="space-y-1">
                        <div className="text-4xl font-semibold text-foreground tracking-tighter">{ocrStats.monthlyTotal}</div>
                        <div className="text-caption font-semibold text-muted-foreground uppercase tracking-wide">Monthly</div>
                    </div>
                </div>
            </div>
        );
    } catch { return <div>Error OCR</div> }
}

async function GhostUsersServer() {
    try {
        const { getGhostUsers } = await import("@/server/actions/super-admin-actions");
        const { TargetPurgePanel } = await import("./components/target-purge-panel");
        const ghostUsers = await getGhostUsers();

        return <TargetPurgePanel ghostUsers={ghostUsers} />;
    } catch { return <div>Error Ghosts</div> }
}

async function GuildsServer({ isReadOnly = false }: { isReadOnly?: boolean }) {
    const { getAllowedGuilds } = await import("@/server/actions/super-admin-actions");
    const { db } = await import("@/lib/prisma");
    const [allowedGuilds, onboardedConfigs] = await Promise.all([
        getAllowedGuilds(),
        db.guildConfig.findMany({ include: { _count: { select: { profiles: true } } } })
    ]);
    const configMap = new Map(onboardedConfigs.map(c => [c.discordGuildId, c]));
    const mergedGuilds = allowedGuilds.map(allowed => {
        const config = configMap.get(allowed.discordGuildId);
        return {
            id: config?.id || allowed.id,
            name: config?.name || allowed.name || "En attente...",
            discordGuildId: allowed.discordGuildId,
            iconUrl: config?.iconUrl || null,
            isActive: allowed.isActive && (config ? config.isActive : true),
            deletedAt: (config as any)?.deletedAt || null,
            deletionReason: (config as any)?.deletionReason || null,
            scheduledDeletion: (config as any)?.scheduledDeletion || null,
            createdAt: config?.createdAt || allowed.addedAt,
            maxMembers: (config as any)?.maxMembers || 350,
            isWhitelistOnly: !config,
            notes: allowed.notes,
            tier: allowed.tier,
            addedBy: allowed.addedBy,
            _count: { profiles: config?._count.profiles || 0 }
        };
    });
    return <GuildTable guilds={mergedGuilds} isReadOnly={isReadOnly} />;
}

/**
 * Vue « Visiteurs » (V3-a) — lecture serveur gardée super-admin.
 * La sous-vue est déjà fermée aux sous-gods dans `SuperAdminPage` ; la garde de
 * `getGodVisitors` est la seconde barrière (défense en profondeur).
 */
async function VisitorsServer({ raw }: { raw: GodVisitorsRawQuery }) {
    const { getGodVisitors, getGodVisitorDetail } = await import("@/server/god-visitors");
    const visitorId = typeof raw.visiteur === "string" ? raw.visiteur : Array.isArray(raw.visiteur) ? raw.visiteur[0] : undefined;
    const [result, detail] = await Promise.all([
        getGodVisitors(raw),
        visitorId ? getGodVisitorDetail(visitorId) : Promise.resolve(null),
    ]);
    return <VisitorsPanel result={result} detail={detail} query={parseGodVisitorsQuery(raw)} godRoute={getGodRoute()} />;
}

/**
 * Vue God « Modules » (A2 · G12) : coupure globale des modules de la plateforme.
 * `getPlatformModuleOverview` est gardée super-admin (fail-closed) — l'erreur est
 * affichée telle quelle, jamais un refus déguisé.
 */
async function PlatformModulesServer() {
    try {
        const { getPlatformModuleOverview } = await import("@/server/actions/module-actions");
        const { PlatformModulesPanel } = await import("./components/platform-modules-panel");
        const overview = await getPlatformModuleOverview();
        return <PlatformModulesPanel overview={overview} />;
    } catch {
        return <div className="p-8 text-center text-muted-foreground text-xs">Erreur de chargement des modules.</div>;
    }
}

function StatsLoading() { return <div className="grid grid-cols-2 gap-4 animate-pulse lg:grid-cols-5">{[...Array(5)].map((_, i) => <div key={i} className="h-32 rounded-xl bg-surface/50" />)}</div>; }
function ChartLoading() { return <div className="h-64 animate-pulse rounded-xl bg-surface/50" />; }
function TableLoading() { return <div className="h-96 animate-pulse rounded-xl bg-surface/50" />; }

async function AnnouncementServer() {
    const currentAnnouncement = await getSystemAnnouncement();
    return <AnnouncementPanel currentAnnouncement={currentAnnouncement} />;
}

async function TicketsServer() {
    try {
        const { getSupportTickets, getTicketStats } = await import("@/server/actions/ticket-actions");
        const { getTrackerTickets, getTrackerStats } = await import("@/server/actions/god-bugs-actions");
        const { getConfiguredFeedbackChannelId, resolveFeedbackScreenshotChannel } = await import("@/server/feedback-screenshot-channel");
        const { loadGodTicketCategories } = await import("@/server/god-ticket-config");
        const { resolveGodTicketCategories } = await import("@/lib/tickets/god-config");
        const [ticketData, stats, trackerData, trackerStats, screenshotChannelId, screenshotChannel] = await Promise.all([
            getSupportTickets({ perPage: 50 }),
            getTicketStats(),
            getTrackerTickets({ page: 1, perPage: 20 }),
            getTrackerStats(),
            getConfiguredFeedbackChannelId(),
            resolveFeedbackScreenshotChannel(),
        ]);
        // Catégories réglées côté God : une base neuve retombe sur les quatre historiques.
        const categories = await loadGodTicketCategories().catch(() => resolveGodTicketCategories([]));
        return (
            <TicketDashboard
                initialTickets={JSON.parse(JSON.stringify(ticketData.tickets, (k, v) => typeof v === 'bigint' ? v.toString() : v))}
                initialTotal={ticketData.total}
                initialStats={stats}
                initialFeedback={trackerData.success && "data" in trackerData ? trackerData.data : []}
                initialFeedbackTotal={trackerData.success && "total" in trackerData ? trackerData.total : 0}
                initialFeedbackPage={trackerData.success && "page" in trackerData ? trackerData.page : 1}
                initialFeedbackTotalPages={trackerData.success && "totalPages" in trackerData ? trackerData.totalPages : 1}
                initialFeedbackStats={trackerStats.success && "data" in trackerStats
                    ? trackerStats.data
                    : { total: 0, open: 0, resolved: 0, ignored: 0, internal: 0, feedback: 0 }}
                screenshotChannelId={screenshotChannelId}
                screenshotChannelUrl={screenshotChannel?.url ?? null}
                categories={categories}
            />
        );
    } catch { return <div>Error tickets</div> }
}

async function PlatformConfigServer() {
    try {
        const { getPlatformConfig } = await import("@/server/actions/changelog-actions");
        const { fetchBotGuilds, fetchGuildRoles } = await import("@/server/discord");
        const { PlatformConfigPanel } = await import("./components/platform-config-panel");
        const [configRes, guilds] = await Promise.allSettled([getPlatformConfig(), fetchBotGuilds()]);
        const configResult = configRes.status === "fulfilled" ? configRes.value : { success: false, config: null };
        const guildsList = guilds.status === "fulfilled" ? guilds.value : [];
        let roles: any[] = [];
        if (configResult.success && (configResult as any).config?.ticketSupportGuildId) {
            try { roles = await fetchGuildRoles((configResult as any).config.ticketSupportGuildId); } catch { /* silent */ }
        }
        return <PlatformConfigPanel config={configResult.success ? (configResult as any).config as any : null} availableGuilds={guildsList.map((g: any) => ({ id: g.id, name: g.name }))} availableRoles={roles.map(r => ({ id: r.id, name: r.name }))} />;
    } catch { return <div>Error infrastructure</div>; }
}

async function NotificationsServer() {
    try {
        const { getGodNotifications } = await import("@/server/actions/god-notif-actions");
        const { GodNotificationPanel } = await import("./components/god-notification-panel");
        const res = await getGodNotifications(50);
        return <GodNotificationPanel notifications={res.success ? res.data : []} />;
    } catch { return <div>Error notifications</div>; }
}

async function GameDataStatsServer() {
    try {
        const { db } = await import("@/lib/prisma");
        const [families, zones, challenges, dungeons] = await Promise.all([
            db.monsterFamily.count(),
            db.zone.count(),
            db.challenge.count(),
            db.dungeon.count()
        ]);

        return (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                    { label: "Familles", count: families, icon: Layers, color: "text-info" },
                    { label: "Zones", count: zones, icon: MapPin, color: "text-success" },
                    { label: "Succès", count: challenges, icon: Trophy, color: "text-warning" },
                    { label: "Donjons", count: dungeons, icon: Database, color: "text-accent" },
                ].map((stat) => (
                    <div key={stat.label} className="p-6 rounded-xl border border-border bg-surface shadow-sm flex items-center gap-4">
                        <div className={cn("p-3 rounded-xl bg-elevated border border-border", stat.color)}>
                            <stat.icon className="w-6 h-6" />
                        </div>
                        <div>
                            <div className="text-caption font-bold text-muted-foreground uppercase tracking-wider">{stat.label}</div>
                            <div className="text-2xl font-semibold text-foreground">{stat.count}</div>
                        </div>
                    </div>
                ))}
            </div>
        );
    } catch { return <div>Stats indisponibles</div>; }
}

async function TelemetryServer() {
    try {
        const { getProductStats } = await import("@/server/actions/telemetry-product-actions");
        const { getPublicStats } = await import("@/server/actions/telemetry-public-actions");
        // Les mesures produit et les compteurs publics sont chargés **à côté** de la télémétrie de
        // navigation : si l'un échoue, l'écran reste lisible et dit explicitement ce qui manque
        // (jamais un chiffre de remplacement).
        const product = await getProductStats().catch(async (error: unknown) => {
            const { logger } = await import("@/lib/logger");
            logger.error("[Telemetry PRODUCT ERROR]", { error: String(error) });
            return null;
        });
        const publicStats = await getPublicStats().catch(async (error: unknown) => {
            const { logger } = await import("@/lib/logger");
            logger.error("[Telemetry PUBLIC ERROR]", { error: String(error) });
            return null;
        });
        const stats = await getTelemetryStats();
        return <TelemetryDashboard initialStats={stats} initialProduct={product} initialPublic={publicStats} />;
    } catch (err) {
        const { logger } = await import("@/lib/logger");
        logger.error("[Telemetry ERROR]", { error: String(err) });
        return <div className="p-8 text-center text-destructive text-xs font-mono">Error loading telemetry data</div>;
    }
}



