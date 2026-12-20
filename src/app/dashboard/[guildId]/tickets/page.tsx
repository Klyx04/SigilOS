import { redirect } from "next/navigation";
import { getUserContext } from "@/server/actions/user-actions";
import {
    getTicketGuildConfigAction,
    getTicketCategoriesAction,
    getTicketPanelsAction,
    getTicketRecordsAction,
    getTicketStatsAction,
    listTicketJourneysAction,
    listTicketFormsAction,
} from "@/server/actions/ticket-bot-actions";
import { TicketBotManager } from "./_components/ticket-bot-manager";

interface TicketsPageProps {
    params: Promise<{ guildId: string }>;
}

export const metadata = {
    title: "Bot Tickets & Support | SigilOS",
    description: "Système complet de support Discord et modération de guilde.",
};

export default async function TicketsPage({ params }: TicketsPageProps) {
    const { guildId } = await params;
    const ctx = await getUserContext(guildId);

    if (!ctx.isAuthenticated) {
        redirect("/");
    }

    if (!ctx.canManageTickets) {
        redirect(`/dashboard/${guildId}`);
    }

    // 🔒 Verrou de module (guilde ∪ plateforme) + toggle admin : une URL directe reboucle (A1).
    // Le God plateforme garde l'accès (`bypassModules = isGod`).
    if (!ctx.isSuperAdmin) {
        const { isModuleLocked, isModuleEnabled } = await import("@/server/actions/module-actions");
        if (await isModuleLocked(guildId, "tickets")) redirect(`/dashboard/${guildId}`);
        if (!(await isModuleEnabled(guildId, "tickets"))) redirect(`/dashboard/${guildId}`);
    }

    const [configRes, categoriesRes, panelsRes, recordsRes, statsRes, journeysRes, formsRes] =
        await Promise.all([
            getTicketGuildConfigAction(guildId),
            getTicketCategoriesAction(guildId),
            getTicketPanelsAction(guildId),
            getTicketRecordsAction(guildId, { page: 1, perPage: 100 }),
            getTicketStatsAction(guildId),
            listTicketJourneysAction(guildId),
            listTicketFormsAction(guildId),
        ]);

    const config = configRes.success ? configRes.data : null;
    const categories = categoriesRes.success && Array.isArray(categoriesRes.data) ? categoriesRes.data : [];
    const panels = panelsRes.success && Array.isArray(panelsRes.data) ? panelsRes.data : [];
    const journeys = journeysRes.success && Array.isArray(journeysRes.data) ? journeysRes.data : [];
    const forms = formsRes.success && Array.isArray(formsRes.data) ? formsRes.data : [];
    // 📄 La boîte, l'onglet Archives et le classement staff travaillent sur l'historique
    // complet : on parcourt toutes les pages (payload allégé : métadonnées de transcripts).
    const tickets: any[] = [];
    if (recordsRes.success && recordsRes.data?.tickets) {
        tickets.push(...recordsRes.data.tickets);
        const totalPages = Number(recordsRes.data.totalPages) || 1;
        for (let page = 2; page <= totalPages; page += 1) {
            const nextRes = await getTicketRecordsAction(guildId, { page, perPage: 100 });
            if (!nextRes.success || !nextRes.data?.tickets) break;
            tickets.push(...nextRes.data.tickets);
        }
    }
    const stats = statsRes.success && statsRes.data ? statsRes.data : {
        openCount: 0,
        claimedCount: 0,
        closedCount: 0,
        totalCount: 0,
        avgCsat: null,
        feedbackCount: 0,
    };

    return (
        <div className="container mx-auto p-4 sm:p-6 lg:p-8 max-w-7xl">
            <TicketBotManager
                guildId={guildId}
                config={config}
                categories={categories}
                panels={panels}
                journeys={journeys}
                forms={forms}
                tickets={tickets}
                stats={stats}
            />
        </div>
    );
}
