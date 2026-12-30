import { Skeleton } from "@/components/ui/skeleton";

/** Squelette de navigation du profil (retour visuel immédiat). */
export default function ProfileLoading() {
    return (
        <div className="space-y-6 pb-24" aria-busy="true" aria-live="polite">
            <Skeleton className="h-32 w-full rounded-xl sm:h-40" />
            <div className="flex flex-wrap gap-2">
                {Array.from({ length: 4 }).map((_, index) => (
                    <Skeleton key={index} className="h-9 w-28 rounded-xl" />
                ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
                <Skeleton className="h-48 w-full rounded-xl" />
                <Skeleton className="h-48 w-full rounded-xl lg:col-span-2" />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
                <Skeleton className="h-56 w-full rounded-xl" />
                <Skeleton className="h-56 w-full rounded-xl" />
            </div>
            <span className="sr-only">Chargement du profil…</span>
        </div>
    );
}
