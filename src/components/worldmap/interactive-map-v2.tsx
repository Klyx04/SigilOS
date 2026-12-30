'use client';

import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import {
    Map as MapIcon, Loader2, Target, Eye, EyeOff, Trophy,
    Clock, ZoomIn, Compass, ChevronDown, ChevronLeft, ChevronRight, Plus, Minus, Users, Trash2, X, CheckCircle2, Copy,
    Crown, Play, Palette, Smartphone, HelpCircle, LogOut, RotateCcw, Flag, Rocket, Bomb, Lock, Shield, Mic, Zap, MapPin, FileText, Pickaxe, Hammer
} from 'lucide-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { MemberAvatar } from '@/components/shared/member-avatar';
import { useRouter, useSearchParams } from 'next/navigation';
import { WorldData, MapNode, SubArea, Dungeon } from '@/types/worldmap';
import { getGeoguesserLadder } from '@/server/actions/geoguesser-actions';
import { getBombLadder } from '@/server/actions/bomb-actions';
import { getAtelierLadder } from '@/server/actions/atelier-actions';
import { getBountiesForMap } from '@/server/actions/game-data-actions';
import { getOcreDungeonMapIds } from '@/server/actions/ocre-map-actions';
import {
    createGeoguesserSession,
    getActiveGeoguesserSessions,
    joinGeoguesserSession,
    leaveGeoguesserSession,
} from '@/server/actions/geoguesser-multi-actions';
import { motion, AnimatePresence } from 'framer-motion';
import { useSession } from 'next-auth/react';
import { toast } from 'sonner';
import { io, Socket } from "socket.io-client";
import { buildWsUrl } from "@/lib/socket-utils";
import { cn } from "@/lib/utils";
import { playSoundEffect } from "@/lib/sounds";
import { parseZoneShape } from "@/lib/zone-minimap";
import { hasKnownGameCoords } from "@/lib/worldmap-tiles";
import { buildDungeonMarkers, findDungeonMarkerAtCoords } from "@/lib/worldmap-dungeons";
import { buildGuesserRoomShareUrl } from "@/lib/mini-game-room-link";
import { getWorldNpcMarkers } from "@/server/actions/worldmap-npc-actions";
import type { NpcMapMarker } from "@/lib/worldmap-npcs";
import type { NpcTileTarget } from "./NpcTileModal";

const LeafletMapCore = dynamic<any>(() => import('./leaflet-map-core'), {
    ssr: false,
    loading: () => (
        <div className="w-full h-full bg-background flex items-center justify-center">
            <div className="flex flex-col items-center gap-4">
                <div className="w-12 h-12 border-4 border-success/20 border-t-success rounded-full animate-spin" />
                <p className="text-success/50 font-bold text-xs uppercase tracking-wide ">Chargement du Monde...</p>
            </div>
        </div>
    )
});

const GeoguesserHUD = dynamic<any>(() => import('./GeoguesserHUD'), { ssr: false });
const DungeonDetailModal = dynamic<any>(() => import('./DungeonDetailModal').then(mod => mod.DungeonDetailModal), { ssr: false });
const ZoneDetailModal = dynamic<any>(() => import('./ZoneDetailModal').then(mod => mod.ZoneDetailModal), { ssr: false });
const NpcTileModal = dynamic<any>(() => import('./NpcTileModal').then(mod => mod.NpcTileModal), { ssr: false });
const MapHelpCard = dynamic<any>(() => import('./MapHelpCard').then(mod => mod.MapHelpCard), { ssr: false });
const HarvestOptiFarmPanel = dynamic<any>(() => import('./harvest-opti-farm-panel').then(mod => mod.HarvestOptiFarmPanel), { ssr: false });
const HarvestGpsController = dynamic<any>(() => import('./harvest-gps-controller').then(mod => mod.HarvestGpsController), { ssr: false });
const RaidStratDrawer = dynamic<any>(() => import('./RaidStratDrawer').then(mod => mod.RaidStratDrawer), { ssr: false });
const BountyMapPanel = dynamic<any>(() => import('./bounty-map-panel').then(mod => mod.BountyMapPanel), { ssr: false });
const ArchimonsterMapModal = dynamic<any>(() => import('./archimonster-map-modal').then(mod => mod.ArchimonsterMapModal), { ssr: false });

interface InteractiveMapProps {
    worldMap: WorldData;
    initialLadder?: any[];
    initialTab?: 'map' | 'games';
    gameStatuses?: any[];
    initialX?: number;
    initialY?: number;
    initialZoom?: number;
    initialWorldId?: number;
    hideUI?: boolean;
    userName?: string;
    userAvatar?: string;
    isAdmin?: boolean;
    interactive?: boolean;
    /** Affiche le bouton "Choix du Jeu" (navigation vers /mini-jeux) dans le header de la carte. */
    showGameEntry?: boolean;
    /** Active le plein écran à l'arrivée (module carte ouvert via le bouton "Ouvrir en plein écran"). */
    startFullscreen?: boolean;
    /** Mode overlay autonome (tailles réduites des panneaux et barres d'outils). */
    isOverlay?: boolean;
    /** Mode public : désactive toutes les interactions de guilde (succès, dungeon finder, mini-jeux). */
    isPublic?: boolean;
    /** Sous-zones à activer à l'arrivée (calque « Zones », lien profond des fiches). */
    initialZoneIds?: number[];
    /** Salon Sigil-Guesser à rejoindre automatiquement au montage (lien `?room=`). */
    initialRoomId?: string;
}

// Retourne l'élément plein écran actif (worldmap, mini-jeux ou bomb)
function getFullscreenEl(): HTMLElement | null {
    return document.getElementById('worldmap-page')
        || document.getElementById('mini-games-page')
        || document.getElementById('sigil-bomb-page');
}

// Icônes des métiers de récolte
function getHarvestJobIcon(name: string): string | null {
    if (!name) return null;
    const n = name.toLowerCase();
    if (n.includes('bûch') || n.includes('buch')) return '/assets/dofus/jobs/bucheron.png';
    if (n.includes('min')) return '/assets/dofus/jobs/mineur.png';
    if (n.includes('alch')) return '/assets/dofus/jobs/alchimiste.png';
    if (n.includes('pays')) return '/assets/dofus/jobs/paysan.png';
    if (n.includes('pêch') || n.includes('pech')) return '/assets/dofus/jobs/pecheur.png';
    if (n.includes('chass')) return '/assets/dofus/jobs/chasseur.png';
    return null;
}

// Force le plein écran du guesser quand une partie est active (monté directement dans le rendu du jeu)
function ForceFullscreen() {
    useEffect(() => {
        const el = getFullscreenEl();
        if (el) {
            el.style.position = 'fixed';
            el.style.inset = '0';
            el.style.width = '100vw';
            el.style.height = '100dvh';
            el.style.margin = '0';
            el.style.border = 'none';
            el.style.borderRadius = '0';
            el.style.padding = '0';
            el.style.zIndex = '9999';
            el.classList.add('worldmap-fullscreen');
        }
        document.body.classList.add('map-fullscreen');
    }, []);
    return null;
}

