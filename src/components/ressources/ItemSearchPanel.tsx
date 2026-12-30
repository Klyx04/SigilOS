"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Loader2, RotateCcw, Search } from "lucide-react";
import { GameIcon } from "@/components/shared/game-icon";
import { EncyclopediaSelect } from "@/components/ressources/EncyclopediaSelect";
import { cn } from "@/lib/utils";
import { iconVersionOf, withItemImageVersion } from "@/lib/market/item-image";
import { statIconForCharacteristic } from "@/lib/dofus-stat-icons";
import {
    ENCYCLOPEDIA_CATEGORY_LABELS,
    type EncyclopediaCategory,
    type EncyclopediaSort,
} from "@/lib/ressources/encyclopedia-search";
import {
    searchEncyclopediaItems,
    type EncyclopediaFacets,
    type EncyclopediaSearchResult,
} from "@/server/actions/encyclopedia-actions";

const CATEGORIES: EncyclopediaCategory[] = ["all", "equipment", "resources", "consumables", "cosmetics"];

const SORTS: { value: EncyclopediaSort; label: string }[] = [
    { value: "level-desc", label: "Niveau (haut → bas)" },
    { value: "level-asc", label: "Niveau (bas → haut)" },
    { value: "name-asc", label: "Nom (A → Z)" },
    { value: "weight-desc", label: "Poids (lourd → léger)" },
    { value: "price-desc", label: "Prix de base (élevé → bas)" },
    { value: "recent", label: "Mise à jour récente" },
];

const EMPTY_FACETS: EncyclopediaFacets = { types: [], itemSets: [], characteristics: [] };

