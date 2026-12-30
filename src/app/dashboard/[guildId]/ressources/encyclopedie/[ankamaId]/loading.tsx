import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

/** Squelette de navigation vers la fiche objet (retour visuel immédiat). */
export default function LoadingEncyclopediaItem() {
    return (
        <div
            {...DA_DASHBOARD_SCOPE}
            className="da-portal da-ressources-page space-y-4 pb-20"
            aria-busy="true"
            aria-label="Chargement de la fiche objet"
        >
            <div className="da-ressources-crumb flex flex-wrap items-center justify-between gap-2">
                <p className="reg-eyebrow">Encyclopédie · Fiche objet</p>
                <span className="text-caption text-muted-foreground">Chargement…</span>
            </div>
            <div className="da-encyclo-detail space-y-4">
                <section className="da-encyclo-panel da-encyclo-hero p-4 sm:p-5">
                    <div className="flex animate-pulse flex-col gap-4 sm:flex-row sm:items-start">
                        <span className="da-encyclo-card-icon da-encyclo-hero-icon h-20 w-20 shrink-0 sm:h-24 sm:w-24" />
                        <div className="min-w-0 flex-1 space-y-3">
                            <div className="h-6 w-2/3 rounded bg-foreground/10" />
                            <div className="h-3 w-1/3 rounded bg-foreground/10" />
                            <div className="h-3 w-full rounded bg-foreground/10" />
                            <div className="h-3 w-4/5 rounded bg-foreground/10" />
                        </div>
                    </div>
                </section>
                <section className="da-encyclo-panel space-y-3 p-4 sm:p-5">
                    <div className="h-4 w-40 animate-pulse rounded bg-foreground/10" />
                    <div className="h-10 w-full animate-pulse rounded bg-foreground/10" />
                    <div className="h-10 w-full animate-pulse rounded bg-foreground/10" />
                    <div className="h-10 w-3/4 animate-pulse rounded bg-foreground/10" />
                </section>
            </div>
        </div>
    );
}
