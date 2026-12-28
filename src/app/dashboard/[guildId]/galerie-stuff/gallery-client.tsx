"use client";

import { useState, useCallback, useEffect, useRef, useMemo, useTransition } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Info, Loader2, RefreshCw, Search, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DofusbookPreview } from "@/components/dofus/dofusbook-preview";
import type { DofusbookPreviewData } from "@/lib/dofusbook-utils";
import { DO_TAGS } from "@/lib/dofus-tags";
import { DOFUS_CLASSES } from "@/lib/dofus-assets";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import NextImage from "next/image";
import { getStuffGalleryPage, getSkinGalleryPage, toggleSkinVote, type GalleryBuild, type GallerySkin } from "@/server/actions/gallery-actions";
import { bakeDofusbookFromBrowser } from "@/lib/dofusbook-client-bake";
import { toggleBuildVote } from "@/server/actions/vote-actions";
import { useDebounce } from "@/hooks/use-debounce";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { shareGalleryItemOnDiscord } from "@/server/actions/gallery-actions";
import { ClassFilter, GenderFilter, AdvancedTagFilter, TagWithIcons, getNumericClassId } from "@/components/gallery/gallery-filters";
import { applyVariantsToBuild } from "@/lib/dofus-variant-utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { GalleryBuildCard } from "./gallery-build-card";
import { GallerySkinCard } from "./gallery-skin-card";

const PAGE_SIZE = 24;

interface GalleryClientProps {
    initialBuilds: GalleryBuild[];
    initialTotal: number;
    initialHasMore: boolean;
    initialStuffShareConfigured: boolean;
    initialSkinTotal: number;
    guildId: string;
    currentProfileId?: string;
}

type Tab = "STUFF" | "SKIN";

interface GalleryFilters {
    query: string;
    tags: string[];
    classId: string | null;
    gender: string | null;
    sort: "newest" | "votes";
    tab: Tab;
    source: "dofusbook" | null;
}

