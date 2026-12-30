import { redirect } from "next/navigation";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { listMarketReports, listWithdrawnMarketListings } from "@/server/actions/market-admin-actions";
import AccessDenied from "@/components/access-denied";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { MarketModerationClient } from "../_components/market-moderation-client";
import { ShieldAlert } from "lucide-react";
import { serializeDates } from "@/lib/serialize-dates";

export const dynamic = "force-dynamic";

/**
 * « Modération du marché » (S4.11 · S5.8) — panneau des signalements
 * (`market:moderate`) et des annonces retirées.
 *
 * Base S4.11 : la liste des dossiers + leur classement + retrait/restauration de
 * l'annonce. S5.8 : vue des annonces **retirées** (avec ou sans signalement) et
 * historique d'audit par annonce, relu à la demande côté client.
 */
export default async function MarketModerationPage({ params }: { params: Promise<{ guildId: string }> }) {
    const { guildId } = await params;

    const user = await getUserContext(guildId);
    if (!user.canManageMarket) {
        return <AccessDenied />;
    }
    if (!user.isSuperAdmin && !(await isModuleEnabled(guildId, "marche"))) {
        redirect(`/dashboard/${guildId}`);
    }

    // Deux lectures indépendantes : une seule attente (§4.2).
    const [reportsRes, withdrawnRes] = await Promise.all([
        listMarketReports(guildId, "ALL"),
        listWithdrawnMarketListings(guildId),
    ]);
    // Frontière Server -> Client : dates déjà ISO côté action, sérialisation
    // récursive défensive pour tout champ imbriqué.
    const reports = serializeDates(reportsRes.success && reportsRes.data ? reportsRes.data : []);
    const withdrawn = serializeDates(withdrawnRes.success && withdrawnRes.data ? withdrawnRes.data : []);

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal space-y-6 pb-12">
            <UnifiedModuleHeader
                title="Modération du marché"
                description="Dossiers de signalement, annonces retirées, retrait et restauration. Chaque décision est journalisée dans l'audit de l'annonce."
                icon={ShieldAlert}
                sceneSrc="/assets/illustrations/marche/entete-marche.webp"
                className="da-services-header da-marche-header"
                gouache
                backHref={`/dashboard/${guildId}/marche`}
                backLabel="Marché"
                compact
            />
            <MarketModerationClient guildId={guildId} reports={reports} withdrawn={withdrawn} />
        </div>
    );
}
