import { loadDashboardCalendar } from "@/server/dashboard-data";

/**
 * Sous-titre contextuel de l'en-tête (« Prochain rendez-vous : … »).
 * Chargé dans sa propre frontière Suspense pour ne pas retenir la coquille.
 */
export async function ContextLine({ guildId }: { guildId: string }) {
    const calendar = await loadDashboardCalendar(guildId);
    const nextEvent = calendar.events[0];
    const contextLine = nextEvent?.title
        ? `Prochain rendez-vous : ${nextEvent.title}`
        : "Rien de prévu — la guilde est au calme";

    return <p className="text-body-sm text-muted-foreground mt-1">{contextLine}</p>;
}
