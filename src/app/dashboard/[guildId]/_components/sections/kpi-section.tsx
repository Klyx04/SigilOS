import { loadDashboardKpis } from "@/server/dashboard-data";
import { DashboardKpiBoard } from "../dashboard-kpi-board";

/** Tableau de bord KPI — section staff, streamée indépendamment. */
export async function KpiSection({ guildId }: { guildId: string }) {
    const result = await loadDashboardKpis(guildId);
    if (!result.success || !result.data) return null;

    return (
        <section data-tour="dash-kpi" className="animate-in fade-in slide-in-from-bottom-2 duration-150">
            <DashboardKpiBoard guildId={guildId} data={result.data} />
        </section>
    );
}
