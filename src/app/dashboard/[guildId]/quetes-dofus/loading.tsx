import { Skeleton } from "@/components/ui/skeleton";

/** Squelette de navigation du hub Objectif Dofus (retour visuel immédiat). */
export default function QuetesDofusLoading() {
    return (
        <div className="relative min-h-[calc(100dvh-4rem)] pb-12" aria-busy="true" aria-live="polite">
            <div className="relative z-10 mx-auto max-w-7xl space-y-8">
                <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
                    <div className="flex w-full flex-col gap-3">
                        <Skeleton className="h-3 w-32" />
                        <Skeleton className="h-10 w-64 max-w-full" />
                        <Skeleton className="h-4 w-full max-w-xl" />
                    </div>
                    <Skeleton className="h-11 w-full rounded-xl lg:max-w-xs" />
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                    <Skeleton className="h-40 w-full rounded-xl" />
                    <Skeleton className="h-40 w-full rounded-xl" />
                </div>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {Array.from({ length: 8 }).map((_, index) => (
                        <Skeleton key={index} className="h-28 w-full rounded-xl" />
                    ))}
                </div>
                <span className="sr-only">Chargement des quêtes Dofus…</span>
            </div>
        </div>
    );
}