export function GalleryClient({
    initialBuilds,
    initialTotal,
    initialHasMore,
    initialStuffShareConfigured,
    initialSkinTotal,
    guildId,
    currentProfileId,
}: GalleryClientProps) {
    const [activeTab, setActiveTab] = useState<Tab>("STUFF");

    const [stuffBuilds, setStuffBuilds] = useState<GalleryBuild[]>(initialBuilds);
    const [stuffTotal, setStuffTotal] = useState(initialTotal);
    const [stuffHasMore, setStuffHasMore] = useState(initialHasMore);
    const [stuffShareConfigured, setStuffShareConfigured] = useState(initialStuffShareConfigured);
    const [stuffPage, setStuffPage] = useState(1);

    const [skinBuilds, setSkinBuilds] = useState<GallerySkin[]>([]);
    const [skinTotal, setSkinTotal] = useState(initialSkinTotal);
    const [skinHasMore, setSkinHasMore] = useState(false);
    const [skinShareConfigured, setSkinShareConfigured] = useState(false);
    const [skinPage, setSkinPage] = useState(1);

    const [searchQuery, setSearchQuery] = useState("");
    const [selectedElement, setSelectedElement] = useState<string | null>(null);
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [selectedClass, setSelectedClass] = useState<string | null>(null);
    const [selectedGender, setSelectedGender] = useState<string | null>(null);
    const [selectedSource, setSelectedSource] = useState<"dofusbook" | null>(null);
    const [sortBy, setSortBy] = useState<"newest" | "votes">("newest");

    const [refreshingIds, setRefreshingIds] = useState<Set<string>>(new Set());
    const [variantViews, setVariantViews] = useState<Set<string>>(new Set());
    const [votingIds, setVotingIds] = useState<Set<string>>(new Set());
    const [sharingIds, setSharingIds] = useState<Set<string>>(new Set());
    const [isLoading, setIsLoading] = useState(false);
    const [, startTransition] = useTransition();
    const [loadError, setLoadError] = useState<string | null>(null);
    const [selectedBuild, setSelectedBuild] = useState<GalleryBuild | null>(null);
    const [selectedSkin, setSelectedSkin] = useState<GallerySkin | null>(null);

    const gridRef = useRef<HTMLDivElement | null>(null);
    const didMountRef = useRef(false);

    const activeTags = useMemo(
        () => (selectedElement ? [selectedElement, ...selectedTags] : selectedTags),
        [selectedElement, selectedTags],
    );
    const activeFilterCount =
        (searchQuery ? 1 : 0) +
        (selectedElement ? 1 : 0) +
        selectedTags.length +
        (selectedClass ? 1 : 0) +
        (selectedGender ? 1 : 0) +
        (selectedSource ? 1 : 0);

    const debouncedSearch = useDebounce(searchQuery, 300);

    const filters = useMemo<GalleryFilters>(() => ({
        query: debouncedSearch,
        tags: activeTags,
        classId: selectedClass,
        gender: selectedGender,
        sort: sortBy,
        tab: activeTab,
        source: selectedSource,
    }), [debouncedSearch, activeTags, selectedClass, selectedGender, sortBy, activeTab, selectedSource]);

    const loadPage = useCallback(async (page: number, f: GalleryFilters) => {
        setIsLoading(true);
        setLoadError(null);
        try {
            if (f.tab === "STUFF") {
                const res = await getStuffGalleryPage(
                    guildId,
                    page,
                    f.query || undefined,
                    f.tags.length > 0 ? f.tags : undefined,
                    f.classId || undefined,
                    f.sort,
                    f.source || undefined,
                );
                if (res.success && res.data) {
                    setStuffBuilds(res.data.builds);
                    setStuffTotal(res.data.total);
                    setStuffHasMore(res.data.hasMore);
                    setStuffShareConfigured(res.data.isDiscordShareConfigured);
                    setStuffPage(page);
                    setSelectedBuild(null);
                } else {
                    setLoadError(res.error || "Erreur lors du chargement de la galerie");
                }
            } else {
                const res = await getSkinGalleryPage(
                    guildId,
                    page,
                    f.query || undefined,
                    f.classId || undefined,
                    f.gender || undefined,
                    f.sort,
                );
                if (res.success && res.data) {
                    setSkinBuilds(res.data.skins);
                    setSkinTotal(res.data.total);
                    setSkinHasMore(res.data.hasMore);
                    setSkinShareConfigured(res.data.isDiscordShareConfigured);
                    setSkinPage(page);
                    setSelectedSkin(null);
                } else {
                    setLoadError(res.error || "Erreur lors du chargement de la galerie");
                }
            }
        } catch {
            setLoadError("Erreur réseau : les builds n'ont pas pu être récupérés.");
        } finally {
            setIsLoading(false);
        }
    }, [guildId]);

    useEffect(() => {
        if (!didMountRef.current) {
            didMountRef.current = true;
            return;
        }
        void loadPage(1, filters);
    }, [filters, loadPage]);

    const toggleVariantView = (buildId: string) => {
        setVariantViews((prev) => {
            const next = new Set(prev);
            if (next.has(buildId)) next.delete(buildId);
            else next.add(buildId);
            return next;
        });
    };

    const handleElementChange = (element: string | null) => {
        startTransition(() => setSelectedElement(element));
    };
    const handleToggleAdvancedTag = (tagId: string) => {
        startTransition(() => setSelectedTags((prev) => (prev.includes(tagId) ? prev.filter((t) => t !== tagId) : [...prev, tagId])));
    };
    const handleClassChange = (classId: string | number | null) => {
        startTransition(() => setSelectedClass(classId !== null ? String(classId) : null));
    };
    const handleGenderChange = (gender: string | null) => {
        startTransition(() => setSelectedGender(gender));
    };
    const handleSortChange = (newSort: "newest" | "votes") => {
        startTransition(() => setSortBy(newSort));
    };
    const handleTabChange = (newTab: Tab) => {
        if (newTab === activeTab) return;
        startTransition(() => {
            setActiveTab(newTab);
            setSelectedElement(null);
            setSelectedTags([]);
            setSelectedClass(null);
            setSelectedGender(null);
            setSelectedSource(null);
        });
    };
    const handleResetFilters = () => {
        startTransition(() => {
            setSearchQuery("");
            setSelectedElement(null);
            setSelectedTags([]);
            setSelectedClass(null);
            setSelectedGender(null);
            setSelectedSource(null);
        });
    };

    const goToPage = (nextPage: number) => {
        if (isLoading || nextPage < 1) return;
        void loadPage(nextPage, filters);
        gridRef.current?.scrollIntoView({ block: "start" });
    };

    const handleRefresh = async (build: GalleryBuild) => {
        if (refreshingIds.has(build.id)) return;
        setRefreshingIds((prev) => new Set(prev).add(build.id));
        toast.info(`Rafraîchissement de "${build.name}"...`);
        try {
            const baked = await bakeDofusbookFromBrowser(build.url, guildId, { force: true });
            if (baked.ok) {
                if (baked.changed === false) {
                    toast.info(`Aucun changement pour « ${build.name} »`);
                } else {
                    toast.success(baked.persisted ? "Build mis à jour" : "Données récupérées (non enregistrées)");
                }
                void loadPage(stuffPage, filters);
            } else {
                toast.error(baked.error || "Échec du rafraîchissement");
            }
        } catch {
            toast.error("Erreur serveur");
        } finally {
            setRefreshingIds((prev) => {
                const next = new Set(prev);
                next.delete(build.id);
                return next;
            });
        }
    };

    const handleVoteStuff = async (build: GalleryBuild) => {
        if (votingIds.has(build.id)) return;
        setVotingIds((prev) => new Set(prev).add(build.id));
        const originalVoted = build.hasVoted;
        const offset = originalVoted ? -1 : 1;
        setStuffBuilds((current) => current.map((b) => (
            b.id === build.id ? { ...b, hasVoted: !originalVoted, votesCount: Math.max(0, b.votesCount + offset) } : b
        )));
        try {
            const res = await toggleBuildVote(guildId, build.id);
            if (!res.success) throw new Error(res.error);
        } catch {
            setStuffBuilds((current) => current.map((b) => (
                b.id === build.id ? { ...b, hasVoted: originalVoted, votesCount: build.votesCount } : b
            )));
            toast.error("Erreur lors du vote");
        } finally {
            setVotingIds((prev) => {
                const next = new Set(prev);
                next.delete(build.id);
                return next;
            });
        }
    };

    const handleVoteSkin = async (skin: GallerySkin) => {
        if (votingIds.has(skin.id)) return;
        setVotingIds((prev) => new Set(prev).add(skin.id));
        const originalVoted = skin.hasVoted;
        const offset = originalVoted ? -1 : 1;
        setSkinBuilds((current) => current.map((s) => (
            s.id === skin.id ? { ...s, hasVoted: !originalVoted, votesCount: Math.max(0, s.votesCount + offset) } : s
        )));
        try {
            const res = await toggleSkinVote(guildId, skin.id);
            if (!res.success) throw new Error(res.error);
        } catch {
            setSkinBuilds((current) => current.map((s) => (
                s.id === skin.id ? { ...s, hasVoted: originalVoted, votesCount: skin.votesCount } : s
            )));
            toast.error("Erreur lors du vote");
        } finally {
            setVotingIds((prev) => {
                const next = new Set(prev);
                next.delete(skin.id);
                return next;
            });
        }
    };

    const handleShare = async (id: string, type: Tab, authorId?: string) => {
        if (sharingIds.has(id)) return;
        setSharingIds((prev) => new Set(prev).add(id));
        try {
            const res = await shareGalleryItemOnDiscord(guildId, id, type, authorId);
            if (res.success) {
                toast.success("Partagé sur Discord");
            } else {
                toast.error(res.error || "Erreur lors du partage");
            }
        } catch {
            toast.error("Erreur serveur lors du partage");
        } finally {
            setSharingIds((prev) => {
                const next = new Set(prev);
                next.delete(id);
                return next;
            });
        }
    };

    const activeTotal = activeTab === "STUFF" ? stuffTotal : skinTotal;
    const activePage = activeTab === "STUFF" ? stuffPage : skinPage;
    const activeHasMore = activeTab === "STUFF" ? stuffHasMore : skinHasMore;
    const activeShown = activeTab === "STUFF" ? stuffBuilds.length : skinBuilds.length;
    const totalPages = Math.max(1, Math.ceil(activeTotal / PAGE_SIZE));
    const activeShareConfigured = activeTab === "STUFF" ? stuffShareConfigured : skinShareConfigured;

    const selectedSkinClass = selectedSkin?.metadata?.class
        ? DOFUS_CLASSES.find((c) => getNumericClassId(c) === Number(selectedSkin.metadata.class))
        : undefined;

    return (
        <div className="space-y-5 pb-12">
            <div className="da-galerie-headbar flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="da-galerie-tabs inline-flex w-fit items-center gap-1" role="tablist" aria-label="Type de contenu">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "STUFF"}
                        data-active={activeTab === "STUFF"}
                        onClick={() => handleTabChange("STUFF")}
                        className="da-galerie-tab"
                    >
                        Équipements
                        <span className="tabular-nums">{stuffTotal}</span>
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === "SKIN"}
                        data-active={activeTab === "SKIN"}
                        onClick={() => handleTabChange("SKIN")}
                        className="da-galerie-tab"
                    >
                        Skins &amp; Looks
                        <span className="tabular-nums">{skinTotal}</span>
                    </button>
                </div>

                <div className="relative w-full lg:w-96" data-tour="galerie-search">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input
                        placeholder={activeTab === "STUFF" ? "Rechercher un build, un pseudo..." : "Rechercher un skin, un auteur..."}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="h-11 pl-10 text-sm"
                    />
                    {isLoading && (
                        <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden="true" />
                    )}
                </div>
            </div>

            <div className="sticky top-0 z-30 pt-1">
                <div className="bg-surface border border-border/80 rounded-2xl da-galerie-toolbar px-4 py-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                        <div data-tour="galerie-filters">
                            <ClassFilter selectedClass={selectedClass} onSelectClass={handleClassChange} />
                        </div>

                        {activeTab === "SKIN" && (
                            <GenderFilter selectedGender={selectedGender} onSelectGender={handleGenderChange} />
                        )}

                        {activeTab === "STUFF" && (
                            <>
                                <div className="flex flex-wrap items-center gap-1" aria-label="Filtres par élément">
                                    <button
                                        type="button"
                                        onClick={() => handleElementChange(null)}
                                        aria-pressed={!selectedElement}
                                        className={cn("da-galerie-chip", !selectedElement && "da-galerie-chip-active")}
                                    >
                                        Tous
                                    </button>
                                    {["eau", "feu", "terre", "air", "multi"].map((id) => {
                                        const tag = DO_TAGS.find((t) => t.id === id);
                                        if (!tag) return null;
                                        const active = selectedElement === id;
                                        return (
                                            <button
                                                key={id}
                                                type="button"
                                                onClick={() => handleElementChange(active ? null : id)}
                                                aria-pressed={active}
                                                className={cn("da-galerie-chip gap-1.5", active && "da-galerie-chip-active")}
                                            >
                                                {active && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                                                <TagWithIcons tag={tag} size={13} />
                                            </button>
                                        );
                                    })}
                                </div>
                                <AdvancedTagFilter selectedTags={selectedTags} onToggleTag={handleToggleAdvancedTag} />
                            </>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-end">
                        <Select value={sortBy} onValueChange={(v) => handleSortChange(v as "newest" | "votes")}>
                            <SelectTrigger size="sm" aria-label="Trier les résultats" className="w-[8.5rem] text-xs">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent align="end">
                                <SelectItem value="newest">
                                    <span className="flex items-center gap-2"><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Récents</span>
                                </SelectItem>
                                <SelectItem value="votes">
                                    <span className="flex items-center gap-2"><Star className="h-3.5 w-3.5" aria-hidden="true" /> Favoris</span>
                                </SelectItem>
                            </SelectContent>
                        </Select>

                        <p className="text-xs text-muted-foreground tabular-nums">
                            <span className="font-semibold text-foreground">{activeShown}</span> sur {activeTotal}
                        </p>

                        <button
                            type="button"
                            onClick={handleResetFilters}
                            disabled={activeFilterCount === 0}
                            className={cn("da-galerie-chip gap-1.5", activeFilterCount === 0 && "invisible")}
                            aria-hidden={activeFilterCount === 0}
                            tabIndex={activeFilterCount > 0 ? 0 : -1}
                        >
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            Réinitialiser{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
                        </button>
                    </div>
                </div>
            </div>

            <div
                ref={gridRef}
                data-tour="galerie-grid"
                className={cn(
                    "grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3",
                    isLoading && activeShown > 0 && "pointer-events-none opacity-50 transition-opacity",
                )}
            >
                {activeTab === "STUFF" ? (
                    loadError ? (
                        <ErrorState onRetry={() => void loadPage(stuffPage, filters)} />
                    ) : stuffBuilds.length > 0 ? (
                        stuffBuilds.map((build) => {
                            const variantActive = variantViews.has(build.id) && build.variants;
                            const effectivePreview = variantActive
                                ? applyVariantsToBuild(build.previewData, build.variants ?? {}, build.itemSets) ?? build.previewData
                                : build.previewData;
                            return (
                                <div key={build.id} className="cv-auto">
                                    <GalleryBuildCard
                                        build={build}
                                        previewData={effectivePreview as DofusbookPreviewData | null}
                                        isOwner={currentProfileId === build.author.id}
                                        shareConfigured={stuffShareConfigured}
                                        refreshing={refreshingIds.has(build.id)}
                                        voting={votingIds.has(build.id)}
                                        sharing={sharingIds.has(build.id)}
                                        variantToggle={build.variants && Object.keys(build.variants).length > 0 ? {
                                            active: !!variantActive,
                                            onToggle: () => toggleVariantView(build.id),
                                            label: <>Variante ({Object.keys(build.variants).length})</>,
                                        } : undefined}
                                        onOpen={() => setSelectedBuild(build)}
                                        onRefresh={() => void handleRefresh(build)}
                                        onVote={() => void handleVoteStuff(build)}
                                        onShare={() => void handleShare(build.id, "STUFF", build.author.id)}
                                    />
                                </div>
                            );
                        })
                    ) : !isLoading ? (
                        <EmptyState guildId={guildId} tab="STUFF" hasActiveFilters={activeFilterCount > 0} onReset={handleResetFilters} />
                    ) : (
                        <GallerySkeleton />
                    )
                ) : (
                    loadError ? (
                        <ErrorState onRetry={() => void loadPage(skinPage, filters)} />
                    ) : skinBuilds.length > 0 ? (
                        skinBuilds.map((skin) => (
                            <div key={skin.id} className="cv-auto">
                                <GallerySkinCard
                                    skin={skin}
                                    isOwner={currentProfileId === skin.author.id}
                                    shareConfigured={skinShareConfigured}
                                    voting={votingIds.has(skin.id)}
                                    sharing={sharingIds.has(skin.id)}
                                    onOpen={() => setSelectedSkin(skin)}
                                    onVote={() => void handleVoteSkin(skin)}
                                    onShare={() => void handleShare(skin.id, "SKIN", skin.author.id)}
                                />
                            </div>
                        ))
                    ) : !isLoading ? (
                        <EmptyState guildId={guildId} tab="SKIN" hasActiveFilters={activeFilterCount > 0} onReset={handleResetFilters} />
                    ) : (
                        <GallerySkeleton />
                    )
                )}
            </div>

            {activeTotal > 0 && !loadError && (
                <nav className="flex flex-wrap items-center justify-center gap-3 pt-2" aria-label="Pagination de la galerie">
                    <Button
                        type="button"
                        variant="outline"
                        className="da-galerie-btn gap-2"
                        disabled={activePage <= 1 || isLoading}
                        onClick={() => goToPage(activePage - 1)}
                    >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        Précédent
                    </Button>
                    <span className="text-sm text-muted-foreground tabular-nums">
                        Page {activePage} / {totalPages}
                    </span>
                    <Button
                        type="button"
                        variant="outline"
                        className="da-galerie-btn gap-2"
                        disabled={!activeHasMore || isLoading}
                        onClick={() => goToPage(activePage + 1)}
                    >
                        Suivant
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                </nav>
            )}

            {selectedBuild && (() => {
                const build = selectedBuild;
                return (
                    <DofusbookPreview
                        modalOnly
                        modalGouache
                        open={!!selectedBuild}
                        onOpenChange={(open) => { if (!open) setSelectedBuild(null); }}
                        url={build.url}
                        title={build.name}
                        tags={build.tags}
                        classId={Number.isFinite(Number(build.classId)) ? Number(build.classId) : undefined}
                        initialData={build.previewData}
                        guildId={guildId}
                        savedVariants={build.variants}
                        itemSets={build.itemSets}
                        variantBuildId={build.id}
                        canPersistVariant={currentProfileId === build.author.id}
                        variantView={variantViews.has(build.id) ? "variant" : "base"}
                        onVariantViewChange={() => toggleVariantView(build.id)}
                    />
                );
            })()}

            <Dialog open={!!selectedSkin} onOpenChange={(open) => !open && setSelectedSkin(null)}>
                <DialogContent {...DA_DASHBOARD_SCOPE} className="da-modal da-portal max-h-[90dvh] w-[min(36rem,calc(100vw-2rem))] overflow-hidden p-0">
                    <DialogTitle className="sr-only">Détails du look</DialogTitle>
                    <DialogDescription className="sr-only">Aperçu et métadonnées du skin partagé par la guilde.</DialogDescription>
                    {selectedSkin && (
                        <div className="flex max-h-[90dvh] flex-col">
                            <div className="da-galerie-skin-frame relative flex aspect-video shrink-0 items-center justify-center overflow-hidden border-b border-border">
                                {selectedSkin.thumbnailUrl ? (
                                    <NextImage
                                        src={selectedSkin.thumbnailUrl}
                                        alt={selectedSkin.name}
                                        fill
                                        className="object-contain p-4"
                                        unoptimized
                                    />
                                ) : (
                                    <span className="text-sm text-muted-foreground">Aperçu indisponible</span>
                                )}
                                <div className="absolute left-3 top-3 flex flex-wrap items-center gap-2">
                                    <span className="da-galerie-tag">{selectedSkin.provider}</span>
                                    <span className="da-galerie-tag">
                                        <Avatar className="h-4 w-4">
                                            <AvatarImage src={selectedSkin.author.image || undefined} />
                                            <AvatarFallback className="bg-surface text-[9px]">{selectedSkin.author.name.substring(0, 2)}</AvatarFallback>
                                        </Avatar>
                                        {selectedSkin.author.name}
                                    </span>
                                </div>
                            </div>

                            <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
                                <div className="space-y-6 p-5">
                                    <div>
                                        <h2 className="text-lg font-semibold text-foreground">{selectedSkin.name}</h2>
                                        <div className="mt-3 flex flex-wrap items-center gap-2">
                                            {selectedSkinClass && (
                                                <span className="da-galerie-tag">
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img src={selectedSkinClass.icon} alt="" width={14} height={14} className="h-3.5 w-3.5 object-contain" loading="lazy" />
                                                    {selectedSkinClass.name}
                                                </span>
                                            )}
                                            {selectedSkin.metadata?.gender && (
                                                <span className="da-galerie-tag">
                                                    {selectedSkin.metadata.gender === "M" ? "Mâle" : "Femelle"}
                                                </span>
                                            )}
                                            {selectedSkin.metadata?.head && (
                                                <span className="da-galerie-tag">
                                                    Visage {String(selectedSkin.metadata.head).startsWith("http") ? "" : selectedSkin.metadata.head}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {selectedSkin.colors && Object.keys(selectedSkin.colors).length > 0 && (
                                        <div className="space-y-2">
                                            <h3 className="text-xs font-semibold text-muted-foreground">Harmonie de couleurs</h3>
                                            <div className="grid grid-cols-2 gap-2">
                                                {Object.entries(selectedSkin.colors).map(([label, hex]) => (
                                                    <button
                                                        key={label}
                                                        type="button"
                                                        onClick={() => {
                                                            navigator.clipboard.writeText(hex as string);
                                                            toast.success(`Couleur ${label} (${hex}) copiée`);
                                                        }}
                                                        className="da-galerie-color"
                                                        title="Cliquer pour copier le code hexadécimal"
                                                    >
                                                        <span className="da-galerie-swatch" style={{ backgroundColor: hex as string }} aria-hidden="true" />
                                                        <span className="min-w-0 flex-1 text-left">
                                                            <span className="block truncate text-[11px] text-muted-foreground">{label}</span>
                                                            <span className="block font-mono text-xs font-semibold text-foreground">{hex as string}</span>
                                                        </span>
                                                        <Copy className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {selectedSkin.equipment && Array.isArray(selectedSkin.equipment) && selectedSkin.equipment.length > 0 && (
                                        <div className="space-y-2 pb-2">
                                            <h3 className="text-xs font-semibold text-muted-foreground">Composition du look</h3>
                                            <div className="grid grid-cols-1 gap-2">
                                                {selectedSkin.equipment.map((item: { name?: string; type?: string; icon?: string }, idx: number) => (
                                                    <div key={idx} className="da-galerie-equiprow flex items-center gap-3 p-2">
                                                        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface">
                                                            {item.icon ? (
                                                                <NextImage src={item.icon} alt="" width={32} height={32} unoptimized />
                                                            ) : (
                                                                <Star className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                                            )}
                                                        </span>
                                                        <span className="min-w-0">
                                                            <span className="block truncate text-sm font-semibold text-foreground">{item.name}</span>
                                                            <span className="block text-xs text-muted-foreground">{item.type}</span>
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-border bg-surface p-4">
                                <Button asChild variant="outline" className="da-galerie-btn gap-2">
                                    <a href={selectedSkin.url} target="_blank" rel="noopener noreferrer">
                                        Voir la source
                                    </a>
                                </Button>
                                <Button
                                    variant="outline"
                                    className="da-galerie-btn gap-2"
                                    onClick={() => {
                                        navigator.clipboard.writeText(selectedSkin.url);
                                        toast.success("Lien copié");
                                    }}
                                >
                                    <Copy className="h-4 w-4" aria-hidden="true" />
                                    Copier le lien
                                </Button>
                                {currentProfileId === selectedSkin.author.id && (
                                    <Button
                                        variant="outline"
                                        className="da-galerie-btn col-span-2 gap-2"
                                        onClick={() => void handleShare(selectedSkin.id, "SKIN", selectedSkin.author.id)}
                                        disabled={sharingIds.has(selectedSkin.id) || !activeShareConfigured}
                                    >
                                        {sharingIds.has(selectedSkin.id) && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                                        Partager sur Discord
                                    </Button>
                                )}
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}

function EmptyState({ guildId, tab, hasActiveFilters, onReset }: { guildId: string; tab: Tab; hasActiveFilters: boolean; onReset: () => void }) {
    return (
        <div className="da-galerie-empty col-span-full flex flex-col items-center justify-center gap-3 py-16 text-center">
            <Search className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
            <div className="space-y-1">
                <h3 className="text-base font-semibold text-foreground">
                    {hasActiveFilters
                        ? `Aucun ${tab === "STUFF" ? "build" : "skin"} ne correspond à ces filtres`
                        : `Aucun ${tab === "STUFF" ? "build" : "skin"} trouvé`}
                </h3>
                <p className="mx-auto max-w-md text-sm text-muted-foreground">
                    {hasActiveFilters
                        ? "Essayez d'élargir votre recherche ou de réinitialiser les filtres."
                        : tab === "STUFF"
                            ? "Importez vos stuffs DofusBook depuis votre profil pour qu'ils s'affichent ici."
                            : "Importez vos skins Barbofus ou SkinManga depuis votre profil pour inspirer la guilde."}
                </p>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                {hasActiveFilters && (
                    <Button variant="outline" size="sm" onClick={onReset} className="da-galerie-btn gap-2">
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        Réinitialiser les filtres
                    </Button>
                )}
                <a href={`/dashboard/${guildId}/profile?tab=${tab === "STUFF" ? "combat" : "skins"}`}>
                    <Button size="sm" className="da-galerie-btn gap-1">
                        Mon profil
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                </a>
            </div>
        </div>
    );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
    return (
        <div className="col-span-full flex flex-col items-center justify-center gap-3 py-16 text-center" role="alert">
            <Info className="h-7 w-7 text-danger" aria-hidden="true" />
            <div className="space-y-1">
                <h3 className="text-base font-semibold text-foreground">Erreur de chargement</h3>
                <p className="mx-auto max-w-md text-sm text-muted-foreground">
                    La galerie n'a pas pu être chargée. Vérifiez votre connexion puis réessayez.
                </p>
            </div>
            <Button variant="outline" size="sm" onClick={onRetry} className="da-galerie-btn gap-2">
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Réessayer
            </Button>
        </div>
    );
}

function GallerySkeleton() {
    return (
        <>
            {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex flex-col gap-3" aria-hidden>
                    <Skeleton className="aspect-[4/3] rounded-2xl" />
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                </div>
            ))}
        </>
    );
}
