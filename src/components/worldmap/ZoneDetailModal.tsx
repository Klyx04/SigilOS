'use client';

import React, { useState, useEffect, useMemo } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { Swords, ShieldAlert, ChevronDown, Loader2, MapPin, Ghost, Sparkles, Info, ChevronUp, Coins, ExternalLink, Map, Layers, Search, Users } from 'lucide-react';
import { MapOverlayHeader } from './map-overlay-panel';
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { DocContent } from '../doc/doc-content';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { Dialog, DialogContent } from '@/components/ui/dialog';
import { getZoneMonsters, getBountiesForZone, getDungeonsForSubArea } from '@/server/actions/game-data-actions';
import { getMapTileQuests, type MapTileQuest } from '@/server/actions/map-tile-actions';
import { getZoneArchmonsters, getGuildOcreTrades } from '@/server/actions/ocre-actions';
import { getBountyFiche, type BountyFichePayload } from '@/server/actions/bounty-actions';
import { BountyFicheView } from '@/components/succes/BountyFicheView';
import { groupZoneFamilies } from '@/lib/zone-families';
import { monsterFicheHref } from '@/lib/bestiaire-fiche';
import { slugifyBossName } from '@/lib/boss-slug';
import { FilterDropdown } from '@/components/ui/filter-dropdown';
import { NpcBadge } from '@/components/dofus-quests/rush/NpcBadge';
import { SourceLinkIcon } from '@/components/ui/source-link-icon';
import { questTypeIconPath } from '@/lib/quest-type-icon';
import {
    buildQuestChainFilterOptions,
    buildQuestTypeFilterOptions,
    filterQuestTileQuests,
    hasActiveQuestFilters,
    QUEST_FILTER_ALL,
    type QuestTileFilterState,
} from '@/lib/quest-tile-filters';

const RushMonsterFicheModal = dynamic(
    () => import('@/components/dofus-quests/rush/RushMonsterFicheModal').then((mod) => mod.RushMonsterFicheModal),
    { ssr: false },
);

interface ZoneDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    zoneName: string;
    position: { x: number; y: number; displayX: number; displayY: number; mapId?: number };
    guildId?: string;
    worldId?: number;
    subAreaId?: number;
    mapId?: number;
    /** Mode public : masque les données de guilde (archimonstres, échanges Ocre). */
    isPublic?: boolean;
    /** Clic sur un donjon de la zone : ouvre la fiche boss ciblée (modale interne ou publique). */
    onOpenDungeon?: (dungeon: any) => void;
}

