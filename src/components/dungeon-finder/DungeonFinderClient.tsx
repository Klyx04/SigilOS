"use client";

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { io } from "socket.io-client";
import { buildWsUrl } from "@/lib/socket-utils";
import { Plus, Search, RefreshCw, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DjPostCard } from "./DjPostCard";
import { DjPostCreateModal } from "./DjPostCreateModal";
import { DjFiltersBar, type DjFiltersState } from "./DjFiltersBar";
import type { DjPostWithDetails } from "@/server/actions/dungeon-finder-actions";
import { getDjDungeonStats, getMultiDungeons, summarizeDjDungeons } from "@/lib/dungeon-finder-utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

const DEFAULT_FILTERS: DjFiltersState = {
    search: "",
    mode: "",
    minLevel: 1,
    maxLevel: 1000,
    showClosed: false,
    onlyWithAchievement: false,
    onlyWithSpots: false,
};

interface DungeonFinderClientProps {
    guildId: string;
    initialPosts: DjPostWithDetails[];
    currentProfileId?: string;
    isAdmin?: boolean;
    /** Modération des activités (`GAME_MODERATE`) : peut fermer le post d'un autre membre. */
    canCloseOthers?: boolean;
    // Server action bound at page level
    refreshPosts: () => Promise<DjPostWithDetails[]>;
    isDiscordConfigured?: boolean;
}

/**
 * #138 — Module Donjons & Quêtes = POSTS UNIQUEMENT (un seul onglet).
 * Les succès (checklist + annuaire) vivent désormais dans /succes (module dédié).
 * Pont sortant : ?dungeonId= (deep-link depuis le module Succès) pré-remplit la création.
 */
