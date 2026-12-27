import Link from "next/link";
import NextImage from "next/image";
import { getActivePollsCount } from "@/server/actions/poll-actions";
import { getUpcomingAlmanax } from "@/server/actions/resources-actions";
import { resolveEventDungeonImage } from "@/server/event-dungeon-image";
import { resolveDofusLocalImage } from "@/lib/dofus-image-url";
import { withSpan } from "@/lib/perf-span";
import { loadDashboardCalendar } from "@/server/dashboard-data";

type DashboardTodoItem = {
    href: string;
    label: string;
    detail?: string;
    action: string;
    image?: string | null;
    resourceImage?: string | null;
    resourceQty?: number;
};

/**
 * Bloc « Aujourd'hui » — sondages actifs, prochain rendez-vous, Almanax.
 *
 * Les appels partent en parallèle autant que leurs dépendances le permettent :
 * le calendrier démarre aussitôt, puis l'image du donjon (qui dépend du titre du
 * prochain événement) part avec l'Almanax et le compteur de sondages.
 */
export async function TodaySection({
    guildId,
    canViewPolls,
    showAvailabilityPrompt = false,
}: {
    guildId: string;
    canViewPolls: boolean;
    showAvailabilityPrompt?: boolean;
}) {
    const calendarPromise = loadDashboardCalendar(guildId);
    const almanaxPromise = withSpan("dashboard.page.getUpcomingAlmanax", "function", () =>
        getUpcomingAlmanax(),
    ).catch(() => null);
    const pollsPromise = canViewPolls
        ? withSpan("dashboard.page.getActivePollsCount", "function", () => getActivePollsCount(guildId))
            .then((res) => (res.success ? (res.data ?? 0) : 0))
            .catch(() => 0)
        : Promise.resolve(0);

    const calendar = await calendarPromise;
    const nextEvent = calendar.events[0];
    const [almanaxItems, activePollsCount, nextEventDungeonImage] = await Promise.all([
        almanaxPromise,
        pollsPromise,
        withSpan("dashboard.page.resolveEventDungeonImage", "function", () =>
            resolveEventDungeonImage(nextEvent?.title),
        ).catch(() => null),
    ]);

    const todoItems: DashboardTodoItem[] = [];
    if (activePollsCount > 0) {
        todoItems.push({
            href: `/dashboard/${guildId}/sondages`,
            label: `${activePollsCount} sondage${activePollsCount > 1 ? "s" : ""} en cours`,
            action: "Voter",
        });
    }
    if (nextEvent?.title) {
        todoItems.push({
            href: `/dashboard/${guildId}/calendar`,
            label: nextEvent.title,
            detail: "Prochain rendez-vous",
            action: "Voir",
            image: nextEventDungeonImage,
        });
    }
    const todayAlmanax = almanaxItems?.[0];
    if (todayAlmanax) {
        todoItems.push({
            href: `/dashboard/${guildId}/ressources?tab=almanax`,
            // L'almanax **se nomme** (icône Dolmanax, asset local via `resolveDofusLocalImage`)
            // puis **se décrit** : l'offrande du jour et sa quantité restent la ressource, à part.
            label: "Almanax du jour",
            detail: `Offrir : ${todayAlmanax.tribute.item.name}`,
            action: "Offrande",
            image: resolveDofusLocalImage("Dolmanax"),
            resourceImage: todayAlmanax.tribute.item.image_urls.icon,
            resourceQty: todayAlmanax.tribute.quantity,
        });
    }
    if (showAvailabilityPrompt) {
        todoItems.push({
            href: `/dashboard/${guildId}/profile?tab=planning`,
            label: "Renseigner mes disponibilités",
            detail: "Aucun créneau renseigné",
            action: "Remplir",
        });
    }

    return (
        <section data-tour="dash-todo" className="animate-in fade-in slide-in-from-top-1 duration-150">
            <div className="da-dash-panel rounded-xl border border-border/60 bg-background/40 p-3.5">
                <div className="flex items-center gap-2 mb-2 px-1">
                    <span className="text-caption font-semibold uppercase tracking-wider text-muted-foreground">Aujourd'hui</span>
                    <span className="flex-1 h-px bg-surface" />
                </div>
                {todoItems.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                        {todoItems.map((item) => (
                            <Link
                                key={item.href + item.label}
                                href={item.href}
                                className="flex min-w-0 flex-1 basis-56 items-center gap-2.5 px-2.5 py-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-surface transition-colors"
                            >
                                {item.image ? (
                                    <div className="relative h-9 w-9 rounded-lg border border-border bg-background flex items-center justify-center overflow-hidden shrink-0">
                                        <NextImage
                                            src={item.image}
                                            alt=""
                                            aria-hidden="true"
                                            fill
                                            className="object-contain p-1"
                                            unoptimized
                                        />
                                    </div>
                                ) : (
                                    <span className="h-1.5 w-1.5 rounded-full bg-success shrink-0" />
                                )}
                                <span className="min-w-0 flex-1">
                                    <span className="block text-body-sm text-foreground truncate">{item.label}</span>
                                    {item.detail && (
                                        <span className="block text-caption text-muted-foreground truncate">{item.detail}</span>
                                    )}
                                </span>
                                {item.resourceImage && (
                                    <span className="flex shrink-0 items-center gap-1 rounded-md border border-border bg-background px-1.5 py-1">
                                        <NextImage
                                            src={item.resourceImage}
                                            alt=""
                                            aria-hidden="true"
                                            width={16}
                                            height={16}
                                            className="object-contain"
                                            unoptimized
                                        />
                                        {item.resourceQty != null && (
                                            <span className="text-caption font-bold tabular-nums text-warning">×{item.resourceQty}</span>
                                        )}
                                    </span>
                                )}
                                <span className="text-label font-medium text-success/80 shrink-0">{item.action}</span>
                            </Link>
                        ))}
                    </div>
                ) : (
                    <p className="px-1 py-2 text-caption text-muted-foreground">
                        Rien d'urgent aujourd'hui — la guilde est au calme.
                    </p>
                )}
            </div>
        </section>
    );
}
