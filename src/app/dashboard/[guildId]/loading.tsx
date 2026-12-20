import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
    return (
        <div
            className="flex w-full flex-col gap-4 p-4 md:p-6"
            aria-busy="true"
            aria-live="polite"
        >
            <div className="flex flex-col gap-2">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-8 w-56 max-w-full" />
                <Skeleton className="h-4 w-72 max-w-full" />
            </div>
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-44 w-full rounded-xl" />
            <Skeleton className="h-56 w-full rounded-xl" />
            <Skeleton className="h-72 w-full rounded-xl" />
            <span className="sr-only">Chargement du module…</span>
        </div>
    );
}