export function ItemSearchPanel({ guildId }: { guildId?: string }) {
    const [q, setQ] = useState("");
    const [debouncedQ, setDebouncedQ] = useState("");
    const [category, setCategory] = useState<EncyclopediaCategory>("all");
    const [typeName, setTypeName] = useState("");
    const [levelMin, setLevelMin] = useState("");
    const [levelMax, setLevelMax] = useState("");
    const [itemSetId, setItemSetId] = useState("");
    const [characteristicId, setCharacteristicId] = useState("");
    const [hasRecipeOnly, setHasRecipeOnly] = useState(false);
    const [weightMax, setWeightMax] = useState("");
    const [sort, setSort] = useState<EncyclopediaSort>("level-desc");
    const [page, setPage] = useState(1);
    const [result, setResult] = useState<EncyclopediaSearchResult | null>(null);
    const [facets, setFacets] = useState<EncyclopediaFacets>(EMPTY_FACETS);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const requestRef = useRef(0);

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedQ(q), 250);
        return () => clearTimeout(timer);
    }, [q]);

    const filters = useMemo(
        () => ({
            q: debouncedQ,
            category,
            typeName: typeName || null,
            levelMin: levelMin || null,
            levelMax: levelMax || null,
            itemSetId: itemSetId || null,
            characteristicId: characteristicId || null,
            hasRecipeOnly,
            weightMax: weightMax || null,
            sort,
            page,
        }),
        [debouncedQ, category, typeName, levelMin, levelMax, itemSetId, characteristicId, hasRecipeOnly, weightMax, sort, page],
    );

    const load = useCallback(async () => {
        if (!guildId) {
            setLoading(false);
            setError("Guilde introuvable");
            return;
        }
        const requestId = ++requestRef.current;
        setLoading(true);
        setError(null);
        try {
            const res = await searchEncyclopediaItems(guildId, filters);
            // Course de réponses : seule la requête la plus récente peut écrire le résultat.
            if (requestId !== requestRef.current) return;
            if (!res.success || !res.data) {
                setError(res.error || "Recherche indisponible");
                return;
            }
            setResult(res.data);
            setFacets(res.data.facets);
        } catch {
            if (requestId === requestRef.current) setError("Recherche indisponible");
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [guildId, filters]);

    useEffect(() => {
        void load();
    }, [load]);

    function resetFilters() {
        setQ("");
        setCategory("all");
        setTypeName("");
        setLevelMin("");
        setLevelMax("");
        setItemSetId("");
        setCharacteristicId("");
        setHasRecipeOnly(false);
        setWeightMax("");
        setSort("level-desc");
        setPage(1);
    }

    const activeFilters =
        (q.trim() ? 1 : 0) +
        (category !== "all" ? 1 : 0) +
        (typeName ? 1 : 0) +
        (levelMin || levelMax ? 1 : 0) +
        (itemSetId ? 1 : 0) +
        (characteristicId ? 1 : 0) +
        (hasRecipeOnly ? 1 : 0) +
        (weightMax ? 1 : 0);

    const items = result?.items ?? [];

    return (
        <div className="da-encyclo space-y-4">
            <div className="da-encyclo-panel p-3 sm:p-4" aria-label="Filtres de l'encyclopédie">
                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
                    <div className="relative min-w-0 flex-1">
                        <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                        <label htmlFor="encyclo-search" className="sr-only">
                            Rechercher un objet
                        </label>
                        <input
                            id="encyclo-search"
                            type="search"
                            value={q}
                            onChange={(e) => {
                                setQ(e.target.value);
                                setPage(1);
                            }}
                            placeholder="Rechercher un objet, une arme, une ressource…"
                            className="da-encyclo-input h-11 w-full pl-10 pr-3"
                        />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="hidden text-caption text-muted-foreground xl:inline">Trier par</span>
                        <div className="w-full min-w-[13rem] sm:w-60">
                            <EncyclopediaSelect
                                id="encyclo-sort"
                                value={sort}
                                onChange={(next) => {
                                    setSort(next as EncyclopediaSort);
                                    setPage(1);
                                }}
                                options={SORTS.map((option) => ({ value: option.value, label: option.label }))}
                                placeholder="Trier par"
                                ariaLabel="Trier par"
                            />
                        </div>
                        {activeFilters > 0 && (
                            <button type="button" onClick={resetFilters} className="da-encyclo-btn h-11 gap-1.5">
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                Réinitialiser
                            </button>
                        )}
                    </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Catégorie">
                    {CATEGORIES.map((cat) => (
                        <button
                            key={cat}
                            type="button"
                            onClick={() => {
                                setCategory(cat);
                                setPage(1);
                            }}
                            aria-pressed={category === cat}
                            className={cn("da-encyclo-chip", category === cat && "da-encyclo-chip-active")}
                        >
                            {ENCYCLOPEDIA_CATEGORY_LABELS[cat]}
                        </button>
                    ))}
                </div>

                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                    <div className="da-encyclo-field">
                        <span>Type</span>
                        <EncyclopediaSelect
                            id="encyclo-type"
                            value={typeName}
                            onChange={(next) => {
                                setTypeName(next);
                                setPage(1);
                            }}
                            options={[
                                { value: "", label: "Tous les types" },
                                ...facets.types.map((type) => ({ value: type.name, label: type.name, hint: String(type.count) })),
                            ]}
                            placeholder="Tous les types"
                            ariaLabel="Type"
                            searchable
                            searchPlaceholder="Rechercher un type…"
                        />
                    </div>

                    <div className="da-encyclo-field">
                        <span>Panoplie</span>
                        <EncyclopediaSelect
                            id="encyclo-sets"
                            value={itemSetId}
                            onChange={(next) => {
                                setItemSetId(next);
                                setPage(1);
                            }}
                            options={[
                                { value: "", label: "Toutes les panoplies" },
                                ...facets.itemSets.map((set) => ({
                                    value: String(set.id),
                                    label: set.name,
                                    icons: set.icons,
                                })),
                            ]}
                            placeholder="Toutes les panoplies"
                            ariaLabel="Panoplie"
                            searchable
                            searchPlaceholder="Rechercher une panoplie…"
                        />
                    </div>

                    <div className="da-encyclo-field">
                        <span>Caractéristique</span>
                        <EncyclopediaSelect
                            id="encyclo-characteristic"
                            value={characteristicId}
                            onChange={(next) => {
                                setCharacteristicId(next);
                                setPage(1);
                            }}
                            options={[
                                { value: "", label: "Toutes" },
                                ...facets.characteristics.map((characteristic) => ({
                                    value: String(characteristic.id),
                                    label: characteristic.name,
                                    icon: statIconForCharacteristic(characteristic),
                                })),
                            ]}
                            placeholder="Toutes"
                            ariaLabel="Caractéristique"
                            searchable
                            searchPlaceholder="Rechercher une caractéristique…"
                        />
                    </div>

                    <div className="da-encyclo-field">
                        <span>Niveau</span>
                        <div className="flex items-center gap-1.5">
                            <input
                                type="number"
                                min={1}
                                max={200}
                                value={levelMin}
                                onChange={(e) => {
                                    setLevelMin(e.target.value);
                                    setPage(1);
                                }}
                                placeholder="Niveau min"
                                aria-label="Niveau min"
                                className="da-encyclo-number"
                            />
                            <span className="text-muted-foreground">–</span>
                            <input
                                type="number"
                                min={1}
                                max={200}
                                value={levelMax}
                                onChange={(e) => {
                                    setLevelMax(e.target.value);
                                    setPage(1);
                                }}
                                placeholder="Niveau max"
                                aria-label="Niveau max"
                                className="da-encyclo-number"
                            />
                        </div>
                    </div>

                    <label className="da-encyclo-field">
                        <span>Poids max (pods)</span>
                        <input
                            type="number"
                            min={0}
                            max={10000}
                            value={weightMax}
                            onChange={(e) => {
                                setWeightMax(e.target.value);
                                setPage(1);
                            }}
                            placeholder="Poids max"
                            aria-label="Poids max"
                            className="da-encyclo-number w-full"
                        />
                    </label>

                    <label className="da-encyclo-field justify-end">
                        <span className="sr-only">Recette uniquement</span>
                        <span className="inline-flex h-10 cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                            <input
                                type="checkbox"
                                checked={hasRecipeOnly}
                                onChange={(e) => {
                                    setHasRecipeOnly(e.target.checked);
                                    setPage(1);
                                }}
                                className="h-4 w-4 accent-[var(--da-acc)]"
                            />
                            Recette uniquement
                        </span>
                    </label>
                </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <p className="text-sm text-muted-foreground">
                    {loading ? (
                        <span className="inline-flex items-center gap-2">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            Recherche dans le catalogue local…
                        </span>
                    ) : (
                        <>
                            <span className="reg-mono text-foreground">{result?.total ?? 0}</span> objet{(result?.total ?? 0) > 1 ? "s" : ""} trouvé{(result?.total ?? 0) > 1 ? "s" : ""}
                            {result && result.totalPages > 1 && (
                                <span className="text-caption"> · page {result.page}/{result.totalPages}</span>
                            )}
                        </>
                    )}
                </p>
                <span className="text-caption text-muted-foreground">Source locale · zéro appel réseau</span>
            </div>

            {error ? (
                <div className="da-encyclo-panel p-6 text-center text-sm text-danger">{error}</div>
            ) : items.length === 0 && !loading ? (
                <div className="da-encyclo-panel p-8 text-center">
                    <GameIcon src="dofus.png" className="mx-auto h-8 w-8 opacity-60" />
                    <p className="mt-2 text-sm font-semibold text-foreground">Aucun objet trouvé</p>
                    <p className="mt-1 text-xs text-muted-foreground">Élargis les filtres ou essaie un autre terme.</p>
                </div>
            ) : (
                <div className="da-encyclo-grid">
                    {items.map((item) => (
                        <Link
                            key={item.ankamaId}
                            href={`/dashboard/${guildId}/ressources/encyclopedie/${item.ankamaId}`}
                            className="da-encyclo-card group"
                        >
                            <span className="da-encyclo-card-icon">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                    src={withItemImageVersion(item.iconUrl, iconVersionOf(item.updatedAt)) ?? item.iconUrl}
                                    alt=""
                                    loading="lazy"
                                    decoding="async"
                                    className="h-11 w-11 object-contain"
                                    onError={(event) => {
                                        const img = event.currentTarget;
                                        if (!img.dataset.fallback) {
                                            img.dataset.fallback = "1";
                                            img.src = "/assets/dofus/game-icons/dofus.png";
                                        }
                                    }}
                                />
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-2">
                                    <span className="truncate text-sm font-semibold text-foreground">{item.name}</span>
                                    {item.hasRecipe && (
                                        <GameIcon src="hammer.png" className="h-3.5 w-3.5 shrink-0 opacity-70" />
                                    )}
                                </span>
                                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-muted-foreground">
                                    <span>Niv. {item.level}</span>
                                    <span>· {item.typeName}</span>
                                    {item.realWeight != null && <span>· {item.realWeight} pods</span>}
                                    {item.itemSetName && <span className="truncate">· {item.itemSetName}</span>}
                                </span>
                                <span className="da-encyclo-link mt-1 inline-flex items-center gap-1 text-caption">
                                    Voir la fiche
                                    <ChevronRight className="h-3 w-3" aria-hidden="true" />
                                </span>
                            </span>
                        </Link>
                    ))}
                </div>
            )}

            {result && result.totalPages > 1 && (
                <div className="flex items-center justify-center gap-2">
                    <button
                        type="button"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={page <= 1 || loading}
                        className="da-encyclo-btn h-10 gap-1"
                        aria-label="Page précédente"
                    >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        Précédent
                    </button>
                    <span className="reg-mono px-2 text-xs text-muted-foreground">
                        {result.page} / {result.totalPages}
                    </span>
                    <button
                        type="button"
                        onClick={() => setPage((p) => Math.min(result.totalPages, p + 1))}
                        disabled={page >= result.totalPages || loading}
                        className="da-encyclo-btn h-10 gap-1"
                        aria-label="Page suivante"
                    >
                        Suivant
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                </div>
            )}
        </div>
    );
}
