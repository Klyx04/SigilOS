import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
    return (
        <div className="@container flex w-full flex-col gap-5" aria-busy="true" aria-live="polite">
            <div className="flex flex-col gap-2">
                <Skeleton className="h-3 w-32" />
                <Skeleton className="h-8 w-56 max-w-full" />
                <Skeleton className="h-4 w-72 max-w-full" />
            </div>
            <div className="grid gap-4 @3xl:grid-cols-12">
                <Skeleton className="@3xl:col-span-5 h-14 w-full rounded-xl" />
                <Skeleton className="@3xl:col-span-7 h-24 w-full rounded-xl" />
            </div>
            <Skeleton className="h-20 w-full rounded-xl" />
            <div className="grid gap-4 @4xl:grid-cols-12">
                <div className="@4xl:col-span-8 flex flex-col gap-4">
                    <Skeleton className="h-44 w-full rounded-xl" />
                    <Skeleton className="h-56 w-full rounded-xl" />
                </div>
                <Skeleton className="@4xl:col-span-4 h-72 w-full rounded-xl" />
            </div>
            <span className="sr-only">Chargement du module…</span>
        </div>
    );
}