export function ZoneDetailModal({ isOpen, onClose, zoneName, position, guildId, worldId, subAreaId, mapId: mapIdProp, isPublic = false, onOpenDungeon }: ZoneDetailModalProps) {
    const isGuildMode = !isPublic && !!guildId;
    const resolvedMapId = mapIdProp ?? position?.mapId;
    const tileX = position?.x;
    const tileY = position?.y;
    const [activeTab, setActiveTab] = useState<string>("tuile");
    const [loading, setLoading] = useState(false);
    const [monsters, setMonsters] = useState<any>(null);
    const [archis, setArchis] = useState<any[]>([]);
    const [bounties, setBounties] = useState<any[]>([]);
    // Avis sélectionné dans l'onglet « Avis de recherche » : sa fiche est chargée par
    // `getBountyFiche` (lecture locale du siphon) puis rendue par `BountyFicheView` —
    // le MÊME rendu que le module Succès, donc la même fiche partout.
    const [activeBountyId, setActiveBountyId] = useState<string | null>(null);
    const [bountyFiche, setBountyFiche] = useState<BountyFichePayload | null>(null);
    const [loadingBountyFiche, setLoadingBountyFiche] = useState(false);
    const [expandedBounties, setExpandedBounties] = useState<Record<string, boolean>>({});
    const [dungeons, setDungeons] = useState<any[]>([]);
    const [quests, setQuests] = useState<MapTileQuest[]>([]);
    const [questsLoading, setQuestsLoading] = useState(false);
    const [questsError, setQuestsError] = useState<string | null>(null);
    const [questQuery, setQuestQuery] = useState("");
    const [questTypeFilter, setQuestTypeFilter] = useState(QUEST_FILTER_ALL);
    const [questChainFilter, setQuestChainFilter] = useState(QUEST_FILTER_ALL);
    const [trades, setTrades] = useState<any[]>([]);
    const [tradesLoading, setTradesLoading] = useState(false);
    /** Fiche monstre interne ouverte depuis la carte (onglet Familles / Archimonstres). */
    const [monsterFiche, setMonsterFiche] = useState<{ slug: string; name: string } | null>(null);

    const [error, setError] = useState<string | null>(null);

    /**
     * Familles réellement peuplées dans la zone : règle **pure** partagée
     * (`@/lib/zone-families`) — une famille sans monstre n'est jamais affichée, et
     * chaque monstre est rattaché par clé normalisée (casse/accents/ponctuation).
     */
    const familyGroups = useMemo(
        () => groupZoneFamilies<any, any>(monsters?.families ?? [], monsters?.normalMonsters ?? []),
        [monsters]
    );

    /**
     * Filtre par **type** de l'onglet « Familles » — même grammaire que les fiches monstres :
     * les familles de la sous-zone sont groupées par **super-famille officielle**
     * (« Créatures de quête », « Créatures Archimonstres », « Blops »…). Les libellés viennent
     * du référentiel siphonné, jamais inventés ; aucune entrée si la zone n'a pas de type connu.
     */
    const [familyType, setFamilyType] = useState<string>("");
    const familyTypes = useMemo(() => {
        const types = new Set<string>();
        for (const family of (monsters?.families ?? [])) {
            const label = String(family?.superRaceName ?? "").trim();
            if (label) types.add(label);
        }
        return [...types].sort((a, b) => a.localeCompare(b, "fr"));
    }, [monsters]);
    const visibleFamilyGroups = useMemo(
        () => (familyType === ""
            ? familyGroups
            : familyGroups.filter((group: any) => String(group?.family?.superRaceName ?? "").trim() === familyType)),
        [familyGroups, familyType]
    );

    /**
     * Filtres de l'onglet « Quêtes de la tuile » : règles pures partagées
     * (`@/lib/quest-tile-filters`) — recherche nom/PNJ/objectifs + type + Dofus/chaîne.
     */
    const questFilterState = useMemo<QuestTileFilterState>(
        () => ({ query: questQuery, type: questTypeFilter, chain: questChainFilter }),
        [questQuery, questTypeFilter, questChainFilter],
    );
    const filteredQuests = useMemo(
        () => filterQuestTileQuests(quests, questFilterState),
        [quests, questFilterState],
    );
    const questTypeOptions = useMemo(() => buildQuestTypeFilterOptions(quests), [quests]);
    const questChainOptions = useMemo(() => buildQuestChainFilterOptions(quests), [quests]);
    const questFiltersActive = hasActiveQuestFilters(questFilterState);
    const resetQuestFilters = () => {
        setQuestQuery("");
        setQuestTypeFilter(QUEST_FILTER_ALL);
        setQuestChainFilter(QUEST_FILTER_ALL);
    };

    useEffect(() => {
        if (isOpen && zoneName) {
            setActiveTab("tuile");
            setLoading(true);
            setTradesLoading(true);
            setQuestsLoading(true);
            setQuestsError(null);
            setQuests([]);
            setQuestQuery("");
            setQuestTypeFilter(QUEST_FILTER_ALL);
            setQuestChainFilter(QUEST_FILTER_ALL);
            let cancelled = false;

            // Quêtes de la tuile : chargées en parallèle, sans bloquer les autres onglets.
            getMapTileQuests({
                mapId: resolvedMapId,
                subAreaId,
                posX: tileX,
                posY: tileY,
                worldId,
                guildId: isGuildMode ? guildId : undefined,
                isPublic: !isGuildMode,
            })
                .then((qRes) => {
                    if (cancelled) return;
                    if (qRes.success && qRes.data) {
                        setQuests(qRes.data.quests);
                        setQuestsError(null);
                    } else {
                        setQuests([]);
                        setQuestsError(qRes.error || "Erreur lors du chargement des quêtes");
                    }
                    setQuestsLoading(false);
                })
                .catch(() => {
                    if (cancelled) return;
                    setQuests([]);
                    setQuestsError("Erreur de connexion");
                    setQuestsLoading(false);
                });

            // En mode public ou sans guilde, on charge les archis publics de la DB
            const archisPromise = getZoneArchmonsters(isGuildMode ? guildId : null, zoneName, subAreaId);
            const tradesPromise = isGuildMode
                ? getGuildOcreTrades(guildId!, { subAreaName: zoneName })
                : Promise.resolve({ success: false, data: [] } as any);
            Promise.all([
                getZoneMonsters(zoneName, subAreaId),
                archisPromise,
                getBountiesForZone(zoneName, subAreaId),
                getDungeonsForSubArea(subAreaId),
                tradesPromise,
            ]).then(([mRes, aRes, bRes, dRes, tRes]) => {
                if (cancelled) return;
                // Les avis viennent de la **sous-zone réelle** (dataset souverain, siphon
                // DofusDB) : plus aucune fusion par nom de famille — c'est exactement ce qui
                // faisait apparaître « Qil Bil » (Cimetière des Torturés) dans « Cimetière ».
                // `ficheAvailable` suit le `bountyId` (ligne `Bounty` réellement siphonnée).
                const mergedAvis = (bRes.success ? bRes.data || [] : []).map((b: any) => ({
                    ...b,
                    ficheAvailable: Boolean(b?.bountyId),
                }));

                if (mRes.success && mRes.data) setMonsters(mRes.data);
                if (aRes.success) {
                    setArchis(aRes.data || []);
                    setError(null);
                } else {
                    setError((aRes as any).error || "Erreur inconnue");
                    setArchis([]);
                }
                setBounties(mergedAvis.map(b => ({
                    ...b,
                    guideUrl: `https://duffus.fr/avis-de-recherche/${b.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['\s]/g, '-')}`
                })));
                // Fiche ouverte d'office : le premier avis **qui a une fiche** (sinon le premier).
                setBountyFiche(null);
                const firstWithFiche = mergedAvis.find((b: any) => b.ficheAvailable) ?? mergedAvis[0];
                setActiveBountyId(firstWithFiche ? firstWithFiche.id : null);
                if (dRes.success) setDungeons(dRes.data || []);
                if (tRes.success && tRes.data) setTrades(tRes.data);
                else setTrades([]);

                setLoading(false);
                setTradesLoading(false);
            }).catch(() => {
                if (cancelled) return;
                setError("Erreur de connexion");
                setLoading(false);
                setTradesLoading(false);
            });

            return () => { cancelled = true; };
        }
    }, [isOpen, zoneName, guildId, isGuildMode, subAreaId, resolvedMapId, worldId, tileX, tileY]);

    // Fiche de l'avis sélectionné dans l'onglet « Avis de recherche » (lecture locale
    // du siphon, aucun appel sortant) — rendue ensuite par `BountyFicheView`.
    useEffect(() => {
        if (!isOpen || !activeBountyId) {
            setBountyFiche(null);
            return;
        }
        const row = bounties.find((b: any) => b.id === activeBountyId);
        // `bountyId` = la ligne `Bounty` réellement siphonnée (`null` pour un avis réel de la
        // zone qui n'a pas encore de fiche) : on ne demande jamais une fiche qui n'existe pas.
        const bountyId: string | null = row?.bountyId ?? null;
        if (!bountyId) {
            setBountyFiche(null);
            return;
        }
        let cancelled = false;
        setLoadingBountyFiche(true);
        getBountyFiche(bountyId)
            .then((res) => {
                if (!cancelled) setBountyFiche(res.success && res.data ? res.data : null);
            })
            .catch(() => {
                if (!cancelled) setBountyFiche(null);
            })
            .finally(() => {
                if (!cancelled) setLoadingBountyFiche(false);
            });
        return () => { cancelled = true; };
    }, [isOpen, activeBountyId, bounties]);


    return (
        <>
        <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !monsterFiche) onClose(); }}>
            <DialogContent 
                showCloseButton={false} 
                overlayClassName="da-map-scrim"
                data-da="wakfu"
                data-block="emeraude"
                className="da-portal da-map-panel flex h-[min(850px,90dvh)] w-[95vw] max-w-6xl flex-col overflow-hidden p-0 text-foreground"
            >
                {/* En-tête — grammaire « landing » : eyebrow + titre + fermeture. */}
                <MapOverlayHeader
                    icon={<MapPin size={18} aria-hidden="true" />}
                    title={zoneName}
                    subtitle={`Zone analysée · [${position.displayX}, ${position.displayY}]`}
                    onClose={onClose}
                    closeLabel="Fermer la fiche de zone"
                />

                {/* Content */}
                <div className="flex-1 overflow-hidden flex flex-col">
                    {loading ? (
                        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
                            <Loader2 size={26} className="animate-spin" />
                            <p className="text-xs">Analyse de la zone…</p>
                        </div>
                    ) : (
                        <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-5 md:px-6">
                            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full flex flex-col gap-5">
                                {/* Barre d'onglets : un seul segment (verre dépoli), aucune couleur pleine. */}
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                                    <TabsList className="da-map-tabs h-auto">
                                        <TabsTrigger value="tuile" className="da-map-tab flex items-center gap-2">
                                            <img src="/assets/dofus/map-layers/icon-zones-on.png" alt="" className="w-3.5 h-3.5 object-contain" /> Tuile HD
                                        </TabsTrigger>
                                        <TabsTrigger value="quetes" className="da-map-tab flex items-center gap-2">
                                            <img src="/assets/dofus/icons/quest.png" alt="" className="w-3.5 h-3.5 object-contain" /> Quêtes
                                        </TabsTrigger>
                                        <TabsTrigger value="archis" className="da-map-tab flex items-center gap-2">
                                            <img src="/assets/icons/ocre.png" alt="" className="w-3.5 h-3.5 object-contain" /> Archimonstres
                                        </TabsTrigger>
                                        <TabsTrigger value="bounties" className="da-map-tab flex items-center gap-2">
                                            <img src="/assets/avis/avitons.png" alt="" className="w-3.5 h-3.5 object-contain" /> Avis de recherche
                                        </TabsTrigger>
                                        <TabsTrigger value="families" className="da-map-tab flex items-center gap-2">
                                            <img src="/assets/dofus/game-icons/crossed-swords.png" alt="" className="w-3.5 h-3.5 object-contain" /> Familles
                                        </TabsTrigger>
                                    </TabsList>
                                    <span className="text-xs text-muted-foreground">
                                        Archimonstres :{" "}
                                        <strong className="font-semibold tabular-nums text-foreground">
                                            {isGuildMode
                                                ? `${archis.filter(a => a.state !== 'MANQUANT').length} / ${archis.length}`
                                                : archis.length}
                                        </strong>
                                    </span>
                                </div>


                                {/* TAB: TUILE HD */}
                                <TabsContent value="tuile" className="m-0">
                                    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
                                        {/* Tuile HD grande — ratio natif 1910×970 et hauteur propre :
                                            sans ratio fixe, la grille étire la tuile à la hauteur de la
                                            colonne de droite et `object-cover` la recadre/zoome. */}
                                        <div className="lg:col-span-3 self-start relative w-full aspect-[1910/970] rounded-lg overflow-hidden bg-background/60 border border-border/10">
                                            {resolvedMapId ? (
                                                <>
                                                    <img
                                                        src={`/game-data/hd_maps/${resolvedMapId}.webp`}
                                                        alt={zoneName}
                                                        className="w-full h-full object-contain"
                                                        onError={(e) => {
                                                            (e.target as HTMLImageElement).style.opacity = '0.2';
                                                        }}
                                                    />
                                                    <div className="absolute inset-0 bg-gradient-to-t from-background/70 via-transparent to-transparent pointer-events-none" />
                                                    <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-background/80  border border-border/20 text-[10px] font-bold uppercase text-info tracking-wide">
                                                        HD MAP
                                                    </div>
                                                    <div className="absolute bottom-3 left-3 flex items-center gap-2">
                                                        <span className="px-3 py-1.5 rounded-xl bg-background/80  border border-border/15 text-foreground/80 font-mono font-bold text-xs">
                                                            [{position.displayX}, {position.displayY}]
                                                        </span>
                                                    </div>
                                                </>
                                            ) : (
                                                <div className="flex flex-col items-center justify-center h-full w-full gap-4 text-foreground/20 p-8">
                                                    <Map size={48} />
                                                    <p className="text-xs text-muted-foreground">Aucune tuile disponible</p>
                                                </div>
                                            )}
                                        </div>

                                        {/* Infos rapides */}
                                        <div className="lg:col-span-2 flex flex-col gap-4">
                                            {/* Stats Zone */}
                                            <div className="space-y-3 rounded-lg border border-border bg-surface/60 p-4">
                                                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Infos de la zone</p>
                                                <div className="space-y-3">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-xs text-muted-foreground flex items-center gap-2">
                                                            <img src="/assets/icons/ocre.png" alt="" className="w-4 h-4 object-contain" /> Archimonstres
                                                        </span>
                                                        <span className="text-sm font-semibold tabular-nums text-foreground">{archis.length}</span>
                                                    </div>
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-xs text-muted-foreground flex items-center gap-2">
                                                            <img src="/assets/avis/avitons.png" alt="" className="w-4 h-4 object-contain" /> Avis de Recherche
                                                        </span>
                                                        <span className="text-sm font-semibold tabular-nums text-foreground">{bounties.length}</span>
                                                    </div>
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-xs text-muted-foreground flex items-center gap-2">
                                                            <img src="/assets/dofus/game-icons/crossed-swords.png" alt="" className="w-4 h-4 object-contain" /> Familles
                                                        </span>
                                                        <span className="text-sm font-semibold tabular-nums text-foreground">{monsters?.families?.length ?? 0}</span>
                                                    </div>
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-xs text-muted-foreground flex items-center gap-2">
                                                            <img src="/assets/dofus/map-layers/icon-dungeon-color.png" alt="" className="w-4 h-4 object-contain" /> Donjons
                                                        </span>
                                                        <span className="text-sm font-semibold tabular-nums text-foreground">{dungeons.length}</span>
                                                    </div>
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-xs text-muted-foreground flex items-center gap-2">
                                                            <img src="/assets/dofus/icons/quest.png" alt="" className="w-4 h-4 object-contain" /> Quêtes
                                                        </span>
                                                        <span className="text-sm font-semibold tabular-nums text-foreground">{questsLoading ? "…" : quests.length}</span>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Donjons de la zone */}
                                            {dungeons.length > 0 && (
                                                <div className="p-4 rounded-lg bg-surface/60 border border-border/80 space-y-3">
                                                    <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                                                        <img src="/assets/dofus/map-layers/icon-dungeon-color.png" alt="" className="w-3.5 h-3.5 object-contain" /> Donjons
                                                    </p>
                                                    <div className="space-y-2">
                                                        {dungeons.map((dj: any) => (
                                                            <button
                                                                key={dj.id}
                                                                type="button"
                                                                onClick={() => onOpenDungeon?.(dj)}
                                                                title={`Voir la fiche de ${dj.bossName || dj.name}`}
                                                                className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-border/40 bg-background/50 p-2.5 text-left transition-all hover:border-warning/30 hover:bg-background/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                            >
                                                                <div className="w-8 h-8 rounded-lg bg-background/40 border border-border/60 flex items-center justify-center shrink-0 overflow-hidden">
                                                                    {dj.imageUrl ? (
                                                                        <img src={dj.imageUrl} alt="" className="w-6 h-6 object-contain" />
                                                                    ) : (
                                                                        <img src="/assets/dofus/map-layers/icon-dungeon-color.png" alt="" className="w-4 h-4 object-contain opacity-40" />
                                                                    )}
                                                                </div>
                                                                <div className="flex-1 min-w-0">
                                                                    <p className="text-xs font-bold text-foreground truncate leading-none">{dj.name}</p>
                                                                    <p className="text-[11px] text-muted-foreground">Niv. {dj.level}{dj.bossName ? ` · ${dj.bossName}` : ""}</p>
                                                                </div>
                                                                <ExternalLink size={12} className="shrink-0 text-muted-foreground/50" aria-hidden="true" />
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Accès rapide aux autres onglets — même grammaire sobre partout. */}
                                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                {([
                                                    { tab: "archis", label: "Archis", icon: "/assets/icons/ocre.png" },
                                                    { tab: "quetes", label: "Quêtes", icon: "/assets/dofus/icons/quest.png" },
                                                    { tab: "bounties", label: "Avis", icon: "/assets/avis/avitons.png" },
                                                    { tab: "families", label: "Familles", icon: "/assets/dofus/game-icons/crossed-swords.png" },
                                                ] as const).map((shortcut) => (
                                                    <button
                                                        key={shortcut.tab}
                                                        type="button"
                                                        onClick={() => setActiveTab(shortcut.tab)}
                                                        className="flex flex-col items-center gap-1.5 rounded-xl border border-border bg-surface/60 p-3 text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                                                    >
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img src={shortcut.icon} alt="" className="h-5 w-5 object-contain" />
                                                        <span className="text-[11px] font-semibold">{shortcut.label}</span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                </TabsContent>

                                {/* TAB: QUÊTES DE LA TUILE */}
                                <TabsContent value="quetes" className="m-0 space-y-4">
                                    <div className="flex items-center justify-between border-b border-border/40 pb-2">
                                        <span className="text-xs font-semibold text-muted-foreground flex items-center gap-2">
                                            <img src="/assets/dofus/icons/quest.png" alt="" className="w-4 h-4 object-contain" />
                                            Quêtes de la tuile ({questsLoading
                                                ? "…"
                                                : questFiltersActive
                                                    ? `${filteredQuests.length} / ${quests.length}`
                                                    : quests.length})
                                        </span>
                                    </div>
                                    {!questsLoading && !questsError && quests.length > 0 && (
                                        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                                            <div className="relative min-w-0 flex-1">
                                                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                                                <input
                                                    type="search"
                                                    value={questQuery}
                                                    onChange={(event) => setQuestQuery(event.target.value)}
                                                    placeholder="Rechercher une quête, un PNJ, un objectif…"
                                                    aria-label="Rechercher dans les quêtes de la tuile"
                                                    className="h-10 w-full rounded-xl border border-border bg-background/60 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                />
                                            </div>
                                            {questTypeOptions.length > 1 && (
                                                <FilterDropdown
                                                    value={questTypeFilter}
                                                    onChange={setQuestTypeFilter}
                                                    ariaLabel="Filtrer par type de quête"
                                                    options={[
                                                        { value: QUEST_FILTER_ALL, label: `Tous les types (${quests.length})` },
                                                        ...questTypeOptions.map((option) => ({
                                                            value: option.value,
                                                            label: `${option.label} (${option.count})`,
                                                        })),
                                                    ]}
                                                />
                                            )}
                                            {questChainOptions.length > 1 && (
                                                <FilterDropdown
                                                    value={questChainFilter}
                                                    onChange={setQuestChainFilter}
                                                    ariaLabel="Filtrer par Dofus ou chaîne"
                                                    options={[
                                                        { value: QUEST_FILTER_ALL, label: `Tous les Dofus (${quests.length})` },
                                                        ...questChainOptions.map((option) => ({
                                                            value: option.value,
                                                            label: `${option.label} (${option.count})`,
                                                        })),
                                                    ]}
                                                />
                                            )}
                                            {questFiltersActive && (
                                                <button
                                                    type="button"
                                                    onClick={resetQuestFilters}
                                                    className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-border bg-background/60 px-3 text-xs font-bold text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                >
                                                    Réinitialiser
                                                </button>
                                            )}
                                        </div>
                                    )}
                                    {questsLoading ? (
                                        <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                                            <Loader2 size={16} className="animate-spin" /> Chargement des quêtes…
                                        </div>
                                    ) : questsError ? (
                                        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border py-14 text-center">
                                            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-surface">
                                                <img src="/assets/dofus/icons/quest.png" alt="" className="h-6 w-6 object-contain opacity-60" />
                                            </div>
                                            <p className="text-sm font-semibold text-foreground">Quêtes indisponibles pour cette tuile</p>
                                            <p className="max-w-md text-xs text-muted-foreground">{questsError}</p>
                                        </div>
                                    ) : quests.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border py-14 text-center">
                                            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-surface">
                                                <img src="/assets/dofus/icons/quest.png" alt="" className="h-6 w-6 object-contain opacity-60" />
                                            </div>
                                            <p className="text-sm font-semibold text-foreground">Aucune quête référencée sur cette tuile</p>
                                            <p className="max-w-md text-xs text-muted-foreground">
                                                Les quêtes dont le départ ou un objectif est localisé sur cette tuile apparaîtront ici.
                                            </p>
                                            <p className="max-w-md text-[11px] text-muted-foreground/80">
                                                Toutes les quêtes du référentiel local ne sont pas encore localisées sur la carte : certaines tuiles peuvent rester vides.
                                            </p>
                                        </div>
                                    ) : filteredQuests.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border py-12 text-center">
                                            <Search className="h-5 w-5 text-muted-foreground/60" aria-hidden="true" />
                                            <p className="text-sm font-semibold text-foreground">Aucune quête ne correspond aux filtres</p>
                                            <p className="max-w-md text-xs text-muted-foreground">
                                                Ajuste la recherche ou les filtres pour retrouver les quêtes de cette tuile.
                                            </p>
                                            <button
                                                type="button"
                                                onClick={resetQuestFilters}
                                                className="inline-flex min-h-9 items-center justify-center rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-foreground transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            >
                                                Réinitialiser les filtres
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="space-y-3">
                                            {filteredQuests.map((quest) => {
                                                const dofus = quest.chain?.dofus ?? null;
                                                const href = isGuildMode && guildId
                                                    ? (dofus?.slug ? `/dashboard/${guildId}/quetes-dofus/${dofus.slug}` : `/dashboard/${guildId}/quetes-dofus`)
                                                    : null;
                                                const metaParts = [
                                                    dofus?.name || null,
                                                    quest.chain?.sectionName || null,
                                                    quest.questType || null,
                                                    quest.levelMin != null
                                                        ? `Niv. ${quest.levelMin}${quest.levelMax != null && quest.levelMax !== quest.levelMin ? `–${quest.levelMax}` : ""}`
                                                        : null,
                                                    quest.stepOrder > 0 ? `Étape ${quest.stepOrder}` : null,
                                                ].filter((part): part is string => Boolean(part));
                                                return (
                                                    <article key={quest.id} className="rounded-lg border border-border/60 bg-surface/50 p-4 space-y-2">
                                                        <div className="flex items-start gap-3">
                                                            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/60 bg-background/40">
                                                                {dofus?.imageUrl ? (
                                                                    <img src={dofus.imageUrl} alt="" className="h-7 w-7 object-contain" />
                                                                ) : (
                                                                    <img src={questTypeIconPath(quest.questTypeKey)} alt="" className="h-5 w-5 object-contain opacity-80" />
                                                                )}
                                                            </div>
                                                            <div className="min-w-0 flex-1 space-y-1">
                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                    {href ? (
                                                                        <Link
                                                                            href={href}
                                                                            title={`Ouvrir ${dofus?.name || quest.name} dans les quêtes Dofus`}
                                                                            className="rounded text-xs font-bold text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                                        >
                                                                            {quest.name}
                                                                        </Link>
                                                                    ) : (
                                                                        <span className="text-xs font-bold text-foreground">{quest.name}</span>
                                                                    )}
                                                                    {quest.isDungeon && (
                                                                        <span className="rounded border border-warning/20 bg-warning/10 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                                                            Donjon
                                                                        </span>
                                                                    )}
                                                                    {quest.isOptional && (
                                                                        <span className="rounded border border-border/60 bg-surface/5 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                                                            Optionnelle
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {metaParts.length > 0 && (
                                                                    <p className="truncate text-[11px] text-muted-foreground">
                                                                        {metaParts.join(" · ")}
                                                                    </p>
                                                                )}
                                                                {quest.npcs.length > 0 && (
                                                                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                                                        {quest.npcs.map((npc, npcIndex) => (
                                                                            <NpcBadge
                                                                                key={`${quest.id}-npc-${npc.npcId ?? npcIndex}`}
                                                                                npcId={npc.npcId}
                                                                                name={npc.name}
                                                                                showName
                                                                                className="max-w-full"
                                                                            />
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            {(quest.noobsUrl || quest.dofusDbUrl) && (
                                                                <div className="flex shrink-0 items-center gap-1.5">
                                                                    {quest.noobsUrl && (
                                                                        <a
                                                                            href={quest.noobsUrl}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            title="Fiche DofusPourLesNoobs"
                                                                            aria-label={`Fiche DofusPourLesNoobs de ${quest.name}`}
                                                                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/60 bg-background/40 transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                                        >
                                                                            <SourceLinkIcon url={quest.noobsUrl} />
                                                                        </a>
                                                                    )}
                                                                    {quest.dofusDbUrl && (
                                                                        <a
                                                                            href={quest.dofusDbUrl}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            title="Fiche DofusDB"
                                                                            aria-label={`Fiche DofusDB de ${quest.name}`}
                                                                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/60 bg-background/40 transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                                        >
                                                                            <SourceLinkIcon url={quest.dofusDbUrl} />
                                                                        </a>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                        {quest.objectives.length > 0 && (
                                                            <div className="space-y-1 border-t border-border/40 pt-2">
                                                                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                                    Objectifs liés à la tuile
                                                                </p>
                                                                <ul className="space-y-1">
                                                                {quest.objectives.map((objective, index) => (
                                                                    <li key={`${quest.id}-obj-${index}`} className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                                                                        <span className="mt-[5px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60" />
                                                                        <span className="min-w-0 break-words">
                                                                            {objective.title ? `${objective.title} — ${objective.text}` : objective.text}
                                                                        </span>
                                                                    </li>
                                                                ))}
                                                                </ul>
                                                            </div>
                                                        )}
                                                    </article>
                                                );
                                            })}
                                        </div>
                                    )}
                                </TabsContent>

                                {/* TAB: ARCHIMONSTRES */}
                                <TabsContent value="archis" className="m-0 space-y-6">
                                    <div className={`grid grid-cols-1 ${(!isGuildMode && dungeons.length === 0) ? 'lg:grid-cols-1' : 'lg:grid-cols-3'} gap-6`}>
                                        {/* Colonne Gauche : Liste des Archimonstres de la zone */}
                                        <div className={`${(!isGuildMode && dungeons.length === 0) ? 'lg:col-span-1' : 'lg:col-span-2'} space-y-3`}>
                                            <div className="flex items-center justify-between pb-2 border-b border-border/40">
                                                <span className="text-xs font-semibold text-muted-foreground flex items-center gap-2">
                                                    <img src="/assets/icons/ocre.png" alt="" className="w-4 h-4 object-contain" />
                                                    Archimonstres du secteur ({archis.length})
                                                </span>
                                            </div>

                                            {archis.length > 0 ? (
                                                <div className={`grid grid-cols-1 ${(!isGuildMode && dungeons.length === 0) ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
                                                    {archis.map((archi) => {
                                                        const isMissing = archi.state === 'MANQUANT';
                                                        const showGuildStatus = isGuildMode && archi.state !== 'INCONNU';
                                                        // Fiche du monstre : un archimonstre EST un monstre
                                                        // (race 78) ⇒ `/bestiaire/<slug>`, jamais une URL inventée.
                                                        const archiFicheHref = monsterFicheHref(isGuildMode ? guildId : null, { name: archi.name });
                                                        return (
                                                            <div 
                                                                key={archi.id} 
                                                                className={`flex items-center gap-3 p-3 rounded-lg border transition-all ${
                                                                    showGuildStatus 
                                                                        ? isMissing 
                                                                            ? 'bg-danger/5 border-danger/15 hover:border-danger/30' 
                                                                            : 'bg-success/5 border-success/15 hover:border-success/30'
                                                                        : 'bg-surface/50 border-border/60 hover:border-warning/30'
                                                                }`}
                                                            >
                                                                <div className="w-10 h-10 rounded-xl bg-background/40 border border-border/60 overflow-hidden flex items-center justify-center shrink-0">
                                                                    <img src={archi.image} alt="" className="w-8 h-8 object-contain" />
                                                                </div>
                                                                <div className="flex-1 min-w-0">
                                                                    {isGuildMode ? (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setMonsterFiche({ slug: slugifyBossName(archi.name), name: archi.name })}
                                                                            title={`Ouvrir la fiche interne de ${archi.name}`}
                                                                            className={`block max-w-full truncate text-left text-xs font-bold leading-tight hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${showGuildStatus ? (isMissing ? 'text-danger' : 'text-success') : 'text-foreground'}`}
                                                                        >
                                                                            {archi.name}
                                                                        </button>
                                                                    ) : archiFicheHref ? (
                                                                        <Link
                                                                            href={archiFicheHref}
                                                                            title={`Ouvrir la fiche de ${archi.name}`}
                                                                            className={`block truncate text-xs font-bold leading-tight hover:underline ${showGuildStatus ? (isMissing ? 'text-danger' : 'text-success') : 'text-foreground'}`}
                                                                        >
                                                                            {archi.name}
                                                                        </Link>
                                                                    ) : (
                                                                        <p className={`text-xs font-bold truncate leading-tight ${showGuildStatus ? (isMissing ? 'text-danger' : 'text-success') : 'text-foreground'}`}>
                                                                            {archi.name}
                                                                        </p>
                                                                    )}
                                                                    <p className="text-[11px] text-foreground/40 truncate">
                                                                        {archi.subzone || archi.zone || "Zone inconnue"}
                                                                    </p>
                                                                </div>
                                                                <div className="flex shrink-0 items-center gap-1.5">
                                                                    {showGuildStatus ? (
                                                                        isMissing ? (
                                                                            <span className="px-2 py-0.5 rounded-lg bg-danger/10 border border-danger/20 text-danger text-[10px] font-bold">
                                                                                Manquant
                                                                            </span>
                                                                        ) : (
                                                                            <span className="px-2 py-0.5 rounded-lg bg-success/10 border border-success/20 text-success text-[10px] font-bold">
                                                                                {archi.owned > 1 ? `x${archi.owned}` : 'Capturé'}
                                                                            </span>
                                                                        )
                                                                    ) : archi.step > 0 ? (
                                                                        <span className="px-2 py-0.5 rounded-lg bg-warning/10 border border-warning/20 text-warning text-[10px] font-bold">
                                                                            Étape {archi.step}
                                                                        </span>
                                                                    ) : (
                                                                        // Sans compte Metamob lié, l'« étape » n'existe pas :
                                                                        // on affiche le **niveau réel** du monstre, jamais un faux.
                                                                        <span className="px-2 py-0.5 rounded-lg bg-surface/5 border border-border/60 text-foreground/50 text-[10px] font-bold tabular-nums">
                                                                            Niv. {archi.levelMin || archi.levelMax || "?"}
                                                                        </span>
                                                                    )}
                                                                    {/* Source officielle de la Quête Ocre (URL vérifiée). */}
                                                                    <a
                                                                        href="https://www.metamob.fr/"
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        title="Ouvrir Metamob"
                                                                        className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-border/60 text-foreground/40 transition-colors hover:text-warning"
                                                                    >
                                                                        <ExternalLink size={12} />
                                                                    </a>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            ) : (
                                                <div className="py-16 flex flex-col items-center justify-center gap-3 bg-surface/30 border border-dashed border-border rounded-lg p-6 text-center">
                                                    <img src="/assets/icons/ocre.png" alt="" className="w-10 h-10 object-contain opacity-30" />
                                                    <p className="text-caption text-foreground/40 font-medium">
                                                        {isGuildMode && error === "Compte non lié" 
                                                            ? "Liez votre compte Metamob pour voir vos archimonstres"
                                                            : "Aucun archimonstre détecté dans ce secteur"}
                                                    </p>
                                                    {isGuildMode && error === "Compte non lié" && (
                                                        <a 
                                                            href={`/dashboard/${guildId}/profile`}
                                                            className="mt-2 px-4 py-2 rounded-xl bg-warning hover:bg-warning text-foreground text-caption font-bold transition-all flex items-center gap-2"
                                                        >
                                                            <Sparkles size={14} /> Lier mon compte Metamob
                                                        </a>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {/* Colonne Droite (1/3) : Échanges Ocre Actifs (GUILDE UNIQUEMENT) & Donjons */}
                                        {(isGuildMode || dungeons.length > 0) && (
                                            <div className="space-y-6">
                                                {/* Section Échanges de Guilde pour cette zone — strictement masquée en mode public */}
                                                {isGuildMode && (
                                                    <section className="space-y-3">
                                                        <div className="flex items-center justify-between pb-2 border-b border-border/40">
                                                            <span className="text-caption font-bold text-warning flex items-center gap-1.5 uppercase tracking-wider">
                                                                <img src="/assets/icons/kama.png" alt="" className="w-3.5 h-3.5 object-contain" /> Échanges disponibles ({trades.length})
                                                            </span>
                                                        </div>

                                                        {tradesLoading ? (
                                                            <div className="p-4 rounded-xl bg-surface/20 text-caption text-foreground/40  flex items-center gap-2">
                                                                <Loader2 size={13} className="animate-spin" /> Recherche d'échanges de guilde...
                                                            </div>
                                                        ) : trades.length > 0 ? (
                                                            <div className="space-y-2">
                                                                {trades.map((t) => (
                                                                    <div key={t.id} className="p-3 rounded-xl bg-surface/50 border border-border/60 hover:border-warning/30 transition-all space-y-1.5">
                                                                        <div className="flex items-center gap-2">
                                                                            {t.monsterImageUrl && (
                                                                                <img src={t.monsterImageUrl} alt="" className="w-6 h-6 object-contain rounded bg-background/40 shrink-0" />
                                                                            )}
                                                                            <span className="text-xs font-bold text-foreground truncate flex-1">{t.monsterName}</span>
                                                                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-warning/10 text-warning border border-warning/20">
                                                                                Dispo
                                                                            </span>
                                                                        </div>
                                                                        <div className="text-[11px] text-foreground/50 flex items-center justify-between">
                                                                            <span>Proposé par : <strong className="text-foreground/80">{t.requesterName}</strong></span>
                                                                            {t.targetName && <span className="text-foreground/40">→ {t.targetName}</span>}
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        ) : (
                                                            <div className="p-4 rounded-xl bg-surface/20 border border-dashed border-border/50 text-caption text-foreground/40 text-center">
                                                                Aucun membre de la guilde ne propose d'échange actif sur cette zone pour le moment.
                                                            </div>
                                                        )}
                                                    </section>
                                                )}

                                                {/* Donjons de la Zone */}
                                                {dungeons.length > 0 && (
                                                    <section className="space-y-3">
                                                        <div className="flex items-center justify-between pb-2 border-b border-border/40">
                                                            <span className="text-caption font-bold text-warning flex items-center gap-1.5 uppercase tracking-wider">
                                                                <img src="/assets/dofus/map-layers/icon-dungeon-color.png" alt="" className="w-3.5 h-3.5 object-contain" /> Donjons ({dungeons.length})
                                                            </span>
                                                        </div>
                                                        <div className="space-y-2">
                                                            {dungeons.map((dj) => (
                                                                <button
                                                                    key={dj.id}
                                                                    type="button"
                                                                    onClick={() => onOpenDungeon?.(dj)}
                                                                    title={`Voir la fiche de ${dj.bossName || dj.name}`}
                                                                    className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-border/60 bg-surface/50 p-3 text-left transition-all hover:border-warning/30 hover:bg-surface/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                                >
                                                                    <div className="w-9 h-9 rounded-lg bg-background/40 border border-border/60 overflow-hidden flex items-center justify-center shrink-0">
                                                                        {dj.imageUrl ? (
                                                                            <img src={dj.imageUrl} alt="" className="w-7 h-7 object-contain" />
                                                                        ) : (
                                                                            <img src="/assets/dofus/map-layers/icon-dungeon-color.png" alt="" className="w-5 h-5 object-contain opacity-40" />
                                                                        )}
                                                                    </div>
                                                                    <div className="flex-1 min-w-0">
                                                                        <p className="text-xs font-bold text-foreground truncate leading-none mb-0.5">{dj.name}</p>
                                                                        <p className="text-[11px] text-warning/70">Niveau {dj.level} · {dj.bossName || "Boss"}</p>
                                                                    </div>
                                                                    <ExternalLink size={12} className="shrink-0 text-muted-foreground/50" aria-hidden="true" />
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </section>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </TabsContent>

                                {/* TAB: AVIS DE RECHERCHE — la vraie fiche de l'avis (rendu partagé) */}
                                <TabsContent value="bounties" className="m-0">
                                    {bounties.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border py-14 text-center">
                                            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-surface">
                                                <ShieldAlert className="text-muted-foreground" size={22} />
                                            </div>
                                            <p className="text-sm font-semibold text-foreground">Zone sécurisée</p>
                                            <p className="max-w-md text-xs text-muted-foreground">
                                                Aucun avis de recherche signalé dans cette zone.
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="space-y-4">
                                            {bounties.length > 1 && (
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {bounties.map((bounty: any) => (
                                                        <button
                                                            key={bounty.id}
                                                            type="button"
                                                            onClick={() => setActiveBountyId(bounty.id)}
                                                            className={
                                                                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors " +
                                                                (activeBountyId === bounty.id
                                                                    ? "border-border-strong bg-surface text-foreground"
                                                                    : "border-border text-muted-foreground hover:text-foreground")
                                                            }
                                                        >
                                                            {bounty.name}
                                                            {!bounty.ficheAvailable && (
                                                                <span className="text-[10px] text-muted-foreground/70">(sans fiche)</span>
                                                            )}
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                            <BountyFicheView
                                                fiche={bountyFiche}
                                                guildId={isGuildMode ? (guildId as string) : ""}
                                                loading={loadingBountyFiche}
                                                showOverlayAction={isGuildMode}
                                                fallbackImageUrl={bounties.find((b: any) => b.id === activeBountyId)?.imageUrl ?? null}
                                                emptyTitle="Fiche non disponible"
                                                emptyHint="Aucune fiche disponible pour le moment."
                                            />
                                        </div>
                                    )}
                                </TabsContent>
                                <TabsContent value="families" className="m-0">
                                    <div className="space-y-6">
                                        {/* Filtre par **type** de créature (super-famille officielle) —
                                            le MÊME menu déroulant du design system que les fiches
                                            monstres, alimenté par la sous-zone réelle. */}
                                        {familyTypes.length > 1 && (
                                            <FilterDropdown
                                                value={familyType}
                                                onChange={setFamilyType}
                                                ariaLabel="Filtrer par type de créature"
                                                options={[
                                                    { value: "", label: `Tous les types (${familyGroups.length})` },
                                                    ...familyTypes.map((type) => ({ value: type, label: type })),
                                                ]}
                                            />
                                        )}
                                        {visibleFamilyGroups.length > 0 ? (
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                {/* Familles RÉELLEMENT peuplées de la zone (règle pure
                                                    `@/lib/zone-families`) : aucune famille vide, aucun monstre
                                                    rattaché à la mauvaise famille. */}
                                                {visibleFamilyGroups.map(({ family, monsters: familyMonsters }) => {
                                                    const familyImg = family.imageUrl
                                                        ? (family.imageUrl.startsWith('/') || family.imageUrl.startsWith('http')
                                                            ? family.imageUrl
                                                            : `/api/assets-dofus/monsters/${family.imageUrl}`)
                                                        : (familyMonsters[0]?.imageUrl || null);

                                                    return (
                                                        <div key={family.id} className="flex flex-col rounded-lg border border-border/10 bg-background/25 p-5 space-y-4">
                                                            {/* Header Famille */}
                                                            <div className="flex items-center gap-4">
                                                                <div className="w-14 h-14 rounded-xl bg-background/40 border border-border/60 flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                                                                    {familyImg ? (
                                                                        <img
                                                                            src={familyImg}
                                                                            alt={family.name}
                                                                            className="w-full h-full object-contain"
                                                                            onError={(e) => {
                                                                                // Fallback silencieux si l'image distante échoue
                                                                                (e.target as HTMLElement).style.display = 'none';
                                                                            }}
                                                                        />
                                                                    ) : (
                                                                        <Ghost className="text-info/30 w-7 h-7" />
                                                                    )}
                                                                </div>

                                                                <div className="flex-1 min-w-0">
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="text-caption font-bold text-info uppercase tracking-wider">
                                                                            Famille
                                                                        </span>
                                                                        {family.level && (
                                                                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-info/10 border border-info/20 text-info font-semibold">
                                                                                Niv. {family.level}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <h4 className="text-base font-bold text-foreground truncate">
                                                                        {family.name}
                                                                    </h4>
                                                                    <p className="text-caption text-foreground/50">
                                                                        {familyMonsters.length} espèce{familyMonsters.length > 1 ? 's' : ''} répertoriée{familyMonsters.length > 1 ? 's' : ''}
                                                                    </p>
                                                                </div>
                                                            </div>

                                                            {/* Liste des monstres membres — cliquables vers LEUR fiche
                                                                quand une fiche est publiée (slug lu en base). */}
                                                            {familyMonsters.length > 0 && (
                                                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-3 border-t border-border/10">
                                                                    {familyMonsters.map((m: any) => {
                                                                        const monsterImg = m.imageUrl
                                                                            ? (m.imageUrl.startsWith('/') || m.imageUrl.startsWith('http')
                                                                                ? m.imageUrl
                                                                                : `/api/assets-dofus/monsters/${m.imageUrl}`)
                                                                            : null;
                                                                        // Lien vers la fiche : `null` quand aucune fiche n'est publiée
                                                                        // (jamais d'URL fabriquée à partir du nom ⇒ aucun 404).
                                                                        const ficheHref = monsterFicheHref(isGuildMode ? guildId : null, m);
                                                                        const rowClass = `flex items-center gap-2 p-2 rounded-xl bg-background/30 border border-border/10 transition-colors ${ficheHref ? "hover:border-info/50" : "cursor-default"}`;
                                                                        const rowContent = (
                                                                            <>
                                                                                <div className="w-7 h-7 rounded-lg bg-background/30 flex items-center justify-center shrink-0 overflow-hidden">
                                                                                    {monsterImg ? (
                                                                                        <img
                                                                                            src={monsterImg}
                                                                                            alt={m.name}
                                                                                            className="w-full h-full object-contain"
                                                                                            onError={(e) => {
                                                                                                (e.target as HTMLElement).style.display = 'none';
                                                                                            }}
                                                                                        />
                                                                                    ) : (
                                                                                        <Ghost size={12} className="text-foreground/20" />
                                                                                    )}
                                                                                </div>
                                                                                <span className="text-caption font-medium text-foreground/80 truncate">
                                                                                    {m.name}
                                                                                </span>
                                                                            </>
                                                                        );

                                                                        if (isGuildMode) {
                                                                            return (
                                                                                <button
                                                                                    key={m.id}
                                                                                    type="button"
                                                                                    onClick={() => setMonsterFiche({ slug: slugifyBossName(m.name), name: m.name })}
                                                                                    title={`Ouvrir la fiche interne de ${m.name}`}
                                                                                    className={`${rowClass} text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
                                                                                >
                                                                                    {rowContent}
                                                                                </button>
                                                                            );
                                                                        }
                                                                        return ficheHref ? (
                                                                            <Link
                                                                                key={m.id}
                                                                                href={ficheHref}
                                                                                title={`Ouvrir la fiche de ${m.name}`}
                                                                                className={rowClass}
                                                                            >
                                                                                {rowContent}
                                                                            </Link>
                                                                        ) : (
                                                                            <div
                                                                                key={m.id}
                                                                                title={`${m.name} — aucune fiche publiée`}
                                                                                className={rowClass}
                                                                            >
                                                                                {rowContent}
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ) : (
                                            <div className="py-16 rounded-lg bg-surface/40 border border-dashed border-border flex flex-col items-center justify-center gap-3">
                                                <div className="w-12 h-12 rounded-xl bg-info/10 flex items-center justify-center border border-info/20">
                                                    <Ghost className="text-info" size={24} />
                                                </div>
                                                <div className="text-center space-y-1">
                                                    <h3 className="text-sm font-bold text-foreground">Aucune Famille Détectée</h3>
                                                    <p className="text-caption text-foreground/40 max-w-sm mx-auto">
                                                        Aucune famille de monstre n'est actuellement liée à cette zone.
                                                    </p>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </TabsContent>


                            </Tabs>
                        </div>
                    )}
                </div>

                {/* Pied de fenêtre — sobre, sans pastille clignotante ni emphase. */}
                <div className="da-map-footer">
                    <span className="truncate">
                        {zoneName} · [{position.displayX}, {position.displayY}]
                    </span>
                    <span className="shrink-0 opacity-70">
                        Carte du Monde — SigilOS
                    </span>
                </div>
            </DialogContent>
        </Dialog>
        {monsterFiche && (
            <RushMonsterFicheModal
                slug={monsterFiche.slug}
                name={monsterFiche.name}
                onClose={() => setMonsterFiche(null)}
            />
        )}
        </>
    );
}
