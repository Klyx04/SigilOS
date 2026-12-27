"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Clock, FileText, Search, Tv2 } from "lucide-react";
import { useRaidOverlay } from "@/hooks/use-raid-overlay";
import { cn } from "@/lib/utils";
import { filterGuides, guideTypeCounts, type GuideTypeFilter } from "@/lib/guides-filter";
import type { Guide } from "@/content/guides";

interface GuidesGridProps {
    guides: readonly Guide[];
}

const RAID_GUIDE_CONFIG: Record<string, { raidSlug: "gigalodon" | "jardin-eternel" }> = {
    "raid-gigalodon-dofus-guide": { raidSlug: "gigalodon" },
    "raid-sanctuaire-jardins-eternels-dofus-guide": { raidSlug: "jardin-eternel" },
};

function RaidGuideActions({ slug }: { slug: string }) {
    const config = RAID_GUIDE_CONFIG[slug];
    const { openRaidOverlay } = useRaidOverlay();
    if (!config) return null;
    return (
        <button type="button" onClick={() => openRaidOverlay({ raidSlug: config.raidSlug })} className="da-guide-raid-btn">
            <Tv2 className="h-3.5 w-3.5" aria-hidden="true" />
            Lancer l&apos;overlay
        </button>
    );
}

export type { GuideTypeFilter } from "@/lib/guides-filter";

export function GuidesGrid({ guides }: GuidesGridProps) {
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState<string>("all");
    const [guideType, setGuideType] = useState<GuideTypeFilter>("all");

    const categories = useMemo(() => {
        const set = new Set<string>();
        for (const guide of guides) if (guide.category) set.add(guide.category);
        return [...set].sort((a, b) => a.localeCompare(b, "fr"));
    }, [guides]);

    const types = useMemo(() => guideTypeCounts(guides), [guides]);
    const filtered = useMemo(
        () => filterGuides(guides, { query, category, type: guideType }),
        [guides, query, category, guideType],
    );

    if (guides.length === 0) {
        return (
            <div className="da-ressources-panel p-8 text-center text-sm text-muted-foreground">
                Aucun guide publié pour le moment.
            </div>
        );
    }

    return (
        <div className="da-guide space-y-4">
            <div className="da-ressources-panel space-y-2.5 p-3">
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Rechercher un guide…"
                        aria-label="Rechercher un guide"
                        className="da-guide-input h-10 w-full pl-9 pr-3"
                    />
                </div>
                <div className="flex flex-wrap gap-1.5">
                    {types.length > 1 && (
                        <>
                            <button type="button" onClick={() => setGuideType("all")} aria-pressed={guideType === "all"} className={cn("da-guide-chip", guideType === "all" && "da-guide-chip-active")}>
                                Tous ({guides.length})
                            </button>
                            {types.map(({ type, count }) => (
                                <button key={type} type="button" onClick={() => setGuideType(type)} aria-pressed={guideType === type} className={cn("da-guide-chip", guideType === type && "da-guide-chip-active")}>
                                    {type === "Raid" ? "Raids" : "Guides"} ({count})
                                </button>
                            ))}
                        </>
                    )}
                    {categories.length > 1 && categories.map((cat) => (
                        <button key={cat} type="button" onClick={() => setCategory(category === cat ? "all" : cat)} aria-pressed={category === cat} className={cn("da-guide-chip", category === cat && "da-guide-chip-active")}>
                            {cat}
                        </button>
                    ))}
                </div>
            </div>

            {filtered.length === 0 ? (
                <div className="da-ressources-panel p-8 text-center text-sm text-muted-foreground">
                    Aucun guide ne correspond à ce filtre.
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {filtered.map((guide) => {
                        const href = `/guides/${guide.slug}`;
                        const hasRaid = Boolean(RAID_GUIDE_CONFIG[guide.slug]);
                        return (
                            <article key={guide.slug} className="da-guide-card p-4">
                                <div className="flex items-start gap-3">
                                    {guide.coverImage ? (
                                        <Link href={href} className="da-guide-cover block h-16 w-16 shrink-0 overflow-hidden" tabIndex={-1} aria-hidden="true">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={guide.coverImage} alt="" loading="lazy" width={64} height={64} className="h-full w-full object-cover" />
                                        </Link>
                                    ) : (
                                        <span className="da-guide-cover flex h-16 w-16 shrink-0 items-center justify-center">
                                            <FileText className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                                        </span>
                                    )}
                                    <div className="min-w-0 flex-1">
                                        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
                                            {guide.category && <span className="da-guide-category">{guide.category}</span>}
                                            {guide.readingTime && (
                                                <span className="inline-flex items-center gap-1">
                                                    <Clock className="h-3 w-3" aria-hidden="true" />
                                                    {guide.readingTime}
                                                </span>
                                            )}
                                        </p>
                                        <Link href={href}>
                                            <h3 className="mt-1 text-base font-semibold leading-snug text-foreground">{guide.title}</h3>
                                        </Link>
                                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{guide.description}</p>
                                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                            {hasRaid ? (
                                                <RaidGuideActions slug={guide.slug} />
                                            ) : (
                                                <Link href={href} className="da-guide-link inline-flex items-center gap-1.5 text-xs">
                                                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                                                    Lire le guide
                                                </Link>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
