import { QuickStatsRow } from "../quick-stats-row";
import { loadDashboardPresence, loadDashboardStats } from "@/server/dashboard-data";

/**
 * Bandeau de statistiques — présence + synthèse allégée (`getGuildStats`).
 * Les deux lectures partent en parallèle, dans leur propre frontière Suspense.
 */
export async function StatsSection({
    guildId,
    hideDofusProgress,
}: {
    guildId: string;
    hideDofusProgress: boolean;
}) {
    const [presenceResult, guildStatsResult] = await Promise.all([
        loadDashboardPresence(guildId),
        loadDashboardStats(guildId),
    ]);

    const guildStats = guildStatsResult.success && guildStatsResult.stats ? guildStatsResult.stats : null;
    const onlineCount = presenceResult.success ? (presenceResult.totalActive || 0) : 0;
    const onlineUsers = presenceResult.success ? presenceResult.data : [];
    const totalMembers = guildStats?.activeMembers || 0;
    const dofusCompletionRate = guildStats?.quests?.guildCompletionRate || 0;
    const topActivityName = guildStats?.records?.[0]?.label || "";
    const topActivityValue = guildStats?.records?.[0]?.value || "";

    // Croissance nette du mois (arrivées − départs) — calculée par getGuildStats.
    const growth = guildStats?.retention?.growth || [];
    const lastGrowth = growth[growth.length - 1];
    const membersDelta = lastGrowth ? lastGrowth.joins - lastGrowth.leaves : null;

    return (
        <section data-tour="dash-stats" className="animate-in fade-in slide-in-from-top-1 duration-150">
            <QuickStatsRow
                onlineCount={onlineCount}
                totalMembers={totalMembers}
                dofusCompletionRate={dofusCompletionRate}
                topActivityName={topActivityName}
                topActivityValue={topActivityValue}
                onlineUsers={onlineUsers}
                membersDelta={membersDelta}
                hideDofusProgress={hideDofusProgress}
            />
        </section>
    );
}
