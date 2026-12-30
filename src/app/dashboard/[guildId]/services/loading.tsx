import { Skeleton } from "@/components/ui/skeleton";

/** Squelette de navigation du module Services & Artisans. */
export default function ServicesLoading() {
    return (
        <div className="space-y-6 pb-12" aria-busy="true" aria-live="polite">
            <div className="flex flex-col gap-3">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-10 w-72 max-w-full" />
                <Skeleton className="h-4 w-full max-w-xl" />
            </div>
            <div className="flex flex-wrap gap-2">
                {Array.from({ length: 4 }).map((_, index) => (
                    <Skeleton key={index} className="h-10 w-28 rounded-xl" />
                ))}
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 6 }).map((_, index) => (
                    <Skeleton key={index} className="h-48 w-full rounded-xl" />
                ))}
            </div>
            <span className="sr-only">Chargement des services…</span>
        </div>
    );
}