export default function InteractiveMapV2({ 
    worldMap, 
    initialLadder, 
    initialTab, 
    gameStatuses,
    initialX,
    initialY,
    initialZoom,
    initialWorldId,
    hideUI,
    userName,
    userAvatar,
    isAdmin,
    interactive,
    showGameEntry = false,
    startFullscreen = false,
    isOverlay = false,
    isPublic = false,
    initialZoneIds,
    initialRoomId
}: InteractiveMapProps) {
    const { data: sessionData } = useSession();
    const router = useRouter();
    const currentUserId = sessionData?.user?.id;
    const [selectedWorldId, setSelectedWorldId] = useState(initialWorldId || 1);
    const [activeTab, setActiveTab] = useState<'map' | 'games'>(initialTab || 'map');
    const searchParams = useSearchParams();
    const spectateRoomId = searchParams.get('spectateRoom');
    const autoJoinAttempted = useRef(false);
    const initialRoomJoinAttempted = useRef(false);

    // UI States
    const [showDebugGrid, setShowDebugGrid] = useState(false);
    const [zoneHighlight, setZoneHighlight] = useState((initialZoneIds?.length ?? 0) > 0);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [selectedPosition, setSelectedPosition] = useState<any>(null);
    const [selectedDungeon, setSelectedDungeon] = useState<Dungeon[] | null>(null);
    const [triggerCenterPosition, setTriggerCenterPosition] = useState<{ x: number, y: number } | null>(
        initialX !== undefined && initialY !== undefined ? { x: initialX, y: initialY } : null
    );
    const [isMinimapExpanded, setIsMinimapExpanded] = useState(false);
    const [isMinimapHidden, setIsMinimapHidden] = useState(false);
    const [joiningId, setJoiningId] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);
    const [minimapRecenterTrigger, setMinimapRecenterTrigger] = useState(0);
    const [showZoneDetail, setShowZoneDetail] = useState(false);
    const [showMapHelp, setShowMapHelp] = useState(false);
    const [autoCopyTravel, setAutoCopyTravel] = useState(false);
    const [activePanelTab, setActivePanelTab] = useState<'map' | 'scores'>('map');
    // Dropdown cliquable du sélecteur de monde (évite le débordement hover + UX claire)
    const [worldDropdownOpen, setWorldDropdownOpen] = useState(false);
    const [overlayWorldDropdownOpen, setOverlayWorldDropdownOpen] = useState(false);
    const worldDropdownBtnRef = useRef<HTMLButtonElement>(null);
    const [worldDropdownPos, setWorldDropdownPos] = useState<{ top: number; left: number } | null>(null);
    // Panneau strat raid (monde 37 Gigalodon / monde 40 Sanctuaire uniquement)
    const [showStratPanel, setShowStratPanel] = useState(false);
    // Monde actif est un monde de raid (affiche le bouton Strat)
    const isRaidWorld = selectedWorldId === 37 || selectedWorldId === 40;


    // Ocre quest dungeons (donjons marqués "Quête Ocre" → icône Dofus Ocre sur la carte)
    const [ocreMapIds, setOcreMapIds] = useState<Set<number>>(new Set());

    // Harvest & Zaaps states
    const [harvestJobs, setHarvestJobs] = useState<any[]>([]);
    const [isHarvestLoading, setIsHarvestLoading] = useState(false);
    const [zaaps, setZaaps] = useState<any[]>([]);
    const [showHarvestPanel, setShowHarvestPanel] = useState(false);
    const [showZaaps, setShowZaaps] = useState(false);
    const [showPassages, setShowPassages] = useState(false);
    const [showDungeons, setShowDungeons] = useState(false);
    // Calque PNJ : marqueurs par tuile chargés à la demande (un seul fetch par monde).
    const [showNpcs, setShowNpcs] = useState(false);
    const [npcMarkersByWorld, setNpcMarkersByWorld] = useState<Record<number, NpcMapMarker[]>>({});
    const [npcLoading, setNpcLoading] = useState(false);
    const [npcTile, setNpcTile] = useState<NpcTileTarget | null>(null);
    const npcRequestsRef = useRef<Set<number>>(new Set());
    // Avis de recherche : panneau latéral, zone encadrée et icône clignotante.
    const [showBountyPanel, setShowBountyPanel] = useState(false);
    // Modale « Archimonstres » : recherche + filtres, un clic ouvre la zone.
    const [showArchiPanel, setShowArchiPanel] = useState(false);
    const [bountyPanelQuery, setBountyPanelQuery] = useState('');
    const [bountyList, setBountyList] = useState<any[]>([]);
    const [isLoadingBounties, setIsLoadingBounties] = useState(false);
    const [activeBountyId, setActiveBountyId] = useState<string | null>(null);
    const [pinnedSubareaId, setPinnedSubareaId] = useState<number | null>(initialZoneIds?.[0] ?? null);
    const [highlightMarker, setHighlightMarker] = useState<{ gameX: number; gameY: number; iconUrl: string | null; worldId: number } | null>(null);
    const [selectedHarvestJobId, setSelectedHarvestJobId] = useState<number>(2); // Bûcheron
    const [selectedHarvestResourceIds, setSelectedHarvestResourceIds] = useState<Set<number>>(new Set());
    const [activeCircuit, setActiveCircuit] = useState<any | null>(null);

    // Overlay harvest bar — refs pour scroll automatique vers la pill active
    const overlayJobsScrollRef = useRef<HTMLDivElement>(null);
    const overlayResScrollRef = useRef<HTMLDivElement>(null);

    // Scroll to active job pill when job changes
    useEffect(() => {
        if (!isOverlay || !overlayJobsScrollRef.current) return;
        const active = overlayJobsScrollRef.current.querySelector('[data-active-job="true"]') as HTMLElement | null;
        active?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }, [selectedHarvestJobId, isOverlay]);

    // Scroll to active resource pill when selection changes
    useEffect(() => {
        if (!isOverlay || !overlayResScrollRef.current) return;
        const active = overlayResScrollRef.current.querySelector('[data-active-res="true"]') as HTMLElement | null;
        active?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }, [selectedHarvestResourceIds, isOverlay]);


    // Load Ocre dungeon mapIds once
    useEffect(() => {
        let cancelled = false;
        getOcreDungeonMapIds().then(ids => {
            if (!cancelled) setOcreMapIds(new Set(ids));
        }).catch(() => {});
        return () => { cancelled = true; };
    }, []);

    // Fermer le panneau strat si on quitte un monde de raid (37/40)
    useEffect(() => {
        if (selectedWorldId !== 37 && selectedWorldId !== 40) {
            setShowStratPanel(false);
        }
    }, [selectedWorldId]);

    // Zaaps (6 Ko) : chargés tôt, utilisés par le panneau de zone et le zaap le plus proche.
    useEffect(() => {
        let cancelled = false;
        fetch('/game-data/zaaps.json')
            .then(zRes => (zRes.ok ? zRes.json() : []))
            .then(zData => {
                if (!cancelled) setZaaps(zData);
            })
            .catch(err => {
                console.error("Erreur chargement zaaps:", err);
            });
        return () => { cancelled = true; };
    }, []);

    // Récolte (~1,2 Mo minifié) : chargée paresseusement à la première ouverture du panneau
    // Récolte (ou du circuit), puis mémorisée — jamais de re-fetch à chaque ouverture.
    const harvestLoadedRef = useRef(false);
    const harvestLoadingRef = useRef(false);
    const harvestMountedRef = useRef(true);
    useEffect(() => {
        harvestMountedRef.current = true;
        return () => { harvestMountedRef.current = false; };
    }, []);

    const loadHarvestData = useCallback(() => {
        if (harvestLoadedRef.current || harvestLoadingRef.current) return;
        harvestLoadingRef.current = true;
        setIsHarvestLoading(true);
        fetch('/game-data/harvest-resources.json')
            .then(hRes => {
                if (!hRes.ok) throw new Error(`harvest-resources.json: HTTP ${hRes.status}`);
                return hRes.json();
            })
            .then(hData => {
                if (!harvestMountedRef.current) return;
                setHarvestJobs(Array.isArray(hData) ? hData : []);
                harvestLoadedRef.current = true;
            })
            .catch(err => {
                console.error("Erreur chargement harvest-resources:", err);
            })
            .finally(() => {
                harvestLoadingRef.current = false;
                if (harvestMountedRef.current) setIsHarvestLoading(false);
            });
    }, []);

    useEffect(() => {
        if (showHarvestPanel) loadHarvestData();
    }, [showHarvestPanel, loadHarvestData]);

    const selectedHarvestResources = useMemo(() => {
        const currentJob = harvestJobs.find((j: any) => j.id === selectedHarvestJobId);
        if (!currentJob) return [];
        return currentJob.resources.filter((r: any) => selectedHarvestResourceIds.has(r.id));
    }, [harvestJobs, selectedHarvestJobId, selectedHarvestResourceIds]);

    const handleToggleHarvestResource = useCallback((resId: number) => {
        setSelectedHarvestResourceIds(prev => {
            const next = new Set(prev);
            if (next.has(resId)) {
                next.delete(resId);
            } else {
                next.add(resId);
            }
            return next;
        });
    }, []);

    const handleSelectAllHarvestUpToLevel = useCallback((level: number) => {
        const currentJob = harvestJobs.find((j: any) => j.id === selectedHarvestJobId);
        if (!currentJob) return;
        const upToLevel = currentJob.resources.filter((r: any) => r.level <= level).map((r: any) => r.id);
        setSelectedHarvestResourceIds(new Set(upToLevel));
    }, [harvestJobs, selectedHarvestJobId]);

    const [completedHarvestSteps, setCompletedHarvestSteps] = useState<Set<number>>(new Set());

    const handleClearHarvestResources = useCallback(() => {
        setSelectedHarvestResourceIds(new Set());
        setActiveCircuit(null);
        setCompletedHarvestSteps(new Set());
    }, []);

    const handleSelectCircuit = useCallback((circuit: any) => {
        setActiveCircuit(circuit);
        setCompletedHarvestSteps(new Set());
        if (circuit && circuit.worldId && circuit.worldId !== selectedWorldId) {
            setSelectedWorldId(circuit.worldId);
        }
    }, [selectedWorldId]);

    const handleToggleHarvestStep = useCallback((stepIdx: number) => {
        setCompletedHarvestSteps(prev => {
            const next = new Set(prev);
            if (next.has(stepIdx)) {
                next.delete(stepIdx);
            } else {
                next.add(stepIdx);
            }
            return next;
        });
    }, []);

    // Mini-Jeux States
    const [gamePhase, setGamePhase] = useState<'idle' | 'countdown' | 'playing' | 'result' | 'summary'>('idle');
    const [activeSession, setActiveSession] = useState<any>(null);
    const [availableSessions, setAvailableSessions] = useState<any[]>([]);

    const [bombRooms, setBombRooms] = useState<any[]>([]);
    const [guessResult, setGuessResult] = useState<any>(null);
    const [timeLeft, setTimeLeft] = useState(30);
    const [score, setScore] = useState(0);
    const [zoomPhase, setZoomPhase] = useState(0);
    const [isSoloMode, setIsSoloMode] = useState(false);
    const [showRules, setShowRules] = useState(false);
    const [isLeavingSession, setIsLeavingSession] = useState(false);
    const [showPerfectCelebration, setShowPerfectCelebration] = useState(false);
    const [showHDMap, setShowHDMap] = useState(true);
    const [playerLeftNotice, setPlayerLeftNotice] = useState<string | null>(null);


    // Leaderboard States
    const [ladder, setLadder] = useState<any[]>(initialLadder || []);
    const [ladderType, setLadderType] = useState<'all_time' | 'month'>('all_time');
    const [ladderGame, setLadderGame] = useState<'guesser' | 'bomb' | 'atelier'>('guesser');
    const [isLoadingLadder, setIsLoadingLadder] = useState(false);
    const [gamesSubTab, setGamesSubTab] = useState<'arena' | 'ladder'>('arena');

    const guildId = typeof window !== 'undefined' ? window.location.pathname.split('/')[2] : '';

    const [socket, setSocket] = useState<Socket | null>(null);
    const reportedMapsRef = useRef<Set<number>>(new Set());

    
    // Auto-sync state if initial props change (essential for embedded usage like Dungeon Finder)
    useEffect(() => {
        if (initialWorldId !== undefined) setSelectedWorldId(initialWorldId);
        if (initialX !== undefined && initialY !== undefined) {
            setTriggerCenterPosition({ x: initialX, y: initialY });
        }
    }, [initialWorldId, initialX, initialY]);

    // Calque PNJ : charge les marqueurs du monde a la premiere activation (cache par monde).
    useEffect(() => {
        if (!showNpcs) return;
        if (npcRequestsRef.current.has(selectedWorldId)) return;
        npcRequestsRef.current.add(selectedWorldId);
        const worldId = selectedWorldId;
        let cancelled = false;
        let loaded = false;
        setNpcLoading(true);
        getWorldNpcMarkers({
            worldId,
            guildId: !isPublic && guildId ? guildId : undefined,
            isPublic: isPublic || !guildId,
        })
            .then((res) => {
                if (cancelled) return;
                if (res.success && res.data) {
                    loaded = true;
                    setNpcMarkersByWorld((prev) => ({ ...prev, [worldId]: res.data!.markers }));
                } else {
                    toast.error(res.error || "Erreur lors du chargement des PNJ");
                }
            })
            .catch(() => {
                if (!cancelled) toast.error("Erreur lors du chargement des PNJ");
            })
            .finally(() => {
                if (!loaded) npcRequestsRef.current.delete(worldId);
                if (!cancelled) setNpcLoading(false);
            });
        return () => {
            cancelled = true;
            if (!loaded) npcRequestsRef.current.delete(worldId);
        };
    }, [showNpcs, selectedWorldId, guildId, isPublic]);

    // Positionne le dropdown au-dessus de la navbar via portal (fixed + z très élevé).
    // Se déclenche quand on ouvre. On ferme UNIQUEMENT au resize (et au clic extérieur via l'overlay)
    // — PAS au scroll global (sinon la molette scrollerait dans le panel fermerait le dropdown).
    useEffect(() => {
        if (!worldDropdownOpen) return;
        const update = () => {
            const rect = worldDropdownBtnRef.current?.getBoundingClientRect();
            if (rect) setWorldDropdownPos({ top: rect.bottom + 8, left: rect.right - 240 });
        };
        update();
        const onResize = () => setWorldDropdownOpen(false);
        window.addEventListener('resize', onResize);
        return () => {
            window.removeEventListener('resize', onResize);
        };
    }, [worldDropdownOpen]);

    // ── Avis de recherche du panneau latéral : liste locale, filtrée par nom ──
    useEffect(() => {
        if (!showBountyPanel) return;
        let cancelled = false;
        const term = bountyPanelQuery.trim();
        const timer = setTimeout(async () => {
            setIsLoadingBounties(true);
            try {
                const res = await getBountiesForMap(term);
                if (!cancelled) setBountyList(res.success ? (res.data || []) : []);
            } catch {
                if (!cancelled) setBountyList([]);
            } finally {
                if (!cancelled) setIsLoadingBounties(false);
            }
        }, term.length >= 2 ? 300 : 0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [showBountyPanel, bountyPanelQuery]);

    // --- HOOKS DE CALCUL (useMemo) ---
    // On les place au début pour éviter les erreurs "Used before assigned" dans les useEffect
    const activeWorld = useMemo(() =>
        worldMap.worlds?.find(w => w.id === selectedWorldId) || worldMap.worlds?.[0],
        [worldMap, selectedWorldId]);

    const getGameStatus = (gameId: string) => {
        const status = gameStatuses?.find(s => s.gameId === gameId);
        return {
            isEnabled: status?.isEnabled ?? true,
            message: status?.maintenanceMsg || "Ce jeu est temporairement indisponible pour maintenance."
        };
    };

    const activeMaps = useMemo(() => {
        if (!worldMap.maps) return [];
        const dungeonMapIds = new Set(worldMap.dungeons?.map(d => d.mapId || d.entranceMapId).filter(Boolean) || []);
        return worldMap.maps.filter(m => {
            const isTargetWorld = m.worldMap === selectedWorldId;
            const isDungeon = dungeonMapIds.has(m.id);
            const isEntryToDungeonFromMain = (selectedWorldId === 1 && m.worldMap === -1 && isDungeon);

            if (isTargetWorld || isEntryToDungeonFromMain) {
                if (selectedWorldId === 1 && m.outdoor === false && !isDungeon) {
                    return false;
                }
                return true;
            }
            return false;
        });
    }, [worldMap.maps, selectedWorldId, worldMap.dungeons]);

    const visibleWorlds = useMemo(() => {
        // Filtre les mondes ayant des maps ; si le filtre ne renvoie rien (ex: données chargées
        // partiellement ou monde sans maps), on retombe sur TOUS les mondes pour ne jamais vider le dropdown.
        const withMaps = worldMap.worlds?.filter(w => worldMap.maps?.some(m => m.worldMap === w.id)) || [];
        return withMaps.length > 0 ? withMaps : (worldMap.worlds || []);
    }, [worldMap.worlds, worldMap.maps]);

    /**
     * Focus d'une cible sur la carte (avis de recherche **ou** archimonstre) :
     * recentre, encadre la zone et y fait clignoter l'icône de la cible.
     *
     * Un seul comportement partagé par les deux panneaux, et volontairement
     * **sans minuterie** : l'encadrement reste tant que la cible est sélectionnée
     * (avant, tout s'effaçait au bout de 8 s — ressenti « ça disparaît tout seul »).
     * L'aplat orange « pulsé » qui recouvrait la zone est supprimé : l'encadrement
     * est celui du calque « Zones » (voile + contour), identique au survol. Le
     * bouton « Zones » reste donc maître de l'affichage — on l'active à la
     * sélection pour que la cible soit lisible, jamais pour le bloquer.
     */
    const focusZone = useCallback((target: {
        worldMapId?: number | null;
        centerX?: number | null;
        centerY?: number | null;
        subAreaIds?: number[] | null;
        iconUrl?: string | null;
    }) => {
        const subAreaIds = Array.isArray(target.subAreaIds)
            ? target.subAreaIds.filter((id) => Number.isFinite(id))
            : [];
        const targetWorld = Number(target.worldMapId) > 0 ? Number(target.worldMapId) : (selectedWorldId || 1);
        const pinned = subAreaIds.length > 0 ? subAreaIds[0] : null;

        setPinnedSubareaId(pinned);
        setZoneHighlight(true);

        // Icône clignotante : centre officiel de la cible quand il est connu, sinon
        // centroïde du tracé de la zone encadrée (jamais deux zones différentes).
        let gameX = target.centerX ?? null;
        let gameY = target.centerY ?? null;
        if ((gameX === null || gameY === null) && pinned !== null) {
            const zone = worldMap.subareas?.find((subArea) => subArea.id === pinned);
            const frame = zone ? parseZoneShape((zone as any).shape) : null;
            if (frame) {
                gameX = frame.focus.x;
                gameY = frame.focus.y;
            }
        }
        if (gameX !== null && gameY !== null) {
            setTriggerCenterPosition({ x: gameX, y: gameY });
            setHighlightMarker({ gameX, gameY, iconUrl: target.iconUrl ?? null, worldId: targetWorld });
        } else {
            setHighlightMarker(null);
        }

        if (targetWorld > 0 && targetWorld !== selectedWorldId) {
            // Un SEUL commit React : la nouvelle carte monte déjà centrée sur la
            // zone, au bon zoom et avec l'encadrement. Avant, elle montait au
            // centre du monde, chargeait un écran entier de tuiles, puis sautait
            // sur la cible 650 ms plus tard (double chargement = transition qui
            // rame, ressenti « lag » de bascule de monde).
            setSelectedWorldId(targetWorld);
        }
    }, [selectedWorldId, worldMap.subareas]);

    /** Avis choisi dans le panneau latéral → focus sur sa zone de traque. */
    const handleBountySelect = useCallback((bounty: any) => {
        if (!bounty) return;
        setActiveBountyId(bounty.id);
        focusZone({
            worldMapId: bounty.worldMapId,
            centerX: bounty.centerX,
            centerY: bounty.centerY,
            subAreaIds: bounty.subAreaIds,
            iconUrl: bounty.imageUrl ?? null,
        });
    }, [focusZone]);

    /**
     * Bascule de monde MANUELLE (dropdown « Changer de monde ») : la cible
     * courante (avis, quête, recherche) appartient à l'ancien monde — son
     * recentrage et son tracé n'ont plus aucun sens ici et sont donc oubliés.
     */
    const switchWorld = useCallback((worldId: number) => {
        setSelectedWorldId(worldId);
        setTriggerCenterPosition(null);
        setPinnedSubareaId(null);
        setHighlightMarker(null);
    }, []);

    const mapsByCoords = useMemo(() => {
        const index = new Map<string, any>();
        // Le couple (0, 0) du monde principal / hors monde n'est pas un lieu :
        // c'est le tas des maps sans coordonnées de `worldmap.json` (1 784 maps
        // du monde 1). L'indexer faisait afficher une zone arbitraire
        // (« Marécages sans fond ») et sa tuile HD (une map de combat) au clic
        // sur [0, 0]. Un sous-monde > 1 peut avoir une vraie carte à (0,0)
        // (Blessures de Guerre, monde 24) : `hasKnownGameCoords` la garde.
        activeMaps.forEach(m => { if (hasKnownGameCoords(m)) index.set(`${m.x},${m.y}`, m); });
        return index;
    }, [activeMaps]);

    const subAreasById = useMemo(() => {
        const index = new Map<number, any>();
        worldMap.subareas?.forEach(s => index.set(s.id, s));
        return index;
    }, [worldMap.subareas]);

    const dungeonsByMapId = useMemo(() => {
        const index = new Map<number, any[]>();
        worldMap.dungeons?.forEach(d => {
            const mapId = d.mapId || d.entranceMapId;
            if (!mapId) return;

            // Masquer les "60 dj expéditions" (et autres expéditions) de la WorldMap
            const name = typeof d.name === 'string' ? d.name : (d.name?.fr || '');
            if (name.toLowerCase().includes('expédition')) return;

            if (!index.has(mapId)) index.set(mapId, []);
            index.get(mapId)!.push(d);
        });
        return index;
    }, [worldMap.dungeons]);

    const mapsById = useMemo(() => {
        const index = new Map<number, any>();
        activeMaps.forEach(m => index.set(m.id, m));
        return index;
    }, [activeMaps]);

    const allMapsById = useMemo(() => {
        const index = new Map<number, any>();
        worldMap.maps?.forEach(m => index.set(m.id, m));
        return index;
    }, [worldMap.maps]);

    const dungeonMarkers = useMemo(() => {
        if (!worldMap || activeMaps.length === 0) return [];
        return buildDungeonMarkers(
            (worldMap.dungeons ?? []) as any[],
            mapsById,
            selectedWorldId,
            ocreMapIds,
        );
    }, [worldMap, activeMaps.length, mapsById, selectedWorldId, ocreMapIds]);

    const groupedDungeons = useMemo(() => {
        // Un seul marqueur par coordonnée, variantes Normal / Aventure regroupées :
        // plus de marqueurs empilés pour les 5 copies « Pinacle du Temple (Aventure) ».
        return dungeonMarkers.map((marker) => ({
            ...marker,
            dungeons: marker.dungeons.map((d: any) => ({ ...d, __isOcreQuest: marker.isOcreQuest })),
        }));
    }, [dungeonMarkers]);

    const npcMarkers = useMemo(
        () => npcMarkersByWorld[selectedWorldId] ?? [],
        [npcMarkersByWorld, selectedWorldId],
    );

    // NEW: Comprehensive index of ALL maps at a coordinate (for layer switching)
    const allLayersByCoords = useMemo(() => {
        const index = new Map<string, MapNode[]>();
        worldMap.maps?.forEach(m => {
            const isRelevant = m.worldMap === selectedWorldId || (selectedWorldId === 1 && m.worldMap === -1);
            // (0, 0) du monde principal / hors monde = position inconnue : jamais
            // indexée (le clic/survol y tombait sur la première map du tas, donc
            // une zone au hasard). Un sous-monde > 1 garde sa vraie carte (24).
            if (isRelevant && hasKnownGameCoords(m)) {
                const key = `${m.x},${m.y}`;
                if (!index.has(key)) index.set(key, []);
                index.get(key)!.push(m);
            }
        });
        return index;
    }, [worldMap.maps, selectedWorldId]);

    const allWorldMapsByCoords = useMemo(() => {
        const index = new Map<string, MapNode>();
        allLayersByCoords.forEach((layers, key) => {
            // Priority Sort:
            // 1. Altitude 0 (Ground)
            // 2. Outdoor = true
            // 3. WorldMap matching (not -1)
            // 4. Lowest ID
            const sorted = [...layers].sort((a, b) => {
                // Ground level (altitude 0) always first
                if (a.altitude === 0 && b.altitude !== 0) return -1;
                if (b.altitude === 0 && a.altitude !== 0) return 1;
                
                // Outdoor maps second
                if (a.outdoor && !b.outdoor) return -1;
                if (b.outdoor && !a.outdoor) return 1;
                
                // Pure world match
                if (a.worldMap === selectedWorldId && b.worldMap !== selectedWorldId) return -1;
                if (b.worldMap === selectedWorldId && a.worldMap !== selectedWorldId) return 1;
                
                return a.id - b.id;
            });
            index.set(key, sorted[0]);
        });
        return index;
    }, [allLayersByCoords, selectedWorldId]);

    const mapsBySubAreaId = useMemo(() => {
        const index = new Map<number, any[]>();
        activeMaps.forEach(m => {
            if (!index.has(m.subAreaId)) index.set(m.subAreaId, []);
            index.get(m.subAreaId)!.push(m);
        });
        return index;
    }, [activeMaps]);

    const isCurrentUserSpectator = useMemo(() => {
        if (!activeSession) return false;
        const me = activeSession.participants?.find((p: any) => String(p.userId) === String(currentUserId));
        return me?.isSpectator || false;
    }, [activeSession?.participants, currentUserId]);

    // On fait 100% confiance au serveur qui émet `geoguesser:state:sync` chaque seconde.
    // L'UI se mettra à jour automatiquement via setTimeLeft(state.timeLeft) dans le socket.on

    const fetchLobbies = useCallback(async () => {
        if (!guildId) return;
        try {
            const sessions = await getActiveGeoguesserSessions(guildId);
            setAvailableSessions(sessions || []);
        } catch (e) {
            console.error("Error fetching lobbies:", e);
        }
    }, [guildId]);

    const fetchLadder = useCallback(async () => {
        if (!guildId) return;
        setIsLoadingLadder(true);
        try {
            const data = ladderGame === 'guesser'
                ? await getGeoguesserLadder(guildId, ladderType)
                : ladderGame === 'bomb'
                    ? await getBombLadder(guildId, ladderType)
                    : await getAtelierLadder(guildId, ladderType);
            setLadder(data);
        } catch (e) {
            console.error(e);
        } finally {
            setIsLoadingLadder(false);
        }
    }, [guildId, ladderType, ladderGame]);

    useEffect(() => {
        fetchLadder();
    }, [fetchLadder]);

    // Plein écran automatique pendant les parties (Sigil Guesser & Bomb)
    const applyFullscreen = useCallback((fs: boolean) => {
        setIsFullscreen(fs);
        const el = getFullscreenEl();
        if (el) {
            el.classList.toggle('worldmap-fullscreen', fs);
            // Force inline (plus robuste que le CSS) : plein écran total sans bords
            el.style.position = fs ? 'fixed' : '';
            el.style.top = fs ? '0px' : '';
            el.style.left = fs ? '0px' : '';
            el.style.right = fs ? '0px' : '';
            el.style.bottom = fs ? '0px' : '';
            el.style.width = fs ? '100vw' : '';
            el.style.height = fs ? '100dvh' : '';
            el.style.margin = fs ? '0px' : '';
            el.style.borderRadius = fs ? '0px' : '';
            el.style.border = fs ? 'none' : '';
            el.style.padding = fs ? '0px' : '';
            el.style.zIndex = fs ? '9999' : '';
        }
        document.body.classList.toggle('map-fullscreen', fs);
    }, []);

    useEffect(() => {
        // Plein écran à l'arrivée pour le module carte (prop startFullscreen, ouvert via le
        // bouton "Ouvrir la carte en plein écran" depuis la page d'accueil de la carte).
        // Sans ce prop, et pour les mini-cartes (hideUI), on reste en plein écran uniquement
        // pendant une partie.
        const startFs = !!startFullscreen && !hideUI;
        const inGame = gamePhase !== 'idle';
        applyFullscreen(startFs || inGame);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gamePhase, hideUI, startFullscreen, applyFullscreen]);

    // Secours : vérifie périodiquement et force le plein écran tant qu'une partie est active
    useEffect(() => {
        const interval = setInterval(() => {
            if (gamePhase !== 'idle') applyFullscreen(true); // force seulement pendant la partie
        }, 600);
        return () => clearInterval(interval);
    }, [gamePhase, applyFullscreen]);

    // Nettoyage du plein écran à la sortie de la page (retour accueil carte / dashboard = normal).
    // On réinitialise aussi les styles inline posés par applyFullscreen (position:fixed,
    // width:100vw, z-index:9999, inset...) sinon la carte reste en overlay et casse l'accueil
    // après fermeture (vue « par-dessus la navbar »).
    useEffect(() => {
        return () => {
            setIsFullscreen(false);
            ['worldmap-page', 'mini-games-page', 'sigil-bomb-page'].forEach((id) => {
                const el = document.getElementById(id);
                if (el) {
                    el.classList.remove('worldmap-fullscreen');
                    ['position', 'top', 'left', 'right', 'bottom', 'width', 'height', 'margin', 'borderRadius', 'border', 'padding', 'zIndex', 'inset'].forEach((prop) => {
                        (el.style as any)[prop] = '';
                    });
                }
            });
            document.body.classList.remove('map-fullscreen');
        };
    }, []);

    useEffect(() => {
        // Initial fetch
        fetchLobbies();
        
        // Poll every 10s
        const interval = setInterval(() => {
            fetchLobbies();
        }, 10000);
        
        return () => clearInterval(interval);
    }, [fetchLobbies]);

    // Check hash for direct tab access
    useEffect(() => {
        if (typeof window !== 'undefined' && window.location.hash === '#mini-jeux') {
            setActiveTab('games');
        }
    }, []);

    // Zoom mechanism based on difficulty removed as per user request (only Easy mode remains)
    useEffect(() => {
        setZoomPhase(0);
    }, [gamePhase]);

    useEffect(() => {
        if (gamePhase === 'playing' && timeLeft > 0 && timeLeft <= 10) {
            playSoundEffect('tick');
        }
    }, [timeLeft, gamePhase]);

    // Auto-join spectator room from query param
    useEffect(() => {
        if (spectateRoomId && activeTab === 'games' && availableSessions.length > 0 && !activeSession && !autoJoinAttempted.current) {
            const room = availableSessions.find(r => r.id === spectateRoomId);
            if (room) {
                autoJoinAttempted.current = true;
                handleJoinRoom(room, true);
            }
        }
    }, [spectateRoomId, availableSessions, activeSession, activeTab]);

    // Rejoindre automatiquement un salon Sigil-Guesser partagé (`?room=<sessionId>`)
    useEffect(() => {
        if (!initialRoomId || !socket || !guildId || activeTab !== 'games' || activeSession || initialRoomJoinAttempted.current) {
            return;
        }
        let cancelled = false;
        const tryAutoJoin = async () => {
            if (cancelled || initialRoomJoinAttempted.current) return;
            initialRoomJoinAttempted.current = true;
            const res = await joinGeoguesserSession(initialRoomId, false);
            if (cancelled) return;
            if (res.success) {
                setActiveSession({ id: initialRoomId, isSpectator: false, state: 'LOBBY' });
                setGamePhase('idle');
                socket.emit("geoguesser:room:join", { roomId: initialRoomId, isSpectator: false });
                setActiveTab('games');
                toast.success("Salon rejoint !");
            } else {
                toast.error(res.error || "Salon introuvable");
            }
        };
        if (socket.connected) {
            void tryAutoJoin();
        } else {
            socket.once("connect", tryAutoJoin);
        }
        return () => {
            cancelled = true;
            socket.off("connect", tryAutoJoin);
        };
    }, [initialRoomId, socket, guildId, activeTab, activeSession]);

    // Refs for socket handlers to avoid stale closures without triggering reconnections
    const mapsByIdRef = useRef<Map<number, any>>(new Map());
    const allMapsByIdRef = useRef<Map<number, any>>(new Map());
    const currentUserIdRef = useRef<string | undefined>(currentUserId);

    useEffect(() => {
        mapsByIdRef.current = mapsById;
    }, [mapsById]);

    useEffect(() => {
        allMapsByIdRef.current = allMapsById;
    }, [allMapsById]);

    useEffect(() => {
        currentUserIdRef.current = currentUserId;
    }, [currentUserId]);

    const activeSessionRef = useRef<any>(activeSession);
    useEffect(() => { activeSessionRef.current = activeSession; }, [activeSession]);

    // Stable refs pour eviter les reconnexions socket intempestives
    const sessionDataRef = useRef(sessionData);
    useEffect(() => { sessionDataRef.current = sessionData; }, [sessionData]);

    const fetchLobbiesRef = useRef(fetchLobbies);
    useEffect(() => { fetchLobbiesRef.current = fetchLobbies; }, [fetchLobbies]);

    useEffect(() => {
        if (activeTab !== 'games' || !guildId) {
            if (socket) {
                socket.disconnect();
                setSocket(null);
            }
            return;
        }

        const wsUrl = buildWsUrl();

        const newSocket = io(wsUrl, {
            path: "/socket.io/",
            withCredentials: true,
            transports: ["websocket", "polling"],
            reconnectionAttempts: 10,
            query: { guildId }
        });

        newSocket.on("connect", () => {
            const currentSession = activeSessionRef.current;
            if (currentSession) {
                newSocket.emit("geoguesser:room:join", {
                    roomId: currentSession.id,
                    maxRounds: currentSession.maxRounds,
                    timePerRound: currentSession.timePerRound
                });
            }
            newSocket.emit("geoguesser:room:list");
            newSocket.emit("bomb:room:list");
        });

        newSocket.on("geoguesser:room:list", (rooms) => setAvailableSessions(rooms || []));

        newSocket.on("bomb:room:list", (rooms) => setBombRooms(rooms || []));

        newSocket.on("geoguesser:player:joined", (data: any) => {
            if (data.userId !== currentUserId) {
                if (data.isSpectator) {
                    toast.info(`${data.userName} regarde la partie`);
                } else {
                    toast.success(`${data.userName} a rejoint le salon !`);
                }
                fetchLobbiesRef.current();
            }
        });

        newSocket.on("geoguesser:state:sync", (state) => {
            if (!state || isLeavingSession) return;

            const me = state.participants?.find((p: any) => p.userId === currentUserIdRef.current);

            // Host migration notification
            if (activeSession && state.hostId !== activeSession.hostId) {
                // Use local variable currentUserId from state
                if (state.hostId === currentUserId) {
                    toast.success("Vous êtes maintenant l'hôte du salon !", {
                        icon: <Crown className="text-warning" />,
                        description: "Vous pouvez maintenant lancer la partie."
                    });
                    playSoundEffect("success");
                } else {
                    const newHost = state.participants?.find((p: any) => p.userId === state.hostId);
                    if (newHost) {
                        toast.info(`${newHost.userName} est le nouvel hôte.`);
                    }
                }
            }

            // setActiveSession(state); // Move this after drift check or optimize it
            const serverTime = state.timeLeft ?? 0;
            const stateRef = activeSessionRef.current;
            
            // Only update session if important data changed (avoiding flickering from timeLeft)
            const importantDataChanged = 
                !stateRef || 
                state.state !== stateRef.state || 
                state.currentRound !== stateRef.currentRound || 
                state.currentMapToken !== stateRef.currentMapToken ||
                state.hostId !== stateRef.hostId ||
                JSON.stringify(state.participants?.map((p: any) => ({ userId: p.userId, hasGuessed: p.hasGuessed, score: p.score }))) !== 
                JSON.stringify(stateRef.participants?.map((p: any) => ({ userId: p.userId, hasGuessed: p.hasGuessed, score: p.score })));

            if (importantDataChanged) {
                setActiveSession(state);
            }
            
            setTimeLeft(prev => {
                // If it's a short countdown (like 3-2-1), don't smooth it
                if (serverTime <= 5) return serverTime;
                // Otherwise, only sync if drift is > 2 seconds to avoid jitter
                return Math.abs(prev - serverTime) > 2 ? serverTime : prev;
            });

            const newState = state.state;
            const prevPhase = gamePhase;

            // 1. Determine new phase and handle side effects
            if (newState === 'IN_PROGRESS') {
                const isNewRound = state.currentRound !== activeSessionRef.current?.currentRound;
                const hasGuessedOnServer = me?.hasGuessed;

                // We only revert to 'playing' if it's a new round 
                // OR if we haven't guessed yet (and aren't already in playing state)
                if (isNewRound || (prevPhase !== 'playing' && prevPhase !== 'result' && !hasGuessedOnServer)) {
                    setGuessResult(null);
                    setActiveTab('games');
                    setGamePhase('playing');
                }
            } else if (newState === 'RESULT' && prevPhase !== 'result') {
                const targetId = state.currentMapId;
                if (targetId) {
                    const tMap = allMapsByIdRef.current.get(targetId);
                    if (tMap && tMap.worldMap !== selectedWorldId) {
                        setSelectedWorldId(tMap.worldMap);
                    }
                }
                setGamePhase('result');
            } else if (newState === 'FINISHED' && prevPhase !== 'summary') {
                playSoundEffect('ranking');
                setGamePhase('summary');
            } else if (newState === 'COUNTDOWN' && prevPhase !== 'countdown') {
                setActiveTab('games');
                setGamePhase('countdown');
            } else if (newState === 'LOBBY' && prevPhase !== 'idle') {
                setActiveTab('games');
                setScore(0);
                setGuessResult(null);
                setSelectedPosition(null);
                setGamePhase('idle');
            }

            // Sync total score state for HUD and Summary
            if (me) {
                setScore(me.score || 0);
            }

            // 2. Sync results ALWAYS if in RESULT or FINISHED, 
            // OR if we already have a guess synced on server but we are locally in 'playing' (recovery)
            if ((state.state === 'RESULT' || state.state === 'FINISHED') && state.currentMapId && state.currentRound > 0) {
                const targetId = state.currentMapId;
                const tMap = allMapsById.get(targetId);
                if (tMap) {
                    const newResult = {
                        target: { x: tMap.x, y: tMap.y, worldMap: tMap.worldMap, mapId: targetId },
                        guess: (me?.lastGuess && !me.lastGuess.hidden) ? { ...me.lastGuess, x: me.lastGuess.x, y: me.lastGuess.y, worldId: me.lastGuess.worldId, mapId: me.lastGuess.mapId } : null,
                        distance: me?.lastGuess?.distance || 0,
                        score: me?.lastGuess?.score || 0
                    };
                    
                    // Memoize guessResult to avoid canvas flicker
                    setGuessResult((prev: any) => {
                        if (JSON.stringify(prev) === JSON.stringify(newResult)) return prev;
                        return newResult;
                    });

                    // --- CELEBRATION TRIGGER ---
                    if (me && me.hasGuessed && !me.isSpectator && newResult.distance === 0 && (newState === 'RESULT' || newState === 'FINISHED')) {
                        // Check if we already celebrated this round
                        const celebratedRounds = (window as any)._geoSigilCelebratedRounds || new Set();
                        const roundKey = `${activeSession?.id}-${state.currentRound}`;
                        if (!celebratedRounds.has(roundKey)) {
                            setShowPerfectCelebration(true);
                            celebratedRounds.add(roundKey);
                            (window as any)._geoSigilCelebratedRounds = celebratedRounds;
                            playSoundEffect('success');
                            setTimeout(() => setShowPerfectCelebration(false), 2000);
                        }
                    }

                    // If server says we guessed, enforce result phase
                    if (me?.hasGuessed && (newState === 'IN_PROGRESS' || newState === 'RESULT')) {
                        setGamePhase('result');
                    }
                }
            }
        });

        newSocket.on("geoguesser:player:joined", (data) => {
            if (data.userId !== currentUserIdRef.current && activeTab === 'games') {
                const msg = data.isSpectator ? `${data.userName} regarde votre partie.` : `${data.userName} a rejoint le salon.`;
                toast.info(msg);
                if (data.isSpectator) playSoundEffect('ding'); // Subtle ping
            }
        });

        newSocket.on("geoguesser:player:left", (data) => {
            if (data.userId !== currentUserIdRef.current && activeTab === 'games') {
                toast.info(`${data.userName} a quitté le salon.`);
                // #126 : en partie à 2 joueurs, si l'un part en pleine partie → gros popup rassurant
                // (la map en cours continue, les rounds suivants partent quand même).
                const sess = activeSessionRef.current;
                const stateNow = sess?.state as string | undefined;
                if (stateNow === 'IN_PROGRESS' || stateNow === 'RESULT') {
                    const activeCount = (sess?.participants?.filter((p: any) => !p.isSpectator && p.isConnected !== false) || []).length;
                    if (activeCount === 2) setPlayerLeftNotice(data.userName);
                }
            }
        });

        setSocket(newSocket);

        const fbInterval = setInterval(() => {
            fetchLobbiesRef.current();
            if (newSocket.connected) {
                newSocket.emit("geoguesser:room:list");
            }
        }, 5000);

        return () => {
            newSocket.disconnect();
            clearInterval(fbInterval);
        };
    }, [activeTab, guildId]);

    // Game Sounds & Phase Effects (Synchronisé sur le compte à rebours 3... 2... 1... GO!)
    const prevCountdownTimeRef = useRef<number>(-1);
    useEffect(() => {
        if (gamePhase === 'countdown') {
            if (timeLeft > 0 && timeLeft !== prevCountdownTimeRef.current) {
                prevCountdownTimeRef.current = timeLeft;
                playSoundEffect('count');
            }
        } else if (gamePhase === 'playing') {
            if (prevCountdownTimeRef.current !== -1) {
                prevCountdownTimeRef.current = -1;
                playSoundEffect('ding');
            }
        }
    }, [gamePhase, timeLeft]);

    // Local Timer Fallback - Prevents "stuck" timer if server sync is slow
    useEffect(() => {
        let timer: any;
        if (gamePhase === 'playing' || (gamePhase === 'result' && timeLeft > 0)) {
            timer = setInterval(() => {
                setTimeLeft(prev => (prev > 0 ? prev - 1 : 0));
            }, 1000);
        }
        return () => { if (timer) clearInterval(timer); };
    }, [gamePhase]);



    const handleJoinRoom = async (room: any, isSpectator: boolean = false) => {
        if (!socket) return;
        setIsSoloMode(false);
        if (!isSpectator && room.participants?.length >= 8) {
            toast.error("Salon complet (8 joueurs max)");
            return;
        }
        setJoiningId(room.id);
        const res = await joinGeoguesserSession(room.id, isSpectator);
        if (res.success) {
            setActiveSession({ ...room, isSpectator, state: room.state || 'LOBBY' });
            toast.success(isSpectator ? "Mode Spectateur activé !" : "Salon rejoint !");
            socket?.emit("geoguesser:room:join", {
                roomId: room.id,
                maxRounds: room.maxRounds,
                timePerRound: room.timePerRound,
                isSpectator: isSpectator
            });
            setJoiningId(null);
            setGamePhase('idle');
            setActiveTab('games');
        } else {
            toast.error(res.error || "Erreur");
            setJoiningId(null);
        }
    };

    const handleNextRound = () => {
        if (!socket || gamePhase !== 'result') return;
        playSoundEffect('tick');
        socket.emit("geoguesser:game:next-round");
    };

    const handleCreateRoom = async () => {
        if (!guildId || !socket) return;
        setIsSoloMode(false);
        setIsCreating(true);
        const res = await createGeoguesserSession(guildId);
        if (res.success && res.data) {
            setActiveSession(res.data);
            setGamePhase('idle');
            toast.success("Salon créé !");
            socket?.emit("geoguesser:room:join", {
                roomId: res.data.id,
                maxRounds: res.data.maxRounds,
                timePerRound: res.data.timePerRound
            });
            setActiveTab('games');
        } else {
            toast.error(res.error || "Erreur lors de la création.");
        }
        setIsCreating(false);
    };

    const handleSoloMode = async () => {
        if (!guildId) return;
        setIsSoloMode(true);
        const res = await createGeoguesserSession(guildId);
        if (res.success && res.data) {
            setActiveSession(res.data);
            setGamePhase('idle');
            toast.success("Mode Solo activé !");
            socket?.emit("geoguesser:room:join", {
                roomId: res.data.id,
                maxRounds: 5,
                timePerRound: 30
            });
        } else {
            toast.error(res.error || "Erreur lors du passage en solo.");
        }
    };

    const handleReplay = async () => {
        const wasSolo = isSoloMode;
        if (activeSession) {
            const roomId = activeSession.id;
            socket?.emit("geoguesser:room:leave");
            await leaveGeoguesserSession(roomId);
        }
        
        if (wasSolo) {
            handleSoloMode();
        } else {
            handleCreateRoom();
        }
    };

    const handleLeaveSession = async () => {
        if (!activeSession) return;
        const roomId = activeSession.id;

        setIsLeavingSession(true);
        socket?.emit("geoguesser:room:leave");

        setActiveSession(null);
        setIsSoloMode(false);
        setGamePhase('idle');
        await leaveGeoguesserSession(roomId);
        fetchLobbies();

        // Reset the leave flag after a delay to allow future joins
        setTimeout(() => setIsLeavingSession(false), 2000);
    };

    const handleReportMap = useCallback(() => {
        if (!socket || !activeSession) {
            toast.error("Impossible de signaler la carte pour le moment.");
            return;
        }

        // Le serveur résout la carte courante depuis l'état du salon (aucun mapId client).
        socket.emit("geoguesser:map:report", {});
        toast.info("Signalement envoyé ! Les administrateurs l'examineront.");
    }, [socket, activeSession]);

    const handleMapClick = async (pos: any) => {
        const me = activeSession?.participants?.find((p: any) => p.userId === currentUserId);
        const isSpectator = activeSession?.isSpectator || me?.isSpectator;
        if (isSpectator && activeTab === 'games') return;

        if (activeTab === 'games' && gamePhase === 'playing' && activeSession) {
            // SECURITY: Prevent moving the marker if already guessed
            if (me?.hasGuessed) return;
            setSelectedPosition(pos);
            return;
        }

        // Mode Exploration normale de la WorldMap : sélectionne ou déverrouille la case
        if (activeTab === 'map') {
            setSelectedPosition((prev: any) => {
                if (!pos) return null;
                if (prev && prev.x === pos.x && prev.y === pos.y) {
                    return null; // Déverrouille si reclic sur la même case
                }
                return pos;
            });
        }
    };

    const handleSubmitGuess = async () => {
        if (!selectedPosition) return;
        setIsMinimapExpanded(false);

        if (socket) {
            socket.emit('geoguesser:guess:submit', {
                x: selectedPosition.x,
                y: selectedPosition.y,
                worldId: selectedWorldId,
                round: activeSession?.currentRound || 1,
                mapId: selectedPosition.mapId
            });
            const isSolo = isSoloMode || (activeSession?.participants?.filter((p: any) => !p.isSpectator).length || 1) <= 1;
            toast.success(isSolo ? "Position validée !" : "Position validée ! En attente des autres joueurs...");
        }
    };

    const handleStartRoomGame = async () => {
        if (!activeSession || !currentUserId || !socket) return;

        // Seul l'hôte effectif peut lancer
        if (activeSession.hostId !== currentUserId && !isSoloMode) {
            toast.error("Seul l'hôte peut lancer la partie");
            return;
        }

        if (!isSoloMode && (activeSession.participants?.length || 0) < 2) {
            toast.error("Un second joueur est requis pour lancer en multi !");
            return;
        }

        socket.emit('geoguesser:game:start', {
            maxRounds: activeSession.maxRounds,
            difficulty: 'easy'
        });
        toast.success("C'est parti !");
    };

    // La carte cible n'est révélée par le serveur qu'en RESULT/FINISHED.
    const targetMapId = useMemo(() => {
        if (!activeSession || activeSession.currentRound === undefined) return null;
        if (activeSession.currentMapId) return activeSession.currentMapId;
        return null;
    }, [activeSession]);

    // Pendant le tour, seule une URL opaque est fournie par le serveur.
    const currentMapToken = useMemo(() => {
        if (gamePhase !== 'playing') return null;
        const token = activeSession?.currentMapToken;
        return typeof token === 'string' && token.length > 0 ? token : null;
    }, [gamePhase, activeSession?.currentMapToken]);

    useEffect(() => {
        if (currentMapToken) {
            setShowHDMap(true);
        }
    }, [currentMapToken]);

    const handleAdvanceRound = async () => {
        if (!activeSession || !socket) return;
        socket.emit("geoguesser:game:next-round");
    };

    if (!activeWorld) return <div className="da-portal da-map-root p-20 text-center text-foreground/20">Initialisation de la carte...</div>;

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            className="da-portal da-map-root da-map-shell relative flex h-full w-full flex-col overflow-hidden"
        >
            {/* World Selection Dropdown — porté dans document.body pour passer AU-DESSUS de la navbar */}
            {worldDropdownOpen && worldDropdownPos && typeof document !== 'undefined' && createPortal(
                <>
                    {/* Overlay plein écran pour fermer au clic extérieur */}
                    <div className="fixed inset-0 z-[4999]" onClick={() => setWorldDropdownOpen(false)} />
                    {/* Panel ancré exactement sous le bouton */}
                    <div
                        data-da="wakfu"
                        data-block="emeraude"
                        className="da-portal fixed z-[5000] w-60"
                        style={{ top: worldDropdownPos.top, left: Math.max(8, worldDropdownPos.left) }}
                    >
                        <div className="da-map-panel max-h-[50dvh] overflow-y-auto p-2">
                            {visibleWorlds.map(w => (
                                <button
                                    key={w.id}
                                    onClick={() => { switchWorld(w.id); setWorldDropdownOpen(false); }}
                                    className={`w-full text-left px-3 py-2 rounded-lg text-xs hover:bg-elevated ${selectedWorldId === w.id ? 'text-success' : 'text-muted-foreground'}`}
                                >{w.name.fr}</button>
                            ))}
                        </div>
                    </div>
                </>,
                document.body
            )}
            {/* Header & Controls (Hidden in focused games mode and overlay mode) */}
            {!hideUI && !isOverlay && (activeTab === 'map' || !initialTab) && (
                <div className="da-map-chrome z-[600] flex h-[64px] flex-shrink-0 items-center justify-between px-8">
                    {/* Left: Navigation Tabs (Only if not in focused mode) */}
                    {!initialTab ? (
                        <div className="flex items-center bg-surface p-1 rounded-lg border border-border h-10">
                            <button
                                onClick={() => setActiveTab('map')}
                                className={`h-full px-6 text-caption font-bold uppercase tracking-wide  transition-all relative flex items-center gap-2 rounded-xl ${activeTab === 'map' ? 'text-success' : 'text-foreground/40 hover:text-foreground/70 hover:bg-surface'}`}
                            >
                                {activeTab === 'map' && <motion.div layoutId="tab-pill" className="absolute inset-0 bg-success rounded-xl " />}
                                <MapIcon size={12} className={`relative z-10 ${activeTab === 'map' ? 'text-success' : 'text-foreground/20'}`} />
                                <span className="relative z-10">Exploration</span>
                            </button>
                            <button
                                onClick={() => setActiveTab('games')}
                                className={`h-full px-6 text-caption font-bold uppercase tracking-wide  transition-all relative flex items-center gap-2 rounded-xl ${activeTab === 'games' ? 'text-success' : 'text-foreground/40 hover:text-foreground/70 hover:bg-surface'}`}
                            >
                                {activeTab === 'games' && <motion.div layoutId="tab-pill" className="absolute inset-0 bg-success rounded-xl " />}
                                <Trophy size={12} className={`relative z-10 ${activeTab === 'games' ? 'text-success' : 'text-foreground/20'}`} />
                                <span className="relative z-10">Mini-Jeux</span>
                            </button>
                        </div>
                    ) : showGameEntry ? (
                        <button 
                            onClick={() => router.push(`/dashboard/${guildId}/mini-jeux`)}
                            className="group flex items-center gap-4 bg-surface hover:bg-elevated px-6 py-2.5 rounded-lg border border-border transition-all  active:scale-95"
                        >
                            <div className="text-success transition-transform group-hover:rotate-12">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="w-6 h-6">
                                    <rect x="3" y="3" width="7" height="7" />
                                    <rect x="14" y="3" width="7" height="7" />
                                    <rect x="14" y="14" width="7" height="7" />
                                    <rect x="3" y="14" width="7" height="7" />
                                </svg>
                            </div>
                            <span className="text-caption font-bold uppercase text-muted-foreground tracking-wide ">Choix du Jeu</span>
                        </button>
                    ) : null}

                    {/* Right: Map Contextual Tools (Visible ONLY on Map Tab) */}
                    <AnimatePresence mode="wait">
                        {activeTab === 'map' && (
                            <motion.div
                                key="map-tools"
                                initial={{ opacity: 0, x: 20 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: 20 }}
                                className="flex items-center gap-4"
                            >
                                {/* Essential Tools (Visible everywhere) */}
                                <div className="flex items-center gap-2 sm:gap-3">
                                    {/* World Selection (bouton déclencheur ; masqué en mode overlay car déplacé dans la barre latérale) */}
                                    {!isOverlay && (
                                        <div className="relative">
                                            <button
                                                ref={worldDropdownBtnRef}
                                                onClick={() => { setWorldDropdownPos(null); setWorldDropdownOpen(o => !o); }}
                                                className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-surface/90 hover:bg-elevated border border-border text-foreground font-bold text-caption uppercase tracking-wider transition-all  "
                                                title="Changer de Monde ou de Carte"
                                            >
                                                <MapIcon size={13} className="text-success shrink-0" />
                                                <span className="truncate max-w-[90px] sm:max-w-[150px]">{activeWorld.name.fr}</span>
                                                <ChevronDown size={12} className={`text-muted-foreground transition-transform ${worldDropdownOpen ? 'rotate-180' : ''}`} />
                                            </button>
                                        </div>
                                    )}

                                    {/* ️ Bouton Strat Raid — uniquement mondes 37 (Gigalodon) et 40 (Sanctuaire) */}
                                    {isRaidWorld && (
                                        <button
                                            onClick={() => setShowStratPanel(v => !v)}
                                            className={cn(
                                                "flex items-center gap-2 px-3 py-1.5 rounded-xl font-bold text-caption uppercase tracking-wider transition-all border",
                                                showStratPanel
                                                    ? "bg-info/20 text-info border-info/40 "
                                                    : "bg-surface/90 hover:bg-elevated border-border text-muted-foreground hover:text-foreground"
                                            )}
                                            title="Afficher la stratégie du raid et lancer l'overlay in-game"
                                        >
                                            <FileText size={13} className="shrink-0 text-info" />
                                            <span className="hidden sm:inline">Stratégie</span>
                                        </button>
                                    )}

                                </div>


                                {/* Selection Quick Action */}
                                <AnimatePresence mode="wait">
                                    {selectedPosition && (() => {
                                        // Vérifier si cette position a un donjon/boss (marqueur par coordonnées,
                                        // variantes Normal / Aventure fusionnées).
                                        const markerAtPosition = findDungeonMarkerAtCoords(
                                            dungeonMarkers,
                                            selectedPosition.x,
                                            selectedPosition.y,
                                        );
                                        const posDungeons = markerAtPosition
                                            ? markerAtPosition.dungeons.map((d: any) => ({ ...d, __isOcreQuest: markerAtPosition.isOcreQuest }))
                                            : undefined;
                                        const npcMarkerAtPosition = showNpcs
                                            ? npcMarkers.find((m) => m.x === selectedPosition.x && m.y === selectedPosition.y)
                                            : undefined;
                                        return (
                                            <div key={`action-${selectedPosition.x}-${selectedPosition.y}`} className="flex items-center gap-2">
                                                {npcMarkerAtPosition && (
                                                    <motion.button
                                                        initial={{ opacity: 0, x: 20, scale: 0.95 }}
                                                        animate={{ opacity: 1, x: 0, scale: 1 }}
                                                        exit={{ opacity: 0, x: -10, scale: 0.95 }}
                                                        whileHover={{ scale: 1.05 }}
                                                        whileTap={{ scale: 0.95 }}
                                                        onClick={() => setNpcTile({
                                                            x: npcMarkerAtPosition.x,
                                                            y: npcMarkerAtPosition.y,
                                                            worldId: selectedWorldId,
                                                            mapId: npcMarkerAtPosition.mapId,
                                                            subAreaId: npcMarkerAtPosition.subAreaId,
                                                            zoneName: npcMarkerAtPosition.subAreaName,
                                                        })}
                                                        className="px-3 py-1.5 rounded-xl bg-info/20 text-info border border-info/30 font-bold text-caption uppercase  flex items-center gap-1.5 transition-all"
                                                        title="Voir les PNJ de cette tuile"
                                                    >
                                                        <Users size={12} />
                                                        <span>PNJ ({npcMarkerAtPosition.count})</span>
                                                    </motion.button>
                                                )}
                                                {posDungeons && posDungeons.length > 0 && (
                                                    <motion.button
                                                        initial={{ opacity: 0, x: 20, scale: 0.95 }}
                                                        animate={{ opacity: 1, x: 0, scale: 1 }}
                                                        exit={{ opacity: 0, x: -10, scale: 0.95 }}
                                                        whileHover={{ scale: 1.05 }}
                                                        whileTap={{ scale: 0.95 }}
                                                        onClick={() => setSelectedDungeon(posDungeons)}
                                                        className="px-3 py-1.5 rounded-xl bg-warning/20 text-warning border border-warning/30 font-bold text-caption uppercase  flex items-center gap-1.5 transition-all"
                                                        title="Voir ce boss"
                                                    >
                                                        <Crown size={12} />
                                                        <span className="hidden sm:inline">{typeof posDungeons[0].name === 'string' ? posDungeons[0].name : posDungeons[0].name?.fr || 'Boss'}</span>
                                                        <span className="sm:hidden">Boss</span>
                                                    </motion.button>
                                                )}
                                                <motion.button
                                                    key={`copy-${selectedPosition.x}-${selectedPosition.y}`}
                                                    initial={{ opacity: 0, x: 20, scale: 0.95 }}
                                                    animate={{ opacity: 1, x: 0, scale: 1 }}
                                                    exit={{ opacity: 0, x: -10, scale: 0.95 }}
                                                    whileHover={{ scale: 1.05 }}
                                                    whileTap={{ scale: 0.95 }}
                                                    onClick={() => {
                                                        const cmd = `/travel ${selectedPosition.x} ${selectedPosition.y}`;
                                                        navigator.clipboard.writeText(cmd);
                                                        toast.success("Position copiée !", {
                                                            description: cmd,
                                                            icon: <Rocket className="w-4 h-4 text-success" />
                                                        });
                                                    }}
                                                    className="px-3 sm:px-4 py-1.5 rounded-xl bg-success text-success-foreground font-bold text-caption uppercase  flex items-center gap-1.5  border-b-2 border-success transition-all origin-right"
                                                >
                                                    <Rocket size={12} className="fill-success-foreground" />
                                                    <span className="hidden sm:inline">Copier [ {selectedPosition.x}, {selectedPosition.y} ]</span>
                                                    <span className="sm:hidden">[ {selectedPosition.x}, {selectedPosition.y} ]</span>
                                                </motion.button>
                                            </div>
                                        );
                                    })()}
                                </AnimatePresence>


                                {/* Mobile Tools Overflow */}
                                <div className="lg:hidden relative group">
                                    <button className="p-2 rounded-xl bg-surface border border-border text-muted-foreground hover:text-foreground">
                                        <Plus size={16} />
                                    </button>
                                    <div className="absolute top-full right-0 pt-2 w-48 opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 group-hover:pointer-events-auto transition-all z-[700]">
                                        <div className="bg-surface border border-border rounded-xl  p-2 space-y-1">
                                            <button onClick={() => setShowDebugGrid(!showDebugGrid)} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-caption font-bold uppercase text-muted-foreground hover:bg-elevated">
                                                {showDebugGrid ? <Eye size={14} className="text-success" /> : <EyeOff size={14} />}
                                                Grille
                                            </button>
                                            <button onClick={() => setAutoCopyTravel(!autoCopyTravel)} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-caption font-bold uppercase text-muted-foreground hover:bg-elevated">
                                                <Zap size={14} className={autoCopyTravel ? "text-warning fill-warning" : ""} />
                                                Copie Auto
                                            </button>
                                        </div>
                                    </div>
                                </div>


                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            )}

            {/* Main Content Area (Map or Game) */}
            <div className="flex-1 relative flex overflow-hidden">
                {activeTab === 'games' && gamePhase !== 'idle' && <ForceFullscreen />}

                {/* HUD + Quitter + Croix en plein écran pendant une partie */}
                {activeTab === 'games' && gamePhase !== 'idle' && isFullscreen && activeSession && (
                    <>
                        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[10001] pointer-events-auto">
                            <GeoguesserHUD
                                round={activeSession.currentRound || 1}
                                maxRounds={activeSession.maxRounds || 5}
                                timeLeft={timeLeft}
                                score={score}
                                gamePhase={gamePhase as any}
                                participants={activeSession.participants}
                                spectators={activeSession.participants?.filter((p: any) => p.isSpectator)}
                                currentUserId={currentUserId}
                                hasGuessed={activeSession.participants?.find((p: any) => p.userId === currentUserId)?.hasGuessed}
                                onReportMap={handleReportMap}
                            />
                        </div>
                        <button
                            onClick={handleLeaveSession}
                            className="fixed top-4 right-4 z-[10001] px-4 py-2.5 rounded-full bg-danger/90 border border-danger text-danger-foreground font-bold uppercase text-xs  flex items-center gap-2  hover:bg-danger transition-colors cursor-pointer"
                            title="Quitter la partie"
                        >
                            <LogOut size={16} />
                            Quitter
                        </button>
                    </>
                )}


                {/*  MODE SIGIL GUESSER - ACTIVE GAMEPLAY */}
                {activeTab === 'games' && gamePhase === 'playing' && (
                    <div className="flex flex-col lg:flex-row w-full h-full relative overflow-hidden bg-background">
                        {/* ️ ZONE CIBLE À GAUCHE (CARTE HD NON-ROGNÉE ET MAXIMISÉE) */}
                        <div className="h-[45vh] lg:h-full lg:w-3/5 lg:flex-none relative bg-background/90 overflow-hidden flex items-center justify-center border-b lg:border-b-0 lg:border-r border-border shrink-0 min-h-0 p-1 sm:p-2">
                            {currentMapToken ? (
                                showHDMap ? (
                                    <motion.div
                                        key={currentMapToken}
                                        className="w-full h-full relative geoguesser-image-container group/hdmap flex items-center justify-center overflow-hidden rounded-lg"
                                        initial={{ scale: 1.02, opacity: 0 }}
                                        animate={{ scale: 1, opacity: 1 }}
                                    >
                                        <img
                                            src={`/api/games/geoguesser/round/${currentMapToken}`}
                                            className="w-full h-full object-contain rounded-xl  transition-all duration-300 ease-out"
                                            alt="Target Map HD"
                                        />

                                        {/* Discreet vignette to cover the bottom-right "dofusdb" watermark */}
                                        <div className="absolute bottom-0 right-0 w-28 h-10 bg-gradient-to-tl from-background/95 via-background/60 to-transparent rounded-br-xl pointer-events-none z-10" />

                                        {/* Close button for HD Map */}
                                        <button 
                                            onClick={() => setShowHDMap(false)}
                                            className="absolute top-3 right-3 z-50 w-8 h-8 rounded-full bg-background/70  border border-border text-muted-foreground flex items-center justify-center opacity-0 group-hover/hdmap:opacity-100 transition-all hover:bg-danger hover:text-danger-foreground"
                                            title="Masquer l'aperçu"
                                        >
                                            <X size={16} />
                                        </button>

                                        {/* Hint Overlay (Sobre & Lisible) */}
                                        <div className="absolute bottom-3 left-3 flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-background/80  border border-border  z-20">
                                            <div className="w-7 h-7 rounded-lg bg-success/20 border border-success/30 flex items-center justify-center">
                                                <Target className="w-4 h-4 text-success" />
                                            </div>
                                            <div>
                                                <h4 className="text-foreground font-bold text-xs">Où est-ce ?</h4>
                                                <p className="text-success/80 text-caption font-medium">Analyse le décor et sélectionne ta position</p>
                                            </div>
                                        </div>
                                    </motion.div>
                                ) : (
                                    <div className="flex flex-col items-center justify-center gap-4 text-center p-6 bg-background/40 w-full h-full">
                                        <div className="w-16 h-16 rounded-lg bg-surface border border-border flex items-center justify-center text-muted-foreground ">
                                            <EyeOff size={28} />
                                        </div>
                                        <div>
                                            <h3 className="text-sm font-bold uppercase tracking-wider text-foreground">Image HD masquée</h3>
                                            <p className="text-xs text-muted-foreground mt-1 max-w-xs leading-relaxed">
                                                Vous avez masqué l'aperçu HD pour libérer de l'espace.
                                            </p>
                                        </div>
                                        <button
                                            onClick={() => setShowHDMap(true)}
                                            className="px-4 py-2 rounded-xl bg-info/10 border border-info/20 text-info font-bold uppercase tracking-wider text-caption hover:bg-info/20 hover:border-info/30 active:scale-95 transition-all"
                                        >
                                            Revoir l'image HD
                                        </button>
                                    </div>
                                )
                            ) : (
                                <div className="flex flex-col items-center gap-4 text-foreground/10 uppercase font-bold ">
                                    <Loader2 className="animate-spin" size={32} />
                                    <p className="tracking-wide text-caption">Initialisation...</p>
                                </div>
                            )}

                        </div>

                        {/* ️ PANEL INTERACTIF À DROITE (CARTE COMPLÈTE) */}
                        <div className="flex-1 lg:flex-none lg:w-1/2 border-l border-border bg-background flex flex-col relative z-20  min-h-0">

                            {/* Integrated Multi-Leaderboard */}
                            {!isSoloMode && (
                                <div className={cn(
                                    "flex flex-col shrink-0 bg-background/40 border-b border-border transition-all duration-300",
                                    "lg:h-[280px] lg:flex", // Desktop fixed height
                                    activePanelTab === 'scores' ? "flex-1 h-full" : "hidden lg:flex" // Mobile toggle
                                )}>
                                    <div className="flex items-center justify-between p-4 md:p-6 pb-2 md:pb-4">
                                        <h4 className="text-muted-foreground text-caption font-bold uppercase tracking-wide flex items-center gap-2 ">
                                            <Users size={14} /> Joueurs du Salon
                                        </h4>
                                        <span className="text-success/40 text-caption font-bold uppercase tracking-wide ">{activeSession?.participants?.length || 1} Connectés</span>
                                    </div>
                                    <div className="flex-1 overflow-y-auto px-4 md:px-6 pb-4 md:pb-6 space-y-2 custom-scrollbar list-none">
                                        {[...(activeSession?.participants || [])].sort((a: any, b: any) => (b.score || 0) - (a.score || 0)).map((p: any, i: number) => {
                                            const isMe = p.userId === currentUserId;
                                            return (
                                                <div key={p.userId} className={`flex items-center justify-between p-3 rounded-lg transition-all ${isMe ? 'bg-success/10 border border-success/20' : 'bg-surface'}`}>
                                                    <div className="flex items-center gap-3">
                                                        <div className="w-8 h-8 rounded-lg bg-surface border border-border flex items-center justify-center overflow-hidden">
                                                            {p.userAvatar ? (
                                                                <MemberAvatar src={p.userAvatar} name={p.userName} />
                                                            ) : (
                                                                <div className={`w-full h-full flex items-center justify-center text-caption font-bold  ${i === 0 && p.score > 0 ? 'bg-warning text-warning-foreground' : 'bg-surface text-warning-foreground/40'}`}>
                                                                    {i === 0 && p.score > 0 ? (
                                                                        <img src="/assets/dofus/game-icons/crown.png" alt="1er" className="w-4 h-4 object-contain" />
                                                                    ) : i + 1}
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div className="flex flex-col">
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-foreground text-caption font-bold uppercase  tracking-wider">{p.userName}</span>
                                                                {isMe && <span className="px-1 py-0.5 rounded bg-success text-caption text-success-foreground font-bold uppercase ">Toi</span>}
                                                            </div>
                                                            {!p.hasGuessed ? (
                                                                <span className="text-caption text-muted-foreground font-bold uppercase  flex items-center gap-1">
                                                                    <Clock size={8} className="animate-spin-slow" /> Réfléchit...
                                                                </span>
                                                            ) : (
                                                                <span className="text-caption text-success font-bold uppercase  flex items-center gap-1">
                                                                    <CheckCircle2 size={8} /> Prêt !
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-3">
                                                        <span className="text-lg font-bold text-success  leading-none">{p.score}</span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Panel Header */}
                            <div className="h-14 shrink-0 px-4 md:px-6 flex items-center justify-between border-b border-border bg-background/20">
                                <div className="flex items-center gap-2 md:gap-3">
                                    <div className="lg:hidden flex bg-surface p-1 rounded-xl border border-border">
                                        <button 
                                            onClick={() => setActivePanelTab('map')}
                                            className={cn(
                                                "p-1.5 rounded-lg transition-all",
                                                activePanelTab === 'map' ? "bg-success text-success-foreground " : "text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            <MapIcon size={12} />
                                        </button>
                                        <button 
                                            onClick={() => setActivePanelTab('scores')}
                                            className={cn(
                                                "p-1.5 rounded-lg transition-all",
                                                activePanelTab === 'scores' ? "bg-success text-success-foreground " : "text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            <Trophy size={12} />
                                        </button>
                                    </div>
                                    <div className="hidden md:block w-2 h-2 rounded-full bg-success " />
                                    <h3 className="hidden sm:block text-foreground font-bold text-caption uppercase tracking-wide ">Carte Tactique</h3>
                                </div>
                                <div className="flex items-center gap-2">
                                    <div className="flex items-center gap-1 mr-2 border-r border-border pr-3">
                                        <button
                                            onClick={() => setMinimapRecenterTrigger(t => t + 999)} // Use specific pattern for zoom in
                                            className="w-8 h-8 flex items-center justify-center rounded-lg bg-surface hover:bg-elevated text-muted-foreground hover:text-foreground border border-border transition-all active:scale-95"
                                            title="Zoomer"
                                        >
                                            <Plus size={14} />
                                        </button>
                                        <button
                                            onClick={() => setMinimapRecenterTrigger(t => t - 999)} // Use specific pattern for zoom out
                                            className="w-8 h-8 flex items-center justify-center rounded-lg bg-surface hover:bg-elevated text-muted-foreground hover:text-foreground border border-border transition-all active:scale-95"
                                            title="Dézoomer"
                                        >
                                            <Minus size={14} />
                                        </button>
                                    </div>
                                    <button
                                        onClick={() => setMinimapRecenterTrigger(t => t > 0 && t < 900 ? t + 1 : 1)}
                                        className="px-3 md:px-4 py-1.5 rounded-lg bg-surface hover:bg-elevated text-muted-foreground hover:text-foreground border border-border transition-all flex items-center gap-2 active:scale-95"
                                    >
                                        <Compass size={12} />
                                        <span className="hidden sm:inline text-caption font-bold uppercase ">Recentrer</span>
                                    </button>

                                    {/* Minimize / Toggle UI button - user request */}
                                    <button
                                        onClick={() => setIsMinimapHidden(!isMinimapHidden)}
                                        className="p-1.5 rounded-lg bg-surface hover:bg-danger/20 text-muted-foreground hover:text-danger border border-border transition-all active:scale-95 ml-auto"
                                        title={isMinimapHidden ? "Afficher l'interface" : "Masquer l'interface"}
                                    >
                                        <X size={14} />
                                    </button>
                                </div>
                            </div>

                            {/* Integrated Map - Fixed flexible container */}
                            <div className={cn(
                                "flex-1 relative bg-background overflow-hidden min-h-[300px] lg:min-h-[400px]",
                                activePanelTab === 'scores' && "hidden lg:block"
                            )}>
                                <LeafletMapCore
                                    activeWorld={activeWorld}
                                    selectedWorldId={selectedWorldId}
                                    activeMaps={activeMaps}
                                    mapsByCoords={mapsByCoords}
                                    subAreasById={subAreasById}
                                    dungeonsByMapId={dungeonsByMapId}
                                    groupedDungeons={groupedDungeons}
                                    showDebugGrid={showDebugGrid}
                                    showGameOverlays={true}
                                    selectedPosition={selectedPosition}
                                    setSelectedPosition={handleMapClick}
                                    setSelectedDungeon={setSelectedDungeon}
                                    triggerCenterPosition={triggerCenterPosition}
                                    mapsBySubAreaId={mapsBySubAreaId}
                                    guessResult={guessResult}
                                    isMiniMap={true}
                                    initialZoom={initialZoom}
                                    minimapRecenterTrigger={minimapRecenterTrigger}
                                    minimapZoomLevel={initialZoom}
                                    participants={activeSession?.participants}
                                    currentUserId={currentUserId}
                                    isSpectator={isCurrentUserSpectator}
                                    hideUI={hideUI}
                                    minZoom={Math.max(selectedWorldId !== 1 ? -3 : -4, -(activeWorld.zoom?.length || 1) - 1)}
                                    autoCopyTravel={autoCopyTravel}
                                    interactive={interactive}
                                />

                                {/* Floating Validation Overlay inside panel */}
                                {selectedPosition && gamePhase === 'playing' && !isCurrentUserSpectator && !activeSession?.participants?.find((p: any) => p.userId === currentUserId)?.hasGuessed && (
                                    <div className="absolute bottom-6 inset-x-6 z-[1000] animate-in slide-in-from-bottom-6 duration-300">
                                        <button
                                            onClick={handleSubmitGuess}
                                            className="w-full py-5 rounded-lg bg-success hover:bg-success text-success-foreground font-bold uppercase text-xs  tracking-wide  border border-success/50 transition-all active:scale-95 flex items-center justify-center gap-4 cursor-pointer"
                                        >
                                            Confirmer ma position <Target size={20} />
                                        </button>
                                    </div>
                                )}

                                {/* Floating "Waiting for other players" overlay inside tactical map */}
                                {gamePhase === 'playing' && !isCurrentUserSpectator && activeSession?.participants?.find((p: any) => p.userId === currentUserId)?.hasGuessed && (
                                    <div className="absolute bottom-6 inset-x-6 z-[1000] animate-in slide-in-from-bottom-6 duration-300">
                                        <div className="w-full py-4 px-6 rounded-lg bg-success/15  border border-success/40 text-success  flex items-center justify-center gap-3">
                                            <CheckCircle2 className="text-success w-5 h-5 shrink-0" />
                                            <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2 text-center sm:text-left">
                                                <span className="font-bold uppercase text-xs tracking-wider">Position validée !</span>
                                                <span className="text-success/80 text-caption font-medium">
                                                    {(activeSession?.participants?.filter((p: any) => !p.isSpectator).length || 1) > 1
                                                        ? "En attente des autres joueurs..."
                                                        : "Calcul des résultats..."}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {isCurrentUserSpectator && gamePhase === 'playing' && (
                                    <div className="absolute top-6 inset-x-6 z-[1000] animate-in slide-in-from-top-6 duration-300">
                                        <div className="w-full py-4 rounded-lg bg-background  border border-border flex items-center justify-center gap-3 ">
                                            <div className="w-2 h-2 rounded-full bg-background animate-pulse" />
                                            <span className="text-foreground font-bold uppercase text-caption tracking-[0.2em]  ">Mode Spectateur — Observation seule</span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* ️ MODE NAVIGATION CARTE CLASSIQUE */}
                {activeTab === 'map' && (
                    <div className="relative w-full h-full">
                        {/* Croix propre : quitter le plein écran et revenir à la page explicative du module — masquée en overlay */}
                        {!hideUI && !isOverlay && (guildId || isPublic) && (
                            <button
                                onClick={() => {
                                    applyFullscreen(false);
                                    if (isPublic) {
                                        window.location.href = '/carte-du-monde';
                                    } else {
                                        window.location.href = `/dashboard/${guildId}/worldmap`;
                                    }
                                }}
                                className="absolute top-3 right-3 z-[1200] w-9 h-9 rounded-full bg-surface/90 border border-border hover:bg-danger/20 hover:text-danger hover:border-danger/50 text-foreground   flex items-center justify-center transition-all active:scale-90 cursor-pointer"
                                title="Quitter la carte et revenir à la présentation"
                                aria-label="Quitter la carte et revenir à la présentation"
                            >
                                <X size={16} />
                            </button>
                        )}

                        {/* ️ Panel de Calques Flottant — Style DofusDB */}
                        {!hideUI && (
                            <div className={cn(
                                "absolute z-[1100] flex flex-col pointer-events-auto transition-all",
                                isOverlay ? "right-1.5 top-1/2 -translate-y-1/2 scale-[0.72] origin-right" : "right-4 top-1/2 -translate-y-1/2 gap-1.5"
                            )}>
                                <div className={cn(
                                    "da-map-panel flex flex-col",
                                    isOverlay ? "gap-1 p-1" : "gap-1.5 p-2"
                                )}>
                                    {/* Sélecteur de Monde (Mode Overlay uniquement) */}
                                    {isOverlay && (
                                        <div className="relative">
                                            <button
                                                onClick={() => setOverlayWorldDropdownOpen(o => !o)}
                                                title={`Monde actuel : ${activeWorld.name.fr}`}
                                                className={cn(
                                                    "w-10 h-10 rounded-xl flex items-center justify-center transition-all border relative group",
                                                    overlayWorldDropdownOpen
                                                        ? "bg-success/30 border-success/80  scale-105"
                                                        : "bg-success/10 border-success/30 hover:bg-success/20 hover:border-success/60 "
                                                )}
                                            >
                                                <MapIcon size={18} className="text-success " />
                                                <span className="absolute right-full mr-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-background/95 text-foreground text-[10px] font-bold uppercase tracking-wide whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-border/10 ">
                                                    Monde ({activeWorld.name.fr})
                                                </span>
                                            </button>

                                            {/* Menu flyout des mondes à gauche de la toolbar */}
                                            {overlayWorldDropdownOpen && (
                                                <>
                                                    <div className="fixed inset-0 z-[1200]" onClick={() => setOverlayWorldDropdownOpen(false)} />
                                                    <div className="da-map-panel absolute right-full top-0 z-[1250] mr-2 max-h-[60vh] w-56 overflow-y-auto p-1.5 no-scrollbar">
                                                        <div className="text-[10px] font-bold uppercase tracking-wider text-success/70 px-2 py-1 border-b border-border/10 mb-1">
                                                            Changer de monde
                                                        </div>
                                                        {visibleWorlds.map(w => (
                                                            <button
                                                                key={w.id}
                                                                onClick={() => {
                                                                    switchWorld(w.id);
                                                                    setOverlayWorldDropdownOpen(false);
                                                                }}
                                                                className={cn(
                                                                    "w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all truncate block",
                                                                    selectedWorldId === w.id
                                                                        ? "bg-success/20 text-success border border-success/40"
                                                                        : "text-foreground/70 hover:bg-surface/10 hover:text-foreground"
                                                                )}
                                                            >
                                                                {w.name.fr}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    )}

                                    {/* Grille */}
                                    <button
                                        onClick={() => setShowDebugGrid(!showDebugGrid)}
                                        title={showDebugGrid ? "Masquer la grille" : "Afficher la grille"}
                                        className={cn(
                                            "w-10 h-10 rounded-xl flex items-center justify-center transition-all border relative group",
                                            showDebugGrid
                                                ? "bg-success/30 border-success/80  scale-105"
                                                : "bg-success/10 border-success/30 hover:bg-success/20 hover:border-success/60 "
                                        )}
                                    >
                                        <img src="/assets/dofus/map-layers/icon-grid.png" alt="Grille" className="w-5 h-5 object-contain brightness-125 " />
                                        <span className="absolute right-full mr-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-background/95 text-foreground text-[10px] font-bold uppercase tracking-wide whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-border/10 ">Grille</span>
                                    </button>

                                    {/* Zones */}
                                    <button
                                        onClick={() => setZoneHighlight(!zoneHighlight)}
                                        title={zoneHighlight ? "Masquer les zones" : "Afficher les zones"}
                                        className={cn(
                                            "w-10 h-10 rounded-xl flex items-center justify-center transition-all border relative group",
                                            zoneHighlight
                                                ? "bg-info/30 border-info/80  scale-105"
                                                : "bg-info/10 border-info/30 hover:bg-info/20 hover:border-info/60 "
                                        )}
                                    >
                                        <img src={zoneHighlight ? "/assets/dofus/map-layers/icon-zones-on.png" : "/assets/dofus/map-layers/icon-zones.png"} alt="Zones" className="w-5 h-5 object-contain " />
                                        <span className="absolute right-full mr-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-background/95 text-foreground text-[10px] font-bold uppercase tracking-wide whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-border/10 ">Zones</span>
                                    </button>


                                    {/* Donjons */}
                                    <button
                                        onClick={() => setShowDungeons(!showDungeons)}
                                        title={showDungeons ? "Masquer les donjons" : "Afficher les donjons"}
                                        className={cn(
                                            "w-10 h-10 rounded-xl flex items-center justify-center transition-all border relative group",
                                            showDungeons
                                                ? "bg-danger/30 border-danger/80  scale-105"
                                                : "bg-danger/10 border-danger/30 hover:bg-danger/20 hover:border-danger/60 "
                                        )}
                                    >
                                        <img src="/assets/dofus/map-layers/icon-dungeon-bright.png" alt="Donjons" className="w-6 h-6 object-contain " />
                                        <span className="absolute right-full mr-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-background/95 text-foreground text-[10px] font-bold uppercase tracking-wide whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-border/10 ">Donjons</span>
                                    </button>

                                    {/* PNJ (annuaire client local) */}
                                    <button
                                        onClick={() => setShowNpcs(!showNpcs)}
                                        title={showNpcs ? "Masquer les PNJ" : "Afficher les PNJ"}
                                        aria-pressed={showNpcs}
                                        className={cn(
                                            "w-10 h-10 rounded-xl flex items-center justify-center transition-all border relative group",
                                            showNpcs
                                                ? "bg-info/30 border-info/80  scale-105"
                                                : "bg-info/10 border-info/30 hover:bg-info/20 hover:border-info/60 "
                                        )}
                                    >
                                        {showNpcs && npcLoading ? (
                                            <Loader2 size={18} className="animate-spin text-info" />
                                        ) : (
                                            <Users size={18} className={showNpcs ? "text-info" : "text-info/80"} />
                                        )}
                                        <span className="absolute right-full mr-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-background/95 text-foreground text-[10px] font-bold uppercase tracking-wide whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-border/10 ">PNJ</span>
                                    </button>

                                    {/* Séparateur */}
                                    <div className="w-full h-px bg-surface/10 my-0.5" />

                                    {/* Moyens de transport */}
                                    <button
                                        onClick={() => { setShowPassages(!showPassages); setShowZaaps(!showPassages); }}
                                        title={showPassages ? "Masquer les moyens de transport" : "Moyens de transport (Zaaps, bateaux, foreuses, diligences...)"}
                                        className={cn(
                                            "w-10 h-10 rounded-xl flex items-center justify-center transition-all border relative group",
                                            showPassages
                                                ? "bg-warning/30 border-warning/80  scale-105"
                                                : "bg-warning/10 border-warning/30 hover:bg-warning/20 hover:border-warning/60 "
                                        )}
                                    >
                                        <img src="/assets/dofus/map-layers/icon-zaap-bright.png" alt="Moyens de transport" className="w-6 h-6 object-contain " />
                                        <span className="absolute right-full mr-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-background/95 text-foreground text-[10px] font-bold uppercase tracking-wide whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-border/10 ">Moyens de transport</span>
                                    </button>

                                    {/* Récolte & Métiers */}
                                    <button
                                        onClick={() => setShowHarvestPanel(!showHarvestPanel)}
                                        title={showHarvestPanel ? "Fermer le panneau Récolte" : "Métiers & Ressources récoltables"}
                                        className={cn(
                                            "w-10 h-10 rounded-xl flex items-center justify-center transition-all border relative group",
                                            showHarvestPanel || selectedHarvestResourceIds.size > 0
                                                ? "bg-success/30 border-success/80  scale-105"
                                                : "bg-success/10 border-success/30 hover:bg-success/20 hover:border-success/60 "
                                        )}
                                    >
                                        <img src="/assets/dofus/map-layers/icon-harvest-bright.png" alt="Récolte" className="w-6 h-6 object-contain " />
                                        {selectedHarvestResourceIds.size > 0 && (
                                            <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-success text-foreground text-[9px] font-bold flex items-center justify-center">
                                                {selectedHarvestResourceIds.size}
                                            </span>
                                        )}
                                        <span className="absolute right-full mr-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-background/95 text-foreground text-[10px] font-bold uppercase tracking-wide whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-border/10 ">Récolte</span>
                                    </button>

                                    {/* Avis de recherche (liste + zones de traque) — picto « avis », jamais
                                        celui des archimonstres : les deux entrées sont distinctes. */}
                                    <button
                                        onClick={() => setShowBountyPanel(!showBountyPanel)}
                                        title={showBountyPanel ? "Fermer le panneau Avis" : "Avis de recherche — liste et zones de traque"}
                                        className={cn(
                                            "w-10 h-10 rounded-xl flex items-center justify-center transition-all border relative group",
                                            showBountyPanel
                                                ? "bg-danger/30 border-danger/80  scale-105"
                                                : "bg-danger/10 border-danger/30 hover:bg-danger/20 hover:border-danger/60 "
                                        )}
                                    >
                                        <img src="/assets/avis/avitons.png" alt="Avis" className="w-5 h-5 object-contain " />
                                        <span className="absolute right-full mr-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-background/95 text-foreground text-[10px] font-bold uppercase tracking-wide whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-border/10 ">Avis de recherche</span>
                                    </button>

                                    {/* Archimonstres — recherche + filtres, un clic ouvre la zone de la cible. */}
                                    <button
                                        onClick={() => setShowArchiPanel(true)}
                                        title="Archimonstres — recherche et zones"
                                        className={cn(
                                            "w-10 h-10 rounded-xl flex items-center justify-center transition-all border relative group",
                                            showArchiPanel
                                                ? "bg-warning/30 border-warning/80  scale-105"
                                                : "bg-warning/10 border-warning/30 hover:bg-warning/20 hover:border-warning/60 "
                                        )}
                                    >
                                        <img src="/assets/nav/archimonster.png" alt="Archimonstres" className="w-5 h-5 object-contain " />
                                        <span className="absolute right-full mr-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-background/95 text-foreground text-[10px] font-bold uppercase tracking-wide whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none border border-border/10 ">Archimonstres</span>
                                    </button>
                                </div>
                            </div>
                        )}
                        <LeafletMapCore
                            activeWorld={activeWorld}
                            selectedWorldId={selectedWorldId}
                            activeMaps={activeMaps}
                            mapsByCoords={allWorldMapsByCoords}
                            subAreasById={subAreasById}
                            dungeonsByMapId={dungeonsByMapId}
                            groupedDungeons={showDungeons ? groupedDungeons : []}
                            showDebugGrid={showDebugGrid}
                            showGameOverlays={false}
                            zoneHighlight={zoneHighlight}
                            pinnedSubareaId={pinnedSubareaId}
                            highlightMarker={highlightMarker}
                            selectedPosition={selectedPosition}
                            setSelectedPosition={handleMapClick}
                            setSelectedDungeon={isOverlay ? () => {} : setSelectedDungeon}
                            // Libellés de zone retirés depuis God (fichier statique, cf. `map-viewer`).
                            hiddenZoneLabels={worldMap?.hiddenZoneLabels ?? []}
                            triggerCenterPosition={triggerCenterPosition}
                            triggerWorldId={initialWorldId}
                            mapsBySubAreaId={mapsBySubAreaId}
                            guessResult={guessResult}
                            isMiniMap={false}
                            initialZoom={initialZoom}
                            minimapRecenterTrigger={minimapRecenterTrigger}
                            participants={activeSession?.participants}
                            currentUserId={currentUserId}
                            isSpectator={isCurrentUserSpectator}
                            hideUI={hideUI}
                            minZoom={Math.max(selectedWorldId !== 1 ? -3 : -4, -(activeWorld.zoom?.length || 1) - 1)}
                            interactive={interactive}
                            isOverlay={isOverlay}
                            autoCopyTravel={isOverlay || autoCopyTravel}
                            npcMarkers={showNpcs ? npcMarkers : []}
                            onSelectNpcTile={(marker: NpcMapMarker) => setNpcTile({
                                x: marker.x,
                                y: marker.y,
                                worldId: selectedWorldId,
                                mapId: marker.mapId,
                                subAreaId: marker.subAreaId,
                                zoneName: marker.subAreaName,
                            })}
                            zaaps={zaaps}
                            showZaaps={showZaaps}
                            selectedHarvestResources={selectedHarvestResources}
                            activeCircuit={null}
                            completedHarvestSteps={completedHarvestSteps}
                            onToggleHarvestStep={handleToggleHarvestStep}
                            showPassages={showPassages}
                            onOpenZoneDetails={(pos?: any) => {
                                if (pos) {
                                    setSelectedPosition({
                                        x: pos.x,
                                        y: pos.y,
                                        displayX: pos.x,
                                        displayY: pos.y,
                                        mapId: pos.mapId,
                                        subAreaId: pos.subAreaId
                                    });
                                }
                                setShowZoneDetail(true);
                            }}
                        />

                        {/*  Panneau Récolte — plein en mode normal, barre compacte en overlay */}
                        {isOverlay ? (
                            // ── Barre compacte overlay avec navigation explicite (flèches) ──
                            <AnimatePresence>
                                {showHarvestPanel && (() => {
                                    const jobIndex = harvestJobs.findIndex((j: any) => j.id === selectedHarvestJobId);
                                    const prevJob = jobIndex > 0 ? harvestJobs[jobIndex - 1] : null;
                                    const nextJob = jobIndex < harvestJobs.length - 1 ? harvestJobs[jobIndex + 1] : null;
                                    const currentJob = harvestJobs[jobIndex];

                                    const availableResources = currentJob
                                        ? (currentJob.resources as any[]).filter((r: any) =>
                                            r.spots.some((sp: any) => (sp.worldId || 1) === (selectedWorldId || 1))
                                          )
                                        : [];

                                    // Index de la ressource active (si exactement 1 sélectionnée)
                                    const activeResIds = [...selectedHarvestResourceIds];
                                    const singleActiveId = activeResIds.length === 1 ? activeResIds[0] : null;
                                    const resIndex = singleActiveId !== null
                                        ? availableResources.findIndex((r: any) => r.id === singleActiveId)
                                        : -1;

                                    return (
                                        <motion.div
                                            initial={{ opacity: 0, y: -10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={{ opacity: 0, y: -10 }}
                                            transition={{ duration: 0.15 }}
                                            className="absolute top-0 left-0 right-0 z-[1100] bg-background  border-b border-border/10  pointer-events-auto"
                                        >
                                            {/* ── Ligne 1 : Sélection du Métier ── */}
                                            <div className="flex items-center gap-1 px-2 pt-1.5 pb-1 border-b border-border/[0.06]">
                                                {/* Flèche précédent métier */}
                                                <button
                                                    onClick={() => prevJob && setSelectedHarvestJobId(prevJob.id)}
                                                    disabled={!prevJob}
                                                    className="w-5 h-5 flex items-center justify-center rounded-md bg-surface/5 border border-border/10 text-foreground/40 hover:bg-surface/15 hover:text-foreground disabled:opacity-20 disabled:cursor-not-allowed transition-all shrink-0"
                                                    title={prevJob ? `← ${prevJob.name}` : undefined}
                                                >
                                                    <ChevronLeft size={12} />
                                                </button>

                                                {/* Métiers pills */}
                                                <div
                                                    ref={overlayJobsScrollRef}
                                                    onWheel={(e) => { if (e.deltaY !== 0) e.currentTarget.scrollLeft += e.deltaY; }}
                                                    className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-1 min-w-0 overscroll-x-contain touch-pan-x"
                                                >
                                                    {harvestJobs.length === 0 ? (
                                                        <span className="text-[10px] text-foreground/40  px-1">
                                                            {isHarvestLoading ? "Chargement des métiers…" : "Aucun métier disponible"}
                                                        </span>
                                                    ) : harvestJobs.map((job: any) => {
                                                        const isSelected = selectedHarvestJobId === job.id;
                                                        const jobCount = job.resources?.filter((r: any) => r.spots.some((sp: any) => (sp.worldId || 1) === (selectedWorldId || 1))).length || 0;
                                                        const iconSrc = getHarvestJobIcon(job.name);
                                                        return (
                                                            <button
                                                                key={job.id}
                                                                data-active-job={isSelected ? 'true' : undefined}
                                                                onClick={() => setSelectedHarvestJobId(job.id)}
                                                                className={cn(
                                                                    "flex items-center gap-1.5 px-2 py-0.5 rounded-lg transition-all border shrink-0 text-[11px] font-bold",
                                                                    isSelected
                                                                        ? "bg-success/25 border-success text-success "
                                                                        : "bg-surface/5 border-border/10 text-foreground/60 hover:bg-surface/10 hover:text-foreground"
                                                                )}
                                                                title={`${job.name} (${jobCount} ressources)`}
                                                            >
                                                                {iconSrc ? (
                                                                    <img
                                                                        src={iconSrc}
                                                                        alt={job.name}
                                                                        className="w-3.5 h-3.5 object-contain shrink-0"
                                                                        onError={(e) => { (e.currentTarget as HTMLElement).style.display = 'none'; }}
                                                                    />
                                                                ) : (
                                                                    <Pickaxe size={14} aria-hidden="true" />
                                                                )}
                                                                <span className="whitespace-nowrap">{job.name}</span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>

                                                {/* Flèche suivant métier */}
                                                <button
                                                    onClick={() => nextJob && setSelectedHarvestJobId(nextJob.id)}
                                                    disabled={!nextJob}
                                                    className="w-5 h-5 flex items-center justify-center rounded-md bg-surface/5 border border-border/10 text-foreground/40 hover:bg-surface/15 hover:text-foreground disabled:opacity-20 disabled:cursor-not-allowed transition-all shrink-0"
                                                    title={nextJob ? `${nextJob.name} →` : undefined}
                                                >
                                                    <ChevronRight size={12} />
                                                </button>

                                                {/* Divider + Effacer + Fermer */}
                                                <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-border/10">
                                                    {selectedHarvestResourceIds.size > 0 && (
                                                        <button
                                                            onClick={handleClearHarvestResources}
                                                            className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-danger/20 border border-danger/40 text-danger text-[9px] font-bold uppercase hover:bg-danger/30 transition-all shrink-0"
                                                            title="Tout désélectionner"
                                                        >
                                                            <X size={9} />
                                                            <span>{selectedHarvestResourceIds.size}</span>
                                                        </button>
                                                    )}
                                                    <button
                                                        onClick={() => setShowHarvestPanel(false)}
                                                        className="w-5 h-5 rounded-md bg-surface/5 hover:bg-surface/15 border border-border/10 flex items-center justify-center text-foreground/40 hover:text-foreground transition-all shrink-0"
                                                        title="Fermer"
                                                    >
                                                        <X size={10} />
                                                    </button>
                                                </div>
                                            </div>

                                            {/* ── Ligne 2 : Sélection de la Ressource ── */}
                                            <div className="flex items-center gap-1 px-2 py-1">
                                                {/* Flèche précédent ressource */}
                                                <button
                                                    onClick={() => {
                                                        if (availableResources.length === 0) return;
                                                        const newIdx = resIndex > 0 ? resIndex - 1 : availableResources.length - 1;
                                                        handleClearHarvestResources();
                                                        handleToggleHarvestResource(availableResources[newIdx].id);
                                                    }}
                                                    disabled={availableResources.length === 0}
                                                    className="w-5 h-5 flex items-center justify-center rounded-md bg-surface/5 border border-border/10 text-foreground/40 hover:bg-surface/15 hover:text-foreground disabled:opacity-20 disabled:cursor-not-allowed transition-all shrink-0"
                                                    title="Ressource précédente"
                                                >
                                                    <ChevronLeft size={12} />
                                                </button>

                                                {/* Ressources pills */}
                                                <div
                                                    ref={overlayResScrollRef}
                                                    onWheel={(e) => { if (e.deltaY !== 0) e.currentTarget.scrollLeft += e.deltaY; }}
                                                    className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-1 min-w-0 py-0.5 overscroll-x-contain touch-pan-x"
                                                >
                                                    {availableResources.length === 0 ? (
                                                        <span className="text-[10px] text-foreground/30  px-1">
                                                            {isHarvestLoading ? "Chargement des ressources…" : "Aucune ressource disponible ici"}
                                                        </span>
                                                    ) : (
                                                        availableResources.map((res: any) => {
                                                            const active = selectedHarvestResourceIds.has(res.id);
                                                            const spotsCount = res.spots
                                                                .filter((sp: any) => (sp.worldId || 1) === (selectedWorldId || 1))
                                                                .reduce((acc: number, s: any) => acc + s.count, 0);
                                                            return (
                                                                <button
                                                                    key={res.id}
                                                                    data-active-res={active ? 'true' : undefined}
                                                                    onClick={() => handleToggleHarvestResource(res.id)}
                                                                    className={cn(
                                                                        "flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold transition-all shrink-0 whitespace-nowrap",
                                                                        active
                                                                            ? "bg-success/30 border-success text-success  ring-1 ring-success/50"
                                                                            : "bg-surface/5 border-border/10 text-foreground/55 hover:bg-surface/10 hover:text-foreground"
                                                                    )}
                                                                    title={`${res.name} (Niv. ${res.level}) — ${spotsCount} spots`}
                                                                >
                                                                    {res.img && (
                                                                        <img
                                                                            src={res.img}
                                                                            alt={res.name}
                                                                            className="w-3 h-3 object-contain shrink-0"
                                                                            onError={(e) => { (e.currentTarget as HTMLElement).style.display = 'none'; }}
                                                                        />
                                                                    )}
                                                                    <span>{res.name}</span>
                                                                    <span className={cn(
                                                                        "text-[9px] px-1 rounded-full font-mono",
                                                                        active ? "bg-success/20 text-success" : "bg-surface/10 text-foreground/35"
                                                                    )}>
                                                                        {spotsCount}
                                                                    </span>
                                                                </button>
                                                            );
                                                        })
                                                    )}
                                                </div>

                                                {/* Flèche suivant ressource */}
                                                <button
                                                    onClick={() => {
                                                        if (availableResources.length === 0) return;
                                                        const newIdx = resIndex < availableResources.length - 1 ? resIndex + 1 : 0;
                                                        handleClearHarvestResources();
                                                        handleToggleHarvestResource(availableResources[newIdx].id);
                                                    }}
                                                    disabled={availableResources.length === 0}
                                                    className="w-5 h-5 flex items-center justify-center rounded-md bg-surface/5 border border-border/10 text-foreground/40 hover:bg-surface/15 hover:text-foreground disabled:opacity-20 disabled:cursor-not-allowed transition-all shrink-0"
                                                    title="Ressource suivante"
                                                >
                                                    <ChevronRight size={12} />
                                                </button>
                                            </div>
                                        </motion.div>
                                    );
                                })()}
                            </AnimatePresence>
                        ) : (
                            <AnimatePresence>
                                {showHarvestPanel && (
                                    <HarvestOptiFarmPanel
                                        jobsData={harvestJobs}
                                        isLoading={isHarvestLoading}
                                        selectedJobId={selectedHarvestJobId}
                                        onSelectJobId={setSelectedHarvestJobId}
                                        selectedResourceIds={selectedHarvestResourceIds}
                                        onToggleResource={handleToggleHarvestResource}
                                        onSelectAllUpToLevel={handleSelectAllHarvestUpToLevel}
                                        onClearResources={handleClearHarvestResources}
                                        activeCircuit={null}
                                        onSelectCircuit={() => {}}
                                        showZaaps={showZaaps}
                                        onToggleShowZaaps={() => setShowZaaps(prev => !prev)}
                                        isOpen={showHarvestPanel}
                                        onClose={() => setShowHarvestPanel(false)}
                                        activeWorldId={selectedWorldId}
                                        onSelectWorld={setSelectedWorldId}
                                        worlds={visibleWorlds}
                                    />
                                )}
                            </AnimatePresence>
                        )}

                        {/*  Panneau Avis de recherche (public + interne) */}
                        <BountyMapPanel
                            isOpen={showBountyPanel}
                            onClose={() => { setShowBountyPanel(false); setActiveBountyId(null); }}
                            bounties={bountyList}
                            loading={isLoadingBounties}
                            query={bountyPanelQuery}
                            onQueryChange={setBountyPanelQuery}
                            activeBountyId={activeBountyId}
                            onSelect={handleBountySelect}
                        />

                        {/*  Modale Archimonstres (public + interne) : recherche + filtres,
                            un clic ouvre la zone de la cible — même focus que le panneau Avis. */}
                        <ArchimonsterMapModal
                            isOpen={showArchiPanel}
                            onClose={() => setShowArchiPanel(false)}
                            currentWorldId={selectedWorldId}
                            onSelect={(entry: any) => focusZone({
                                worldMapId: entry.worldMapId,
                                centerX: entry.centerX,
                                centerY: entry.centerY,
                                subAreaIds: entry.subAreaIds,
                                iconUrl: entry.imageUrl ?? null,
                            })}
                        />

                    </div>
                )}

                {/* Game HUD Overlay - Portaled to Header */}
                {activeTab === 'games' && gamePhase !== 'idle' && activeSession && (
                    <>
                        {typeof document !== 'undefined' && document.getElementById('sigil-geoguesser-header-hud') ? (
                            createPortal(
                                <GeoguesserHUD
                                    round={activeSession.currentRound || 1}
                                    maxRounds={activeSession.maxRounds || 5}
                                    timeLeft={timeLeft}
                                    score={score}
                                    gamePhase={gamePhase}
                                    spectators={activeSession.participants?.filter((p: any) => p.isSpectator)}
                                    onReportMap={handleReportMap}
                                />,
                                document.getElementById('sigil-geoguesser-header-hud')!
                            )
                        ) : (
                            <div className="absolute top-4 sm:top-10 left-1/2 -translate-x-1/2 z-[700] pointer-events-none w-full sm:w-auto px-4 sm:px-0">
                                <GeoguesserHUD
                                    round={activeSession.currentRound || 1}
                                    maxRounds={activeSession.maxRounds || 5}
                                    timeLeft={timeLeft}
                                    score={score}
                                    gamePhase={gamePhase}
                                    spectators={activeSession.participants?.filter((p: any) => p.isSpectator)}
                                    onReportMap={handleReportMap}
                                />
                            </div>
                        )}

                        {/* QUITTER LA PARTIE BUTTON - Portaled to Header */}
                        {typeof document !== 'undefined' && document.getElementById('sigil-geoguesser-header-actions') ? (
                            createPortal(
                                <button
                                    onClick={handleLeaveSession}
                                    className="px-4 py-2 sm:px-6 sm:py-3 rounded-lg sm:rounded-xl bg-danger hover:bg-danger/90 text-danger-foreground font-bold uppercase text-caption sm:text-xs  border-b-[4px] border-border/20 transition-all flex items-center gap-2  active:translate-y-1 active:border-b-0 "
                                >
                                    <LogOut size={16} />
                                    <span>Quitter la partie</span>
                                </button>,
                                document.getElementById('sigil-geoguesser-header-actions')!
                            )
                        ) : (
                            <div className="absolute top-4 left-4 sm:top-6 sm:left-8 pointer-events-auto z-[800] flex flex-col gap-2">
                                <button
                                    onClick={handleLeaveSession}
                                    className="px-5 py-3 sm:px-8 sm:py-4 rounded-xl sm:rounded-lg bg-danger hover:bg-danger/90 text-danger-foreground font-bold uppercase text-caption sm:text-xs  border-b-[4px] sm:border-b-[8px] border-border/20 transition-all flex items-center gap-3  active:translate-y-1 active:border-b-0 "
                                >
                                    <LogOut size={18} className="sm:w-5 sm:h-5" />
                                    <span>Quitter la partie</span>
                                </button>
                            </div>
                        )}
                    </>
                )}

                {/* Result Screen Full Overlay (Inter-round) */}
                <AnimatePresence>
                    {gamePhase === 'result' && activeSession && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="absolute inset-0 z-[1100] bg-background/60  pointer-events-auto flex flex-col items-center justify-center p-4 md:p-8"
                        >
                        <motion.div
                            initial={{ y: 50, opacity: 0, scale: 0.95 }}
                            animate={{ y: 0, opacity: 1, scale: 1 }}
                            className="w-full h-full max-h-full max-w-[1600px] bg-elevated/95  border border-border rounded-lg md:rounded-lg  p-4 sm:p-6 md:p-10 pointer-events-auto relative overflow-y-auto overflow-x-hidden flex flex-col custom-scrollbar"
                        >
                                <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-success/[0.03] rounded-full  -translate-y-1/2 translate-x-1/4 pointer-events-none" />

                                {/* Header: More compact for horizontal layout */}
                                <div className="flex items-center justify-between mb-8 gap-6 border-b border-border pb-8 relative z-10">
                                    <div className="flex items-center gap-5">
                                        <div className="w-14 h-14 rounded-lg bg-success/10 flex items-center justify-center text-success border border-success/20 ">
                                            <Trophy size={28} />
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-3 mb-1">
                                                <h3 className="text-foreground font-bold text-3xl uppercase  leading-none tracking-tighter">Round {activeSession.currentRound}</h3>
                                                <span className={`px-3 py-1 rounded-full text-caption font-bold uppercase tracking-wider ${activeSession.state === 'IN_PROGRESS' ? 'bg-warning/20 text-warning' : 'bg-success/20 text-success'}`}>
                                                    {activeSession.state === 'IN_PROGRESS' ? 'En attente des joueurs' : 'Terminé'}
                                                </span>
                                            </div>
                                            <p className="text-muted-foreground text-caption font-bold uppercase tracking-wide ">Analyse des Précisions Géographiques</p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-6 flex-wrap">
                                        <div className={cn(
                                            "px-5 py-3 rounded-lg border flex flex-col items-center min-w-[110px] transition-colors",
                                            timeLeft <= 3 ? "bg-warning/15 border-warning/30" : "bg-surface border-border"
                                        )}>
                                            <span className="text-muted-foreground text-caption font-bold uppercase tracking-wide mb-1">Prochaine map dans</span>
                                            <span className={cn(
                                                "font-bold text-3xl leading-none tabular-nums",
                                                timeLeft <= 3 ? "text-warning animate-pulse" : "text-foreground"
                                            )}>
                                                {timeLeft}s
                                            </span>
                                        </div>
                                        {(activeSession.hostId === currentUserId || isSoloMode) ? (
                                            <motion.button
                                                whileHover={{ scale: 1.02, y: -2 }}
                                                whileTap={{ scale: 0.98 }}
                                                onClick={handleNextRound}
                                                className="px-8 py-4 rounded-lg bg-success text-success-foreground font-bold uppercase text-xs  transition-all flex items-center gap-3 border-b-4 border-success"
                                            >
                                                <span>Suivant</span>
                                                <ChevronRight size={18} />
                                            </motion.button>
                                        ) : (
                                            <div className="px-5 py-4 rounded-lg bg-surface border border-border flex items-center gap-2 text-muted-foreground text-caption font-bold uppercase tracking-wider">
                                                <Loader2 size={14} className="animate-spin text-success" />
                                                <span>En attente de l'hôte...</span>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="flex flex-col xl:flex-row gap-6 md:gap-10 min-h-min relative z-10">
                                    {/* Left Side: Result Analysis & Comparison */}
                                    <div className="flex-1 flex flex-col gap-6">
                                        {guessResult && (
                                            <>
                                                <div className="p-4 sm:p-6 rounded-lg sm:rounded-lg bg-surface border border-border flex flex-col sm:flex-row sm:items-center gap-4 sm:justify-between overflow-hidden relative group shrink-0">
                                                    <div className="flex items-center gap-4 sm:gap-6 relative z-10">
                                                        <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl sm:rounded-lg bg-success/10 flex items-center justify-center border border-success/20 shrink-0">
                                                            <Target className="text-success w-6 h-6 sm:w-8 sm:h-8" />
                                                        </div>
                                                        <div>
                                                            <div className="text-success/80 text-caption sm:text-caption font-bold uppercase tracking-[0.2em] mb-1 ">Score Précision</div>
                                                            <div className="text-foreground font-bold text-3xl sm:text-4xl  flex items-baseline gap-2 sm:gap-3">
                                                                {Math.round(guessResult.distance)} Maps
                                                                <span className="text-success/40 text-caption sm:text-body font-bold uppercase tracking-wide break-words leading-tight">de distance</span>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Points gagnés au round */}
                                                    <div className="flex flex-col sm:items-end justify-center shrink-0 border-t sm:border-t-0 sm:border-l border-border pt-3 sm:pt-0 sm:pl-6">
                                                        <div className="text-muted-foreground text-caption font-bold uppercase tracking-wide ">Gain du Round</div>
                                                        <div className="text-success font-bold text-2xl sm:text-3xl  flex items-baseline gap-1.5">
                                                            +{(guessResult.guess?.score || 0).toLocaleString()}
                                                            <span className="text-caption text-success/60 font-bold uppercase">pts</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 shrink-0">
                                                    {/* Your Choice */}
                                                    <div className="flex flex-col gap-2 sm:gap-3 h-full">
                                                        <div className="flex items-center justify-between px-2">
                                                            <div className="text-caption font-bold text-muted-foreground uppercase tracking-[0.2em]  flex items-center gap-2">
                                                                <div className="w-1.5 h-1.5 rounded-full bg-success" />
                                                                Ton Choix
                                                            </div>
                                                            {(() => {
                                                                const me = activeSession.participants?.find((p: any) =>
                                                                    String(p.userId) === String(currentUserId) ||
                                                                    (currentUserIdRef.current && String(p.userId) === String(currentUserIdRef.current))
                                                                );
                                                                const bestGuess = guessResult?.guess || me?.lastGuess;
                                                                const mId = bestGuess?.mapId;
                                                                if (mId) {
                                                                    const mObj = allMapsById.get(Number(mId));
                                                                    const sa = subAreasById.get(mObj?.subAreaId);
                                                                    const saName = sa ? (typeof sa.name === 'string' ? sa.name : sa.name?.fr || sa.name?.en || "") : "";
                                                                    return (
                                                                        <span className="text-caption font-bold text-success/70 uppercase tracking-wide  truncate max-w-[150px]">
                                                                            {saName ? `${saName} · ` : ""} [{mObj?.x || 0}, {mObj?.y || 0}]
                                                                        </span>
                                                                    );
                                                                }
                                                                return null;
                                                            })()}
                                                        </div>
                                                        <div className="flex-1 min-h-[120px] sm:min-h-[200px] bg-surface rounded-lg sm:rounded-lg border border-border overflow-hidden  relative group">
                                                            {(() => {
                                                                const me = activeSession.participants?.find((p: any) =>
                                                                    String(p.userId) === String(currentUserId) ||
                                                                    (currentUserIdRef.current && String(p.userId) === String(currentUserIdRef.current))
                                                                );
                                                                const bestGuess = guessResult?.guess || me?.lastGuess;
                                                                const mId = bestGuess?.mapId;

                                                                if (mId) {
                                                                    // #182 fix: si la map cliquée est souterraine (outdoor=false),
                                                                    // on cherche une map outdoor aux mêmes coordonnées pour l'image HD
                                                                    const mObj = allMapsById.get(Number(mId));
                                                                    let displayMapId = Number(mId);
                                                                    if (mObj && !mObj.outdoor) {
                                                                        // Cherche une map outdoor à la même position (x, y, worldMap)
                                                                        for (const [id, m] of allMapsById) {
                                                                            if (m.outdoor && m.x === mObj.x && m.y === mObj.y && m.worldMap === mObj.worldMap) {
                                                                                displayMapId = id;
                                                                                break;
                                                                            }
                                                                        }
                                                                    }
                                                                    return <img
                                                                        src={`/game-data/hd_maps/${displayMapId}.webp`}
                                                                        className="w-full h-full object-cover transition-transform group- duration-300"
                                                                        alt="Ton choix"
                                                                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                                                                    />;
                                                                } else if (bestGuess) {
                                                                    return (
                                                                        <div className="w-full h-full flex items-center justify-center flex-col gap-4 bg-background/50">
                                                                            <div className="w-12 h-12 rounded-full border-2 border-success/20 flex items-center justify-center">
                                                                                <MapIcon className="text-success/50" size={24} />
                                                                            </div>
                                                                            <div className="text-center">
                                                                                <span className="text-caption uppercase font-bold  tracking-wide text-success/50">Position Validée</span>
                                                                                <p className="text-caption font-mono text-muted-foreground mt-1">[{bestGuess.x}, {bestGuess.y}]</p>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                } else {
                                                                    return (
                                                                        <div className="w-full h-full flex items-center justify-center flex-col gap-4 text-foreground/10">
                                                                            <div className="w-12 h-12 rounded-full border-2 border-dashed border-border flex items-center justify-center">
                                                                                <div className="w-2 h-2 rounded-full bg-surface" />
                                                                            </div>
                                                                            <span className="text-caption uppercase font-bold  tracking-wide">Aucune décision prise</span>
                                                                        </div>
                                                                    );
                                                                }
                                                            })()}
                                                            <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-background/60 to-transparent pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity" />
                                                        </div>
                                                    </div>

                                                    {/* Solution */}
                                                    <div className="flex flex-col gap-3 h-full">
                                                        <div className="flex items-center justify-between px-2">
                                                            <div className="text-caption font-bold text-danger/60 uppercase tracking-[0.2em]  flex items-center gap-2">
                                                                <div className="w-1.5 h-1.5 rounded-full bg-danger " />
                                                                La Solution
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                {(() => {
                                                                    const cRound = activeSession.currentRound || 1;
                                                                    const tId = activeSession.currentMapId || (activeSession.targetMapIds && activeSession.targetMapIds[cRound - 1]);
                                                                    const targetMapObj = allMapsById.get(Number(tId));
                                                                    const subArea = targetMapObj ? subAreasById.get(targetMapObj.subAreaId) : null;
                                                                    const subAreaName = subArea ? (typeof subArea.name === 'string' ? subArea.name : subArea.name?.fr || subArea.name?.en || "") : "Zone Inconnue";
                                                                    
                                                                    return (
                                                                        <>
                                                                            <span className="text-caption font-bold text-danger uppercase tracking-wide  bg-danger/10 px-2 py-0.5 rounded-md border border-danger/20">
                                                                                [{targetMapObj?.x || 0}, {targetMapObj?.y || 0}]
                                                                            </span>
                                                                            <span className="text-caption font-bold text-danger/60 uppercase tracking-wide ">
                                                                                {subAreaName}
                                                                            </span>
                                                                        </>
                                                                    );
                                                                })()}
                                                            </div>
                                                        </div>
                                                        <div className="flex-1 min-h-[120px] sm:min-h-[200px] bg-surface rounded-lg sm:rounded-lg border border-danger/20 overflow-hidden  relative group ring-1 ring-danger/10">
                                                            {activeSession.state !== 'IN_PROGRESS' ? (
                                                                <>
                                                                    <button
                                                                        onClick={() => {
                                                                            const cRound = activeSession.currentRound || 1;
                                                                            const mId = activeSession.currentMapId || (activeSession.targetMapIds && activeSession.targetMapIds[cRound - 1]);
                                                                            if (socket) {
                                                                                const numId = Number(mId) || 0;
                                                                                if (numId && reportedMapsRef.current.has(numId)) {
                                                                                    toast.error("Cette carte a déjà été signalée.");
                                                                                    return;
                                                                                }
                                                                                if (numId) reportedMapsRef.current.add(numId);
                                                                                socket.emit('geoguesser:map:report', {});
                                                                                toast.success("Carte signalée !");
                                                                            }
                                                                        }}
                                                                        className="absolute top-4 right-4 z-[500] flex items-center gap-2 px-4 py-2 rounded-xl bg-danger hover:bg-danger text-danger-foreground font-bold uppercase tracking-wide  text-caption border border-danger/50  transition-all active:scale-95 group"
                                                                    >
                                                                        <Flag size={12} className="group-hover:rotate-12 transition-transform" />
                                                                        Signaler cette Map
                                                                    </button>
                                                                    <img
                                                                        src={`/game-data/hd_maps/${targetMapId}.webp`}
                                                                        className="w-full h-full object-cover transition-transform group- duration-300"
                                                                        alt="Solution"
                                                                    />
                                                                    <div className="absolute inset-0 bg-danger/5 pointer-events-none" />
                                                                    <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-danger/40 to-transparent pointer-events-none" />
                                                                    {/* Watermark mask for solution preview */}
                                                                    <div className="absolute bottom-0 right-0 w-28 h-10 bg-gradient-to-tl from-background/95 via-background/60 to-transparent rounded-br-2xl pointer-events-none z-10" />
                                                                </>
                                                            ) : (
                                                                <div className="w-full h-full flex flex-col items-center justify-center gap-4 bg-background/50  px-6">
                                                                    <div className="w-12 h-12 border-4 border-danger/20 border-t-danger rounded-full animate-spin" />
                                                                    <p className="text-danger/50 text-caption font-bold uppercase  tracking-wide text-center">
                                                                        Analyse en cours...<br />
                                                                        La solution sera révélée dès que tout le monde aura joué.
                                                                    </p>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* Right Side: Leaderboard & Geographic Analysis */}
                                    <div className="w-full lg:w-[450px] xl:w-[550px] flex flex-col pt-2 lg:pt-0 gap-6">
                                        {(() => {
                                            const currentRound = activeSession.currentRound || 1;
                                            const targetId = activeSession.currentMapId || (activeSession.targetMapIds && activeSession.targetMapIds[currentRound - 1]);
                                            const targetMap = allMapsById.get(Number(targetId));
                                            const targetWorldId = targetMap?.worldMap || 1;
                                            const targetWorld = worldMap.worlds?.find(w => w.id === targetWorldId);
                                            const worldMaps = worldMap.maps?.filter(m => m.worldMap === targetWorldId) || [];
                                            
                                            // Get me for the personal line drawing
                                            const me = activeSession.participants?.find((p: any) => String(p.userId) === String(currentUserId));
                                            const myGuess = guessResult?.guess || me?.lastGuess;

                                            return (
                                                <div className="h-[350px] xl:h-[450px] shrink-0 bg-surface rounded-lg border border-border overflow-hidden relative group ">
                                                    {targetWorld && (
                                                        <LeafletMapCore
                                                            activeWorld={targetWorld}
                                                            selectedWorldId={targetWorldId}
                                                            activeMaps={worldMaps}
                                                            mapsByCoords={new Map()} 
                                                            subAreasById={subAreasById}
                                                            dungeonsByMapId={dungeonsByMapId}
                                                            groupedDungeons={[]}
                                                            showDebugGrid={false}
                                                            showGameOverlays={true}
                                                            selectedPosition={null}
                                                            setSelectedPosition={() => {}}
                                                            setSelectedDungeon={() => {}}
                                                            isMiniMap={true}
                                                            guessResult={{ 
                                                                target: targetMap,
                                                                guess: myGuess
                                                            }}
                                                            participants={activeSession.participants}
                                                            currentUserId={currentUserId}
                                                            isSpectator={true}
                                                            hideUI={true}
                                                            interactive={false}
                                                        />
                                                    )}
                                                    
                                                    {/* Legend Overlay for the map */}
                                                    <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-background/60 to-transparent pointer-events-none" />
                                                    <div className="absolute top-4 left-4 z-[1000] flex items-center gap-2 px-3 py-1.5 bg-background/60  rounded-xl border border-border">
                                                        <div className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                                                        <span className="text-caption font-bold text-muted-foreground uppercase  tracking-wide">Analyse Géographique</span>
                                                    </div>
                                                    
                                                    <div className="absolute bottom-4 left-4 z-[1000] flex items-center gap-3">
                                                        <div className="flex items-center gap-1.5">
                                                            <div className="w-2 h-2 rounded-full bg-danger" />
                                                            <span className="text-caption font-bold text-muted-foreground uppercase ">Solution</span>
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            <div className="w-2 h-2 rounded-full bg-success" />
                                                            <span className="text-caption font-bold text-muted-foreground uppercase ">Ton Choix</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })()}

                                        <div className="flex flex-col flex-1 min-h-0 bg-surface border border-border rounded-xl p-4">
                                            <div className="flex items-center justify-between mb-5 px-4 shrink-0">
                                                <div className="text-muted-foreground text-caption font-bold uppercase tracking-wide ">Classement Round</div>
                                                <div className="px-3 py-1 bg-elevated rounded-lg text-muted-foreground text-caption font-bold  tracking-wide">
                                                    {activeSession.participants?.filter((p: any) => !p.isSpectator).length} / 8 JOUEURS
                                                </div>
                                            </div>

                                            <div className="flex-1 space-y-3 overflow-y-auto pr-2 custom-scrollbar">
                                            {activeSession.participants?.filter((p: any) => !p.isSpectator).sort((a: any, b: any) => (b.lastGuess?.score || 0) - (a.lastGuess?.score || 0)).map((p: any, i: number) => {
                                                const dist = p.lastGuess?.distance ? Math.round(p.lastGuess.distance) : null;
                                                const isMe = p.userId === currentUserId;
                                                return (
                                                    <motion.div
                                                        initial={{ opacity: 0, x: 20 }}
                                                        animate={{ opacity: 1, x: 0 }}
                                                        transition={{ delay: i * 0.05 }}
                                                        key={p.userId}
                                                        className={`flex items-center justify-between p-4 rounded-xl border transition-all ${isMe ? 'bg-success/10 border-success/30 ' : 'bg-surface border-border hover:bg-surface'}`}
                                                    >
                                                        <div className="flex items-center gap-4">
                                                            <div className="relative shrink-0">
                                                                <div className="w-12 h-12 rounded-lg bg-surface border border-border flex items-center justify-center overflow-hidden">
                                                                    <MemberAvatar
                                                                        src={p.userAvatar}
                                                                        name={p.userName}
                                                                        fallbackClassName="bg-elevated text-foreground/10 font-bold text-caption uppercase"
                                                                    />
                                                                </div>
                                                                <div className={`absolute -top-1.5 -left-1.5 w-6 h-6 rounded-lg flex items-center justify-center text-caption font-bold   z-10 ${i === 0 ? 'bg-warning text-warning-foreground ' : i === 1 ? 'bg-surface text-warning-foreground' : i === 2 ? 'bg-warning text-warning-foreground' : 'bg-surface text-warning-foreground/40'}`}>
                                                                    {i + 1}
                                                                </div>
                                                            </div>

                                                            <div className="flex flex-col min-w-0">
                                                                <span className={`text-xs font-bold uppercase tracking-tight  truncate max-w-[120px] ${isMe ? 'text-success' : 'text-foreground/80'}`}>
                                                                    {p.userName}
                                                                </span>
                                                                <div className="flex items-center gap-2">
                                                                    {dist !== null ? (
                                                                        <span className="text-caption font-bold text-warning  leading-none">{dist} <span className="text-caption opacity-40 uppercase">Maps</span></span>
                                                                    ) : (
                                                                        <span className="text-caption font-bold text-foreground/10 uppercase tracking-wide ">Absent</span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <div className="flex flex-col items-end gap-0.5">
                                                            <div className="flex items-center gap-2">
                                                                <span className={`font-bold text-2xl  leading-none ${isMe ? 'text-success' : 'text-foreground'} ${(p.lastGuess?.score || 0) > 4000 ? 'text-warning ' : ''}`}>
                                                                    +{p.lastGuess?.score || 0}
                                                                </span>
                                                                {i === 0 && <img src="/assets/dofus/game-icons/crown.png" alt="1er" className="w-3.5 h-3.5 object-contain" />}
                                                            </div>
                                                            {p.lastGuess?.mapId && (
                                                                <span className="text-caption font-bold text-muted-foreground uppercase tracking-[0.1em]  truncate max-w-[90px]">
                                                                    {subAreasById.get(allMapsById.get(p.lastGuess.mapId)?.subAreaId)?.name?.fr || "Zone Cache"}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </motion.div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                            </div>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Final Game Summary Modal */}
                <AnimatePresence>
                    {gamePhase === 'summary' && activeSession && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="absolute inset-0 z-[2000] bg-background/90  flex items-center justify-center p-4 md:p-8 overflow-y-auto"
                        >
                            <motion.div
                                initial={{ scale: 0.9, y: 20 }}
                                animate={{ scale: 1, y: 0 }}
                                className="max-w-2xl w-full bg-elevated border border-border rounded-xl md:rounded-lg p-6 md:p-12  flex flex-col items-center my-auto"
                            >
                                <div className="w-16 h-16 md:w-24 md:h-24 rounded-lg md:rounded-lg bg-info/5 flex items-center justify-center mb-4 md:mb-8 shrink-0">
                                    <img src="/assets/dofus/game-icons/trophy-1.png" alt="Partie terminée" className="w-10 h-10 md:w-14 md:h-14 object-contain" />
                                </div>

                                <h2 className="text-foreground font-bold text-2xl md:text-5xl uppercase  tracking-tighter mb-2 text-center">Partie Terminée</h2>
                                <p className="text-muted-foreground font-bold uppercase tracking-wide text-caption md:text-caption mb-6 md:mb-12 ">Stats Globales SigilGuesser</p>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8 w-full mb-6 md:mb-12">
                                    <div className="p-4 md:p-8 rounded-lg md:rounded-lg bg-info/5 border border-info/10 flex flex-col items-center">
                                        <span className="text-info text-caption md:text-caption font-bold uppercase tracking-wide mb-1 md:mb-2">Score Total</span>
                                        <span className="text-foreground font-bold text-2xl md:text-4xl  tracking-tight">{score}</span>
                                    </div>
                                    <div className="p-4 md:p-8 rounded-lg md:rounded-lg bg-success/5 border border-success/10 flex flex-col items-center">
                                        <span className="text-success text-caption md:text-caption font-bold uppercase tracking-wide mb-1 md:mb-2">Résultat</span>
                                        <span className="text-foreground font-bold text-2xl md:text-4xl  tracking-tight">Fin</span>
                                    </div>
                                </div>

                                <div className="w-full space-y-3 mb-12 max-h-60 overflow-y-auto pr-2 scrollbar-hide">
                                    {activeSession.participants?.filter((p: any) => !p.isSpectator).sort((a: any, b: any) => b.score - a.score).map((p: any, i: number) => (
                                        <div key={p.userId} className={`flex items-center gap-4 p-4 rounded-lg border ${p.userId === currentUserId ? 'bg-info/10 border-info/30' : 'bg-surface border-border'}`}>
                                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold  ${i === 0 ? 'bg-warning text-warning-foreground' : i === 1 ? 'bg-surface text-warning-foreground' : i === 2 ? 'bg-warning text-warning-foreground' : 'bg-surface text-warning-foreground/40'}`}>
                                                {i + 1}
                                            </div>
                                            <div className="w-10 h-10 rounded-xl bg-surface border border-border flex items-center justify-center overflow-hidden">
                                                <MemberAvatar
                                                    src={p.userAvatar}
                                                    name={p.userName}
                                                    fallbackClassName="text-muted-foreground font-bold text-xs"
                                                />
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="text-foreground font-bold text-xs uppercase ">{p.userName}</span>
                                            </div>
                                            <div className="ml-auto text-foreground font-bold ">{p.score} <span className="text-caption text-muted-foreground font-normal">pts</span> </div>
                                        </div>
                                    ))}
                                </div>

                                <div className="flex gap-4">
                                    <button
                                        onClick={handleReplay}
                                        className="px-10 py-5 rounded-lg bg-success text-success-foreground font-bold uppercase text-sm    hover:scale-[1.05] transition-all active:scale-[0.98] flex items-center gap-2"
                                    >
                                        <RotateCcw size={18} />
                                        Rejouer
                                    </button>
                                    <button
                                        onClick={handleLeaveSession}
                                        className="px-10 py-5 rounded-lg bg-info text-info-foreground font-bold uppercase text-sm    hover:scale-[1.05] transition-all active:scale-[0.98]"
                                    >
                                        Retour au Menu
                                    </button>
                                </div>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Global Modals */}
                <AnimatePresence>
                    {showZoneDetail && selectedPosition && (() => {
                        const currentSubAreaId = (selectedPosition.mapId 
                            ? mapsById.get(selectedPosition.mapId) 
                            : mapsByCoords.get(`${selectedPosition.x},${selectedPosition.y}`))?.subAreaId;
                        const subAreaObj = currentSubAreaId ? subAreasById.get(currentSubAreaId) : null;
                        const resolvedZoneName = subAreaObj?.name?.fr || (typeof subAreaObj?.name === 'string' ? subAreaObj.name : "Zone Inconnue");
                        const exactMapId = selectedPosition.mapId || mapsByCoords.get(`${selectedPosition.x},${selectedPosition.y}`)?.id;

                        // En mode overlay : modale sombre responsive affichant UNIQUEMENT la tuile HD
                        if (isOverlay) {
                            return (
                                <Dialog open={showZoneDetail} onOpenChange={(open) => !open && setShowZoneDetail(false)}>
                                    <DialogContent
                                        overlayClassName="da-map-scrim"
                                        data-da="wakfu"
                                        data-block="emeraude"
                                        className="da-portal da-map-panel max-w-[92vw] overflow-hidden p-4 text-foreground sm:max-w-2xl"
                                    >
                                        <div className="mb-2 flex items-center justify-between border-b border-border/10 pb-2">
                                            <div className="flex items-center gap-2">
                                                <span className="rounded-md border border-success/30 bg-success/15 px-2 py-0.5 font-mono text-xs font-bold text-success">
                                                    [{selectedPosition.x}, {selectedPosition.y}]
                                                </span>
                                                <span className="truncate text-sm font-bold text-foreground/90">
                                                    {resolvedZoneName}
                                                </span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setShowZoneDetail(false)}
                                                className="da-map-icon-btn"
                                                title="Fermer"
                                                aria-label="Fermer l'aperçu de la zone"
                                            >
                                                <X size={14} aria-hidden="true" />
                                            </button>
                                        </div>

                                        <div className="relative w-full aspect-[1910/970] rounded-xl overflow-hidden border border-border/10 bg-background/60 flex items-center justify-center">
                                            {exactMapId ? (
                                                <img
                                                    src={`/game-data/hd_maps/${exactMapId}.webp`}
                                                    alt={`Tuile HD [${selectedPosition.x}, ${selectedPosition.y}]`}
                                                    className="w-full h-full object-contain select-none"
                                                    onError={(e) => {
                                                        const el = e.currentTarget;
                                                        el.style.display = 'none';
                                                        const fallback = el.parentElement?.querySelector('.hd-fallback') as HTMLElement | null;
                                                        if (fallback) fallback.style.display = 'flex';
                                                    }}
                                                />
                                            ) : null}
                                            <div className="hd-fallback hidden flex-col items-center justify-center gap-2 text-foreground/40 text-xs font-semibold p-6 text-center">
                                                <span>Aperçu HD non disponible pour cette carte</span>
                                            </div>
                                        </div>
                                    </DialogContent>
                                </Dialog>
                            );
                        }

                        // Mode normal : grand analyseur complet de zone
                        return (
                            <ZoneDetailModal
                                isOpen={showZoneDetail}
                                onClose={() => setShowZoneDetail(false)}
                                guildId={guildId}
                                isPublic={isPublic}
                                position={selectedPosition}
                                zoneName={resolvedZoneName}
                                subAreaId={currentSubAreaId}
                                mapId={exactMapId}
                                worldId={selectedWorldId}
                                onOpenDungeon={(dungeon: any) => {
                                    if (!dungeon?.id) return;
                                    setShowZoneDetail(false);
                                    setSelectedDungeon([{
                                        id: dungeon.id,
                                        name: dungeon.name,
                                        optimalPlayerLevel: dungeon.level,
                                    } as any]);
                                }}
                            />
                        );
                    })()}

                    {!isOverlay && selectedDungeon && (
                        <DungeonDetailModal
                            isOpen={!!selectedDungeon}
                            onClose={() => setSelectedDungeon(null)}
                            dungeons={selectedDungeon}
                            guildId={guildId}
                            isPublic={isPublic || !guildId}
                        />
                    )}

                    <NpcTileModal
                        isOpen={!!npcTile}
                        onClose={() => setNpcTile(null)}
                        tile={npcTile}
                        guildId={guildId}
                        isPublic={isPublic || !guildId}
                    />

                    {/* ️ Panneau Strat Raid — aligné à gauche dans le style Registre avec bouton Overlay PiP */}
                    {!isOverlay && isRaidWorld && (
                        <RaidStratDrawer
                            isOpen={showStratPanel}
                            onClose={() => setShowStratPanel(false)}
                            worldId={selectedWorldId}
                            onSelectCoords={(x: number, y: number) => setTriggerCenterPosition({ x, y })}
                        />
                    )}
                </AnimatePresence>

                {/* --- GAMES TAB --- */}
                {activeTab === 'games' && !activeSession && gamePhase === 'idle' && (
                    <div data-da="wakfu" data-block="ocre" className="da-minijeux-arena-root">
                        <div className="da-minijeux-arena-inner">
                            <header className="da-minijeux-arena-head">
                                <div className="min-w-0">
                                    <p className="da-minijeux-arena-kicker">Registre des épreuves</p>
                                    <h2 className="da-title text-2xl md:text-3xl lg:text-4xl">L&apos;Arène des Sigils</h2>
                                    <p className="da-minijeux-arena-lead">
                                        Défiez vos alliés dans des épreuves légendaires.
                                    </p>
                                </div>

                                <div className="da-minijeux-arena-tabs" aria-label="Sections de l'Arène">
                                    <button
                                        type="button"
                                        aria-pressed={gamesSubTab === 'arena'}
                                        data-active={gamesSubTab === 'arena' ? 'true' : 'false'}
                                        onClick={() => setGamesSubTab('arena')}
                                        className="da-minijeux-arena-tab"
                                    >
                                        <Rocket size={14} aria-hidden="true" />
                                        Jeux &amp; Salons
                                    </button>
                                    <button
                                        type="button"
                                        aria-pressed={gamesSubTab === 'ladder'}
                                        data-active={gamesSubTab === 'ladder' ? 'true' : 'false'}
                                        onClick={() => setGamesSubTab('ladder')}
                                        className="da-minijeux-arena-tab"
                                    >
                                        <Trophy size={14} aria-hidden="true" />
                                        Panthéon
                                    </button>
                                </div>
                            </header>

                            {gamesSubTab === 'arena' ? (
                                <>
                                    <section className="da-minijeux-arena-section" aria-label="Salons en attente de joueurs">
                                        <div className="da-minijeux-arena-section-head">
                                            <h3 className="da-minijeux-arena-section-title">Salons en attente de joueurs</h3>
                                            <div className="da-minijeux-arena-section-rule" aria-hidden="true" />
                                        </div>
                                        <div className="da-minijeux-arena-rooms">
                                            {(availableSessions.length === 0 && bombRooms.length === 0) ? (
                                                <div className="da-minijeux-arena-empty">
                                                    Aucun salon actif • Créez le vôtre pour commencer
                                                </div>
                                            ) : (
                                                <>
                                                    {availableSessions.map(room => (
                                                        <div key={room.id} className="da-minijeux-arena-room">
                                                            <div className="min-w-0">
                                                                <span className="da-minijeux-arena-room-name">{room.hostName}</span>
                                                                <span className="da-minijeux-arena-room-meta">Guesser • {room.playerCount}/8</span>
                                                            </div>
                                                            <div className="da-minijeux-arena-room-actions">
                                                                {room.state === 'IN_PROGRESS' || room.state === 'COUNTDOWN' ? (
                                                                    <span className="da-minijeux-arena-room-state">En cours</span>
                                                                ) : room.state === 'RESULT' || room.state === 'FINISHED' ? (
                                                                    <span className="da-minijeux-arena-room-state">Fini</span>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleJoinRoom(room)}
                                                                        disabled={joiningId === room.id}
                                                                        className="da-minijeux-arena-btn"
                                                                        data-size="sm"
                                                                    >
                                                                        {joiningId === room.id ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : "Rejoindre"}
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleJoinRoom(room, true)}
                                                                    disabled={joiningId === room.id}
                                                                    className="da-minijeux-arena-btn"
                                                                    data-variant="ghost"
                                                                    data-size="sm"
                                                                >
                                                                    Regarder
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ))}
                                                    {bombRooms.map(room => (
                                                        <div key={room.roomId} className="da-minijeux-arena-room">
                                                            <div className="min-w-0">
                                                                <span className="da-minijeux-arena-room-name">{room.roomId}</span>
                                                                <span className="da-minijeux-arena-room-meta">Bomb • {room.playerCount}/8</span>
                                                            </div>
                                                            <div className="da-minijeux-arena-room-actions">
                                                                {room.state !== 'LOBBY' ? (
                                                                    <span className="da-minijeux-arena-room-state">Lancé</span>
                                                                ) : (
                                                                    <a
                                                                        href={`/dashboard/${guildId}/mini-jeux/sigil-bomb?room=${room.roomId}`}
                                                                        className="da-minijeux-arena-btn"
                                                                        data-size="sm"
                                                                    >
                                                                        Rejoindre
                                                                    </a>
                                                                )}
                                                                <a
                                                                    href={`/dashboard/${guildId}/mini-jeux/sigil-bomb?room=${room.roomId}&spectate=true`}
                                                                    className="da-minijeux-arena-btn"
                                                                    data-variant="ghost"
                                                                    data-size="sm"
                                                                >
                                                                    Regarder
                                                                </a>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </>
                                            )}
                                        </div>
                                    </section>

                                    <section className="da-minijeux-arena-section" aria-label="Jeux disponibles">
                                        <div className="da-minijeux-arena-cards">
                                            {/* Sigil-Guesser */}
                                            <article
                                                className="da-minijeux-arena-card"
                                                data-disabled={getGameStatus('guesser').isEnabled ? 'false' : 'true'}
                                            >
                                                <div className="da-minijeux-arena-card-head">
                                                    <span className="da-minijeux-arena-card-icon">
                                                        <Target size={26} strokeWidth={2} aria-hidden="true" />
                                                    </span>
                                                    <span className="da-minijeux-arena-badge">
                                                        {getGameStatus('guesser').isEnabled ? 'Exploration' : 'Maintenance'}
                                                    </span>
                                                </div>
                                                <div className="da-minijeux-arena-card-body">
                                                    <h3 className="da-title da-minijeux-arena-card-title text-2xl">Sigil-Guesser</h3>
                                                    <p className="da-minijeux-arena-tagline">« Où suis-je ? Le Zaap est cassé ! »</p>
                                                    <p className="da-minijeux-arena-desc">
                                                        {getGameStatus('guesser').isEnabled
                                                            ? "Un mystérieux incident de Zaap vous a projeté dans l'inconnu. Saurez-vous identifier ce fragment du Monde des Douze pour retrouver votre chemin ?"
                                                            : getGameStatus('guesser').message}
                                                    </p>
                                                </div>
                                                <div className="da-minijeux-arena-actions">
                                                    {getGameStatus('guesser').isEnabled ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={handleCreateRoom}
                                                                disabled={isCreating || joiningId !== null}
                                                                className="da-minijeux-arena-btn"
                                                            >
                                                                {isCreating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                                                                Créer un Salon
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={handleSoloMode}
                                                                className="da-minijeux-arena-btn"
                                                                data-variant="ghost"
                                                            >
                                                                <Compass size={16} aria-hidden="true" />
                                                                Jouer Solo
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <div className="da-minijeux-arena-unavailable">Indisponible</div>
                                                    )}
                                                </div>
                                            </article>

                                            {/* Sigil-Bomb */}
                                            <article
                                                className="da-minijeux-arena-card"
                                                data-disabled={getGameStatus('bomb').isEnabled ? 'false' : 'true'}
                                            >
                                                <div className="da-minijeux-arena-card-head">
                                                    <span className="da-minijeux-arena-card-icon">
                                                        <Bomb size={26} strokeWidth={2} aria-hidden="true" />
                                                    </span>
                                                    <span className="da-minijeux-arena-badge">
                                                        {getGameStatus('bomb').isEnabled ? 'Action' : 'Maintenance'}
                                                    </span>
                                                </div>
                                                <div className="da-minijeux-arena-card-body">
                                                    <h3 className="da-title da-minijeux-arena-card-title text-2xl">Sigil-Bomb</h3>
                                                    <p className="da-minijeux-arena-tagline">« L&apos;art explosif des Roublards »</p>
                                                    <p className="da-minijeux-arena-desc">
                                                        {getGameStatus('bomb').isEnabled
                                                            ? "Trouvez les mots imposés par la Reine avant que sa bombe n'explose. Un duel de vocabulaire explosif dans la Dimension Sram !"
                                                            : getGameStatus('bomb').message}
                                                    </p>
                                                </div>
                                                <div className="da-minijeux-arena-actions">
                                                    {getGameStatus('bomb').isEnabled ? (
                                                        <a
                                                            href={`/dashboard/${guildId}/mini-jeux/sigil-bomb`}
                                                            className="da-minijeux-arena-btn"
                                                        >
                                                            <Plus size={16} aria-hidden="true" />
                                                            Créer un Salon
                                                        </a>
                                                    ) : (
                                                        <div className="da-minijeux-arena-unavailable">Indisponible</div>
                                                    )}
                                                </div>
                                            </article>

                                            {/* L'Atelier de Kerubim */}
                                            <article
                                                className="da-minijeux-arena-card"
                                                data-disabled={getGameStatus('atelier').isEnabled ? 'false' : 'true'}
                                            >
                                                <div className="da-minijeux-arena-card-head">
                                                    <span className="da-minijeux-arena-card-icon">
                                                        <Hammer size={26} strokeWidth={2} aria-hidden="true" />
                                                    </span>
                                                    <span className="da-minijeux-arena-badge">
                                                        {getGameStatus('atelier').isEnabled ? 'Artisanat' : 'Maintenance'}
                                                    </span>
                                                </div>
                                                <div className="da-minijeux-arena-card-body">
                                                    <h3 className="da-title da-minijeux-arena-card-title text-2xl">L&apos;Atelier de Kerubim</h3>
                                                    <p className="da-minijeux-arena-tagline">« La recette mystère de Kerubim »</p>
                                                    <p className="da-minijeux-arena-desc">
                                                        {getGameStatus('atelier').isEnabled
                                                            ? "Reconstituez une recette légendaire en retrouvant l'ingrédient masqué. Un défi d'observation et de mémoire pour toute la guilde."
                                                            : getGameStatus('atelier').message}
                                                    </p>
                                                </div>
                                                <div className="da-minijeux-arena-actions">
                                                    {getGameStatus('atelier').isEnabled ? (
                                                        <a
                                                            href={`/dashboard/${guildId}/mini-jeux/atelier-kerubim`}
                                                            className="da-minijeux-arena-btn"
                                                        >
                                                            <Hammer size={16} aria-hidden="true" />
                                                            Ouvrir l&apos;Atelier
                                                        </a>
                                                    ) : (
                                                        <div className="da-minijeux-arena-unavailable">Indisponible</div>
                                                    )}
                                                </div>
                                            </article>
                                        </div>
                                    </section>
                                </>
                            ) : (
                                <section className="da-minijeux-arena-section da-minijeux-arena-panel" aria-label="Panthéon">
                                    <div className="da-minijeux-arena-ladder-head">
                                        <div>
                                            <p className="da-minijeux-arena-kicker">Hall of Fame</p>
                                            <h3 className="da-title text-2xl md:text-3xl">L&apos;Élite des Sigils</h3>
                                        </div>
                                        <div className="da-minijeux-arena-ladder-filters">
                                            <div className="da-minijeux-arena-tabs" aria-label="Jeu du classement">
                                                <button
                                                    type="button"
                                                    aria-pressed={ladderGame === 'guesser'}
                                                    data-active={ladderGame === 'guesser' ? 'true' : 'false'}
                                                    onClick={() => setLadderGame('guesser')}
                                                    className="da-minijeux-arena-tab"
                                                >
                                                    <Target size={14} aria-hidden="true" />
                                                    Guesser
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-pressed={ladderGame === 'bomb'}
                                                    data-active={ladderGame === 'bomb' ? 'true' : 'false'}
                                                    onClick={() => setLadderGame('bomb')}
                                                    className="da-minijeux-arena-tab"
                                                >
                                                    <Bomb size={14} aria-hidden="true" />
                                                    Bomb
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-pressed={ladderGame === 'atelier'}
                                                    data-active={ladderGame === 'atelier' ? 'true' : 'false'}
                                                    onClick={() => setLadderGame('atelier')}
                                                    className="da-minijeux-arena-tab"
                                                >
                                                    <Hammer size={14} aria-hidden="true" />
                                                    Atelier
                                                </button>
                                            </div>
                                            <div className="da-minijeux-arena-tabs" aria-label="Période du classement">
                                                <button
                                                    type="button"
                                                    aria-pressed={ladderType === 'all_time'}
                                                    data-active={ladderType === 'all_time' ? 'true' : 'false'}
                                                    onClick={() => setLadderType('all_time')}
                                                    className="da-minijeux-arena-tab"
                                                >
                                                    Général
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-pressed={ladderType === 'month'}
                                                    data-active={ladderType === 'month' ? 'true' : 'false'}
                                                    onClick={() => setLadderType('month')}
                                                    className="da-minijeux-arena-tab"
                                                >
                                                    Mensuel
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="da-minijeux-arena-ladder">
                                        {isLoadingLadder ? (
                                            <div className="da-minijeux-arena-ladder-empty">
                                                <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
                                                <p className="da-minijeux-arena-kicker">Chargement du Panthéon...</p>
                                            </div>
                                        ) : ladder.length > 0 ? (
                                            ladder.map((entry, index) => (
                                                <div
                                                    key={entry.userId || entry.id}
                                                    className="da-minijeux-arena-ladder-row"
                                                    data-first={index === 0 ? 'true' : 'false'}
                                                >
                                                    <div className="flex min-w-0 items-center gap-3">
                                                        <span className="da-minijeux-arena-rank">
                                                            {index === 0 ? (
                                                                <img src="/assets/dofus/game-icons/crown.png" alt="1er" loading="lazy" decoding="async" />
                                                            ) : (
                                                                index + 1
                                                            )}
                                                        </span>
                                                        <div className="min-w-0">
                                                            <span className="da-minijeux-arena-ladder-name">{entry.userName}</span>
                                                            <span className="da-minijeux-arena-ladder-sub">
                                                                {ladderGame === 'guesser'
                                                                    ? 'Explorateur'
                                                                    : ladderGame === 'bomb'
                                                                        ? 'Artificier'
                                                                        : 'Artisan'}
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <span className="da-minijeux-arena-ladder-score">
                                                        {entry.bestScore || 0} pts
                                                    </span>
                                                </div>
                                            ))
                                        ) : (
                                            <div className="da-minijeux-arena-ladder-empty">
                                                <Trophy size={36} aria-hidden="true" />
                                                <p className="da-minijeux-arena-kicker">
                                                    {ladderGame === 'atelier'
                                                        ? "L'Atelier attend sa première partie classée (2 joueurs ou plus)..."
                                                        : 'Le Panthéon est encore vide...'}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </section>
                            )}
                        </div>
                    </div>
                )}


                {/* --- ACTIVE SESSION LOBBY --- */}
                {activeSession && activeTab === 'games' && gamePhase === 'idle' && (
                    <div className="absolute inset-0 z-[950] bg-background/80  flex items-center justify-center p-4 md:p-6 overflow-hidden">
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="max-w-6xl w-full h-full md:max-h-full md:aspect-video bg-elevated border border-border rounded-lg md:rounded-lg flex flex-col md:flex-row  overflow-hidden relative"
                        >
                            {/* Lobby Sidebar */}
                            <div className="w-full md:w-80 h-1/2 md:h-full border-b md:border-b-0 md:border-r border-border p-6 md:p-10 bg-background/40 flex flex-col justify-between relative shrink-0">
                                <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-b from-success/5 to-transparent pointer-events-none" />
                                <div className="relative z-10">
                                    <div className="flex items-center gap-3 mb-8">
                                        <div className="w-3 h-3 rounded-full bg-success " />
                                        <h2 className="text-foreground font-bold text-3xl uppercase  leading-none tracking-tight">Salon</h2>
                                    </div>

                                    {!isSoloMode && (
                                        <div className="mb-8">
                                            <span className="text-muted-foreground text-caption font-bold uppercase tracking-[0.2em] block mb-3 pl-1">Invitation</span>
                                            <button
                                                onClick={() => {
                                                    const url = buildGuesserRoomShareUrl(window.location.origin, guildId, activeSession.id);
                                                    navigator.clipboard.writeText(url);
                                                    toast.success("Lien copié !");
                                                }}
                                                className="group flex items-center gap-3 px-5 py-4 rounded-lg bg-surface border border-border hover:bg-elevated hover:border-success/30 transition-all w-full"
                                            >
                                                <Copy size={14} className="text-success" />
                                                <span className="text-muted-foreground font-bold text-caption uppercase truncate">Copié le lien</span>
                                            </button>
                                        </div>
                                    )}

                                    <div className="space-y-6 flex-1 overflow-y-auto pr-2 custom-scrollbar">
                                        <div className="flex flex-wrap gap-2">
                                            <div className="px-4 py-2 bg-success/10 border border-success/20 rounded-xl text-success text-caption font-bold uppercase ">
                                                {isSoloMode ? "Mode Solo" : `${activeSession.participants?.filter((p: any) => !p.isSpectator).length || 0} / 8 Joueurs`}
                                            </div>
                                            <div className="px-4 py-2 bg-info/10 border border-info/20 rounded-xl text-info text-caption font-bold uppercase  flex items-center gap-2">
                                                {(activeSession.gameMode === 'SPECIAL') ? 'Mode Spécial' : 'Mode Normal'}
                                                {(activeSession.gameMode === 'SPECIAL') && <Clock size={10} className="text-info" />}
                                            </div>
                                        </div>
                                        {activeSession.hostId === currentUserId && (
                                            <div className="space-y-6">
                                                <div className="pt-6 border-t border-border">
                                                    <span className="text-muted-foreground text-caption font-bold uppercase tracking-[0.2em] block mb-4 pl-1">Rounds</span>
                                                    <div className="grid grid-cols-4 gap-2">
                                                        {[3, 5, 10, 20].map(r => (
                                                            <button
                                                                key={r}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    socket?.emit("geoguesser:room:settings", { maxRounds: r });
                                                                    setActiveSession({ ...activeSession, maxRounds: r });
                                                                }}
                                                                className={`py-2 rounded-xl text-caption font-bold transition-colors ${activeSession.maxRounds === r ? 'bg-success text-success-foreground' : 'bg-surface text-foreground/70 hover:bg-elevated'}`}
                                                            >
                                                                {r}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                                <div className="pt-6 border-t border-border">
                                                    <span className="text-muted-foreground text-caption font-bold uppercase tracking-[0.2em] block mb-4 pl-1">Mode de Jeu</span>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                const m = 'NORMAL';
                                                                socket?.emit("geoguesser:room:settings", { gameMode: m });
                                                                setActiveSession({ ...activeSession, gameMode: m });
                                                            }}
                                                            className={`py-3 rounded-xl text-caption font-bold uppercase transition-colors ${(!activeSession.gameMode || activeSession.gameMode === 'NORMAL') ? 'bg-info text-info-foreground' : 'bg-surface text-foreground/70 hover:bg-elevated'}`}
                                                        >
                                                            Normal
                                                        </button>
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                const m = 'SPECIAL';
                                                                socket?.emit("geoguesser:room:settings", { gameMode: m });
                                                                setActiveSession({ ...activeSession, gameMode: m });
                                                            }}
                                                            className={`py-3 rounded-xl text-caption font-bold uppercase transition-colors ${activeSession.gameMode === 'SPECIAL' ? 'bg-info text-info-foreground' : 'bg-surface text-foreground/70 hover:bg-elevated'}`}
                                                        >
                                                            Spécial
                                                        </button>
                                                    </div>
                                                    {activeSession.gameMode === 'SPECIAL' && (
                                                        <motion.p
                                                            initial={{ opacity: 0, x: -10 }}
                                                            animate={{ opacity: 1, x: 0 }}
                                                            className="mt-4 text-caption text-warning font-bold uppercase  tracking-[0.2em] pl-1 flex items-center gap-2"
                                                        >
                                                            <Clock size={10} className="animate-bounce" />
                                                            Défi : 10 secondes par round
                                                        </motion.p>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 mt-6">
                                    <button
                                        onClick={handleLeaveSession}
                                        className="flex-1 py-5 rounded-lg bg-danger/10 text-danger font-bold uppercase text-caption  hover:bg-danger hover:text-danger-foreground transition-all border border-danger/10  active:scale-95 flex items-center justify-center gap-2"
                                    >
                                        <LogOut size={14} />
                                        <span>{activeSession.hostId === currentUserId ? 'Dissoudre' : 'Quitter'}</span>
                                    </button>
                                </div>
                            </div>
 
                             {/* Player List */}
                            <div className="flex-1 p-6 lg:p-10 flex flex-col relative bg-background h-full overflow-hidden">
                                <div className="flex flex-col sm:flex-row items-center justify-between mb-6 gap-4 border-b border-border pb-6 shrink-0">
                                    <div className="flex flex-col w-full sm:w-auto">
                                        <h3 className="text-muted-foreground font-bold uppercase text-caption tracking-wide">Participants connectés</h3>
                                        <div className="flex items-center gap-2 mt-1">
                                            <div className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                                            <span className="text-success/60 text-caption font-bold uppercase tracking-wide ">
                                                {activeSession.participants?.filter((p: any) => !p.isSpectator).length || 0} / 8 Places occupées
                                            </span>
                                        </div>
                                    </div>
                                    {((activeSession.hostId === currentUserId) || isSoloMode) && (
                                        <button
                                            onClick={handleStartRoomGame}
                                            disabled={!isSoloMode && (activeSession.participants?.filter((p: any) => !p.isSpectator).length || 0) < 2}
                                            className={cn(
                                                "w-full sm:w-auto px-10 py-4 rounded-lg text-foreground font-bold uppercase text-xs sm:text-sm   transition-all active:scale-95 flex items-center justify-center gap-3 border shrink-0",
                                                (!isSoloMode && (activeSession.participants?.filter((p: any) => !p.isSpectator).length || 0) < 2)
                                                    ? "bg-elevated border-border opacity-50 cursor-not-allowed grayscale"
                                                    : "bg-success border-success hover:-translate-y-1"
                                            )}
                                        >
                                            <Play size={16} fill="currentColor" className="shrink-0" />
                                            <span className="truncate">{(!isSoloMode && (activeSession.participants?.filter((p: any) => !p.isSpectator).length || 0) < 2) ? "Attente de joueurs" : "Lancer l'Épreuve"}</span>
                                        </button>
                                    )}
                                </div>

                                {/* Spectators Section */}
                                {activeSession.participants?.filter((p: any) => p.isSpectator && p.isConnected).length > 0 && (
                                    <div className="mb-8 flex items-center gap-4 bg-success/5 border border-success/20 p-4 rounded-xl animate-in fade-in slide-in-from-top-2 duration-300">
                                        <div className="flex flex-col shrink-0 pr-4 border-r border-success/10">
                                            <span className="text-success font-bold uppercase text-caption tracking-wide mb-0.5 mt-0.5">
                                                En observation
                                            </span>
                                            <span className="text-success/40 text-caption font-bold uppercase  whitespace-nowrap">
                                                {activeSession.participants?.filter((p: any) => p.isSpectator && p.isConnected).length} spectateur(s)
                                            </span>
                                        </div>
                                        <div className="flex items-center -space-x-3 overflow-hidden">
                                            {activeSession.participants?.filter((p: any) => p.isSpectator && p.isConnected).map((s: any) => (
                                                <div 
                                                    key={s.id} 
                                                    className="relative group shrink-0"
                                                    title={`${s.userName} regarde la partie`}
                                                >
                                                    <div className="w-10 h-10 rounded-lg border-2 border-background bg-surface flex items-center justify-center overflow-hidden  hover:-translate-y-1 transition-all z-10 hover:z-20 relative ">
                                                        <MemberAvatar
                                                            src={s.userAvatar}
                                                            name={s.userName}
                                                            fallbackClassName="text-muted-foreground font-bold text-caption uppercase "
                                                        />
                                                        <div className="absolute inset-0 bg-success/10" />
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                        <div className="flex-1 text-right">
                                            <span className="text-success/30 text-caption font-bold uppercase  tracking-tighter">Ils guettent vos faits et gestes...</span>
                                        </div>
                                    </div>
                                )}

                                <div className="flex-1 overflow-y-auto grid grid-cols-2 gap-4 auto-rows-max pr-4 custom-scrollbar">
                                    {activeSession.participants?.filter((p: any) => !p.isSpectator).map((p: any) => (
                                        <motion.div
                                            initial={{ opacity: 0, x: -10 }}
                                            animate={{ opacity: 1, x: 0 }}
                                            key={p.userId}
                                            className="p-6 rounded-lg bg-surface border border-border flex items-center gap-5 hover:bg-surface hover:border-success/30 transition-all group"
                                        >
                                            <div className="w-14 h-14 rounded-lg bg-gradient-to-br from-success/20 to-success/5 flex items-center justify-center border border-success/20 group- transition-transform overflow-hidden">
                                                <MemberAvatar
                                                    src={p.userAvatar}
                                                    name={p.userName}
                                                    fallbackClassName="text-success font-bold text-lg "
                                                />
                                            </div>
                                            <div className="flex flex-col">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-foreground font-bold text-sm uppercase  tracking-tight">{p.userName}</span>
                                                </div>
                                                {p.userId === activeSession.hostId && (
                                                    <span className="text-success text-caption font-bold uppercase tracking-wide mt-1 flex items-center gap-2">
                                                        <Crown size={10} /> Maitre du Salon
                                                    </span>
                                                )}
                                            </div>
                                        </motion.div>
                                    ))}

                                    {(!isSoloMode && Array.from({ length: Math.max(0, 8 - (activeSession.participants?.filter((p: any) => !p.isSpectator).length || 0)) }).map((_, i) => (
                                        <div key={`empty-${i}`} className="p-6 rounded-lg bg-surface border border-dashed border-border flex items-center gap-5 opacity-40">
                                            <div className="w-14 h-14 rounded-lg border border-dashed border-border flex items-center justify-center">
                                                <div className="w-2 h-2 rounded-full bg-surface" />
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="text-muted-foreground font-bold uppercase text-caption tracking-wide ">Libre</span>
                                            </div>
                                        </div>
                                    )))}
                                </div>
 
                                 {/* Mobile Start Button (Sticky at the bottom for accessibility) */}
                                {((activeSession.hostId === currentUserId) || isSoloMode) && (
                                    <div className="md:hidden pt-6 shrink-0 mt-auto border-t border-border">
                                        <button
                                            onClick={handleStartRoomGame}
                                            disabled={!isSoloMode && (activeSession.participants?.filter((p: any) => !p.isSpectator).length || 0) < 2}
                                            className={cn(
                                                "w-full py-5 rounded-lg text-foreground font-bold uppercase text-sm   transition-all active:scale-95 flex items-center justify-center gap-4 border",
                                                (!isSoloMode && (activeSession.participants?.filter((p: any) => !p.isSpectator).length || 0) < 2)
                                                    ? "bg-elevated border-border opacity-50 grayscale cursor-not-allowed"
                                                    : "bg-success border-success"
                                            )}
                                        >
                                            <Play size={20} fill="currentColor" />
                                            <span>Lancer l'Épreuve</span>
                                        </button>
                                    </div>
                                )}
                            </div>
                        </motion.div>
                    </div>
                )}

                {/* #126 : popup « un joueur a quitté » en partie à 2 joueurs (le tour continue) */}
                <AnimatePresence>
                    {playerLeftNotice && (
                        <motion.div
                            initial={{ opacity: 0, y: -16 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -16 }}
                            transition={{ duration: 0.25 }}
                            className="fixed inset-x-0 top-6 z-[2600] flex justify-center px-4 pointer-events-none"
                        >
                            <div className="pointer-events-auto bg-elevated border border-warning/30 rounded-lg px-5 py-4  flex items-center gap-4 max-w-lg w-full">
                                <div className="w-10 h-10 rounded-full bg-warning/15 border border-warning/30 flex items-center justify-center shrink-0">
                                    <Users size={18} className="text-warning" />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-bold text-foreground">
                                        {playerLeftNotice} a quitté la partie
                                    </p>
                                    <p className="text-caption text-muted-foreground mt-0.5">
                                        Le tour en cours continue — les prochaines maps partent quand même.
                                    </p>
                                </div>
                                <button
                                    onClick={() => setPlayerLeftNotice(null)}
                                    className="shrink-0 w-8 h-8 rounded-lg bg-surface text-muted-foreground hover:bg-elevated hover:text-foreground flex items-center justify-center"
                                    aria-label="Fermer"
                                >
                                    <X size={14} />
                                </button>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Countdown Overlay */}
                <AnimatePresence>
                    {gamePhase === 'countdown' && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="absolute inset-0 z-[2500] bg-background/80  flex items-center justify-center"
                        >
                            <motion.div
                                key={timeLeft}
                                initial={{ scale: 0.5, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                exit={{ scale: 1.5, opacity: 0 }}
                                transition={{ duration: 0.5, ease: "backOut" }}
                                className="flex flex-col items-center"
                            >
                                <span className="text-[180px] font-bold  text-success  leading-none">
                                    {timeLeft}
                                </span>
                                <span className="text-muted-foreground font-bold uppercase tracking-wide text-xl mt-4 ">
                                    Préparez-vous
                                </span>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Rules Modal */}
                <AnimatePresence>
                    {showRules && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setShowRules(false)}
                            className="fixed inset-0 z-[3000] bg-background/90  flex items-center justify-center p-8"
                        >
                            <motion.div
                                initial={{ scale: 0.9, y: 30 }}
                                animate={{ scale: 1, y: 0 }}
                                exit={{ scale: 0.9, y: 30 }}
                                onClick={e => e.stopPropagation()}
                                className="max-w-xl w-full bg-elevated border border-border rounded-lg p-12 relative overflow-hidden"
                            >
                                <div className="absolute top-0 right-0 w-32 h-32 bg-info/10 rounded-full  pointer-events-none" />
                                <h2 className="text-foreground font-bold text-4xl uppercase  mb-8 tracking-tighter">Règles du SigilGuesser</h2>
                                <div className="space-y-6">
                                    {[
                                        { t: "Objectif", d: "Trouvez l'emplacement exact de l'image affichée sur la carte." },
                                        { t: "Précision", d: "Plus vous êtes proche du point d'origine, plus vous gagnez de points (max 1000)." },
                                        { t: "Temps", d: "Vous avez un temps limité par round pour valider votre position." },
                                        { t: "Multi-Mondes", d: "Attention ! La cible peut être sur Incarnam, Pandala ou d'autres mondes." }
                                    ].map((rule, i) => (
                                        <div key={i} className="flex gap-5">
                                            <div className="w-8 h-8 rounded-lg bg-info/10 flex items-center justify-center text-info font-bold  shrink-0">
                                                {i + 1}
                                            </div>
                                            <div>
                                                <h4 className="text-foreground font-bold text-xs uppercase  mb-1">{rule.t}</h4>
                                                <p className="text-muted-foreground text-caption font-medium leading-relaxed">{rule.d}</p>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <button
                                    onClick={() => setShowRules(false)}
                                    className="mt-12 w-full py-5 rounded-lg bg-surface text-muted-foreground font-bold uppercase text-xs  hover:bg-elevated hover:text-foreground transition-all border border-border"
                                >
                                    J'ai compris
                                </button>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>


                {/* Perfect Guess Celebration Overlay */}
                <AnimatePresence>
                    {showPerfectCelebration && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="fixed inset-0 z-[2000] pointer-events-none flex items-center justify-center overflow-hidden"
                        >
                            {/* Particles/Confetti */}
                            {Array.from({ length: 20 }).map((_, i) => (
                                <motion.div
                                    key={i}
                                    initial={{ 
                                        x: 0, 
                                        y: 0, 
                                        opacity: 1, 
                                        scale: 0 
                                    }}
                                    animate={{ 
                                        x: ((i % 5) - 2) * 240, 
                                        y: ((i % 4) - 2) * 300, 
                                        opacity: 0, 
                                        scale: (i % 3) + 1,
                                        rotate: i * 18
                                    }}
                                    transition={{ duration: 3, ease: "easeOut" }}
                                    className="absolute w-4 h-4 rounded-sm bg-success "
                                />
                            ))}

                            <motion.div
                                initial={{ scale: 0, rotate: -20, y: 150 }}
                                animate={{ 
                                    scale: [0, 1.25, 1], 
                                    rotate: [20, -5, 0],
                                    y: 0
                                }}
                                exit={{ scale: 0, opacity: 0, y: 100 }}
                                className="bg-elevated/95  border-4 border-success/50 rounded-lg px-24 py-20 flex flex-col items-center gap-10  relative"
                            >
                                {/* Bouton fermer — ferme la célébration immédiatement */}
                                <button
                                    onClick={() => setShowPerfectCelebration(false)}
                                    className="absolute top-5 right-5 z-10 w-12 h-12 rounded-full bg-surface border border-border-strong text-success-foreground flex items-center justify-center hover:bg-success hover:text-success-foreground hover:border-success  active:scale-90 pointer-events-auto transition-all"
                                    title="Fermer"
                                    aria-label="Fermer la célébration"
                                >
                                    <X size={24} />
                                </button>
                                <motion.div
                                    animate={{ 
                                        scale: [1, 1.15, 1],
                                        rotate: [0, 8, -8, 0]
                                    }}
                                    transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
                                    className="w-40 h-40 rounded-full bg-success flex items-center justify-center text-success-foreground "
                                >
                                    <Sparkles size={80} />
                                </motion.div>
                                
                                <div className="text-center">
                                    <h1 className="text-7xl font-bold text-foreground uppercase  tracking-tighter mb-3 ">
                                        MAP EXACTE !
                                    </h1>
                                    <p className="text-success font-bold text-2xl uppercase tracking-wide animate-pulse">
                                        +250 PTS BONUS
                                    </p>
                                </div>

                                <motion.div
                                    animate={{ y: [0, -12, 0] }}
                                    transition={{ repeat: Infinity, duration: 1.5 }}
                                    className="flex items-center gap-4 bg-surface border border-border px-8 py-4 rounded-full "
                                >
                                    <Trophy className="text-warning" size={32} />
                                    <span className="text-foreground font-bold text-2xl  tracking-tight">LE GÉNIE D'AMAKNA</span>
                                </motion.div>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
}

const Sparkles = ({ size }: { size: number }) => (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/></svg>
);

