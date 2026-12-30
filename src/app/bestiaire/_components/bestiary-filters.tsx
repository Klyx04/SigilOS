"use client";

/**
 * Barre de filtres du catalogue `/bestiaire` V2 — **sans données de monstres**.
 *
 * Elle ne reçoit que les paramètres d'URL courants et pousse une nouvelle URL au routeur
 * (navigation serveur) : la page reste rendue côté serveur (données cachées 1 h) et aucune
 * liste de 4 400 créatures ne transite dans le payload client.
 */
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { RotateCcw, Search } from "lucide-react";
import { FilterDropdown } from "@/components/ui/filter-dropdown";
import { MonsterFamilyFilter } from "@/components/succes/MonsterFamilyFilter";
import { ALL_LEVELS_ID, BOSS_LEVEL_BRACKETS } from "@/lib/level-brackets";
import {
    DEFAULT_BESTIARY_CATALOG_PARAMS,
    buildBestiaryCatalogHref,
    buildBestiaryCatalogSearchParams,
    type BestiaryCatalogParams,
    type BestiarySort,
} from "@/lib/bestiary-catalog";

export interface BestiaryFiltersLabels {
    viewCreatures: string;
    viewFamilies: string;
    searchPlaceholder: string;
    sortLabel: string;
    sortName: string;
    sortLevelAsc: string;
    sortLevelDesc: string;
    documentedOnly: string;
    reset: string;
    allLevels: string;
    levelRange: string;
    familyAria: string;
    clearSearch: string;
}

export function BestiaryFilters({
    params,
    labels,
    locale = "fr",
}: {
    params: BestiaryCatalogParams;
    labels: BestiaryFiltersLabels;
    locale?: string;
}) {
    const fr = locale !== "en";
    const router = useRouter();
    const pathname = usePathname();
    const [query, setQuery] = useState(params.q);

    useEffect(() => {
        setQuery(params.q);
    }, [params.q]);

    const navigate = (next: BestiaryCatalogParams) => {
        const current =
            typeof window !== "undefined"
                ? new URLSearchParams(window.location.search)
                : new URLSearchParams();
        const synced = buildBestiaryCatalogSearchParams(next, current);
        const href = buildBestiaryCatalogHref(next);
        const queryString = synced.toString();
        router.replace(queryString ? `${pathname}?${queryString}` : (href.split("?")[0] || pathname), {
            scroll: false,
        });
    };

    const patch = (part: Partial<Omit<BestiaryCatalogParams, "page">>) => {
        navigate({ ...params, ...part, page: 1 });
    };

    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        patch({ q: query });
    };

    const levelOptions = BOSS_LEVEL_BRACKETS.map((bracket) => ({
        value: bracket.id,
        label:
            bracket.id === ALL_LEVELS_ID
                ? labels.allLevels
                : labels.levelRange
                      .replace("{min}", String(bracket.min))
                      .replace("{max}", String(bracket.max)),
    }));

    const sortOptions: Array<{ value: BestiarySort; label: string }> = [
        { value: "nom", label: labels.sortName },
        { value: "niveau-asc", label: labels.sortLevelAsc },
        { value: "niveau-desc", label: labels.sortLevelDesc },
    ];

    const reset = () => {
        navigate({ ...DEFAULT_BESTIARY_CATALOG_PARAMS, vue: params.vue });
    };

    const creaturesHref = buildBestiaryCatalogHref({ ...params, vue: "creatures", page: 1 });
    const familiesHref = buildBestiaryCatalogHref({ ...params, vue: "familles", page: 1 });

    return (
        <div className="da-bestiaire-filters space-y-3">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={fr ? "Vue du bestiaire" : "Bestiary view"}>
                <Link
                    href={creaturesHref}
                    aria-current={params.vue === "creatures" ? "page" : undefined}
                    className="da-bestiaire-view-tab inline-flex min-h-9 items-center gap-1.5 px-3 text-xs font-semibold"
                >
                    {labels.viewCreatures}
                </Link>
                <Link
                    href={familiesHref}
                    aria-current={params.vue === "familles" ? "page" : undefined}
                    className="da-bestiaire-view-tab inline-flex min-h-9 items-center gap-1.5 px-3 text-xs font-semibold"
                >
                    {labels.viewFamilies}
                </Link>
            </div>

            <form
                onSubmit={onSubmit}
                className="da-public-filterbar relative z-30 flex flex-col gap-3 p-3 lg:flex-row lg:items-center"
            >
                <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={labels.searchPlaceholder}
                        aria-label={labels.searchPlaceholder}
                        className="da-public-input h-11 w-full pl-10 pr-4"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <MonsterFamilyFilter
                        value={params.famille}
                        onChange={(value) => patch({ famille: value })}
                        locale={fr ? "fr" : "en"}
                    />
                    <FilterDropdown
                        value={params.niveau}
                        onChange={(value) => patch({ niveau: value })}
                        options={levelOptions}
                        ariaLabel={fr ? "Filtrer par tranche de niveau" : "Filter by level range"}
                    />
                    {params.vue === "creatures" && (
                        <FilterDropdown
                            value={params.tri}
                            onChange={(value) => patch({ tri: value as BestiarySort })}
                            options={sortOptions}
                            ariaLabel={labels.sortLabel}
                            align="right"
                        />
                    )}
                    <button
                        type="button"
                        onClick={() => patch({ documentees: !params.documentees })}
                        aria-pressed={params.documentees}
                        className="da-bestiaire-chip inline-flex min-h-11 items-center px-3 text-xs font-semibold"
                    >
                        {labels.documentedOnly}
                    </button>
                    <button
                        type="submit"
                        className="da-bestiaire-reset inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold"
                    >
                        <Search className="h-3.5 w-3.5" />
                        {fr ? "Chercher" : "Search"}
                    </button>
                    <button
                        type="button"
                        onClick={reset}
                        className="da-bestiaire-reset inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold"
                    >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {labels.reset}
                    </button>
                </div>
            </form>
        </div>
    );
}
