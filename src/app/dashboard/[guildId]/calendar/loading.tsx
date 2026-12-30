import { Skeleton } from "@/components/ui/skeleton";

/** Squelette de navigation du calendrier des événements. */
export default function CalendarLoading() {
    return (
        <div className="flex h-full flex-col pb-12" aria-busy="true" aria-live="polite">
            <div className="mx-auto w-full max-w-[1600px] space-y-8">
                <div className="flex flex-col gap-3">
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="h-10 w-80 max-w-full" />
                    <Skeleton className="h-4 w-full max-w-xl" />
                </div>
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
                    <Skeleton className="h-[28rem] w-full rounded-xl" />
                    <div className="grid content-start gap-4">
                        <Skeleton className="h-24 w-full rounded-xl" />
                        <Skeleton className="h-24 w-full rounded-xl" />
                        <Skeleton className="h-24 w-full rounded-xl" />
                    </div>
                </div>
                <span className="sr-only">Chargement du calendrier…</span>
            </div>
        </div>
    );
}
