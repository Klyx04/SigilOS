"use client";

import { useState, useMemo, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
    Compass, X, Check, ChevronDown, ChevronUp,
    Sliders, MapPin, RotateCcw, CheckSquare,
    Globe, Map as MapIcon, Play, ArrowUpRight
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { MapOverlayCloseButton, MapOverlaySearch } from "./map-overlay-panel";

export interface HarvestSpot {
    x: number;
    y: number;
    count: number;
    subAreaId: number;
    worldId?: number;
}

export interface OptiFarmCircuit {
    zaapId: number;
    zaapName: string;
    zaapCoord: [number, number];
    zoneName?: string;
    subAreaId?: number;
    worldId?: number;
    totalResources: number;
    mapCount: number;
    path: { x: number; y: number; count?: number }[];
}

export interface HarvestResource {
    id: number;
    name: string;
    level: number;
    iconId: number;
    img: string;
    totalSpots: number;
    spots: HarvestSpot[];
    circuits?: OptiFarmCircuit[];
}

export interface HarvestJob {
    id: number;
    name: string;
    iconId: number;
    icon?: string;
    img: string;
    resources: HarvestResource[];
}

export interface HarvestOptiFarmPanelProps {
    jobsData: HarvestJob[];
    /** True pendant le premier chargement paresseux de harvest-resources.json. */
    isLoading?: boolean;
    selectedJobId: number;
    onSelectJobId: (jobId: number) => void;
    selectedResourceIds: Set<number>;
    onToggleResource: (resId: number) => void;
    onSelectAllUpToLevel: (level: number) => void;
    onClearResources: () => void;
    activeCircuit: OptiFarmCircuit | null;
    onSelectCircuit: (circuit: OptiFarmCircuit | null) => void;
    showZaaps: boolean;
    onToggleShowZaaps: () => void;
    isOpen: boolean;
    onClose: () => void;
    activeWorldId?: number;
    onSelectWorld?: (worldId: number) => void;
    worlds?: Array<{ id: number; name: any }>;
}

export function HarvestOptiFarmPanel({
    jobsData,
    isLoading = false,
    selectedJobId,
    onSelectJobId,
    selectedResourceIds,
    onToggleResource,
    onSelectAllUpToLevel,
    onClearResources,
    activeCircuit,
    onSelectCircuit,
    showZaaps,
    onToggleShowZaaps,
    isOpen,
    onClose,
    activeWorldId = 1,
    onSelectWorld,
    worlds = []
}: HarvestOptiFarmPanelProps) {
    const [levelFilter, setLevelFilter] = useState<number>(200);
    const [searchQuery, setSearchQuery] = useState("");
    const [isResourcesCollapsed, setIsResourcesCollapsed] = useState<boolean>(false);

    const getWorldName = useCallback((worldId: number): string => {
        if (worldId === 1) return "Monde des Douze (Amakna)";
        if (worldId === 2) return "Incarnam";
        const found = worlds.find(w => w.id === worldId);
        if (found) {
            if (typeof found.name === "string") return found.name;
            if (found.name?.fr) return found.name.fr;
        }
        return `Monde #${worldId}`;
    }, [worlds]);

    const currentJob = useMemo(() => {
        return jobsData.find(j => j.id === selectedJobId) || jobsData[0];
    }, [jobsData, selectedJobId]);

    // Compte du nombre de ressources disponibles par métier dans le monde actif
    const jobWorldResourceCounts = useMemo(() => {
        const counts = new Map<number, number>();
        jobsData.forEach(job => {
            const count = job.resources.filter(r => r.spots.some(sp => (sp.worldId || 1) === (activeWorldId || 1))).length;
            counts.set(job.id, count);
        });
        return counts;
    }, [jobsData, activeWorldId]);

    // Filtrer les ressources pour n'afficher QUE celles présentes dans le monde actuel
    const filteredResources = useMemo(() => {
        if (!currentJob) return [];
        return currentJob.resources.filter(r => {
            const hasSpotsInWorld = r.spots.some(sp => (sp.worldId || 1) === (activeWorldId || 1));
            if (!hasSpotsInWorld) return false;

            const matchesLevel = r.level <= levelFilter;
            const matchesSearch = !searchQuery.trim() || r.name.toLowerCase().includes(searchQuery.toLowerCase().trim());
            return matchesLevel && matchesSearch;
        });
    }, [currentJob, levelFilter, searchQuery, activeWorldId]);

    // Ressources correspondantes à la recherche mais disponibles dans d'autres mondes
    const otherWorldMatches = useMemo(() => {
        if (!searchQuery.trim()) return [];

        const matches: {
            resource: HarvestResource;
            jobName: string;
            jobId: number;
            availableWorlds: { worldId: number; worldName: string; spotCount: number; circuitCount: number }[];
        }[] = [];

        jobsData.forEach(job => {
            job.resources.forEach(res => {
                const matchesSearch = res.name.toLowerCase().includes(searchQuery.toLowerCase().trim());
                if (!matchesSearch) return;

                const worldsMap = new Map<number, { spotCount: number; circuitCount: number }>();
                res.spots.forEach(sp => {
                    const wId = sp.worldId || 1;
                    if (wId !== (activeWorldId || 1)) {
                        if (!worldsMap.has(wId)) {
                            worldsMap.set(wId, { spotCount: 0, circuitCount: 0 });
                        }
                        worldsMap.get(wId)!.spotCount += sp.count;
                    }
                });

                (res.circuits || []).forEach(c => {
                    const wId = c.worldId || 1;
                    if (wId !== (activeWorldId || 1) && worldsMap.has(wId)) {
                        worldsMap.get(wId)!.circuitCount += 1;
                    }
                });

                if (worldsMap.size > 0) {
                    const availableWorlds = Array.from(worldsMap.entries()).map(([worldId, data]) => ({
                        worldId,
                        worldName: getWorldName(worldId),
                        spotCount: data.spotCount,
                        circuitCount: data.circuitCount
                    }));

                    matches.push({
                        resource: res,
                        jobName: job.name,
                        jobId: job.id,
                        availableWorlds
                    });
                }
            });
        });

        return matches;
    }, [jobsData, searchQuery, activeWorldId, getWorldName]);

    // Filtrer les circuits selon les ressources cochées ET le monde actif
    const availableCircuits = useMemo(() => {
        const list: { circuit: OptiFarmCircuit; resourceName: string; resourceImg: string }[] = [];
        if (!currentJob) return list;

        currentJob.resources.forEach(res => {
            if (selectedResourceIds.has(res.id) && res.circuits) {
                res.circuits.forEach(c => {
                    if ((c.worldId || 1) === (activeWorldId || 1)) {
                        list.push({
                            circuit: c,
                            resourceName: res.name,
                            resourceImg: res.img
                        });
                    }
                });
            }
        });

        return list.sort((a, b) => b.circuit.totalResources - a.circuit.totalResources);
    }, [currentJob, selectedResourceIds, activeWorldId]);

    if (!isOpen) return null;

    return (
        <motion.div
            data-da="wakfu"
            data-block="emeraude"
            initial={{ opacity: 0, x: -50, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -50, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="da-portal da-map-panel fixed left-2 top-16 z-[1000] flex max-h-[calc(100dvh-90px)] w-[min(310px,calc(100vw-16px))] flex-col overflow-hidden text-xs sm:left-4 sm:top-20"
        >
            {/* Header */}
            <div className="da-map-head">
                <span className="da-map-head-emblem">
                    <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <div className="da-map-head-copy">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <h3 className="da-map-title">Récolte Opti-Farm</h3>
                        <span className="da-map-badge max-w-[120px] truncate" data-tone="ok" title={getWorldName(activeWorldId)}>
                            {getWorldName(activeWorldId)}
                        </span>
                    </div>
                    <p className="da-map-subtitle">
                        {isLoading && jobsData.length === 0
                            ? "Chargement des ressources…"
                            : `${filteredResources.length} ressource(s) disponibles`}
                    </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                    <button
                        type="button"
                        onClick={() => setIsResourcesCollapsed(prev => !prev)}
                        title={isResourcesCollapsed ? "Afficher les ressources" : "Replier les ressources"}
                        aria-label={isResourcesCollapsed ? "Afficher les ressources" : "Replier les ressources"}
                        aria-expanded={!isResourcesCollapsed}
                        className="da-map-icon-btn"
                    >
                        {isResourcesCollapsed ? <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />}
                    </button>

                    <MapOverlayCloseButton
                        onClose={onClose}
                        label="Fermer le panneau de récolte"
                    />
                </div>
            </div>

            {/* Helper Banner when on a sub-world (e.g. Château de Harebourg, Incarnam) */}
            {activeWorldId !== 1 && (
                <div className="da-map-banner">
                    <span className="truncate text-[11px] font-medium">
                        Carte secondaire ({getWorldName(activeWorldId)})
                    </span>
                    <button
                        type="button"
                        onClick={() => onSelectWorld && onSelectWorld(1)}
                        className="da-map-chip shrink-0"
                    >
                        <MapIcon className="h-3 w-3" aria-hidden="true" />
                        Monde Principal
                    </button>
                </div>
            )}

            {/* Sélecteur de Métier (Grille compacte 5 colonnes sans débordement avec badges de disponibilité) */}
            <div className="grid grid-cols-5 gap-1 border-b border-border/40 bg-muted/20 p-2">
                {jobsData.map(job => {
                    const isSelected = job.id === selectedJobId;
                    const countInWorld = jobWorldResourceCounts.get(job.id) || 0;
                    const shortName = job.name === "Alchimiste" ? "Alchi" : job.name === "Pêcheur" ? "Pêche" : job.name;
                    return (
                        <button
                            key={job.id}
                            type="button"
                            onClick={() => {
                                onSelectJobId(job.id);
                                onClearResources();
                                onSelectCircuit(null);
                            }}
                            aria-pressed={isSelected}
                            className={cn(
                                "relative flex flex-col items-center justify-center rounded-lg border px-0.5 py-1.5 text-center text-[10px] font-bold transition-all",
                                isSelected
                                    ? "scale-[1.02] border-primary bg-primary text-primary-foreground"
                                    : countInWorld === 0
                                        ? "border-border/20 bg-surface/30 text-muted-foreground/40 hover:bg-muted/30"
                                        : "border-border/40 bg-surface/60 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                            )}
                            title={`${job.name} (${countInWorld} ressource(s) ici)`}
                        >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={job.img} alt="" loading="lazy" className="mb-0.5 h-4 w-4 object-contain" />
                            <span className="w-full truncate text-center">{shortName}</span>
                            {countInWorld > 0 && (
                                <span className={cn(
                                    "absolute -right-1 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full border px-0.5 text-[8px] font-bold",
                                    isSelected ? "border-primary bg-background text-primary" : "border-primary/40 bg-primary/20 text-primary"
                                )}>
                                    {countInWorld}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>

            {/* Filtres & Slider de Niveau + Liste des ressources (Repliable) */}
            {!isResourcesCollapsed && (
                <>
                    <div className="da-map-tools">
                <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                        <Sliders className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        Niveau max : <strong className="text-foreground">{levelFilter}</strong>
                    </span>
                    <button
                        type="button"
                        onClick={() => onSelectAllUpToLevel(levelFilter)}
                        className="flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                    >
                        <CheckSquare className="h-3 w-3" aria-hidden="true" />
                        Cocher tout ≤ {levelFilter}
                    </button>
                </div>

                <div className="relative w-full px-0.5">
                    <input
                        type="range"
                        min="1"
                        max="200"
                        step="10"
                        value={levelFilter}
                        onChange={(e) => setLevelFilter(Number(e.target.value))}
                        aria-label="Niveau maximum des ressources"
                        className="da-map-range"
                        style={{
                            background: `linear-gradient(to right, var(--da-acc) 0%, var(--da-acc) ${((levelFilter - 1) / 199) * 100}%, var(--da-field) ${((levelFilter - 1) / 199) * 100}%, var(--da-field) 100%)`
                        }}
                    />
                    {/* Tick marks */}
                    <div className="mt-0.5 flex justify-between px-1">
                        {[1,50,100,150,200].map(v => (
                            <span key={v} className={cn(
                                "font-mono text-[8px] transition-colors",
                                levelFilter >= v ? "text-primary" : "text-muted-foreground/50"
                            )}>{v}</span>
                        ))}
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <MapOverlaySearch
                        value={searchQuery}
                        onChange={setSearchQuery}
                        placeholder="Rechercher une ressource..."
                        ariaLabel="Rechercher une ressource"
                        className="flex-1"
                    />
                    {selectedResourceIds.size > 0 && (
                        <button
                            type="button"
                            onClick={onClearResources}
                            title="Tout désélectionner"
                            aria-label="Tout désélectionner"
                            className="da-map-icon-btn"
                        >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                    )}
                </div>
            </div>

            {/* Content Body */}
            <div className="da-map-list max-h-[420px] gap-2 p-2">
                {isLoading && jobsData.length === 0 ? (
                    <div className="da-map-empty flex flex-col items-center gap-2">
                        <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary/20 border-t-primary" />
                        <span>Chargement des ressources de récolte…</span>
                    </div>
                ) : filteredResources.length === 0 ? (
                        otherWorldMatches.length > 0 ? (
                            <div className="space-y-2 pt-1">
                                <div className="da-map-card space-y-1 text-xs">
                                    <div className="da-map-badge" data-tone="amber">
                                        <Compass className="h-3 w-3" aria-hidden="true" />
                                        <span>Non disponible sur cette carte</span>
                                    </div>
                                    <p className="da-map-hint">
                                        Cette ressource existe dans un autre sous-monde. Clique pour ouvrir directement sa carte :
                                    </p>
                                </div>

                                {otherWorldMatches.map(({ resource, jobName, jobId, availableWorlds }) => (
                                    <div key={resource.id} className="da-map-card space-y-2">
                                        <div className="flex items-center gap-2.5">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src={resource.img}
                                                alt={resource.name}
                                                className="da-map-thumb"
                                            />
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                                                    <span className="truncate">{resource.name}</span>
                                                    <span className="font-mono text-[10px] text-muted-foreground">Niv.{resource.level}</span>
                                                </div>
                                                <div className="text-[10px] text-muted-foreground">
                                                    Métier : {jobName}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="space-y-1.5 border-t border-border/30 pt-1">
                                            {availableWorlds.map(aw => (
                                                <button
                                                    key={aw.worldId}
                                                    type="button"
                                                    onClick={() => {
                                                        onSelectJobId(jobId);
                                                        if (onSelectWorld) onSelectWorld(aw.worldId);
                                                        onToggleResource(resource.id);
                                                        toast.success(`Carte ouverte : ${aw.worldName} (${resource.name})`, { duration: 2000 });
                                                    }}
                                                    className="da-map-chip flex w-full justify-between normal-case tracking-normal"
                                                >
                                                    <span className="flex min-w-0 items-center gap-1.5">
                                                        <MapIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                                                        <span className="truncate">{aw.worldName}</span>
                                                        <span className="text-[10px] font-normal opacity-80">({aw.spotCount} spots)</span>
                                                    </span>
                                                    <span className="flex shrink-0 items-center gap-0.5 text-[10px] underline">
                                                        Ouvrir
                                                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="da-map-empty">
                                Aucune ressource trouvée pour ce filtre.
                            </div>
                        )
                    ) : (
                        <div className="space-y-2 pt-1">
                            <div className="space-y-1.5">
                                {filteredResources.map(res => {
                                    const isChecked = selectedResourceIds.has(res.id);
                                    const worldSpots = res.spots.filter(sp => (sp.worldId || 1) === (activeWorldId || 1)).reduce((acc, s) => acc + s.count, 0);
                                    const displaySpots = worldSpots > 0 ? worldSpots : res.totalSpots;

                                    return (
                                        <button
                                            key={res.id}
                                            type="button"
                                            onClick={() => onToggleResource(res.id)}
                                            aria-pressed={isChecked}
                                            data-active={isChecked ? "true" : undefined}
                                            className="da-map-row rounded-lg px-2 py-1.5"
                                        >
                                            <div className="flex min-w-0 items-center gap-2.5">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                    src={res.img}
                                                    alt={res.name}
                                                    className="da-map-thumb"
                                                />
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                                        <span className="truncate">{res.name}</span>
                                                        <span className="font-mono text-[10px] text-muted-foreground">Niv.{res.level}</span>
                                                    </div>
                                                    <div className="text-[10px] text-muted-foreground">
                                                        {displaySpots} spot{displaySpots > 1 ? "s" : ""}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className={cn(
                                                "flex h-5 w-5 items-center justify-center rounded-md border transition-all",
                                                isChecked 
                                                    ? "border-primary bg-primary text-primary-foreground" 
                                                    : "border-muted-foreground/40 bg-background"
                                            )}>
                                                {isChecked && <Check className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Section additionnelle si d'autres mondes ont aussi cette ressource */}
                            {otherWorldMatches.length > 0 && (
                                <div className="space-y-1.5 border-t border-border/30 pt-2">
                                    <div className="flex items-center gap-1 text-[11px] font-bold text-muted-foreground">
                                        <Globe className="h-3 w-3" aria-hidden="true" />
                                        <span>Aussi présent dans d&apos;autres mondes :</span>
                                    </div>
                                    {otherWorldMatches.map(({ resource, jobId, availableWorlds }) => (
                                        <div key={`other-${resource.id}`} className="space-y-1">
                                            {availableWorlds.map(aw => (
                                                <button
                                                    key={aw.worldId}
                                                    type="button"
                                                    onClick={() => {
                                                        onSelectJobId(jobId);
                                                        if (onSelectWorld) onSelectWorld(aw.worldId);
                                                        onToggleResource(resource.id);
                                                        toast.success(`Carte ouverte : ${aw.worldName} (${resource.name})`, { duration: 2000 });
                                                    }}
                                                    className="flex w-full items-center justify-between rounded-lg border border-border/30 bg-muted/30 px-2 py-1 text-[11px] font-semibold text-foreground/80 transition-all hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
                                                >
                                                    <span className="truncate">{aw.worldName} ({aw.spotCount} spots)</span>
                                                    <span className="flex items-center gap-0.5 text-[10px] opacity-75">
                                                        Ouvrir
                                                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
            </div>
            </>
            )}

            {/* ── Section Circuits Opti-Farm (Routes farm indisponibles selon consigne) ── */}
            {false && availableCircuits.length > 0 && (
                <div className="border-t border-border/40 bg-muted/10">
                    <div className="flex items-center justify-between px-3 py-2">
                        <span className="flex items-center gap-1.5 text-[11px] font-bold text-primary">
                            <Compass className="h-3 w-3" aria-hidden="true" />
                            Circuits Opti-Farm
                            <span className="da-map-count">{availableCircuits.length}</span>
                        </span>
                        {activeCircuit && (
                            <button
                                type="button"
                                onClick={() => onSelectCircuit(null)}
                                className="flex items-center gap-1 text-[10px] font-bold text-destructive/80 transition-colors hover:text-destructive"
                            >
                                <X className="h-3 w-3" aria-hidden="true" />
                                Arrêter
                            </button>
                        )}
                    </div>

                    <div className="max-h-[200px] space-y-1 overflow-y-auto px-2 pb-2">
                        {availableCircuits.map(({ circuit, resourceName, resourceImg }, idx) => {
                            const isActive = activeCircuit === circuit;
                            return (
                                <button
                                    key={`${circuit.zaapId}-${resourceName}-${idx}`}
                                    type="button"
                                    onClick={() => onSelectCircuit(isActive ? null : circuit)}
                                    data-active={isActive ? "true" : undefined}
                                    className="da-map-row flex items-center gap-2 rounded-lg p-2"
                                >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={resourceImg}
                                        alt={resourceName}
                                        className="da-map-thumb h-6 w-6 shrink-0"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5 truncate text-[11px] font-semibold text-foreground">
                                            <span className="truncate">{resourceName}</span>
                                            {circuit.zoneName && (
                                                <span className="da-map-badge truncate" data-tone="ok">
                                                    {circuit.zoneName}
                                                </span>
                                            )}
                                        </div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                                            <span className="flex items-center gap-0.5">
                                                <MapPin className="h-2.5 w-2.5 text-warning" aria-hidden="true" />
                                                Zaap {circuit.zaapName}
                                            </span>
                                            <span className="opacity-50">·</span>
                                            <span>{circuit.mapCount} maps</span>
                                            <span className="opacity-50">·</span>
                                            <span className="font-bold text-success">{circuit.totalResources} res.</span>
                                        </div>
                                    </div>
                                    <div className={cn(
                                        "da-map-badge shrink-0",
                                        isActive ? "bg-success text-foreground" : "bg-primary/10 text-primary"
                                    )}
                                        data-tone={isActive ? "ok" : "acc"}>
                                        {isActive ? <Check className="h-3 w-3" aria-hidden="true" /> : <Play className="h-3 w-3" aria-hidden="true" />}
                                        {isActive ? "En cours" : "Lancer"}
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </motion.div>
    );
}
