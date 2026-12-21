import { GuildActivityFeed } from "../guild-activity-feed";
import { loadDashboardActivity } from "@/server/dashboard-data";

/** Flux de vie de la guilde. */
export async function ActivitySection({
    guildId,
    canViewLogs,
}: {
    guildId: string;
    canViewLogs: boolean;
}) {
    const guildLogs = await loadDashboardActivity(guildId);

    return (
        <section data-tour="dash-activity" className="animate-in fade-in slide-in-from-bottom-2 duration-150">
            <GuildActivityFeed logs={guildLogs} guildId={guildId} canViewLogs={canViewLogs} />
        </section>
    );
}
