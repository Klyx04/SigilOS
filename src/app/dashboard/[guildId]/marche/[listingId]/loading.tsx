import { Skeleton } from "@/components/ui/skeleton";

/** Squelette de navigation de la fiche d'annonce du Marché. */
export default function MarcheListingLoading() {
    return (
        <div className="space-y-6 pb-12" aria-busy="true" aria-live="polite">
            <Skeleton className="h-24 w-full rounded-xl" />
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
                <div className="space-y-4">
                    <Skeleton className="h-64 w-full rounded-xl" />
                    <Skeleton className="h-40 w-full rounded-xl" />
                </div>
                <div className="space-y-4">
                    <Skeleton className="h-36 w-full rounded-xl" />
                    <Skeleton className="h-48 w-full rounded-xl" />
                </div>
            </div>
            <span className="sr-only">Chargement de l&apos;annonce…</span>
        </div>
    );
}
