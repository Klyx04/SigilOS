"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, X, Sparkles, ArrowRight, Filter } from "lucide-react";
import type { BestiaryHubResponse } from "@/server/actions/game-data-actions";
import { monsterSpriteUrl } from "@/lib/monster-fiche";
import { FilterDropdown } from "@/components/ui/filter-dropdown";
import { MonsterFamilyFilter } from "@/components/succes/MonsterFamilyFilter";
import {
    ALL_LEVELS_ID,
    BOSS_LEVEL_BRACKETS,
    findLevelBracket,
    matchesLevelBracket,
} from "@/lib/level-brackets";

interface BestiaryHubClientProps {
    hub: BestiaryHubResponse;
    labels: {
        searchPlaceholder: string;
        otherFamily: string;
        familyFiches: string;
        levelShort: string;
        empty: string;
        noResults: string;
    };
    locale?: string;
}

const FAMILIES_PER_PAGE = 12;
const MONSTERS_PER_PAGE = 24;
const FAMILY_MONSTERS_PREVIEW = 8;

/**
 * Sprite paresseux : l'image n'est demandée au proxy qu'à l'approche du viewport
 * (IntersectionObserver + marge 240 px). Les milliers de sprites hors écran du sommaire ne
 * génèrent plus autant de requêtes au chargement (lot D 27/12/2026, perf publique).
 */
function LazySprite({
    src,
    alt = "",
    width,
    height,
    className,
}: {
    src: string;
    alt?: string;
    width: number;
    height: number;
    className?: string;
}) {
    const ref = useRef<HTMLImageElement | null>(null);
    const [shouldLoad, setShouldLoad] = useState(false);
    useEffect(() => {
        setShouldLoad(false);
        const el = ref.current;
        if (!el) return;
        if (typeof IntersectionObserver === "undefined") {
            setShouldLoad(true);
            return;
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setShouldLoad(true);
                    observer.disconnect();
                }
            },
            { rootMargin: "240px" }
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [src]);
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            ref={ref}
            src={shouldLoad ? src : undefined}
            data-src={src}
            alt={alt}
            width={width}
            height={height}
            decoding="async"
            loading="lazy"
            fetchPriority="low"
            className={className}
        />
    );
}

