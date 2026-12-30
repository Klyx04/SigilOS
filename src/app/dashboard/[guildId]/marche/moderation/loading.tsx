import { Skeleton } from "@/components/ui/skeleton";

/** Squelette de navigation de la modération du Marché. */
export default function MarcheModerationLoading() {
    return (
        <div className="space-y-6 pb-12" aria-busy="true" aria-live="polite">
            <Skeleton className="h-24 w-full rounded-xl" />
            <div className="flex flex-wrap gap-2">
                {Array.from({ length: 4 }).map((_, index) => (
                    <Skeleton key={index} className="h-10 w-28 rounded-xl" />
                ))}
            </div>
            <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, index) => (
                    <Skeleton key={index} className="h-24 w-full rounded-xl" />
                ))}
            </div>
            <span className="sr-only">Chargement de la modération du marché…</span>
        </div>
    );
}
