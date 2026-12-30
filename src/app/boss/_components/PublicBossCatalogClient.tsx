"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, RotateCcw, Search } from "lucide-react";
import { FilterDropdown } from "@/components/ui/filter-dropdown";
import { resolveMonsterDisplayImageUrl } from "@/lib/dofus-image-url";
import { useI18n } from "@/lib/i18n/client";
import { ALL_LEVELS_ID, BOSS_LEVEL_BRACKETS } from "@/lib/level-brackets";
import {
    BOSS_CATALOG_PAGE_SIZE,
    DEFAULT_BOSS_CATALOG_PARAMS,
    buildBossCatalogHref,
    buildBossCatalogSearchParams,
    filterBossCatalog,
    getBossTypeCounts,
    paginateBossCatalog,
    type BossCatalogItem,
    type BossCatalogParams,
    type BossCatalogSort,
    type BossCatalogType,
} from "@/lib/boss-catalog";

interface PublicBossCatalogClientProps {
    bosses: BossCatalogItem[];
    initialParams: BossCatalogParams;
}

/**
 * Catalogue public `/boss` V2 — **Boss & Donjons uniquement**.
 *
 * Le filtrage, le tri et la pagination (48 cartes/page) tournent en mémoire sur le catalogue
 * compact transmis par la page : zéro appel serveur par frappe. L'URL est synchronisée via
 * `history.replaceState` (pas de navigation RSC) pour rester partageable et reproductible.
 */
