import { QuickStatsRow } from "../quick-stats-row";
import { buildVitrineMetric } from "@/lib/dashboard-vitrine";
import {
    loadDashboardCalendar,
    loadDashboardGroups,
    loadDashboardPresence,
    loadDashboardStats,
} from "@/server/dashboard-data";

/**
 * Bandeau de statistiques — présence + synthèse allégée (`getGuildStats`).
 * En mode vitrine, les sources déjà chargées ailleurs (agenda + groupes)
 * fournissent une métrique de remplacement sans requête supplémentaire.
 */
export async function StatsSection({
    guildId,
    hideDofusProgress,
}: {
    guildId: string;
    hideDofusProgress: boolean;
}) {
    const [presenceResult, guildStatsResult, vitrineSources] = await Promise.all([
        loadDashboardPresence(guildId),
        loadDashboardStats(guildId),
        hideDofusProgress
            ? Promise.all([loadDashboardCalendar(guildId), loadDashboardGroups(guildId)])
            : Promise.resolve(null),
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

    const vitrineMetric = hideDofusProgress && vitrineSources
        ? buildVitrineMetric({
            activeGroupsCount: vitrineSources[1].success ? vitrineSources[1].groups.length : 0,
            nextEventTitle: vitrineSources[0].events[0]?.title ?? null,
        })
        : null;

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
                vitrineMetric={vitrineMetric}
            />
        </section>
    );
}