export function DungeonFinderClient({
    guildId,
    initialPosts,
    currentProfileId,
    isAdmin,
    canCloseOthers,
    refreshPosts,
    isDiscordConfigured,
}: DungeonFinderClientProps) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const [posts, setPosts] = useState<DjPostWithDetails[]>(initialPosts);
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [filters, setFilters] = useState<DjFiltersState>(DEFAULT_FILTERS);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [initialDungeonId, setInitialDungeonId] = useState<string | undefined>(undefined);
    const [initialDefiId, setInitialDefiId] = useState<string | undefined>(undefined);
    const handledDeepLink = useRef(false);

    const handleRefresh = useCallback(async () => {
        setIsRefreshing(true);
        try {
            const fresh = await refreshPosts();
            setPosts(fresh);
        } catch {
            // Silently fail
        } finally {
            setIsRefreshing(false);
        }
    }, [refreshPosts]);
    // Le handler reste stable pour le socket même si une navigation RSC recrée `refreshPosts`.
    const handleRefreshRef = useRef(handleRefresh);
    useEffect(() => {
        handleRefreshRef.current = handleRefresh;
    }, [handleRefresh]);

    // Real-time updates via WebSocket
    useEffect(() => {
        const socketUrl = buildWsUrl();
        const socket = io(socketUrl, {
            path: "/socket.io/",
            withCredentials: true,
            query: { guildId }
        });

        socket.on("connect", () => {
            // No-op — le socket est prêt, les events arrivent ensuite.
        });

        socket.on("dj:finder:update", (_data: any) => {
            handleRefreshRef.current();
        });

        return () => {
            socket.disconnect();
        };
    }, [guildId]);

    // Pont depuis Succès / Défis : ?dungeonId= ou ?defiId= ouvre la création pré-remplie.
    useEffect(() => {
        if (handledDeepLink.current) return;
        const dungeonId = searchParams.get("dungeonId");
        const defiId = searchParams.get("defiId");
        if (dungeonId || defiId) {
            handledDeepLink.current = true;
            if (dungeonId) setInitialDungeonId(dungeonId);
            if (defiId) setInitialDefiId(defiId);
            setIsCreateOpen(true);
            const params = new URLSearchParams(searchParams.toString());
            params.delete("dungeonId");
            params.delete("defiId");
            const qs = params.toString();
            router.replace(`${window.location.pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
        }
    }, [searchParams, router]);

    // Client-side filter
    const filteredPosts = useMemo(() => {
        const term = filters.search.trim().toLowerCase();
        return posts.filter((p) => {
            if (!filters.showClosed && (p.status === "CLOSED" || p.status === "EXPIRED")) return false;
            if (filters.mode && p.mode !== filters.mode) return false;
            const multiDungeons = getMultiDungeons(p.dungeonsJson);
            if (term) {
                // Recherche sur tous les modes : donjon, boss, quête, titan, défi, multi-donjons.
                const haystack = [
                    p.dungeon?.name,
                    p.dungeon?.bossName,
                    p.questName,
                    p.titanName,
                    p.titan?.name,
                    p.defiName,
                    p.defi?.name,
                    ...multiDungeons.flatMap((d) => [d.name, d.bossName]),
                ]
                    .filter(Boolean)
                    .join(" ")
                    .toLowerCase();
                if (!haystack.includes(term)) return false;
            }
            // Niveau : donjon simple ou titan (les autres modes n'ont pas de niveau fiable).
            const level = p.dungeon?.level ?? (p.mode === "TITAN" ? p.titan?.level : null) ?? null;
            if (level != null && (level < filters.minLevel || level > filters.maxLevel)) return false;
            if (filters.onlyWithSpots) {
                // Un post multi reste listé tant qu'**un** donjon a une place (#203).
                if (summarizeDjDungeons(getDjDungeonStats(p)).allFull) return false;
            }
            if (filters.onlyWithAchievement) {
                const hasAchievements =
                    (p.wantedAchievementIds?.length ?? 0) > 0 ||
                    multiDungeons.some((d) => (d.wantedAchievementIds?.length ?? 0) > 0);
                if (!hasAchievements) return false;
            }
            return true;
        });
    }, [posts, filters]);

    /**
     * Répartition des posts par mode, dans le même périmètre que la liste affichée
     * (posts fermés exclus tant que « Posts fermés » n'est pas coché) : le compteur
     * des segments de filtre ne peut donc pas mentir.
     */
    const modeCounts = useMemo(() => {
        const scope = posts.filter(
            (p) => filters.showClosed || (p.status !== "CLOSED" && p.status !== "EXPIRED")
        );
        const counts: Record<string, number> = { "": scope.length };
        for (const p of scope) counts[p.mode] = (counts[p.mode] ?? 0) + 1;
        return counts;
    }, [posts, filters.showClosed]);

    const myActivePosts = useMemo(
        () => posts.filter((p) => p.profileId === currentProfileId && p.status === "OPEN"),
        [posts, currentProfileId]
    );
    const activePostsCount = useMemo(
        () => posts.filter((p) => p.status === "OPEN" || p.status === "FULL").length,
        [posts]
    );
    const canCreate = myActivePosts.length < 3;

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal space-y-8">
            <div className="space-y-5">
                {/* Toolbar — sticky sous la navbar : dissociée du scroll des résultats */}
                <div className="da-dj-toolbar sticky top-14 z-20 flex flex-col gap-3 rounded-lg border border-border bg-background/95 p-3 xl:flex-row xl:items-start">
                    <div className="min-w-0 flex-1">
                        <DjFiltersBar
                            filters={filters}
                            onChange={setFilters}
                            total={modeCounts[""] ?? activePostsCount}
                            filtered={filteredPosts.length}
                            modeCounts={modeCounts}
                        />
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <Button
                            variant="outline"
                            size="icon"
                            onClick={handleRefresh}
                            disabled={isRefreshing}
                            className="da-dj-iconbtn h-11 w-11 rounded-lg border border-border bg-surface/40 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
                            title="Rafraîchir"
                        >
                            <RefreshCw className={`w-4 h-4 ${isRefreshing ? "animate-spin text-success" : ""}`} />
                        </Button>
                        <Button
                            onClick={() => setIsCreateOpen(true)}
                            disabled={!canCreate}
                            title={canCreate ? "Créer un post" : "Tu as atteint la limite de 3 posts actifs"}
                            className={`da-dj-primary h-11 cursor-pointer gap-2 rounded-lg px-4 font-bold transition-colors ${canCreate
                                ? "border border-accent/40 bg-accent text-accent-foreground hover:bg-accent/90"
                                : "cursor-not-allowed border border-border/60 bg-surface/40 text-muted-foreground opacity-60"
                                }`}
                        >
                            {canCreate ? (
                                <Plus className="w-4 h-4 stroke-[2.5]" />
                            ) : (
                                <AlertTriangle className="w-4 h-4 text-warning" />
                            )}
                            Nouveau post
                            {!canCreate && (
                                <span className="ml-1 rounded-md border border-warning/30 bg-warning/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-warning">
                                    {myActivePosts.length}/3
                                </span>
                            )}
                        </Button>
                    </div>
                </div>

                {/* Anti-spam hint — sobre et anti-slop */}
                {!canCreate && (
                    <div className="da-dj-hint flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-surface/40 px-4 py-2.5 text-xs text-muted-foreground">
                        <div className="flex min-w-0 items-center gap-2.5">
                            <span className="h-2 w-2 shrink-0 rounded-full bg-warning" />
                            <span className="truncate">
                                Limite atteinte : <strong className="text-foreground">{myActivePosts.length}/3 posts actifs</strong>. Termine un post pour en ouvrir un nouveau.
                            </span>
                        </div>
                        <button
                            onClick={() => setFilters({ ...DEFAULT_FILTERS, search: "" })}
                            className="shrink-0 font-semibold text-success underline underline-offset-2 transition-colors hover:text-success/80"
                        >
                            Mes posts
                        </button>
                    </div>
                )}

                {/* Posts grid */}
                {filteredPosts.length === 0 ? (
                    <div className="da-dj-empty flex min-h-[340px] flex-col items-center justify-center rounded-lg border border-dashed border-border/70 bg-surface/20 p-8">
                        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-lg border border-border/80 bg-surface/80">
                            <Search className="w-6 h-6 text-muted-foreground/60" />
                        </div>
                        <h3 className="text-base font-bold text-foreground mb-1">Aucun post actif</h3>
                        <p className="text-sm text-muted-foreground text-center max-w-xs">
                            {filters.search || filters.mode
                                ? "Modifie les filtres pour voir plus de posts."
                                : "Sois le premier à créer un post de recherche de groupe !"}
                        </p>
                        {canCreate && (
                            <Button
                                data-tour="donjons-create"
                                className="da-dj-primary mt-5 h-11 rounded-lg bg-accent px-5 font-bold text-accent-foreground hover:bg-accent/90"
                                onClick={() => setIsCreateOpen(true)}
                            >
                                <Plus className="mr-2 h-4 w-4 stroke-[2.5]" /> Créer un post
                            </Button>
                        )}
                    </div>
                ) : (
                    <div
                        className="da-dj-grid grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4.5 min-h-[420px] content-start" data-tour="donjons-list"
                    >
                        {filteredPosts.map((post) => (
                            <DjPostCard
                                key={post.id}
                                post={post}
                                guildId={guildId}
                                currentProfileId={currentProfileId}
                                isAdmin={isAdmin}
                                canCloseOthers={canCloseOthers}
                                onRefresh={handleRefresh}
                            />
                        ))}
                    </div>
                )}
            </div>

            {/* Create modal */}
            <DjPostCreateModal
                guildId={guildId}
                isOpen={isCreateOpen}
                initialDungeonId={initialDungeonId}
                initialDefiId={initialDefiId}
                isDiscordConfigured={isDiscordConfigured}
                onClose={() => {
                    setIsCreateOpen(false);
                    setInitialDungeonId(undefined);
                    setInitialDefiId(undefined);
                }}
                onCreated={handleRefresh}
            />
        </div>
    );
}
