import { Suspense } from "react";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { redirect } from "next/navigation";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { getMarketListings } from "@/server/actions/market-actions";
import { db } from "@/lib/prisma";
import AccessDenied from "@/components/access-denied";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { ModuleTourReplayButton } from "@/components/tour/module-tour-replay-button";
import { MarketCatalogClient } from "./_components/market-catalog-client";
import { Store } from "lucide-react";
import { serializeDates } from "@/lib/serialize-dates";

export const dynamic = "force-dynamic";

/**
 * Module « Marché » — catalogue (S1.19 → S1.25).
 * Garde serveur : module actif + permission `market:trade` (§16.2).
 */
export default async function MarketPage({ params }: { params: Promise<{ guildId: string }> }) {
    const { guildId } = await params;

    const user = await getUserContext(guildId);
    if (!user.canViewMarket) {
        return <AccessDenied />;
    }

    const isAdmin = user.isAdmin;
    if (!user.isSuperAdmin && !(await isModuleEnabled(guildId, "marche"))) {
        redirect(`/dashboard/${guildId}`);
    }

    const [listingsRes, guildConfig] = await Promise.all([
        getMarketListings(guildId),
        db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { marketNotifyChannelId: true },
        }),
    ]);

    // DTO déjà sérialisable : toutes les dates (annonce, objets, jet, critères)
    // partent en ISO 8601 à la frontière Server -> Client.
    const listings = serializeDates(
        listingsRes.success
            ? (listingsRes.data ?? []).map((listing) => ({
                  ...listing,
                  publishedAt: listing.publishedAt ? listing.publishedAt.toISOString() : null,
                  expiresAt: listing.expiresAt ? listing.expiresAt.toISOString() : null,
                  reservedUntil: listing.reservedUntil ? listing.reservedUntil.toISOString() : null,
              }))
            : [],
    );
    const channelConfigured = !!guildConfig?.marketNotifyChannelId;

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal space-y-6 pb-12">
            <div data-tour="marche-header">
                <UnifiedModuleHeader
                    title="Marché"
                    description="Annonces d'équipements forgemagie et de lots de ressources entre membres. L'échange se conclut en jeu : SigilOS ne garantit pas la transaction."
                    icon={Store}
                    sceneSrc="/assets/illustrations/marche/entete-marche.webp"
                    className="da-services-header da-marche-header"
                    gouache
                    backHref={`/dashboard/${guildId}`}
                    actions={<ModuleTourReplayButton phase="marche" />}
                />
            </div>

            <Suspense
                fallback={
                    <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">
                        Chargement du marché…
                    </div>
                }
            >
                <MarketCatalogClient
                    guildId={guildId}
                    listings={listings}
                    canManage={user.canManageMarket}
                    isAdmin={isAdmin}
                    channelConfigured={channelConfigured}
                />
            </Suspense>
        </div>
    );
}
