import { Suspense } from "react";
import { getUserContext } from "@/server/actions/user-actions";
import { redirect } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { getServiceListings, getServiceRequests } from "@/server/actions/service-actions";
import { getLoans } from "@/server/actions/loan-actions";
import { getServicesStatusPublic } from "@/server/actions/admin-actions";
import { getServiceFeedbacks, getProviderRankings } from "@/server/actions/service-feedback-actions";
import { resolveServiceRequestsChannelId } from "@/lib/service-discord";
import { PassagesClient } from "./_components/passages-client";
import { db } from "@/lib/prisma";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { ModuleHelpActions } from "@/components/doc/module-help-actions";
import { ConciergeBell } from "lucide-react";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";


export default async function ServicesPage({ params }: { params: Promise<{ guildId: string }> }) {
    const { guildId } = await params;

    const user = await getUserContext(guildId);
    if (!user.canViewServices) {
        return <AccessDenied />;
    }

    const isAdmin = user.isAdmin;
    if (!user.isSuperAdmin && !await isModuleEnabled(guildId, "services")) {
        redirect(`/dashboard/${guildId}`);
    }

    // Fetch all data in parallel
    const [listingsRes, requestsRes, loansRes, statusRes, feedbacksRes, rankingsRes, guildConfig] = await Promise.all([
        getServiceListings(guildId),
        getServiceRequests(guildId),
        getLoans(guildId),
        getServicesStatusPublic(guildId),
        getServiceFeedbacks(guildId),
        getProviderRankings(guildId),
        db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: {
                loansNotifyChannelId: true,
                servicesNotifyChannelId: true,
                servicesRequestsChannelId: true,
                servicesListingsChannelId: true,
            },
        }),
    ]);

    // Demandes : salon dédié, sinon repli historique. Annonces : forum dédié obligatoire.
    const requestsChannelId = resolveServiceRequestsChannelId({
        servicesRequestsChannelId: guildConfig?.servicesRequestsChannelId,
        legacyNotifyChannelId: guildConfig?.servicesNotifyChannelId,
    });
    const servicesDiscordConfigured = !!requestsChannelId;
    const listingsDiscordConfigured = !!guildConfig?.servicesListingsChannelId;
    const loansDiscordConfigured = !!guildConfig?.loansNotifyChannelId;

    // #71 — prévisu du salon : résout le nom du canal « prêts » pour l'afficher dans la modale.
    let loansChannelName: string | null = null;
    if (guildConfig?.loansNotifyChannelId) {
        try {
            const { fetchChannel } = await import("@/server/discord");
            const ch = await fetchChannel(guildConfig.loansNotifyChannelId);
            loansChannelName = (ch as any)?.name || null;
        } catch {
            /* non bloquant */
        }
    }

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal space-y-6 pb-12">
            <div data-tour="services-header">
                <UnifiedModuleHeader
                    title="Services & Artisans"
                    description="Commandez des services, empruntez du kamas et partagez vos avis."
                    icon={ConciergeBell}
                    backHref={`/dashboard/${guildId}`}
                    sceneSrc="/assets/illustrations/services/entete-services.webp"
                    className="da-services-header"
                    actions={
                        <div className="flex items-center h-9 overflow-hidden rounded-lg border border-border bg-surface/40">
                            <ModuleHelpActions
                                docSlug="services"
                                docTitle="Services & Artisans"
                                tourPhase="services"
                                appearance="grouped"
                            />
                        </div>
                    }
                    gouache
                />
            </div>

            <div>
                <Suspense fallback={<div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Chargement des services...</div>}>
                    <PassagesClient
                        guildId={guildId}
                        userId={user.id}
                        profileId={user.profileId || undefined}
                        isAdmin={isAdmin}
                        canCreate={user.canViewServices}
                        listings={listingsRes.success ? JSON.parse(JSON.stringify(listingsRes.data || [])) : []}
                        requests={requestsRes.success ? JSON.parse(JSON.stringify(requestsRes.data || [])) : []}
                        feedbacks={feedbacksRes.success ? JSON.parse(JSON.stringify(feedbacksRes.data || [])) : []}
                        rankings={rankingsRes.success ? JSON.parse(JSON.stringify(rankingsRes.data || [])) : []}
                        loans={loansRes.success ? JSON.parse(JSON.stringify(loansRes.data || [])) : []}
                        maintenance={statusRes.success ? JSON.parse(JSON.stringify(statusRes.data)) : undefined}
                        servicesDiscordConfigured={servicesDiscordConfigured}
                        listingsDiscordConfigured={listingsDiscordConfigured}
                        loansDiscordConfigured={loansDiscordConfigured}
                        loansChannelName={loansChannelName}
                    />
                </Suspense>
            </div>
        </div>
    );
}
