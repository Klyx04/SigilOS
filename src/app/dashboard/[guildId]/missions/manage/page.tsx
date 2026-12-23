import { auth } from "@/auth";
import { MissionEditor } from "@/components/missions/mission-editor";
import { redirect } from "next/navigation";
import { getUserContext } from "@/server/actions/user-actions";
import { logAdminAccessDenied } from "@/server/actions/audit-actions";
import AccessDenied from "@/components/access-denied";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { AdminTourReplay } from "@/components/tour/admin-tour-replay";
import { MissionXpOverrideControl } from "@/components/missions/mission-xp-override-control";
import { getDofusConfig, getMissionConfig } from "@/server/actions/admin-actions";
import { getWeekMissions } from "@/server/actions/mission-actions";
import { getDofusWeek } from "@/lib/date-utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export const dynamic = 'force-dynamic';


export default async function MissionsManagePage({ params }: { params: Promise<{ guildId: string }> }) {
    const session = await auth();
    if (!session?.user) redirect("/");
    const { guildId } = await params;

    // RBAC: Check permission to manage missions
    const user = await getUserContext(guildId);
    if (!user.canManageMissions) {
        await logAdminAccessDenied(guildId, "/missions/manage");
        return <AccessDenied />;
    }

    const configRes = await getDofusConfig(guildId);
    const configTier = configRes.data?.missionTier || 3;

    // Use published mission tier if available (source of truth)
    const { week, year } = getDofusWeek();
    
    const [missionsRes, missionConfigRes] = await Promise.all([
        getWeekMissions(guildId, week, year),
        getMissionConfig(guildId)
    ]);
    
    const missions = missionsRes.data || [];
    const isDiscordConfigured = !!missionConfigRes.data?.missionChannelId;
    const missionTierFromPublished = missions.length > 0 ? (missions[0] as any)?.tier ?? null : null;
    const targetTier = missionTierFromPublished !== null ? missionTierFromPublished : configTier;

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal space-y-6 pb-12">
            <div data-tour="admin-missions-header">
                <UnifiedModuleHeader
                    title="Gestion des Missions"
                    description="Préparez et publiez les missions de la semaine pour la guilde."
                    imageSrc="/assets/illustrations/missions/entete-missions.webp"
                    backHref={`/dashboard/${guildId}/missions`}
                    actions={<AdminTourReplay phase="adminMissions" />}
                    gouache
                />
            </div>

            {/* [MIS-1] Contrôle de la barre XP manuelle */}
            <MissionXpOverrideControl guildId={guildId} targetTier={targetTier} />

            <div data-tour="admin-missions-builder">
                <MissionEditor guildId={guildId} isDiscordConfigured={isDiscordConfigured} />
            </div>
        </div>
    );
}
