"use client";

/**
 * Onglet « Avis de recherche » de l'Encyclopédie — même lecture que l'onglet Boss :
 * recherche + tranches de niveau + grille de cartes, puis fiche pleine largeur au clic.
 * La fiche vient de `BountyFicheView` (rendu partagé avec la carte du monde).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, ChevronLeft, Circle, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getBestiaireCatalog, type BestiaireEntry } from "@/server/actions/game-data-actions";
import { getBountyFiche, type BountyFichePayload } from "@/server/actions/bounty-actions";
import {
    getMySuccesCharacters,
    getUserBountyCompletions,
    toggleUserBounty,
} from "@/server/actions/dungeon-achievement-actions";
import { BountyFicheView, MonsterImage } from "@/components/succes/BountyFicheView";
import { useEncyclopedieEmbed } from "@/components/succes/encyclopedie-embed";
import { SuccesCharacterSelect } from "@/components/succes/succes-character-select";
import type { SuccesCharacter } from "@/lib/succes-characters";
import {
    ALL_LEVELS_ID,
    BOSS_LEVEL_BRACKETS,
    findLevelBracket,
    levelBracketLabel,
    matchesLevelBracket,
} from "@/lib/level-brackets";

export function SuccesAvisTab({
    guildId,
    initialDungeon = null,
}: {
    guildId: string;
    /** Cible initiale (overlay PiP / deep-link) : slug, id ou nom de l'avis. */
    initialDungeon?: string | null;
}) {
    const embed = useEncyclopedieEmbed();
    const readOnly = embed.publicMode;
    const searchParams = useSearchParams();
    const dungeonParam = initialDungeon ?? searchParams.get("dungeon");
    const [catalog, setCatalog] = useState<BestiaireEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [levelBracketId, setLevelBracketId] = useState<string>(ALL_LEVELS_ID);
    const levelBracket = findLevelBracket(levelBracketId);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [fiche, setFiche] = useState<BountyFichePayload | null>(null);
    const [loadingFiche, setLoadingFiche] = useState(false);
    const [characters, setCharacters] = useState<SuccesCharacter[]>([]);
    const [characterSlot, setCharacterSlot] = useState("PRINCIPAL");
    const [checkedBounties, setCheckedBounties] = useState<Set<string>>(() => new Set());
    const [pendingBounty, setPendingBounty] = useState(false);
    const deepLinkHandledRef = useRef(false);

    // Personnages sélectionnables : principal + mules déclarées.
    useEffect(() => {
        let cancelled = false;
        getMySuccesCharacters(guildId)
            .then((res) => {
                if (cancelled || !res.success || !res.characters || res.characters.length === 0) {
                    return;
                }
                setCharacters(res.characters);
                setCharacterSlot((current) =>
                    res.characters!.some((character) => character.slot === current)
                        ? current
                        : res.characters![0].slot
                );
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [guildId]);

    // Coches d'avis du personnage sélectionné.
    useEffect(() => {
        let cancelled = false;
        getUserBountyCompletions(guildId, characterSlot)
            .then((res) => {
                if (cancelled) return;
                if (res.success && res.bountyIds) setCheckedBounties(new Set(res.bountyIds));
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [guildId, characterSlot]);

    // Catalogue des avis — uniquement les lignes siphonnées (`isBountyMonster`).
    useEffect(() => {
        let cancelled = false;
        getBestiaireCatalog()
            .then((res) => {
                if (cancelled) return;
                if (res.success && Array.isArray(res.data)) {
                    setCatalog(res.data.filter((entry) => entry.type === "bounty"));
                }
            })
            .catch(() => {})
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    // Lien profond `?dungeon=<slug|id>` : ouvre directement la fiche demandée.
    useEffect(() => {
        if (deepLinkHandledRef.current || loading || catalog.length === 0 || !dungeonParam) return;
        deepLinkHandledRef.current = true;
        const requested = dungeonParam.trim().toLowerCase();
        const match = catalog.find(
            (entry) =>
                (entry.slug ?? "").toLowerCase() === requested ||
                entry.id.toLowerCase() === requested ||
                (entry.dofusdbId != null && String(entry.dofusdbId) === requested) ||
                entry.bossName.toLowerCase() === requested ||
                entry.name.toLowerCase() === requested ||
                entry.bossName.toLowerCase().includes(requested) ||
                entry.name.toLowerCase().includes(requested)
        );
        if (match) setSelectedId(match.id);
    }, [loading, catalog, dungeonParam]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        const list = catalog.filter((entry) => {
            if (!matchesLevelBracket(entry.level ?? 0, levelBracket)) return false;
            if (!q) return true;
            return (
                entry.bossName.toLowerCase().includes(q) ||
                entry.name.toLowerCase().includes(q)
            );
        });
        return [...list].sort(
            (a, b) => (a.level ?? 0) - (b.level ?? 0) || a.bossName.localeCompare(b.bossName, "fr")
        );
    }, [catalog, search, levelBracket]);

    // Fiche locale de l'avis sélectionné (aucun appel sortant).
    useEffect(() => {
        if (!selectedId) {
            setFiche(null);
            return;
        }
        let cancelled = false;
        setLoadingFiche(true);
        getBountyFiche(selectedId)
            .then((res) => {
                if (!cancelled) setFiche(res.success && res.data ? res.data : null);
            })
            .catch(() => {
                if (!cancelled) setFiche(null);
            })
            .finally(() => {
                if (!cancelled) setLoadingFiche(false);
            });
        return () => {
            cancelled = true;
        };
    }, [selectedId]);

    const selected = catalog.find((entry) => entry.id === selectedId) ?? null;

    const toggleSelectedBounty = async () => {
        if (!selectedId || pendingBounty) return;
        const wasChecked = checkedBounties.has(selectedId);
        setPendingBounty(true);
        setCheckedBounties((current) => {
            const next = new Set(current);
            if (wasChecked) next.delete(selectedId);
            else next.add(selectedId);
            return next;
        });
        const result = await toggleUserBounty({ guildId, bountyId: selectedId, characterSlot });
        setPendingBounty(false);
        if (!result.success) {
            setCheckedBounties((current) => {
                const next = new Set(current);
                if (wasChecked) next.add(selectedId);
                else next.delete(selectedId);
                return next;
            });
            toast.error(result.error ?? "Impossible d'enregistrer cet avis.");
            return;
        }
        toast.success(result.done ? "Avis marqué comme fait." : "Avis décoché.");
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                <Loader2 className="mb-4 h-8 w-8 animate-spin" aria-hidden="true" />
                <p className="font-medium">Chargement des avis de recherche…</p>
            </div>
        );
    }

    if (selected) {
        return (
            <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                        type="button"
                        onClick={() => setSelectedId(null)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-foreground hover:bg-elevated"
                    >
                        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        Retour aux avis
                    </button>
                    <div className="flex flex-wrap items-center gap-2">
                        {!readOnly && (
                            <>
                                <SuccesCharacterSelect
                                    characters={characters}
                                    value={characterSlot}
                                    onValueChange={setCharacterSlot}
                                    triggerClassName="w-[10.5rem]"
                                />
                                <button
                                    type="button"
                                    aria-pressed={checkedBounties.has(selected.id)}
                                    onClick={toggleSelectedBounty}
                                    disabled={pendingBounty}
                                    className={cn(
                                        "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-60",
                                        checkedBounties.has(selected.id)
                                            ? "border-border-strong bg-elevated text-foreground"
                                            : "border-border bg-background/60 text-muted-foreground hover:bg-elevated hover:text-foreground"
                                    )}
                                >
                                    {checkedBounties.has(selected.id) ? (
                                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                    ) : (
                                        <Circle className="h-4 w-4" aria-hidden="true" />
                                    )}
                                    {checkedBounties.has(selected.id) ? "Avis fait" : "Marquer fait"}
                                </button>
                            </>
                        )}
                    </div>
                </div>
                <BountyFicheView
                    fiche={fiche}
                    guildId={guildId}
                    loading={loadingFiche}
                    fallbackImageUrl={selected.imageUrl}
                    showOverlayAction={!embed.embedded}
                />
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Rechercher un avis ou une zone…"
                        aria-label="Rechercher un avis de recherche"
                        className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    {search && (
                        <button
                            type="button"
                            onClick={() => setSearch("")}
                            aria-label="Effacer la recherche"
                            className="absolute right-2.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                        >
                            <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                    )}
                </div>
                {!readOnly && (
                    <SuccesCharacterSelect
                        characters={characters}
                        value={characterSlot}
                        onValueChange={setCharacterSlot}
                        triggerClassName="w-[10.5rem] shrink-0"
                    />
                )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                    Niveau
                </span>
                {BOSS_LEVEL_BRACKETS.map((bracket) => {
                    const active = levelBracketId === bracket.id;
                    return (
                        <button
                            key={bracket.id}
                            type="button"
                            onClick={() => setLevelBracketId(bracket.id)}
                            aria-pressed={active}
                            className={cn(
                                "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                                active
                                    ? "border-border-strong bg-elevated text-foreground"
                                    : "border-border text-muted-foreground hover:border-border-strong hover:text-foreground"
                            )}
                        >
                            {levelBracketLabel(bracket)}
                        </button>
                    );
                })}
                <span className="ml-auto text-xs font-semibold text-muted-foreground">
                    {filtered.length} avis
                </span>
            </div>

            {filtered.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-background/40 py-16 text-center text-sm text-muted-foreground">
                    Aucun avis de recherche ne correspond à cette recherche.
                </div>
            ) : (
                <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
                    {filtered.map((entry) => (
                        <button
                            key={entry.id}
                            type="button"
                            onClick={() => setSelectedId(entry.id)}
                            className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface/70 text-left transition-colors hover:border-border-strong hover:bg-elevated/80"
                        >
                            <div className="relative flex h-24 items-center justify-center overflow-hidden bg-background p-2">
                                <MonsterImage
                                    src={entry.imageUrl}
                                    monsterId={entry.dofusdbId ?? undefined}
                                    alt={entry.bossName}
                                    className="max-h-full max-w-full object-contain"
                                />
                                <span className="absolute left-1.5 top-1.5 rounded-md border border-border bg-background/85 px-1.5 py-0.5 text-[11px] font-bold text-foreground">
                                    LVL {entry.level}
                                </span>
                            </div>
                            <div className="border-t border-border p-3">
                                <p className="truncate text-sm font-bold text-foreground">
                                    {entry.bossName}
                                </p>
                                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                    {entry.name}
                                </p>
                            </div>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
