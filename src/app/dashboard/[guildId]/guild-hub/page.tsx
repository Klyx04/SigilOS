import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Sparkles, MessageSquare } from "lucide-react";
import { getGuildPresentation } from "@/server/actions/presentation-actions";
import { getGuildHubOverview } from "@/server/actions/guild-hub-actions";
import PresentationContent from "./_components/presentation-content";
import ReglementContent from "./_components/reglement-content";
import { WelcomeOverview } from "./_components/welcome-overview";
import { getWelcomePosts } from "@/server/actions/onboarding-admin-actions";
import { WelcomeFeedClient } from "../welcome/_components/welcome-feed-client";
import { GuildHubTabs } from "./_components/guild-hub-tabs";
import { ModuleHelpActions } from "@/components/doc/module-help-actions";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

type Props = {
    params: Promise<{ guildId: string }>;
    searchParams: Promise<{ tab?: string }>;
};

export default async function GuildHubPage({ params, searchParams }: Props) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId } = await params;
    const { tab } = await searchParams;

    const user = await getUserContext(guildId);

    // Check if user has access to at least one of the tabs
    const canViewAny = user.canViewWelcome || user.canViewPresentation;
    if (!canViewAny) return <AccessDenied />;

    // Determine initial tab based on available permissions
    const defaultTab = user.canViewPresentation ? "presentation" : "welcome";
    const initialTab = tab || defaultTab;

    return (
        <div
            {...DA_DASHBOARD_SCOPE}
            className="da-portal da-guilde-page space-y-6 pb-24"
        >
            <UnifiedModuleHeader
                title="La Guilde"
                description="Espace communautaire • Vie interne, histoire et performances."
                icon={Sparkles}
                iconColor="#ffffff"
                backHref={`/dashboard/${guildId}`}
                actions={<ModuleHelpActions docSlug="introduction" docTitle="La Guilde & Présentation" tourPhase="presentation" />}
                gouache
                sceneSrc="/assets/illustrations/guilde/entete-guilde.webp"
                className="da-guilde-header"
            />

            <Tabs value={initialTab} className="w-full">
                <GuildHubTabs
                    initialTab={initialTab}
                    canViewWelcome={!!user.canViewWelcome}
                    canViewPresentation={!!user.canViewPresentation}
                    canViewRules={!!user.canViewPresentation}
                />

                {/* --- Welcome Tab --- */}
                {user.canViewWelcome && (
                    <TabsContent value="welcome" className="mt-6 border-none p-0 outline-none">
                        <Suspense fallback={<div className="h-64 rounded-lg border border-border-strong bg-surface" />}>
                            <WelcomeTabContent guildId={guildId} user={user} />
                        </Suspense>
                    </TabsContent>
                )}

                {/* --- Presentation Tab --- */}
                {user.canViewPresentation && (
                    <TabsContent value="presentation" className="mt-6 border-none p-0 outline-none">
                        <Suspense fallback={<div className="h-64 rounded-lg border border-border-strong bg-surface" />}>
                            <PresentationTabContent guildId={guildId} user={user} />
                        </Suspense>
                    </TabsContent>
                )}

                {/* --- Règlement Tab (contenu interne, membres connectés uniquement) --- */}
                {user.canViewPresentation && (
                    <TabsContent value="reglement" className="mt-6 border-none p-0 outline-none">
                        <Suspense fallback={<div className="h-64 rounded-lg border border-border-strong bg-surface" />}>
                            <ReglementTabContent guildId={guildId} user={user} />
                        </Suspense>
                    </TabsContent>
                )}
            </Tabs>
        </div>
    );
}

async function WelcomeTabContent({ guildId, user }: { guildId: string; user: any }) {
    const [overviewResult, feed] = await Promise.all([
        getGuildHubOverview(guildId).catch(() => ({ success: false as const, data: undefined })),
        getWelcomePosts(guildId),
    ]);
    const { posts, reactorNames } = feed;
    const overview = overviewResult.success ? overviewResult.data : undefined;

    return (
        <div className="space-y-6">
            {overview && <WelcomeOverview guildId={guildId} overview={overview} />}

            <section aria-labelledby="guilde-feed-bienvenue" className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                        <p className="reg-eyebrow">Journal des arrivées</p>
                        <h3 id="guilde-feed-bienvenue" className="da-guilde-heading mt-1">
                            Messages de bienvenue
                        </h3>
                    </div>
                    {posts.length > 0 && (
                        <span className="reg-mono text-caption text-muted-foreground">
                            {posts.length} message{posts.length > 1 ? "s" : ""}
                        </span>
                    )}
                </div>

                {posts.length === 0 ? (
                    <div className="da-guilde-panel p-8 text-center">
                        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-surface">
                            <MessageSquare className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                        </div>
                        <p className="mt-3 text-sm font-semibold text-foreground">Aucun message de bienvenue</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Les nouveaux membres s&apos;afficheront ici quand ils rejoindront la guilde.
                        </p>
                    </div>
                ) : (
                    <WelcomeFeedClient
                        initialPosts={posts}
                        reactorNames={reactorNames}
                        currentProfileId={user.profileId || ""}
                        guildId={guildId}
                    />
                )}
            </section>
        </div>
    );
}

async function PresentationTabContent({ guildId, user }: { guildId: string; user: any }) {
    const guild = await getGuildPresentation(guildId, false);
    if (!guild) return null;

    return <PresentationContent guild={guild} user={user} guildId={guildId} />;
}

async function ReglementTabContent({ guildId, user }: { guildId: string; user: any }) {
    // `false` = contexte **interne** : c'est le seul appel qui fait remonter `internalRules`
    // (le rendu public, lui, reçoit `internalRules: null` par construction).
    const guild = await getGuildPresentation(guildId, false);
    if (!guild) return null;

    return <ReglementContent guild={guild} user={user} guildId={guildId} />;
}
