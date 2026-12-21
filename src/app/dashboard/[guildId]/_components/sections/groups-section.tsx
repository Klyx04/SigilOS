import { RecentDjPosts } from "../recent-dj-posts";
import { loadDashboardGroups } from "@/server/dashboard-data";

/** Groupes actifs (donjons, quêtes, songes). */
export async function GroupsSection({ guildId }: { guildId: string }) {
    const groupsResult = await loadDashboardGroups(guildId);
    const activeGroups = groupsResult.success ? groupsResult.groups : [];

    return (
        <section data-tour="dash-groups" className="animate-in fade-in slide-in-from-bottom-2 duration-150">
            <RecentDjPosts guildId={guildId} groups={activeGroups} />
        </section>
    );
}
