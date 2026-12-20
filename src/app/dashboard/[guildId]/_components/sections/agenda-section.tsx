import { UpcomingEventsWidget } from "../upcoming-events-widget";
import { loadDashboardCalendar } from "@/server/dashboard-data";

/** Agenda de la semaine — même lecture `GuildEvent` que les autres sections. */
export async function AgendaSection({ guildId }: { guildId: string }) {
    const calendar = await loadDashboardCalendar(guildId);

    return (
        <section data-tour="dash-events" className="animate-in fade-in slide-in-from-bottom-2 duration-150">
            <UpcomingEventsWidget
                guildId={guildId}
                events={calendar.events}
            />
        </section>
    );
}