export function BestiaryHubClient({ hub, labels, locale = "fr" }: BestiaryHubClientProps) {
    const fr = locale !== "en";
    const router = useRouter();
    const [searchQuery, setSearchQuery] = useState("");
    const [monsterFamilyId, setMonsterFamilyId] = useState<number | null>(null);
    const [selectedLevelId, setSelectedLevelId] = useState<string>(ALL_LEVELS_ID);
    const [visibleFamiliesCount, setVisibleFamiliesCount] = useState(FAMILIES_PER_PAGE);
    const [visibleMonstersCount, setVisibleMonstersCount] = useState(MONSTERS_PER_PAGE);
    const [expandedFamilies, setExpandedFamilies] = useState<Record<number, boolean>>({});
    const levelBracket = useMemo(() => findLevelBracket(selectedLevelId), [selectedLevelId]);
    const levelOptions = useMemo(
        () => [
            { value: ALL_LEVELS_ID, label: fr ? "Tous les niveaux" : "All levels", icon: null },
            ...BOSS_LEVEL_BRACKETS.filter((bracket) => bracket.id !== ALL_LEVELS_ID).map((bracket) => ({
                value: bracket.id,
                label: fr ? `Niv. ${bracket.min} — ${bracket.max}` : `Lvl ${bracket.min} — ${bracket.max}`,
                icon: null,
            })),
        ],
        [fr]
    );

    const cleanQuery = searchQuery.trim().toLowerCase();

    // Filtered data
    const { filteredFamilies, matchedMonsters } = useMemo(() => {
        if (!cleanQuery) {
            let families = hub.families.map((family) => ({
                ...family,
                monsters: family.monsters.filter((monster) =>
                    matchesLevelBracket(monster.level, levelBracket)
                ),
            })).filter((family) => family.monsters.length > 0);
            if (monsterFamilyId !== null) {
                families = families.filter((family) => family.raceId === monsterFamilyId);
            }
            return { filteredFamilies: families, matchedMonsters: [] };
        }

        // When search is active, find all matching monsters across families
        const matches: Array<{
            monsterId: number;
            name: string;
            slug: string;
            level: number;
            indexable: boolean;
            familyName: string;
            superRaceName?: string | null;
        }> = [];

        const matchingFamilies: typeof hub.families = [];

        for (const family of hub.families) {
            if (monsterFamilyId !== null && family.raceId !== monsterFamilyId) {
                continue;
            }

            const familyNameMatch = (family.name || "").toLowerCase().includes(cleanQuery);
            const monstersMatching = family.monsters.filter(
                (m) =>
                    matchesLevelBracket(m.level, levelBracket) &&
                    (m.name.toLowerCase().includes(cleanQuery) || familyNameMatch)
            );

            if (monstersMatching.length > 0) {
                matchingFamilies.push({
                    ...family,
                    monsters: monstersMatching,
                });

                for (const m of monstersMatching) {
                    matches.push({
                        ...m,
                        familyName: family.name ?? labels.otherFamily,
                        superRaceName: family.superRaceName,
                    });
                }
            }
        }

        return { filteredFamilies: matchingFamilies, matchedMonsters: matches };
    }, [hub.families, cleanQuery, monsterFamilyId, labels.otherFamily, levelBracket]);

    const isSearching = cleanQuery.length > 0;

    return (
        <div className="da-bestiaire-hub space-y-6">
            {/* Search and Filters Bar */}
            <div className="da-public-filterbar p-4 rounded-xl border border-border bg-surface/50 backdrop-blur-md space-y-3 shadow-xs">
                <div className="flex flex-col sm:flex-row gap-3">
                    {/* Search Input */}
                    <div className="relative flex-1">
                        <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setVisibleMonstersCount(MONSTERS_PER_PAGE);
                            }}
                            placeholder={labels.searchPlaceholder}
                            className="da-public-input w-full h-10 pl-10 pr-9 rounded-lg bg-background/80 border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-border-strong transition-colors"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery("")}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                                aria-label="Effacer la recherche"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>

                    {/* Filtres alignés sur l'interne : famille (dropdown groupé) + niveau */}
                    <MonsterFamilyFilter
                        value={monsterFamilyId}
                        onChange={(value) => {
                            setMonsterFamilyId(value);
                            setVisibleFamiliesCount(FAMILIES_PER_PAGE);
                            setVisibleMonstersCount(MONSTERS_PER_PAGE);
                        }}
                        locale={fr ? "fr" : "en"}
                    />
                    <FilterDropdown
                        value={selectedLevelId}
                        onChange={(value) => {
                            setSelectedLevelId(value);
                            setVisibleFamiliesCount(FAMILIES_PER_PAGE);
                            setVisibleMonstersCount(MONSTERS_PER_PAGE);
                        }}
                        options={levelOptions}
                        ariaLabel={fr ? "Filtrer par tranche de niveau" : "Filter by level range"}
                        align="right"
                    />

                    {/* Result counter */}
                    <div className="flex items-center px-3 py-2 rounded-lg bg-background/50 border border-border text-xs text-muted-foreground shrink-0 font-medium">
                        {isSearching ? (
                            <span>{matchedMonsters.length} monstre{matchedMonsters.length > 1 ? "s" : ""} trouvé{matchedMonsters.length > 1 ? "s" : ""}</span>
                        ) : (
                            <span>{filteredFamilies.length} famille{filteredFamilies.length > 1 ? "s" : ""}</span>
                        )}
                    </div>
                </div>
            </div>

            {/* Content: Search flat view vs Families grouped view */}
            {isSearching ? (
                /* Flat monster list when searching */
                matchedMonsters.length > 0 ? (
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                            {matchedMonsters.slice(0, visibleMonstersCount).map((monster) => {
                                const sprite = monsterSpriteUrl(monster.monsterId);
                                const cardClass = "da-public-card flex items-center gap-2.5 rounded-xl border border-border bg-surface/50 hover:bg-surface hover:border-border-strong p-2.5 transition-colors group";
                                const content = (
                                    <>
                                        {sprite ? (
                                            <LazySprite
                                                src={sprite}
                                                alt=""
                                                width={30}
                                                height={30}
                                                className="h-8 w-8 shrink-0 object-contain"
                                            />
                                        ) : null}
                                        <div className="min-w-0 flex-1">
                                            <span className="block truncate text-xs font-semibold text-foreground group-hover:text-foreground">
                                                {monster.name}
                                            </span>
                                            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                                                {monster.level > 0 && (
                                                    <span className="font-mono">
                                                        {labels.levelShort} {monster.level}
                                                    </span>
                                                )}
                                                <span className="truncate opacity-75">· {monster.familyName}</span>
                                            </div>
                                        </div>
                                    </>
                                );
                                // Fiches non documentées (noindex) : bouton + navigation JS, aucun <a href>
                                // crawlable ; rendu identique pour l'utilisateur et pour Googlebot.
                                return monster.indexable === false ? (
                                    <button
                                        key={monster.slug}
                                        type="button"
                                        onClick={() => router.push(`/bestiaire/${monster.slug}`)}
                                        className={`${cardClass} w-full text-left cursor-pointer`}
                                    >
                                        {content}
                                    </button>
                                ) : (
                                    <Link key={monster.slug} href={`/bestiaire/${monster.slug}`} className={cardClass}>
                                        {content}
                                    </Link>
                                );
                            })}
                        </div>

                        {visibleMonstersCount < matchedMonsters.length && (
                            <div className="text-center pt-2">
                                <button
                                    type="button"
                                    onClick={() => setVisibleMonstersCount(prev => prev + MONSTERS_PER_PAGE)}
                                    className="da-btn da-public-more px-4 py-2 rounded-lg bg-surface border border-border hover:border-border-strong text-xs font-semibold text-foreground cursor-pointer transition-colors"
                                >
                                    Afficher plus ({matchedMonsters.length - visibleMonstersCount} restants)
                                </button>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="p-12 text-center border border-dashed border-border rounded-xl bg-surface/20 space-y-2">
                        <p className="text-sm font-semibold text-foreground">{labels.noResults}</p>
                        <p className="text-xs text-muted-foreground">Aucun monstre ne correspond à &laquo;&nbsp;{searchQuery}&nbsp;&raquo;</p>
                        <button
                            type="button"
                            onClick={() => setSearchQuery("")}
                            className="mt-2 text-xs font-semibold text-warning hover:underline cursor-pointer"
                        >
                            Effacer la recherche
                        </button>
                    </div>
                )
            ) : (
                /* Grouped Families View */
                filteredFamilies.length > 0 ? (
                    <div className="space-y-5">
                        {filteredFamilies.slice(0, visibleFamiliesCount).map((family) => {
                            const familyExpanded = expandedFamilies[family.raceId] === true;
                            // Plafond SEO inchangé : 12 espèces non indexables max par famille ;
                            // les fiches indexables restent liées dans la liste complète.
                            let nonIndexableSeen = 0;
                            const cappedFamilyMonsters = family.monsters.filter((monster) => {
                                const indexable = monster.indexable !== false;
                                if (!indexable) {
                                    nonIndexableSeen += 1;
                                    return nonIndexableSeen <= 12;
                                }
                                return true;
                            });
                            // Plafond visuel par famille (toutes espèces confondues) : 12 familles × 8
                            // cartes au lieu de ~770 cartes au premier rendu public.
                            const visibleFamilyMonsters = familyExpanded
                                ? cappedFamilyMonsters
                                : cappedFamilyMonsters.slice(0, FAMILY_MONSTERS_PREVIEW);
                            const hiddenInFamily = cappedFamilyMonsters.length - visibleFamilyMonsters.length;
                            return (
                            <section
                                key={family.raceId}
                                className="da-public-panel rounded-xl border border-border bg-surface/30 p-4 sm:p-5 space-y-3"
                                style={{ contentVisibility: "auto", containIntrinsicSize: "auto 400px" }}
                            >
                                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/50 pb-2.5">
                                    <div className="flex items-center gap-2">
                                        <h2 className="text-sm sm:text-base font-bold text-foreground">
                                            {family.name ?? labels.otherFamily}
                                        </h2>
                                        {family.superRaceName && (
                                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                                                <Sparkles className="w-3 h-3 text-muted-foreground" />
                                                {family.superRaceName}
                                            </span>
                                        )}
                                    </div>
                                    <span className="font-mono text-[11px] text-muted-foreground">
                                        {labels.familyFiches.replace("{count}", String(family.monsters.length))}
                                    </span>
                                </div>

                                <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                                    {visibleFamilyMonsters.map((monster) => {
                                        const sprite = monsterSpriteUrl(monster.monsterId);
                                        const cardClass = "da-public-card flex items-center gap-2 rounded-lg border border-border/80 bg-background/50 hover:bg-surface hover:border-border-strong p-2 transition-colors group";
                                        const content = (
                                            <>
                                                {sprite ? (
                                                    <LazySprite
                                                        src={sprite}
                                                        alt=""
                                                        width={30}
                                                        height={30}
                                                        className="h-7.5 w-7.5 shrink-0 object-contain"
                                                    />
                                                ) : null}
                                                <div className="min-w-0 flex-1">
                                                    <span className="block truncate text-xs font-medium text-foreground group-hover:text-foreground">
                                                        {monster.name}
                                                    </span>
                                                    {monster.level > 0 && (
                                                        <span className="block font-mono text-[10px] text-muted-foreground">
                                                            {labels.levelShort} {monster.level}
                                                        </span>
                                                    )}
                                                </div>
                                            </>
                                        );
                                        return (
                                            <li key={monster.slug}>
                                                {monster.indexable === false ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => router.push(`/bestiaire/${monster.slug}`)}
                                                        className={`${cardClass} w-full text-left cursor-pointer`}
                                                    >
                                                        {content}
                                                    </button>
                                                ) : (
                                                    <Link href={`/bestiaire/${monster.slug}`} className={cardClass}>
                                                        {content}
                                                    </Link>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                                {hiddenInFamily > 0 && (
                                    <div className="pt-1 text-center">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setExpandedFamilies((prev) => ({
                                                    ...prev,
                                                    [family.raceId]: true,
                                                }))
                                            }
                                            className="da-btn inline-flex min-h-11 items-center rounded-lg border border-border bg-background/60 px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-border-strong hover:bg-surface"
                                        >
                                            {fr
                                                ? `Afficher les ${hiddenInFamily} autres espèces`
                                                : `Show ${hiddenInFamily} more species`}
                                        </button>
                                    </div>
                                )}
                            </section>
                            );
                        })}

                        {visibleFamiliesCount < filteredFamilies.length && (
                            <div className="text-center pt-2 pb-6">
                                <button
                                    type="button"
                                    onClick={() => setVisibleFamiliesCount(prev => prev + FAMILIES_PER_PAGE)}
                                    className="da-btn da-public-more px-5 py-2.5 rounded-xl bg-surface border border-border hover:border-border-strong text-xs font-semibold text-foreground cursor-pointer transition-colors shadow-xs"
                                >
                                    Afficher plus de familles ({filteredFamilies.length - visibleFamiliesCount} restantes)
                                </button>
                            </div>
                        )}
                    </div>
                ) : (
                    <p className="rounded-xl border border-border bg-surface/30 p-6 text-sm text-muted-foreground text-center">
                        {labels.empty}
                    </p>
                )
            )}
        </div>
    );
}
