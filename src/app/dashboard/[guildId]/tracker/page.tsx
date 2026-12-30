import { getMemberTrackerTickets } from "@/server/actions/god-bugs-actions";
import { MemberTrackerView } from "@/components/tracker/member-tracker-view";
import { ModuleHelpActions } from "@/components/doc/module-help-actions";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { Bug, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";

interface TrackerPageProps {
    params: Promise<{
        guildId: string;
    }>;
    searchParams: Promise<{ bug?: string | string[] }>;
}

export const metadata = {
    title: "Tracker des signalements — SigilOS",
    description: "Suivez les bugs et améliorations signalés par les membres, et les réponses de l'équipe.",
};

const REF_PATTERN = /^SIG-[0-9A-Za-z-]{1,28}$/;

export default async function MemberTrackerPage({ params, searchParams }: TrackerPageProps) {
    const { guildId } = await params;
    const session = await auth();
    if (!session?.user?.id) redirect("/login");

    const resolvedSearch = await searchParams;
    const rawRef = typeof resolvedSearch.bug === "string" ? resolvedSearch.bug : undefined;
    const initialRef = rawRef && REF_PATTERN.test(rawRef) ? rawRef : undefined;

    const response = await getMemberTrackerTickets(guildId, {
        page: 1,
        perPage: 20,
        ref: initialRef,
    });

    if (!response.success) {
        // Non-membre, guilde inconnue ou erreur : retour au dashboard, jamais un tracker vide trompeur.
        redirect(`/dashboard/${guildId}`);
    }

    const initialData = "data" in response ? response.data : [];
    const initialTotal = "total" in response ? response.total : 0;
    const initialPage = "page" in response ? response.page : 1;
    const initialTotalPages = "totalPages" in response ? response.totalPages : 1;
    const initialStats = "stats" in response
        ? response.stats
        : { total: 0, open: 0, resolved: 0, ignored: 0 };

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-tracker-page relative mx-auto w-full max-w-7xl space-y-6 px-4 py-6 pb-12 sm:px-6 lg:px-8">
            <UnifiedModuleHeader
                title="Tracker des signalements"
                description="Consultez les bugs et améliorations signalés, leur avancement et les réponses de l'équipe. La pseudo d'un membre n'est visible que dans sa propre guilde."
                icon={Bug}
                backHref={`/dashboard/${guildId}`}
                gouache
                sceneSrc="/assets/landing/communaute-camp.webp"
                className="da-tracker-header"
                actions={(
                    <div className="flex flex-wrap items-center gap-2">
                        <ModuleHelpActions
                            docSlug="signalements"
                            docTitle="Signaler un problème et suivre sa résolution"
                        />
                        <div className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-caption text-muted-foreground">
                            <ShieldCheck className="h-4 w-4 text-success" aria-hidden="true" />
                            Accès membre vérifié
                        </div>
                    </div>
                )}
            />

            <MemberTrackerView
                guildId={guildId}
                initialData={initialData}
                initialTotal={initialTotal}
                initialPage={initialPage}
                initialTotalPages={initialTotalPages}
                initialStats={initialStats}
                initialRef={initialRef}
            />

            <footer className="border-t border-border px-1 py-3 text-caption text-muted-foreground">
                <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                        <span className="h-1.5 w-1.5 rounded-[4px] bg-success" aria-hidden="true" />
                        Flux de données actif
                    </span>
                    <span>SigilOS · Tracker</span>
                </div>
            </footer>
        </div>
    );
}
