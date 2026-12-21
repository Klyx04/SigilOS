import { Skeleton } from "@/components/ui/skeleton";

/**
 * Squelettes des sections streamées — dimensions proches du contenu réel pour
 * limiter les sauts de mise en page. Aucun contenu métier ici.
 */

export function HeaderContextSkeleton() {
    return <Skeleton className="mt-1 h-5 w-56 max-w-full" aria-hidden="true" />;
}

export function StatsSkeleton() {
    return <Skeleton className="h-14 w-full rounded-xl" aria-hidden="true" />;
}

export function TodaySkeleton() {
    return (
        <div className="rounded-xl border border-border/60 bg-background/40 p-3.5" aria-hidden="true">
            <Skeleton className="mb-2 h-3 w-24" />
            <div className="flex flex-wrap gap-1.5">
                <Skeleton className="h-12 min-w-0 flex-1 basis-56 rounded-lg" />
                <Skeleton className="h-12 min-w-0 flex-1 basis-56 rounded-lg" />
                <Skeleton className="h-12 min-w-0 flex-1 basis-56 rounded-lg" />
            </div>
        </div>
    );
}

export function PrioritySkeleton() {
    return <Skeleton className="h-20 w-full rounded-xl" aria-hidden="true" />;
}

export function AgendaSkeleton() {
    return <Skeleton className="h-44 w-full rounded-xl" aria-hidden="true" />;
}

export function GroupsSkeleton() {
    return <Skeleton className="h-56 w-full rounded-xl" aria-hidden="true" />;
}

export function ActivitySkeleton() {
    return <Skeleton className="h-72 w-full rounded-xl" aria-hidden="true" />;
}
