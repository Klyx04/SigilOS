'use client'

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { createWeekMissions, resetMission, resetWeek, getWeekMissions, updateWeekTier, isWeekPublished } from "@/server/actions/mission-actions";
import { getDofusConfig, updateGuildHallConfig } from "@/server/actions/admin-actions";
import { toast } from "sonner";
import { Save, Trash2, Edit2, Loader2, AlertTriangle, AlertCircle, Send, Home, X, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { CATEGORY_CONFIG, MISSION_CATEGORIES, type MissionCategoryType } from "@/lib/mission-config";
import { validateMissionDraft } from "@/lib/mission-validation";
import { expeditionModeLabel } from "@/lib/mission-payloads";
import { MissionCategoryIcon } from "@/components/shared/mission-category-icon";
import { GameIcon } from "@/components/shared/game-icon";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { getDofusWeek } from "@/lib/date-utils";
import { useRouter } from "next/navigation";
import { BonusMenuButton } from "@/components/admin/BonusMenuButton";
import { MissionPublishFlowDialog } from "./mission-publish-flow-dialog";
import { MissionOfficialSearch } from "./MissionOfficialSearch";
import { MissionLivePreview } from "./MissionLivePreview";
import { mapOfficialToDraftMission, OFFICIAL_MISSIONS_TOTAL, refreshOfficialMissionPayload } from "@/lib/game-data/guild-missions-catalog";
import { resolveMissionArtwork } from "@/lib/mission-artwork";
import { MissionArtworkImage } from "./mission-artwork-image";
import { GuidePulse } from "@/components/dashboard/guide-pulse";
import { DOFUS_WORLDS } from "@/lib/dofus-assets";
import {
    DungeonForm,
    RegulationForm,
    AnomalieForm,
    SongesForm,
    SongesEpreuveForm,
    ExpeditionForm,
    EventForm
} from "./category-forms";

// --- Types ---

type DraftMission = {
    slotIndex: number; // 0-11 classiques, 12-19 spéciales
    category: MissionCategoryType;
    rank: number;
    title: string;
    xpReward: number;
    guildatonsReward: number;
    payload: Record<string, any>;
};

const DEFAULT_mission_TEMPLATE = (index: number): DraftMission => ({
    slotIndex: index,
    category: index >= 12 ? "EVENT" : "DONJON", // Slots 12-19 are for SPECIALES (EVENT)
    rank: 1,
    title: "",
    xpReward: 300,
    guildatonsReward: 50,
    payload: index >= 12 ? { eventType: 'REGULATION' } : { boss: "" }
});

type MissionPool = 'CLASSIQUES' | 'SPECIALES';

// --- Component ---

export function MissionEditor({ guildId, isDiscordConfigured }: { guildId: string; isDiscordConfigured?: boolean }) {
    const router = useRouter();
    const { week: weekNumber, year } = getDofusWeek();

    const [missions, setMissions] = useState<DraftMission[]>(
        Array.from({ length: 20 }).map((_, i) => DEFAULT_mission_TEMPLATE(i))
    );

    const [missionPool, setMissionPool] = useState<MissionPool>('CLASSIQUES');
    const [globalTier, setGlobalTier] = useState<number>(3);
    const [guildDefaultTier, setGuildDefaultTier] = useState<number>(3);
    const [editingSlot, setEditingSlot] = useState<number | null>(null);
    const [editorMode, setEditorMode] = useState<'CATALOG' | 'CUSTOM'>('CATALOG');
    const [isLoading, setIsLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isResetting, setIsResetting] = useState(false);
    const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
    // Détecte si le pool courant est déjà publié en base (pour éviter les double-notifications au redéploiement)
    const [publishedState, setPublishedState] = useState<{ classiques: boolean; speciales: boolean }>({ classiques: false, speciales: false });

    // Guild Hall Config state
    const [hallPanelOpen, setHallPanelOpen] = useState(false);
    const [hallPosX, setHallPosX] = useState<number | null>(null);
    const [hallPosY, setHallPosY] = useState<number | null>(null);
    const [hallWorldId, setHallWorldId] = useState<number>(1);
    const [isSavingHall, setIsSavingHall] = useState(false);

    // Slots for current pool
    const poolMissions = missionPool === 'CLASSIQUES'
        ? missions.slice(0, 12)  // slots 0-11
        : missions.slice(12, 20); // slots 12-19

    // Fetch Data on Week Change
    const fetchData = useCallback(async () => {
        setIsLoading(true);
        try {
            // Load guild default tier (for fallback when no missions exist yet)
            const configRes = await getDofusConfig(guildId);
            const guildTier = configRes.success && configRes.data?.missionTier ? configRes.data.missionTier : 3;
            setGuildDefaultTier(guildTier);

            // Load guild hall config
            if (configRes.success && configRes.data) {
                setHallPosX(configRes.data.guildHallPosX ?? null);
                setHallPosY(configRes.data.guildHallPosY ?? null);
                setHallWorldId(configRes.data.guildHallWorldId ?? 1);
            }

            const [res, pubRes] = await Promise.all([
                getWeekMissions(guildId, weekNumber, year),
                isWeekPublished(guildId, weekNumber, year)
            ]);

            if (pubRes.success && pubRes.data) {
                setPublishedState({
                    classiques: pubRes.data.isPublished,
                    speciales: pubRes.data.isPublished
                });
            } else {
                setPublishedState({ classiques: false, speciales: false });
            }

            if (res.success && res.data) {
                const fetched = res.data;

                // Build 20 slots: 0-11 classic, 12-19 special
                const newMissions = Array.from({ length: 20 }).map((_, i) => {
                    const existing = fetched.find((m: any) => m.slotIndex === i);
                    if (existing) {
                        const refreshed = refreshOfficialMissionPayload({
                            category: existing.category,
                            payload: existing.payload || {},
                        });
                        return {
                            slotIndex: i,
                            category: existing.category,
                            rank: existing.rank || 1,
                            title: existing.title || "",
                            xpReward: existing.xpReward || 0,
                            guildatonsReward: existing.guildatonsReward || 0,
                            payload: refreshed.payload || {}
                        };
                    }
                    return DEFAULT_mission_TEMPLATE(i);
                });
                setMissions(newMissions);

                // Use the tier from existing missions if available, else fall back to guild default
                const foundTier = (fetched as any[]).find((m: any) => m.tier)?.tier;
                setGlobalTier(foundTier || guildTier);
            } else {
                // No missions yet this week — use guild default
                setGlobalTier(guildTier);
            }
        } catch (e: unknown) {
            toast.error("Erreur de chargement");
        } finally {
            setIsLoading(false);
        }
    }, [guildId, weekNumber, year]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    const handleSaveSingle = async (slot: number) => {
        const mission = missions[slot];
        
        // Local uniqueness check
        const currentSig = `${mission.category}-${globalTier}-${mission.rank}-${mission.title}-${JSON.stringify(mission.payload)}`;
        const isDuplicate = missions.some((m, idx) => {
            if (idx === slot || !m.title) return false;
            const sig = `${m.category}-${globalTier}-${m.rank}-${m.title}-${JSON.stringify(m.payload)}`;
            return sig === currentSig;
        });

        if (isDuplicate) {
            toast.error(`Doublon détecté : La mission "${mission.title}" est déjà configurée dans un autre slot.`);
            return;
        }

        const promise = createWeekMissions({
            guildId,
            weekNumber,
            year,
            missions: [{ ...mission, tier: globalTier }],
            updateGuildTier: missionPool === 'CLASSIQUES' ? globalTier : undefined
        });

        toast.promise(promise, {
            loading: 'Sauvegarde...',
            success: 'Mission sauvegardée !',
            error: 'Erreur sauvegarde'
        });

        const res = await promise;
        if (res.success) {
            fetchData();
        }
    };

    const handleResetSingle = async (slot: number) => {
        if (!confirm("Effacer cette mission ?")) return;

        const res = await resetMission(guildId, weekNumber, year, slot);
        if (res.success) {
            updateMission(slot, DEFAULT_mission_TEMPLATE(slot));
            toast.success("Mission effacée");
        } else {
            toast.error("Erreur effacement");
        }
    };

    const handleGlobalPublish = async () => {
        // Uniqueness check (Frontend safety)
        const seen = new Set<string>();
        const duplicates = [];
        for (const m of poolMissions) {
            if (!m.title) continue;
            const sig = `${m.category}-${globalTier}-${m.rank}-${m.title}-${JSON.stringify(m.payload)}`;
            if (seen.has(sig)) duplicates.push(m.title);
            seen.add(sig);
        }

        if (duplicates.length > 0) {
            toast.error(`Doublon détecté : "${duplicates[0]}". Chaque mission doit être unique.`);
            return { success: false, error: "Duplicate missions" };
        }

        // Le pool est-il déjà publié en base ? Si oui → simple redéploiement sans re-notifier.
        const alreadyPublished = missionPool === 'CLASSIQUES' ? publishedState.classiques : publishedState.speciales;

        setIsSaving(true);
        // Only publish missions from the current pool
        const res = await createWeekMissions({
            guildId,
            weekNumber,
            year,
            missions: poolMissions.filter(m => m.title).map(m => ({ ...m, tier: globalTier })),
            updateGuildTier: missionPool === 'CLASSIQUES' ? globalTier : undefined,
            notifyMembers: !alreadyPublished
        });
        setIsSaving(false);

        if (res.success) {
            toast.success(missionPool === 'CLASSIQUES' ? "Missions classiques sauvegardées !" : "Missions spéciales sauvegardées !");
            fetchData();
            return { success: true };
        } else {
            toast.error(res.error || "Erreur globale");
            return { success: false, error: res.error };
        }
    };

    const handleResetWeek = async () => {
        if (!confirm("⚠️ ATTENTION: Voulez-vous vraiment TOUT EFFACER pour cette semaine ? Cette action est irréversible.")) return;

        setIsResetting(true);
        try {
            const res = await resetWeek(guildId, weekNumber, year);
            if (res.success) {
                setMissions(Array.from({ length: 20 }).map((_, i) => DEFAULT_mission_TEMPLATE(i)));
                toast.success("Semaine réinitialisée avec succès");
            } else {
                toast.error(res.error || "Erreur lors de la réinitialisation");
            }
        } catch (error) {
            toast.error("Erreur réseau ou serveur");
        } finally {
            setIsResetting(false);
        }
    };

    const updateMission = (slot: number, updates: Partial<DraftMission>) => {
        setMissions(prev => prev.map(m => m.slotIndex === slot ? { ...m, ...updates } : m));
    };

    /** Règle pure partagée avec les tests (`src/lib/mission-validation.ts`). */
    const validateMission = (m: DraftMission): string | null => validateMissionDraft(m);

    const handleSaveFromDialog = (slot: number) => {
        const mission = missions[slot];
        const error = validateMission(mission);
        if (error) {
            toast.error(error, { description: "Complétez tous les champs avant d’enregistrer." });
            return;
        }
        handleSaveSingle(slot);
        setEditingSlot(null);
    };

    const currentMission = editingSlot !== null ? missions[editingSlot] : null;

    const handleGlobalTierChange = async (value: string) => {
        const newTier = parseInt(value, 10);
        setGlobalTier(newTier);

        setIsLoading(true);
        const res = await updateWeekTier(guildId, weekNumber, year, newTier);
        setIsLoading(false);

        if (res.success) {
            toast.success(`Palier hebdomadaire mis à jour : Palier ${newTier}`);
            router.refresh();
        } else {
            toast.error(res.error || "Erreur lors de la mise à jour du palier.");
        }
    };

    return (
        <div className="space-y-6">
            {!isDiscordConfigured && (
                <div className="flex items-start gap-4 rounded-lg border border-warning/20 bg-warning/10 p-4">
                    <div className="rounded-lg bg-warning/20 p-2 text-warning">
                        <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="flex-1">
                        <h4 className="text-sm font-semibold text-warning   mb-1">Configuration Discord Absente</h4>
                        <p className="text-xs text-warning/70 leading-relaxed font-medium">
                            Le salon de notification des missions n&apos;est pas configuré dans les paramètres de la guilde.
                            <span className="text-warning font-bold ml-1 italic text-caption sm:text-xs">
                                Le bouton d&apos;Annonce Discord est masqué pour éviter les pings invalides.
                            </span>
                        </p>
                    </div>
                </div>
            )}

            {/* Toolbar */}
            <div className="flex flex-col md:flex-row items-center justify-between bg-surface border border-border p-4 rounded-lg gap-4">
                <div className="flex flex-wrap items-center gap-4">
                    <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">Semaine</span>
                        <span className="h-9 px-3 flex items-center bg-background border border-border rounded text-sm text-foreground font-mono font-bold">
                            {weekNumber}
                        </span>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">Année</span>
                        <span className="h-9 px-3 flex items-center bg-background border border-border rounded text-sm text-foreground font-mono">
                            {year}
                        </span>
                    </div>

                    <div className="w-px h-8 bg-elevated mx-2 hidden sm:block"></div>

                    <div className="flex items-center gap-2">
                        <label id="mission-week-tier" className="text-sm text-muted-foreground font-medium">Palier semaine</label>
                        <Select
                            value={String(globalTier)}
                            onValueChange={handleGlobalTierChange}
                            disabled={isLoading}
                        >
                            <SelectTrigger aria-labelledby="mission-week-tier" className="h-9 w-32 rounded-lg text-sm">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-background">
                                {[1, 2, 3, 4, 5].map(t => (
                                    <SelectItem key={t} value={String(t)}>Palier {t}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        {globalTier !== guildDefaultTier && (
                            <span className="text-caption text-muted-foreground italic">Défaut guilde : {guildDefaultTier}</span>
                        )}
                        <GuidePulse description="Définit le nombre total de points requis par la guilde cette semaine pour débloquer les récompenses." />
                    </div>

                    {isLoading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
                </div>

                <div className="flex items-center gap-2 rounded-lg border border-border bg-surface p-1">
                    <div data-tour="admin-missions-bonus">
                        <BonusMenuButton guildId={guildId} />
                    </div>
                    
                    <div className="w-px h-6 bg-surface mx-1" />

                    {/* Guild Hall Config Button */}
                    <button
                        type="button"
                        onClick={() => setHallPanelOpen(v => !v)}
                        className={cn(
                            "h-9 px-3 flex items-center gap-1.5 rounded-lg text-xs font-bold transition-all",
                            hallPanelOpen
                                ? "bg-info/20 text-info border border-info/30"
                                : "text-muted-foreground hover:text-info hover:bg-info/10"
                        )}
                    >
                        <Home className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Hall</span>
                        {(hallPosX !== null && hallPosY !== null) && (
                            <span className="w-1.5 h-1.5 rounded-full bg-info " />
                        )}
                    </button>

                    <div className="w-px h-6 bg-surface mx-1" />

                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-9 px-3 text-muted-foreground hover:text-danger hover:bg-danger/10"
                        onClick={handleResetWeek}
                        disabled={isResetting || isLoading}
                    >
                        {isResetting ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                            <Trash2 className="w-4 h-4 mr-2" />
                        )}
                        <span className="hidden sm:inline">Reset Semaine</span>
                    </Button>

                    <div className="w-px h-6 bg-surface mx-1" />

                    {(() => {
                        const isPoolPublished = missionPool === 'CLASSIQUES' ? publishedState.classiques : publishedState.speciales;
                        return (
                            <Button 
                                onClick={() => setConfirmPublishOpen(true)} 
                                variant="sigil" 
                                className="h-9 px-6 font-semibold rounded-lg"
                                size="sm"
                                disabled={isLoading}
                            >
                                {isPoolPublished ? (
                                    <>
                                        <RefreshCw className="w-4 h-4 mr-2" />
                                        METTRE À JOUR
                                    </>
                                ) : (
                                    <>
                                        <Send className="w-4 h-4 mr-2" />
                                        TOUT PUBLIER
                                    </>
                                )}
                            </Button>
                        );
                    })()}
                </div>
            </div>

            {/* Guild Hall Config Panel */}
            {hallPanelOpen && (
                <div className="rounded-lg border border-info/20 bg-info/5 p-5 space-y-4    duration-200">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <div className="p-1.5 rounded-lg bg-info/10 border border-info/20">
                                <Home className="w-4 h-4 text-info" aria-hidden="true" />
                            </div>
                            <div>
                                <p className="text-sm font-semibold text-foreground">Hall de Guilde</p>
                                <p className="text-caption text-muted-foreground">Position du point de ralliement visible par tous les membres.</p>
                            </div>
                        </div>
                        <button onClick={() => setHallPanelOpen(false)} aria-label="Fermer le panneau Hall de Guilde" className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
                            <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <div>
                            <label className="text-caption font-semibold text-info   block mb-1">Position X</label>
                            <input
                                type="number"
                                value={hallPosX ?? ""}
                                onChange={(e) => setHallPosX(e.target.value ? Number(e.target.value) : null)}
                                placeholder="Ex: -3"
                                className="w-full bg-background/60 border border-border hover:border-info/30 focus:border-info rounded-lg px-3 py-2 text-sm font-bold text-foreground text-center outline-none transition-all"
                            />
                        </div>
                        <div>
                            <label className="text-caption font-semibold text-info   block mb-1">Position Y</label>
                            <input
                                type="number"
                                value={hallPosY ?? ""}
                                onChange={(e) => setHallPosY(e.target.value ? Number(e.target.value) : null)}
                                placeholder="Ex: -56"
                                className="w-full bg-background/60 border border-border hover:border-info/30 focus:border-info rounded-lg px-3 py-2 text-sm font-bold text-foreground text-center outline-none transition-all"
                            />
                        </div>
                        <div>
                            <label id="mission-hall-world" className="text-caption font-semibold text-info   block mb-1">Monde</label>
                            <Select value={String(hallWorldId)} onValueChange={(value) => setHallWorldId(Number(value))}>
                                <SelectTrigger aria-labelledby="mission-hall-world" className="h-9 w-full rounded-lg text-caption">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-background">
                                    {DOFUS_WORLDS.map(w => (
                                        <SelectItem key={w.id} value={String(w.id)}>{w.name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    {hallPosX !== null && hallPosY !== null && (
                        <p className="text-caption text-info/70 font-mono text-center">
                            /travel {hallPosX} {hallPosY}
                        </p>
                    )}

                    <div className="flex justify-end">
                        <Button
                            size="sm"
                            disabled={isSavingHall}
                            onClick={async () => {
                                setIsSavingHall(true);
                                const res = await updateGuildHallConfig(guildId, {
                                    posX: hallPosX,
                                    posY: hallPosY,
                                    worldId: hallWorldId
                                });
                                setIsSavingHall(false);
                                if (res.success) {
                                    toast.success("Hall de Guilde configuré !");
                                    setHallPanelOpen(false);
                                } else {
                                    toast.error(res.error || "Erreur");
                                }
                            }}
                            className="px-6 bg-info hover:bg-info text-info-foreground font-semibold rounded-lg transition-colors"
                        >
                            {isSavingHall ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                            Sauvegarder
                        </Button>
                    </div>
                </div>
            )}

            {/* Pool Toggle — Dofus 3.5 Classiques / Spéciales */}
            <div className="flex items-center gap-3 flex-wrap w-full">
                <div className="flex items-center gap-1 p-1 bg-surface border border-border rounded-lg flex-wrap sm:flex-nowrap w-full sm:w-auto">
                    {(['CLASSIQUES', 'SPECIALES'] as MissionPool[]).map(pool => {
                        const isActive = missionPool === pool;
                        const count = pool === 'CLASSIQUES' ? missions.slice(0, 12).filter(m => m.title).length : missions.slice(12, 20).filter(m => m.title).length;
                        const total = pool === 'CLASSIQUES' ? 12 : 8;
                        return (
                            <button
                                key={pool}
                                onClick={() => setMissionPool(pool)}
                                aria-pressed={isActive}
                                className={cn(
                                    "flex-1 sm:flex-none relative flex items-center justify-center gap-1.5 sm:gap-2 px-2 py-2 sm:px-5 text-caption sm:text-xs font-semibold rounded-lg transition-colors   min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                                    isActive
                                        ? pool === 'CLASSIQUES'
                                            ? "bg-info text-info-foreground "
                                            : "bg-warning text-warning-foreground "
                                        : "text-muted-foreground hover:text-foreground hover:bg-elevated/60"
                                )}
                            >
                                <MissionCategoryIcon category={pool === 'CLASSIQUES' ? 'DONJON' : 'EVENT'} className="w-3.5 h-3.5" />
                                {pool}
                                <span className={cn(
                                    "text-caption font-semibold px-1.5 py-0.5 rounded-md min-w-[18px] text-center",
                                    isActive
                                        ? pool === 'CLASSIQUES' ? "bg-elevated text-foreground" : "bg-muted/20 text-foreground"
                                        : "bg-muted text-foreground"
                                )}>
                                    {count}/{total}
                                </span>
                            </button>
                        );
                    })}
                </div>
                {missionPool === 'SPECIALES' && (
                    <span className="text-caption text-warning/70 font-medium hidden sm:flex items-center gap-1">
                        <MissionCategoryIcon category="EVENT" className="w-3 h-3" /> Missions spéciales — jusqu'à 8 missions (Dofus 3.5)
                    </span>
                )}
                {isLoading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
            </div>

            {/* Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {poolMissions.map((mission) => {
                    const isEmpty = !mission.title;
                    const config = CATEGORY_CONFIG[mission.category] || CATEGORY_CONFIG.DONJON;
                    const borderColor = isEmpty ? "border-border" : config.borderColor;
                    const badgeStyle = isEmpty ? "" : `${config.color} ${config.borderColor} ${config.bgColor}`;

                    const getPayloadPreview = (category: MissionCategoryType, payload: Record<string, any>): React.ReactNode => {
                        if (!payload || Object.keys(payload).length === 0) return null;
                        const icon = (tone: string) => (
                            <MissionCategoryIcon category={category} className={cn("h-3 w-3 shrink-0", tone)} />
                        );
                        switch (category) {
                            case 'DONJON': {
                                const name = payload.dungeonName;
                                const boss = payload.bossName;
                                return name ? (
                                    <span className="flex min-w-0 items-center gap-1 text-foreground font-medium">
                                        {icon("")}
                                        <span className="truncate">{name}{boss && boss !== name ? <span className="text-muted-foreground font-normal"> · {boss}</span> : null}</span>
                                    </span>
                                ) : null;
                            }
                            case 'ANOMALIE': {
                                const typeLabels: Record<string, string> = {
                                    ZONE: 'Zone',
                                    BOSS: 'Gardien',
                                    DONJON: 'Donjon',
                                    FRAGMENTS: 'Fragments',
                                    COLLECTE: 'Fragments',
                                    STABILISATION: 'Gardiens',
                                    GARDIENS: 'Gardiens',
                                };
                                const typeLabel = typeLabels[payload.type as string] || 'Anomalie';
                                const detail = payload.type === 'FRAGMENTS' || payload.type === 'COLLECTE'
                                    ? `${payload.targetCount || 20} fragments`
                                    : payload.levelRange
                                        ? `Niv. ${payload.levelRange}`
                                        : null;
                                return <span className="flex min-w-0 items-center gap-1 text-warning font-medium">{icon("")}<span className="truncate">{[typeLabel, detail].filter(Boolean).join(' · ')}</span></span>;
                            }
                            case 'REGULATION': {
                                const zone = payload.zoneName;
                                const monster = payload.monsterName || payload.familyName;
                                const count = payload.targetCount ? `x${payload.targetCount}` : null;
                                return <span className="flex min-w-0 items-center gap-1 text-warning font-medium">{icon("")}<span className="truncate">{[count, monster, zone].filter(Boolean).join(' · ')}</span></span>;
                            }
                            case 'SONGES': {
                                const diff = payload.difficulty;
                                const lvl = payload.level ? `Niv. ${payload.level}` : null;
                                return <span className="flex min-w-0 items-center gap-1 text-info font-medium">{icon("")}<span className="truncate">{[diff, lvl].filter(Boolean).join(' ')}</span></span>;
                            }
                            case 'EXPEDITION': {
                                const name = payload.dungeonName;
                                const mode = expeditionModeLabel(payload.mode);
                                return <span className="flex min-w-0 items-center gap-1 text-success font-medium">{icon("")}<span className="truncate">{[name, mode].filter(Boolean).join(' · ')}</span></span>;
                            }
                            case 'EVENT': {
                                if (payload.eventType === 'FRAGMENTS_ANOMALIE') {
                                    return <span className="flex min-w-0 items-center gap-1 text-warning font-medium">{icon("")}<span className="truncate">20 Fragments d&apos;anomalie</span></span>;
                                }
                                const desc = payload.description || payload.officialObjectiveText;
                                if (desc) {
                                    return <span className="flex min-w-0 items-center gap-1 text-warning font-medium">{icon("")}<span className="truncate">{desc}</span></span>;
                                }
                                return null;
                            }
                            default: {
                                const text = payload.officialObjectiveText || payload.description;
                                if (text) return <span className="text-muted-foreground truncate">{text}</span>;
                                const first = Object.values(payload).find(v => v && typeof v === 'string');
                                return first ? <span className="text-muted-foreground truncate">{String(first)}</span> : null;
                            }
                        }
                    };
                    const payloadPreview = mission.title ? getPayloadPreview(mission.category, mission.payload) : null;
                    // Résolveur unique : Songes/Anomalies/familles + proxy monstre (le legacy
                    // `/uploads/assets-dofus/...` est réécrit vers `/api/assets-dofus/...`).
                    const artwork = resolveMissionArtwork({
                        category: mission.category,
                        title: mission.title,
                        payload: mission.payload,
                    });

                    return (
                        <Card
                            key={mission.slotIndex}
                            className={cn(
                                "relative group transition-colors duration-200 flex flex-col h-full rounded-lg",
                                "bg-surface",
                                isEmpty
                                    ? "bg-background/50 border-border/60 border-dashed hover:bg-surface/80"
                                    : cn("border ", borderColor)
                            )}
                        >
                            <CardHeader className="p-3 flex flex-row items-center justify-between pb-2 space-y-0 relative z-10">
                                <div className="flex items-center gap-2 min-w-0">
                                    <div className={cn(
                                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-tl-md rounded-br-md border border-l-2 border-t-2 bg-elevated/70",
                                        isEmpty ? "border-border" : config.borderColor
                                    )}>
                                        <MissionCategoryIcon category={mission.category} className="h-5 w-5" />
                                    </div>
                                    <span className={cn(
                                        "text-caption font-semibold px-1.5 py-0.5 rounded transition-colors",
                                        isEmpty ? "bg-elevated text-muted-foreground" : "bg-background/60 text-foreground border border-border"
                                    )}>
                                        #{mission.slotIndex + 1}
                                    </span>
                                    <Badge variant="outline" className={cn("text-caption h-5 px-1.5 transition-colors  ", isEmpty ? "border-border text-muted-foreground" : badgeStyle)}>
                                        {mission.category}
                                    </Badge>
                                </div>
                                <div className="flex items-center gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 transition-opacity">
                                    <Button
                                        size="icon"
                                        variant="ghost"
                                        className="h-7 w-7 hover:bg-background"
                                        title={validateMission(mission) ?? "Sauvegarder"}
                                        aria-label="Sauvegarder la mission"
                                        onClick={() => {
                                            const err = validateMission(mission);
                                            if (err) {
                                                toast.error(err, { description: "Ouvrez le slot pour compléter les champs requis." });
                                                return;
                                            }
                                            handleSaveSingle(mission.slotIndex);
                                        }}
                                    >
                                        <Save className="w-3.5 h-3.5 text-info" />
                                    </Button>
                                    <Button size="icon" variant="ghost" className="h-7 w-7 hover:bg-background" onClick={() => handleResetSingle(mission.slotIndex)} title="Effacer" aria-label="Effacer la mission">
                                        <Trash2 className="w-3.5 h-3.5 text-danger" />
                                    </Button>
                                </div>
                            </CardHeader>

                            <CardContent className="p-3 pt-1 cursor-pointer flex-grow relative z-10" onClick={() => setEditingSlot(mission.slotIndex)}>
                                <div className="h-full flex flex-col justify-between gap-2.5">
                                    {isEmpty ? (
                                        <div className="flex flex-col items-center justify-center py-6 gap-2">
                                            <div className="w-10 h-10 rounded-lg bg-surface/50 border border-border flex items-center justify-center transition-colors duration-200 group-hover:border-foreground/20">
                                                <Edit2 className="w-4 h-4 text-muted-foreground group-hover:text-foreground transition-colors" />
                                            </div>
                                            <span className="text-[11px] font-semibold   text-muted-foreground group-hover:text-foreground transition-colors">Configurer</span>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="flex items-start gap-3">
                                                {/* Asset Thumbnail */}
                                                <div className="w-16 h-16 shrink-0 overflow-hidden flex items-center justify-center relative bg-background/40 rounded-lg">
                                                    <MissionArtworkImage
                                                        src={artwork.imageUrl}
                                                        fallbackSrc={artwork.fallbackUrl}
                                                        alt={mission.title}
                                                        className="w-full h-full object-contain"
                                                    >
                                                        <div className={cn("w-full h-full flex items-center justify-center rounded-lg border", config.bgColor, config.borderColor)}>
                                                            <MissionCategoryIcon category={mission.category} className="w-6 h-6" />
                                                        </div>
                                                    </MissionArtworkImage>
                                                </div>

                                                {/* Title & Badges */}
                                                <div className="flex-1 min-w-0">
                                                    <h4 className="text-sm font-bold text-foreground truncate leading-snug group-hover:text-primary transition-colors" title={mission.title}>
                                                        {mission.title}
                                                    </h4>
                                                    <div className="flex items-center flex-wrap gap-1.5 mt-1">
                                                        <Badge variant="outline" className="text-[10px] h-4 px-1.5 font-bold font-mono border-border bg-background/50">
                                                            R{mission.rank}
                                                        </Badge>
                                                        <span className={cn("text-[10px] font-bold  ", config.color)}>
                                                            {config.label}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
                                                        <span className="inline-flex items-center gap-1 rounded border border-border bg-background/60 px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground">
                                                            {mission.xpReward}
                                                            <GameIcon src="/assets/icons/pa.png" className="h-3 w-3" />
                                                        </span>
                                                        {mission.guildatonsReward > 0 && (
                                                            <span className="inline-flex items-center gap-1 rounded border border-border bg-background/60 px-1.5 py-0.5 font-mono text-[10px] font-bold text-warning">
                                                                {mission.guildatonsReward}
                                                                <GameIcon src="/assets/icons/guildatons.png" className="h-3 w-3" />
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            {payloadPreview && (
                                                <div className="mt-auto flex items-center gap-1.5 text-[11px] px-2.5 py-1 bg-background/60 rounded-md border border-border/80 group-hover:border-border transition-colors truncate">
                                                    {payloadPreview}
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            </CardContent>
                        </Card>
                    );
                })}
            </div>

            {/* Editing Dialog */}
            <Dialog open={editingSlot !== null} onOpenChange={(open) => !open && setEditingSlot(null)}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-modal-grid da-portal grid max-h-[calc(100dvh-2rem)] w-full grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden border-border bg-surface p-0 text-foreground sm:max-w-4xl lg:max-w-5xl"
                >
                    <DialogHeader className="da-modal-head shrink-0 border-b border-border/60 px-4 py-3 sm:px-6 sm:py-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <DialogTitle className="da-modal-title flex flex-wrap items-center gap-2 text-lg font-semibold sm:text-xl">
                                {editingSlot !== null && editingSlot >= 12
                                    ? <><MissionCategoryIcon category="EVENT" className="w-5 h-5" /> Éditer Slot Spécial #{editingSlot - 11}</>
                                    : <>Éditer Slot #{editingSlot !== null ? editingSlot + 1 : ''}</>}
                                {currentMission?.payload?.officialMissionId && (
                                    <Badge variant="outline" className="ml-1 flex items-center gap-1 border-warning/40 bg-warning/10 px-2 py-0.5 text-caption font-semibold text-warning">
                                        <MissionCategoryIcon category="ALL" className="h-3 w-3" /> Officiel Dofus (#{currentMission.payload.officialMissionId})
                                    </Badge>
                                )}
                            </DialogTitle>

                            {/* Bascule Mode Catalogue vs Personnalisé */}
                            <div className="flex w-full items-center gap-1 rounded-lg border border-border bg-background/80 p-1 sm:w-auto sm:shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setEditorMode('CATALOG')}
                                    aria-pressed={editorMode === 'CATALOG'}
                                    className={cn(
                                        "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 sm:flex-none sm:px-3",
                                        editorMode === 'CATALOG'
                                            ? "border border-warning/40 bg-warning/10 text-warning"
                                            : "text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    <MissionCategoryIcon category="ALL" className="w-3.5 h-3.5" />
                                    Catalogue officiel
                                    <span className={cn(
                                        "hidden font-mono text-[10px] font-normal sm:inline",
                                        editorMode === 'CATALOG' ? "text-warning/70" : "text-muted-foreground"
                                    )}>
                                        ({OFFICIAL_MISSIONS_TOTAL})
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setEditorMode('CUSTOM')}
                                    aria-pressed={editorMode === 'CUSTOM'}
                                    className={cn(
                                        "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 sm:flex-none sm:px-3",
                                        editorMode === 'CUSTOM'
                                            ? "border border-border/80 bg-muted text-foreground"
                                            : "text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    <Edit2 className="w-3.5 h-3.5" aria-hidden="true" /> Personnalisé
                                </button>
                            </div>
                        </div>
                    </DialogHeader>

                    {currentMission && (
                        <div className="da-modal-body min-h-0 overflow-y-auto p-0 lg:overflow-hidden">
                            {/* Deux panneaux indépendants à partir de lg ; un seul scroll avant. */}
                            <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 lg:h-full lg:grid-cols-12 lg:items-start">
                                {/* COLONNE GAUCHE (5 cols) : Paramètres clés + Live Preview */}
                                <section className="flex min-h-0 flex-col justify-between gap-4 rounded-lg border border-border bg-background/40 p-4 lg:col-span-5 lg:h-full lg:overflow-y-auto lg:pr-3 premium-scrollbar">
                                    <div className="space-y-3.5">
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-xs font-semibold   text-muted-foreground">
                                                Configuration du Slot
                                            </h3>
                                            <span className="text-[10px] text-muted-foreground font-mono">
                                                Slot #{currentMission.slotIndex + 1}
                                            </span>
                                        </div>

                                        {/* Catégorie */}
                                        <div className="space-y-1.5">
                                            <label id="mission-category-label" className="text-[11px] font-semibold   text-muted-foreground">
                                                Catégorie
                                            </label>
                                            <Select
                                                value={currentMission.category}
                                                onValueChange={(value) => updateMission(currentMission.slotIndex, {
                                                    category: value as MissionCategoryType,
                                                    title: "",
                                                    payload: {}
                                                })}
                                            >
                                                <SelectTrigger
                                                    aria-labelledby="mission-category-label"
                                                    className="h-11 w-full rounded-lg text-xs sm:h-9"
                                                >
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-background">
                                                    {MISSION_CATEGORIES.map(c => (
                                                        <SelectItem key={c} value={c}>{CATEGORY_CONFIG[c].label}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>

                                        {/* Rang (Difficulté 1 à 5) */}
                                        <div className="space-y-1.5">
                                            <span className="block text-[11px] font-semibold   text-muted-foreground">
                                                Rang (Difficulté)
                                            </span>
                                            <div className="grid grid-cols-5 gap-1.5">
                                                {[1, 2, 3, 4, 5].map(r => (
                                                    <button
                                                        key={r}
                                                        type="button"
                                                        onClick={() => updateMission(currentMission.slotIndex, { rank: r })}
                                                        aria-pressed={currentMission.rank === r}
                                                        aria-label={`Rang ${r}`}
                                                        className={cn(
                                                            "h-11 rounded-lg border text-xs font-semibold transition-colors text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 sm:h-9",
                                                            currentMission.rank === r
                                                                ? "bg-warning/10 border-warning/50 text-warning"
                                                                : "bg-background border-border text-muted-foreground hover:text-foreground"
                                                        )}
                                                    >
                                                        R{r}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        {/* XP & Guildatons */}
                                        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border/50">
                                            <div className="space-y-1.5">
                                                <label htmlFor="mission-xp-reward" className="text-[11px] font-semibold   text-info">XP Guilde</label>
                                                <Input
                                                    id="mission-xp-reward"
                                                    type="number"
                                                    min={0}
                                                    step={10}
                                                    className="h-11 rounded-lg font-mono text-xs font-semibold sm:h-9"
                                                    value={currentMission.xpReward}
                                                    onChange={(e) => updateMission(currentMission.slotIndex, { xpReward: parseInt(e.target.value) || 0 })}
                                                />
                                            </div>
                                            <div className="space-y-1.5">
                                                <label htmlFor="mission-guildatons-reward" className="text-[11px] font-semibold   text-warning">Guildatons</label>
                                                <Input
                                                    id="mission-guildatons-reward"
                                                    type="number"
                                                    min={0}
                                                    step={5}
                                                    className="h-11 rounded-lg font-mono text-xs font-semibold sm:h-9"
                                                    value={currentMission.guildatonsReward}
                                                    onChange={(e) => updateMission(currentMission.slotIndex, { guildatonsReward: parseInt(e.target.value) || 0 })}
                                                />
                                            </div>
                                        </div>
                                    </div>

                                    {/* Aperçu en direct (Live Preview) */}
                                    <div className="pt-3 border-t border-border/50">
                                        <MissionLivePreview
                                            category={currentMission.category}
                                            rank={currentMission.rank}
                                            title={currentMission.title}
                                            xpReward={currentMission.xpReward}
                                            guildatonsReward={currentMission.guildatonsReward}
                                            payload={currentMission.payload}
                                        />
                                    </div>
                                </section>

                                {/* COLONNE DROITE (7 cols) : Soit Catalogue Inline, Soit Formulaire Personnalisé */}
                                <section className="flex min-h-0 flex-col rounded-lg border border-border bg-background/30 p-4 lg:col-span-7 lg:h-full lg:overflow-hidden">
                                    {editorMode === 'CATALOG' ? (
                                        <div className="flex min-h-0 flex-col gap-3 lg:h-full">
                                            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                                                <h3 className="flex items-center gap-1.5 text-xs font-semibold   text-muted-foreground">
                                                    <MissionCategoryIcon category="ALL" className="w-3.5 h-3.5" />
                                                    Sélectionner parmi les {OFFICIAL_MISSIONS_TOTAL} missions officielles
                                                </h3>
                                                <span className="font-mono text-[10px] text-muted-foreground">
                                                    Dofus Unity
                                                </span>
                                            </div>

                                            {/* Navigateur de Catalogue INLINE */}
                                            <MissionOfficialSearch
                                                currentCategory={currentMission.category}
                                                selectedMissionId={currentMission.payload?.officialMissionId}
                                                onSelectMission={(official) => {
                                                    const mapped = mapOfficialToDraftMission(official);
                                                    updateMission(currentMission.slotIndex, mapped);
                                                    toast.success(`Mission sélectionnée : ${official.title}`);
                                                }}
                                            />
                                        </div>
                                    ) : (
                                        <div className="min-h-0 space-y-4 lg:flex-1 lg:overflow-y-auto lg:pr-1 premium-scrollbar">
                                            <h3 className="flex items-center justify-between text-xs font-semibold   text-muted-foreground">
                                                <span>Configuration Manuelle</span>
                                                <span className="text-[10px] font-normal normal-case tracking-normal text-muted-foreground">
                                                    Créez votre objectif sur-mesure
                                                </span>
                                            </h3>

                                            {currentMission.category === 'DONJON' && (
                                                <DungeonForm
                                                    payload={currentMission.payload}
                                                    onPayloadChange={(payload) => updateMission(currentMission.slotIndex, { payload })}
                                                    onTitleChange={(title) => updateMission(currentMission.slotIndex, { title })}
                                                    onRankChange={(rank) => updateMission(currentMission.slotIndex, { rank })}
                                                />
                                            )}
                                            {currentMission.category === 'REGULATION' && (
                                                <RegulationForm
                                                    payload={currentMission.payload}
                                                    onPayloadChange={(payload) => updateMission(currentMission.slotIndex, { payload })}
                                                    onTitleChange={(title) => updateMission(currentMission.slotIndex, { title })}
                                                    onRankChange={(rank) => updateMission(currentMission.slotIndex, { rank })}
                                                />
                                            )}
                                            {currentMission.category === 'ANOMALIE' && (
                                                <AnomalieForm
                                                    payload={currentMission.payload}
                                                    onPayloadChange={(payload) => updateMission(currentMission.slotIndex, { payload })}
                                                    onTitleChange={(title) => updateMission(currentMission.slotIndex, { title })}
                                                    onRankChange={(rank) => updateMission(currentMission.slotIndex, { rank })}
                                                />
                                            )}
                                            {currentMission.category === 'SONGES' && (
                                                <>
                                                    <div className="flex items-center gap-2 mb-4 bg-elevated/30 rounded-lg p-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => updateMission(currentMission.slotIndex, { 
                                                                payload: { difficulty: 'Paradoxe', level: 'I', tier: 2 },
                                                                title: ''
                                                            })}
                                                            className={cn(
                                                                "flex-1 py-2 rounded-lg text-caption font-semibold   transition-all",
                                                                !currentMission.payload?.epreuve
                                                                    ? "bg-info/20 text-info border border-info/30"
                                                                    : "text-muted-foreground hover:text-foreground"
                                                            )}
                                                        >
                                                            Songes Classiques
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => updateMission(currentMission.slotIndex, { 
                                                                payload: { epreuve: 'Fonsocac' },
                                                                title: ''
                                                            })}
                                                            className={cn(
                                                                "flex-1 py-2 rounded-lg text-caption font-semibold   transition-all",
                                                                currentMission.payload?.epreuve
                                                                    ? "bg-info/20 text-info border border-info/30"
                                                                    : "text-muted-foreground hover:text-foreground"
                                                            )}
                                                        >
                                                            Épreuve Songe
                                                        </button>
                                                    </div>
                                                    {currentMission.payload?.epreuve ? (
                                                        <SongesEpreuveForm
                                                            payload={currentMission.payload}
                                                            onPayloadChange={(payload) => updateMission(currentMission.slotIndex, { payload })}
                                                            onTitleChange={(title) => updateMission(currentMission.slotIndex, { title })}
                                                        />
                                                    ) : (
                                                        <SongesForm
                                                            payload={currentMission.payload}
                                                            onPayloadChange={(payload) => updateMission(currentMission.slotIndex, { payload })}
                                                            onTitleChange={(title) => updateMission(currentMission.slotIndex, { title })}
                                                            onRankChange={(rank) => updateMission(currentMission.slotIndex, { rank })}
                                                        />
                                                    )}
                                                </>
                                            )}
                                            {currentMission.category === 'EXPEDITION' && (
                                                <ExpeditionForm
                                                    payload={currentMission.payload}
                                                    onPayloadChange={(payload) => updateMission(currentMission.slotIndex, { payload })}
                                                    onTitleChange={(title) => updateMission(currentMission.slotIndex, { title })}
                                                    onRankChange={(rank) => updateMission(currentMission.slotIndex, { rank })}
                                                />
                                            )}
                                            {currentMission.category === 'EVENT' && (
                                                <EventForm
                                                    payload={currentMission.payload}
                                                    onPayloadChange={(payload) => updateMission(currentMission.slotIndex, { payload })}
                                                    onTitleChange={(title) => updateMission(currentMission.slotIndex, { title })}
                                                    onRankChange={(rank) => updateMission(currentMission.slotIndex, { rank })}
                                                />
                                            )}
                                        </div>
                                    )}
                                </section>
                            </div>
                        </div>
                    )}
                    <DialogFooter className="da-modal-foot shrink-0 flex-col items-stretch gap-2 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:px-6">
                        {currentMission && (() => {
                            const err = validateMission(currentMission);
                            return err ? (
                                <p
                                    role="status"
                                    aria-live="polite"
                                    className="mr-auto flex items-center gap-1.5 text-xs font-medium text-warning"
                                >
                                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    {err}
                                </p>
                            ) : (
                                <span className="mr-auto" aria-hidden="true" />
                            );
                        })()}
                        <Button
                            variant="ghost"
                            onClick={() => setEditingSlot(null)}
                            className="w-full text-muted-foreground hover:text-foreground sm:w-auto"
                        >
                            Annuler
                        </Button>
                        <Button
                            onClick={() => currentMission && handleSaveFromDialog(currentMission.slotIndex)}
                            disabled={!!currentMission && !!validateMission(currentMission)}
                            variant="sigil"
                            className="h-10 w-full px-8 sm:w-auto"
                        >
                            Enregistrer
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <MissionPublishFlowDialog
                isOpen={confirmPublishOpen}
                onOpenChange={setConfirmPublishOpen}
                guildId={guildId}
                missionPool={missionPool}
                missionsCount={poolMissions.filter(m => m.title).length}
                onConfirm={handleGlobalPublish}
                isDiscordConfigured={isDiscordConfigured}
                isRepublish={missionPool === 'CLASSIQUES' ? publishedState.classiques : publishedState.speciales}
            />
        </div >
    );
}
