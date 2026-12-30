import { EchoDuSigil } from "../echo-du-sigil";
import { RaidHeroBanner } from "../raid-hero-banner";
import { getDashboardFocus } from "@/server/actions/intelligence-actions";
import type { UserContext } from "@/server/actions/user-actions";
import { withSpan } from "@/lib/perf-span";
import { loadDashboardCalendar, loadDashboardOcreProgress } from "@/server/dashboard-data";

/**
 * Bandeau prioritaire : raid en cours, sinon focus intelligent.
 * Le focus n'est calculé que s'il n'y a pas de raid (avant, il l'était même
 * quand la bannière raid le masquait).
 */
export async function PrioritySection({
    guildId,
    user,
}: {
    guildId: string;
    user: UserContext;
}) {
    const calendarPromise = loadDashboardCalendar(guildId);
    const ocrePromise = user.canViewProfile
        ? loadDashboardOcreProgress(guildId)
        : Promise.resolve({ success: false as const, data: undefined });
    const [calendar, ocreProgress] = await Promise.all([calendarPromise, ocrePromise]);

    if (calendar.activeRaid) {
        return (
            <section data-tour="dash-raid" className="rounded-xl">
                <RaidHeroBanner guildId={guildId} raid={calendar.activeRaid} />
            </section>
        );
    }

    const focusData = await withSpan("dashboard.page.getDashboardFocus", "function", () =>
        getDashboardFocus(
            guildId,
            user,
            ocreProgress.success ? (ocreProgress.data ?? null) : null,
            // Calendrier indisponible : laisser le focus relire lui-même l'événement
            // (undefined), au lieu de lui passer `null` qui vaut « aucun événement ».
            calendar.success ? calendar.focusEvent : undefined,
        ),
    );
    if (!focusData) return null;

    return (
        <section data-tour="dash-focus" className="animate-in fade-in slide-in-from-bottom-2 duration-150">
            <EchoDuSigil data={focusData} />
        </section>
    );
}
