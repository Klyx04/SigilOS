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
import { serializeDates } from "@/lib/serialize-dates";

/**
 * Nom du salon « prêts » (#71) : lu une seule fois toutes les 5 min par processus.
 * `fetchChannel` fait un appel réseau Discord `no-store` (sécurité) ; ce cache UI
 * court évite de le refaire à chaque rendu de la page sans changer la modale.
 */
const LOANS_CHANNEL_NAME_TTL_MS = 5 * 60 * 1000;
const LOANS_CHANNEL_NAME_CACHE_MAX = 500;
const loansChannelNameCache = new Map<string, { name: string | null; expiresAt: number }>();

async function getLoansChannelNameCached(channelId: string): Promise<string | null> {
    const now = Date.now();
    const cached = loansChannelNameCache.get(channelId);
    if (cached) {
        if (cached.expiresAt > now) return cached.name;
        loansChannelNameCache.delete(channelId);
    }
    try {
        const { fetchChannel } = await import("@/server/discord");
        const ch = await fetchChannel(channelId);
        const name = (ch as { name?: string | null } | null)?.name || null;
        if (loansChannelNameCache.size >= LOANS_CHANNEL_NAME_CACHE_MAX) {
            const oldestKey = loansChannelNameCache.keys().next().value;
            if (oldestKey) loansChannelNameCache.delete(oldestKey);
        }
        loansChannelNameCache.set(channelId, { name, expiresAt: Date.now() + LOANS_CHANNEL_NAME_TTL_MS });
        return name;
    } catch {
        return null;
    }
}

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

    // Fetch all data in parallel ; le nom du salon « prêts » (#71) part dès que la
    // config est résolue, en chevauchant les autres lectures (cache court en amont).
    const guildConfigPromise = db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: {
            loansNotifyChannelId: true,
            servicesNotifyChannelId: true,
            servicesRequestsChannelId: true,
            servicesListingsChannelId: true,
        },
    });
    const loansChannelNamePromise = guildConfigPromise.then((config) =>
        config?.loansNotifyChannelId
            ? getLoansChannelNameCached(config.loansNotifyChannelId)
            : null,
    );
    const [listingsRes, requestsRes, loansRes, statusRes, feedbacksRes, rankingsRes, guildConfig, loansChannelName] = await Promise.all([
        getServiceListings(guildId),
        getServiceRequests(guildId),
        getLoans(guildId),
        getServicesStatusPublic(guildId),
        getServiceFeedbacks(guildId),
        getProviderRankings(guildId),
        guildConfigPromise,
        loansChannelNamePromise,
    ]);

    // Demandes : salon dédié, sinon repli historique. Annonces : forum dédié obligatoire.
    const requestsChannelId = resolveServiceRequestsChannelId({
        servicesRequestsChannelId: guildConfig?.servicesRequestsChannelId,
        legacyNotifyChannelId: guildConfig?.servicesNotifyChannelId,
    });
    const servicesDiscordConfigured = !!requestsChannelId;
    const listingsDiscordConfigured = !!guildConfig?.servicesListingsChannelId;
    const loansDiscordConfigured = !!guildConfig?.loansNotifyChannelId;

    // Frontière Server -> Client : toutes les dates (annonce, demande, avis, prêt,
    // classement) partent en ISO 8601, y compris dans les objets imbriqués.
    const listings = serializeDates(listingsRes.success ? listingsRes.data ?? [] : []);
    const requests = serializeDates(requestsRes.success ? requestsRes.data ?? [] : []);
    const feedbacks = serializeDates(feedbacksRes.success ? feedbacksRes.data ?? [] : []);
    const rankings = serializeDates(rankingsRes.success ? rankingsRes.data ?? [] : []);
    const loans = serializeDates(loansRes.success ? loansRes.data ?? [] : []);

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
                        listings={listings}
                        requests={requests}
                        feedbacks={feedbacks}
                        rankings={rankings}
                        loans={loans}
                        maintenance={statusRes.success ? statusRes.data : undefined}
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
