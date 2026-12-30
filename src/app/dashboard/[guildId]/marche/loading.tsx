import { Skeleton } from "@/components/ui/skeleton";

/** Squelette de navigation du catalogue du Marché. */
export default function MarcheLoading() {
    return (
        <div className="space-y-6 pb-12" aria-busy="true" aria-live="polite">
            <div className="flex flex-col gap-3">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-10 w-64 max-w-full" />
                <Skeleton className="h-4 w-full max-w-2xl" />
            </div>
            <div className="flex flex-wrap gap-3">
                {Array.from({ length: 3 }).map((_, index) => (
                    <Skeleton key={index} className="h-10 w-40 rounded-xl" />
                ))}
            </div>
            <Skeleton className="h-24 w-full rounded-xl" />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 6 }).map((_, index) => (
                    <Skeleton key={index} className="h-52 w-full rounded-xl" />
                ))}
            </div>
            <span className="sr-only">Chargement du marché…</span>
        </div>
    );
}
