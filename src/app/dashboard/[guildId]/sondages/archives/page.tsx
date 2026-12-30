import { History } from "lucide-react";
import { getUserContext } from "@/server/actions/user-actions";
import AccessDenied from "@/components/access-denied";
import { getPolls } from "@/server/actions/poll-actions";
import { PollList } from "@/components/sondages/poll-list";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";

import { ModuleHelpActions } from "@/components/doc/module-help-actions";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export default async function PollArchivesPage({ params }: { params: Promise<{ guildId: string }> }) {
    const { guildId } = await params;

    const user = await getUserContext(guildId);
    if (!user.canViewPolls) {
        return <AccessDenied />;
    }

    // Filtre serveur : les archives ne chargent que les sondages terminés/annulés.
    const pollsResult = await getPolls(guildId, { statuses: ["CLOSED", "CANCELLED"] });
    const polls = pollsResult.success ? (pollsResult.data as any[]) : [];

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-sondages-page space-y-6 pb-12">
            <UnifiedModuleHeader
                title="Archives des Sondages"
                description="Consultez l'historique des votes et les décisions passées du Sigil."
                icon={History}
                backHref={`/dashboard/${guildId}/sondages`}
                gouache
                className="da-sondages-header"
                actions={<ModuleHelpActions docSlug="sondages" docTitle="Sondages Communautaires" tourPhase="sondages" />}
            />

            <PollList
                polls={polls}
                guildId={guildId}
                initialStatus="CLOSED"
            />
        </div>
    );
}
