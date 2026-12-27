import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Bloc de navigation **unique** des surfaces publiques « Encyclopédie » : fiche boss/donjon
 * (`/boss`), bestiaire (`/bestiaire`) et carte du monde (`/carte-du-monde`). Lot D du
 * 27/12/2026 : un seul bloc propre en tête de hub, tokens sémantiques uniquement (aucune
 * couleur en dur), filtres et DA alignés sur le dashboard interne.
 */
export function PublicBestiaryDirectory({
    active,
    locale = "fr",
}: {
    active: "boss" | "bestiary";
    locale?: string;
}) {
    const fr = locale !== "en";
    const items = [
        {
            id: "boss" as const,
            href: "/boss",
            label: fr ? "Boss & Donjons" : "Bosses & Dungeons",
            description: fr
                ? "Fiches tactiques, sorts, résistances et simulation"
                : "Tactical sheets, spells, resistances and simulation",
            iconSrc: "/assets/dofus/icons/boss.png",
        },
        {
            id: "bestiary" as const,
            href: "/bestiaire",
            label: fr ? "Bestiaire" : "Bestiary",
            description: fr
                ? "Monstres par famille, niveau et recherche"
                : "Monsters by family, level and search",
            iconSrc: "/assets/dofus/icons/archimonster.png",
        },
    ];

    return (
        <nav
            aria-label={fr ? "Encyclopédie publique" : "Public encyclopedia"}
            className="da-public-tabs mb-6 grid grid-cols-1 gap-1.5 rounded-xl border border-border bg-surface/40 p-1.5 sm:grid-cols-3"
        >
            {items.map(({ id, href, label, description, iconSrc }) => {
                const isActive = id === active;
                return (
                    <Link
                        key={id}
                        href={href}
                        aria-current={isActive ? "page" : undefined}
                        className={cn(
                            "da-public-tab flex min-w-0 items-center gap-3 rounded-lg border px-3.5 py-3 transition-colors",
                            isActive
                                ? "border-warning/50 bg-warning/10 text-foreground"
                                : "border-transparent bg-background/40 text-muted-foreground hover:border-border hover:bg-surface hover:text-foreground"
                        )}
                    >
                        <span
                            className={cn(
                                "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                                isActive
                                    ? "border-warning/40 bg-background/60 text-warning"
                                    : "border-border bg-background/60 text-muted-foreground"
                            )}
                        >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={iconSrc} alt="" aria-hidden="true" className="h-4 w-4 object-contain" />
                        </span>
                        <span className="min-w-0">
                            <span className="block truncate text-xs font-bold">{label}</span>
                            <span className="block truncate text-[11px] font-medium opacity-80">
                                {description}
                            </span>
                        </span>
                    </Link>
                );
            })}
            <Link
                href="/carte-du-monde"
                className="da-public-tab flex min-w-0 items-center gap-3 rounded-lg border border-transparent bg-background/40 px-3.5 py-3 text-muted-foreground transition-colors hover:border-border hover:bg-surface hover:text-foreground"
            >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background/60">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/assets/dofus/icons/world.png" alt="" aria-hidden="true" className="h-4 w-4 object-contain" />
                </span>
                <span className="min-w-0">
                    <span className="block truncate text-xs font-bold">
                        {fr ? "Carte du monde" : "World map"}
                    </span>
                    <span className="block truncate text-[11px] font-medium opacity-80">
                        {fr ? "Zaaps, donjons, archimonstres et ressources" : "Zaaps, dungeons, archmonsters and resources"}
                    </span>
                </span>
            </Link>
        </nav>
    );
}