export function PublicBossCatalogClient({
    bosses,
    initialParams,
}: PublicBossCatalogClientProps) {
    const { t } = useI18n();
    const catalog = t.bossPage.catalog;
    const [params, setParams] = useState<BossCatalogParams>(initialParams);

    const typeCounts = useMemo(() => getBossTypeCounts(bosses), [bosses]);
    const filteredBosses = useMemo(() => filterBossCatalog(bosses, params), [bosses, params]);
    const pagination = useMemo(
        () => paginateBossCatalog(filteredBosses, params.page),
        [filteredBosses, params.page],
    );

    const typeLabel = (type: BossCatalogType): string => {
        switch (type) {
            case "boss":
                return catalog.typeBoss;
            case "bounty":
                return catalog.typeBounty;
            case "titan":
                return catalog.typeTitan;
            case "anomalie":
                return catalog.typeAnomaly;
            case "raid":
                return catalog.typeRaid;
        }
    };

    const levelOptions = BOSS_LEVEL_BRACKETS.map((bracket) => ({
        value: bracket.id,
        label:
            bracket.id === ALL_LEVELS_ID
                ? t.bossPage.allLevels
                : t.bossPage.levelRange
                      .replace("{min}", String(bracket.min))
                      .replace("{max}", String(bracket.max)),
    }));

    const sortOptions: Array<{ value: BossCatalogSort; label: string }> = [
        { value: "nom", label: catalog.sortName },
        { value: "niveau-asc", label: catalog.sortLevelAsc },
        { value: "niveau-desc", label: catalog.sortLevelDesc },
    ];

    const updateFilters = (patch: Partial<Omit<BossCatalogParams, "page">>) => {
        setParams((prev) => ({ ...prev, ...patch, page: 1 }));
    };

    const resetFilters = () => {
        setParams({ ...DEFAULT_BOSS_CATALOG_PARAMS });
    };

    /** Synchronise l'URL sans navigation serveur ; `lang` et les autres params restent intacts. */
    useEffect(() => {
        const current = new URLSearchParams(window.location.search);
        const next = buildBossCatalogSearchParams(params, current);
        const query = next.toString();
        const url = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
        window.history.replaceState(null, "", url);
    }, [params]);

    const handlePageClick = (
        event: React.MouseEvent<HTMLAnchorElement>,
        page: number,
    ) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
            return;
        }
        event.preventDefault();
        setParams((prev) => ({ ...prev, page }));
    };

    const firstPosition =
        pagination.total === 0 ? 0 : (pagination.page - 1) * BOSS_CATALOG_PAGE_SIZE + 1;
    const lastPosition =
        firstPosition === 0 ? 0 : firstPosition + pagination.items.length - 1;
    const pages = Array.from({ length: pagination.totalPages }, (_, index) => index + 1);

    return (
        <div className="da-boss-catalog space-y-4">
            {/* ── BARRE DE FILTRES ── */}
            <div className="da-public-filterbar relative z-30 flex flex-col gap-3 p-3 lg:flex-row lg:items-center">
                <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                        type="search"
                        value={params.q}
                        onChange={(event) => updateFilters({ q: event.target.value })}
                        placeholder={t.bossPage.searchPlaceholder}
                        aria-label={t.bossPage.searchPlaceholder}
                        className="da-public-input h-11 w-full pl-10 pr-4"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <FilterDropdown
                        value={params.niveau}
                        onChange={(value) => updateFilters({ niveau: value })}
                        options={levelOptions}
                        ariaLabel={t.bossPage.levelFilterLabel}
                    />
                    <FilterDropdown
                        value={params.tri}
                        onChange={(value) => updateFilters({ tri: value as BossCatalogSort })}
                        options={sortOptions}
                        ariaLabel={catalog.sortLabel}
                        align="right"
                    />
                    <button
                        type="button"
                        onClick={resetFilters}
                        className="da-boss-reset inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold"
                    >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {catalog.reset}
                    </button>
                </div>
            </div>

            {/* ── CHIPS TEXTE PAR TYPE (compteurs réels) ── */}
            <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label={catalog.typeLabel}
            >
                <button
                    type="button"
                    aria-pressed={params.type === "all"}
                    onClick={() => updateFilters({ type: "all" })}
                    className="da-boss-chip inline-flex min-h-9 items-center gap-1.5 px-3 text-xs font-semibold"
                >
                    {catalog.all}
                    <span className="da-boss-chip-count font-mono">{bosses.length}</span>
                </button>
                {typeCounts.map(({ type, count }) => (
                    <button
                        key={type}
                        type="button"
                        aria-pressed={params.type === type}
                        onClick={() => updateFilters({ type })}
                        className="da-boss-chip inline-flex min-h-9 items-center gap-1.5 px-3 text-xs font-semibold"
                    >
                        {typeLabel(type)}
                        <span className="da-boss-chip-count font-mono">{count}</span>
                    </button>
                ))}
            </div>

            {/* ── COMPTEUR + RANG DE PAGE ── */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
                <p>
                    <span className="font-mono text-foreground/90">
                        {catalog.results.replace("{count}", String(pagination.total))}
                    </span>
                    <span className="ml-1.5 opacity-80">{catalog.resultsHint}</span>
                </p>
                <p className="font-mono">
                    {catalog.resultsRange
                        .replace("{from}", String(firstPosition))
                        .replace("{to}", String(lastPosition))
                        .replace("{total}", String(pagination.total))}
                </p>
            </div>

            {/* ── CARTES ── */}
            {pagination.items.length === 0 ? (
                <div className="da-public-empty p-8 text-center text-xs text-muted-foreground">
                    {t.bossPage.noResults}
                </div>
            ) : (
                <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
                    {pagination.items.map((boss) => {
                        const bossName = boss.bossName || boss.name;
                        const dungeonName = boss.name;
                        // Seules les entités dont `dofusdbId` EST un id de monstre passent au proxy :
                        // un donjon/raid porte un id de donjon, jamais celui du boss.
                        const monsterEntityId =
                            boss.dofusdbId && (boss.type === "titan" || boss.type === "bounty")
                                ? boss.dofusdbId
                                : null;
                        const src =
                            resolveMonsterDisplayImageUrl(boss.imageUrl, null) ??
                            (monsterEntityId
                                ? `/api/assets-dofus/monsters/${monsterEntityId}`
                                : null);

                        return (
                            <Link
                                key={boss.id}
                                href={`/boss/${boss.slug ?? boss.id}`}
                                className="da-public-card da-boss-card group flex min-w-0 items-center gap-2.5 p-2.5"
                            >
                                <div className="da-boss-card-art flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden sm:h-20 sm:w-20">
                                    <img
                                        src={src ?? "/assets/dofus/icons/boss.png"}
                                        alt={bossName}
                                        width={80}
                                        height={80}
                                        loading="lazy"
                                        decoding="async"
                                        className="h-full w-full object-contain"
                                        onError={(event) => {
                                            event.currentTarget.onerror = null;
                                            event.currentTarget.src = "/assets/dofus/icons/boss.png";
                                        }}
                                    />
                                </div>

                                <div className="min-w-0 flex-1">
                                    <h3 className="line-clamp-2 break-words text-[13px] font-semibold text-foreground transition-colors group-hover:text-warning">
                                        {bossName}
                                    </h3>
                                    <p className="line-clamp-1 text-[11px] text-muted-foreground">
                                        {dungeonName}
                                    </p>
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                        <span className="da-boss-card-level font-mono">
                                            {t.bossPage.levelShort} {boss.level}
                                        </span>
                                        <span className="da-boss-card-type">
                                            {typeLabel(boss.type)}
                                        </span>
                                    </div>
                                    <span className="mt-1 inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-muted-foreground transition-colors group-hover:text-warning">
                                        {t.bossPage.tacticalSheet}
                                        <ArrowRight className="h-3 w-3" />
                                    </span>
                                </div>
                            </Link>
                        );
                    })}
                </div>
            )}

            {/* ── PAGINATION ── */}
            {pagination.totalPages > 1 && (
                <nav
                    className="da-boss-pagination flex flex-wrap items-center justify-center gap-1.5 pt-1"
                    aria-label={catalog.pageLabel}
                >
                    <Link
                        href={buildBossCatalogHref({
                            ...params,
                            page: Math.max(1, pagination.page - 1),
                        })}
                        aria-label={catalog.previous}
                        aria-disabled={pagination.page <= 1}
                        onClick={(event) => {
                            if (pagination.page <= 1) {
                                event.preventDefault();
                                return;
                            }
                            handlePageClick(event, pagination.page - 1);
                        }}
                        className="da-boss-page-link inline-flex min-h-10 items-center gap-1 px-2.5 text-xs font-semibold"
                    >
                        <ChevronLeft className="h-3.5 w-3.5" />
                    </Link>
                    {pages.map((page) => (
                        <Link
                            key={page}
                            href={buildBossCatalogHref({ ...params, page })}
                            aria-current={page === pagination.page ? "page" : undefined}
                            onClick={(event) => handlePageClick(event, page)}
                            className="da-boss-page-link inline-flex min-h-10 min-w-10 items-center justify-center px-2.5 font-mono text-xs font-semibold"
                        >
                            {page}
                        </Link>
                    ))}
                    <Link
                        href={buildBossCatalogHref({
                            ...params,
                            page: Math.min(pagination.totalPages, pagination.page + 1),
                        })}
                        aria-label={catalog.next}
                        aria-disabled={pagination.page >= pagination.totalPages}
                        onClick={(event) => {
                            if (pagination.page >= pagination.totalPages) {
                                event.preventDefault();
                                return;
                            }
                            handlePageClick(event, pagination.page + 1);
                        }}
                        className="da-boss-page-link inline-flex min-h-10 items-center gap-1 px-2.5 text-xs font-semibold"
                    >
                        <ChevronRight className="h-3.5 w-3.5" />
                    </Link>
                </nav>
            )}

            <p className="px-1 text-center text-[11px] text-muted-foreground">
                {catalog.pageOf
                    .replace("{page}", String(pagination.page))
                    .replace("{total}", String(pagination.totalPages))}{" "}
                · {catalog.scopeNote}
            </p>
        </div>
    );
}
