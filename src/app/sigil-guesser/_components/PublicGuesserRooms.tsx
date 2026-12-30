"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import type { Socket } from "socket.io-client";
import {
    AlertTriangle,
    CheckCircle2,
    Copy,
    Crown,
    Eye,
    Globe2,
    HelpCircle,
    Loader2,
    LogIn,
    LogOut,
    MapPin,
    Play,
    Plus,
    RotateCcw,
    Share2,
    Target,
    Timer,
    Trophy,
    Users,
} from "lucide-react";
import { getSocket } from "@/lib/socket-utils";
import { MiniGameTutorial } from "@/components/games/tutorial/MiniGameTutorial";
import { useMiniGameTutorial } from "@/components/games/tutorial/useMiniGameTutorial";
import {
    buildPublicGuesserRoomShareUrl,
    normalizePublicRoomCode,
} from "@/lib/mini-game-room-link";
import { hasKnownGameCoords } from "@/lib/worldmap-tiles";
import { ensurePublicGuesserGuest } from "@/server/actions/public-guesser-guest-actions";
import type { Dungeon, MapNode, SubArea, WorldData, WorldInfo } from "@/types/worldmap";

const LeafletMapCore = dynamic<any>(() => import("@/components/worldmap/leaflet-map-core"), {
    ssr: false,
    loading: () => (
        <div className="da-guesser-map-loading" role="status">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            <span>Chargement de la carte…</span>
        </div>
    ),
});

const NORMAL_WORLD_ID = 1;
const SPECIAL_EXCLUDED_WORLDS = new Set([1, 3, 19, 29]);
const EMPTY_DUNGEONS_BY_MAP = new Map<number, unknown[]>();
const ROUND_OPTIONS = [3, 5, 10] as const;
const TIME_OPTIONS = [10, 30, 60] as const;

type GameMode = "NORMAL" | "SPECIAL";
type ServerState = "LOBBY" | "COUNTDOWN" | "IN_PROGRESS" | "RESULT" | "FINISHED";

interface RoomParticipant {
    userId: string;
    userName: string;
    userAvatar?: string;
    score: number;
    hasGuessed: boolean;
    isConnected: boolean;
    isSpectator: boolean;
    lastGuess:
        | null
        | {
              hidden?: boolean;
              x?: number;
              y?: number;
              worldId?: number;
              mapId?: number;
              distance?: number;
              score?: number;
          };
}

interface PublicRoomState {
    id: string;
    scope?: string;
    state: ServerState;
    hostId?: string | null;
    youUserId?: string;
    currentRound: number;
    maxRounds: number;
    timePerRound: number;
    timeLeft: number;
    gameMode: GameMode;
    currentMapId?: number;
    currentMapToken?: string;
    /** Monde de la carte cible, exposé uniquement en mode SPECIAL (jamais le mapId). */
    currentWorldId?: number;
    participants: RoomParticipant[];
}

interface GuessPosition {
    x: number;
    y: number;
}

interface PublicMapPayload {
    maps?: MapNode[];
    subareas?: SubArea[];
    dungeons?: Dungeon[];
    worlds?: WorldInfo[];
}

type TileStatus = "idle" | "loading" | "ready" | "error";

function localizedName(value: unknown): string | null {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        const fr = record.fr;
        const en = record.en;
        if (typeof fr === "string" && fr.trim()) return fr.trim();
        if (typeof en === "string" && en.trim()) return en.trim();
    }
    return null;
}

export function PublicGuesserRooms({ onGameFinished }: { onGameFinished?: () => void }) {
    const tutorial = useMiniGameTutorial({
        gameId: "guesser",
        viewerKey: "guest",
        canAutoOpen: false,
    });
    const [pseudoInput, setPseudoInput] = useState("");
    const [joinCodeInput, setJoinCodeInput] = useState("");
    const [spectatorInput, setSpectatorInput] = useState(false);
    const [busy, setBusy] = useState(false);
    const [connected, setConnected] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [roomState, setRoomState] = useState<PublicRoomState | null>(null);

    const [worldMap, setWorldMap] = useState<WorldData | null>(null);
    const [mapLoading, setMapLoading] = useState(true);
    const [mapError, setMapError] = useState<string | null>(null);
    const [mapReloadKey, setMapReloadKey] = useState(0);
    const [selectedWorldId, setSelectedWorldId] = useState<number>(NORMAL_WORLD_ID);
    const [selectedGuess, setSelectedGuess] = useState<GuessPosition | null>(null);
    const [tileStatus, setTileStatus] = useState<TileStatus>("idle");
    const [tileAttempt, setTileAttempt] = useState(0);

    const socketRef = useRef<Socket | null>(null);
    const autoJoinRef = useRef(false);
    const previousServerStateRef = useRef<string | null>(null);

    // Données de la carte (mêmes fichiers publics que le mode solo).
    useEffect(() => {
        let active = true;
        async function load() {
            setMapLoading(true);
            setMapError(null);
            try {
                const [resMap, resWorlds] = await Promise.all([
                    fetch("/game-data/worldmap.json", { cache: "no-cache" }),
                    fetch("/game-data/worlds.json", { cache: "no-cache" }),
                ]);
                if (!resMap.ok || !resWorlds.ok) throw new Error("worldmap");
                const mapJson = (await resMap.json()) as PublicMapPayload;
                const worldsJson = (await resWorlds.json()) as unknown;
                if (!active) return;
                const worlds = Array.isArray(worldsJson)
                    ? (worldsJson as WorldInfo[])
                    : Array.isArray(mapJson.worlds)
                      ? mapJson.worlds
                      : [];
                setWorldMap({
                    maps: Array.isArray(mapJson.maps) ? mapJson.maps : [],
                    subareas: Array.isArray(mapJson.subareas) ? mapJson.subareas : [],
                    dungeons: Array.isArray(mapJson.dungeons) ? mapJson.dungeons : [],
                    worlds,
                });
            } catch {
                if (active) {
                    setMapError(
                        "Impossible de charger la carte du monde. Vérifie ta connexion puis réessaie.",
                    );
                }
            } finally {
                if (active) setMapLoading(false);
            }
        }
        void load();
        return () => {
            active = false;
        };
    }, [mapReloadKey]);

    const connectSocket = useCallback((): Socket => {
        if (socketRef.current) {
            if (!socketRef.current.connected) socketRef.current.connect();
            return socketRef.current;
        }
        const socket = getSocket();
        socket.on("connect", () => {
            setConnected(true);
            setError(null);
        });
        socket.on("disconnect", () => {
            setConnected(false);
            setError("Connexion temps réel perdue. Recharge la page ou réessaie.");
        });
        socket.on("connect_error", () => {
            setConnected(false);
            setBusy(false);
            setError("Connexion temps réel impossible. Vérifie ta connexion puis réessaie.");
        });
        socket.on("geoguesser:state:sync", (raw: unknown) => {
            if (!raw || typeof raw !== "object") return;
            const incoming = raw as PublicRoomState;
            if (incoming.scope !== "public" || typeof incoming.id !== "string") return;
            setRoomState(incoming);
            setBusy(false);
            setError(null);
        });
        socket.on("geoguesser:room:joined", (raw: unknown) => {
            if (!raw || typeof raw !== "object") return;
            const payload = raw as { roomId?: string; scope?: string };
            if (payload.scope !== "public") return;
            setBusy(false);
            setError(null);
        });
        socket.on("geoguesser:error", (raw: unknown) => {
            const message =
                raw && typeof raw === "object" && typeof (raw as { message?: unknown }).message === "string"
                    ? (raw as { message: string }).message
                    : "Action refusée par le serveur.";
            setError(message);
            setBusy(false);
        });
        socketRef.current = socket;
        if (!socket.connected) socket.connect();
        return socket;
    }, []);

    useEffect(() => {
        return () => {
            socketRef.current?.disconnect();
            socketRef.current = null;
        };
    }, []);

    const ensureGuest = useCallback(async (requestedPseudo: string) => {
        const trimmed = requestedPseudo.trim();
        const response = await ensurePublicGuesserGuest(trimmed.length > 0 ? trimmed : null);
        if ("error" in response) {
            return { ok: false as const, error: response.error };
        }
        setPseudoInput(response.pseudo);
        return { ok: true as const, pseudo: response.pseudo };
    }, []);

    const handleCreate = useCallback(async () => {
        if (busy) return;
        setBusy(true);
        setError(null);
        setNotice(null);
        try {
            const guest = await ensureGuest(pseudoInput);
            if (!guest.ok) {
                setError(guest.error);
                setBusy(false);
                return;
            }
            const socket = connectSocket();
            socket.emit("geoguesser:public:create", {
                maxRounds: 5,
                timePerRound: 30,
                gameMode: "NORMAL",
            });
        } catch {
            setError("Impossible de créer le salon public. Réessaie dans un instant.");
            setBusy(false);
        }
    }, [busy, connectSocket, ensureGuest, pseudoInput]);

    const handleJoin = useCallback(
        async (rawCode?: string, spectatorOverride?: boolean) => {
            if (busy) return;
            setBusy(true);
            setError(null);
            setNotice(null);
            const roomId = normalizePublicRoomCode(rawCode ?? joinCodeInput);
            if (!roomId) {
                setError("Code de salon public invalide (exemple : ABC123).");
                setBusy(false);
                return;
            }
            try {
                const guest = await ensureGuest(pseudoInput);
                if (!guest.ok) {
                    setError(guest.error);
                    setBusy(false);
                    return;
                }
                const socket = connectSocket();
                socket.emit("geoguesser:room:join", {
                    roomId,
                    isSpectator: spectatorOverride ?? spectatorInput,
                });
            } catch {
                setError("Impossible de rejoindre le salon public. Réessaie dans un instant.");
                setBusy(false);
            }
        },
        [busy, connectSocket, ensureGuest, joinCodeInput, pseudoInput, spectatorInput],
    );

    // Lien direct `?room=public:<CODE>&spectate=true`.
    useEffect(() => {
        if (autoJoinRef.current) return;
        autoJoinRef.current = true;
        if (typeof window === "undefined") return;
        const params = new URLSearchParams(window.location.search);
        const rawRoom = params.get("room");
        if (!rawRoom) return;
        const roomId = normalizePublicRoomCode(rawRoom);
        if (!roomId) return;
        const spectate = params.get("spectate") === "true" || params.get("spectate") === "1";
        setJoinCodeInput(roomId.replace(/^public:/, ""));
        setSpectatorInput(spectate);
        void handleJoin(roomId, spectate);
    }, [handleJoin]);

    useEffect(() => {
        const serverState = roomState?.state ?? null;
        if (serverState === "FINISHED" && previousServerStateRef.current !== "FINISHED") {
            onGameFinished?.();
        }
        previousServerStateRef.current = serverState;
    }, [onGameFinished, roomState?.state]);

    useEffect(() => {
        setSelectedGuess(null);
        setTileStatus("idle");
        setTileAttempt(0);
    }, [roomState?.currentMapToken, roomState?.currentRound]);

    const worlds = useMemo(() => worldMap?.worlds ?? [], [worldMap?.worlds]);
    const allMaps = useMemo(() => worldMap?.maps ?? [], [worldMap?.maps]);
    const specialWorlds = useMemo(() => {
        const idsWithMaps = new Set<number>();
        allMaps.forEach((map) => {
            if (map.outdoor && !SPECIAL_EXCLUDED_WORLDS.has(map.worldMap)) {
                idsWithMaps.add(map.worldMap);
            }
        });
        return worlds.filter((world) => idsWithMaps.has(world.id));
    }, [allMaps, worlds]);

    const gameMode = roomState?.gameMode ?? "NORMAL";

    // En Spécial, le serveur révèle le monde de la carte cible (jamais le mapId).
    const specialServerWorldId = (() => {
        if (!roomState || roomState.gameMode !== "SPECIAL") return null;
        if (roomState.state !== "IN_PROGRESS" && roomState.state !== "RESULT") return null;
        const worldId = Number(roomState.currentWorldId);
        return Number.isSafeInteger(worldId) && worldId > 0 ? worldId : null;
    })();

    // On le sélectionne directement au début de chaque manche et on remet le guess à zéro.
    useEffect(() => {
        if (specialServerWorldId === null) return;
        setSelectedWorldId(specialServerWorldId);
        setSelectedGuess(null);
    }, [specialServerWorldId, roomState?.currentRound, roomState?.currentMapToken]);

    useEffect(() => {
        if (gameMode === "NORMAL") {
            if (selectedWorldId !== NORMAL_WORLD_ID) setSelectedWorldId(NORMAL_WORLD_ID);
            return;
        }
        if (
            specialWorlds.length > 0 &&
            !specialWorlds.some((world) => world.id === selectedWorldId)
        ) {
            setSelectedWorldId(specialWorlds[0].id);
        }
    }, [gameMode, selectedWorldId, specialWorlds]);

    const activeWorld = useMemo(
        () => worlds.find((world) => world.id === selectedWorldId) ?? null,
        [selectedWorldId, worlds],
    );
    const selectedWorldLabel = useMemo(() => {
        const world = worlds.find((item) => item.id === selectedWorldId);
        return localizedName(world?.name) ?? `Monde ${selectedWorldId}`;
    }, [selectedWorldId, worlds]);

    const activeMaps = useMemo(() => {
        const dungeonMapIds = new Set<number>();
        (worldMap?.dungeons ?? []).forEach((dungeon) => {
            const mapId = dungeon.mapId || dungeon.entranceMapId;
            if (typeof mapId === "number" && mapId > 0) dungeonMapIds.add(mapId);
        });
        return allMaps.filter((map) => {
            if (map.worldMap !== selectedWorldId) return false;
            if (map.outdoor === false && !dungeonMapIds.has(map.id)) return false;
            return true;
        });
    }, [allMaps, selectedWorldId, worldMap?.dungeons]);

    const mapsByCoords = useMemo(() => {
        const index = new Map<string, MapNode>();
        activeMaps.forEach((map) => {
            if (!hasKnownGameCoords(map)) return;
            const key = `${map.x},${map.y}`;
            const current = index.get(key);
            if (!current) {
                index.set(key, map);
                return;
            }
            const better =
                (map.outdoor && !current.outdoor) ||
                (map.outdoor === current.outdoor && map.id < current.id);
            if (better) index.set(key, map);
        });
        return index;
    }, [activeMaps]);

    const mapsBySubAreaId = useMemo(() => {
        const index = new Map<number, MapNode[]>();
        activeMaps.forEach((map) => {
            const list = index.get(map.subAreaId);
            if (list) list.push(map);
            else index.set(map.subAreaId, [map]);
        });
        return index;
    }, [activeMaps]);

    const subAreasById = useMemo(() => {
        const index = new Map<number, SubArea>();
        (worldMap?.subareas ?? []).forEach((subArea) => index.set(subArea.id, subArea));
        return index;
    }, [worldMap?.subareas]);

    const me = useMemo(
        () =>
            roomState?.participants.find(
                (participant) => participant.userId === roomState.youUserId,
            ) ?? null,
        [roomState?.participants, roomState?.youUserId],
    );
    const isHost = Boolean(
        roomState?.youUserId && roomState?.hostId && roomState.hostId === roomState.youUserId,
    );
    const isSpectator = Boolean(me?.isSpectator);
    const hasGuessed = Boolean(me?.hasGuessed);
    const players = useMemo(
        () => (roomState?.participants ?? []).filter((participant) => participant.isConnected),
        [roomState?.participants],
    );

    const shareUrl = useMemo(() => {
        if (!roomState?.id || typeof window === "undefined") return "";
        try {
            return buildPublicGuesserRoomShareUrl(window.location.origin, roomState.id);
        } catch {
            return "";
        }
    }, [roomState?.id]);

    const handleLeave = useCallback(() => {
        socketRef.current?.emit("geoguesser:room:leave");
        setRoomState(null);
        setSelectedGuess(null);
        setSelectedWorldId(NORMAL_WORLD_ID);
        setTileStatus("idle");
        setTileAttempt(0);
        setBusy(false);
        setError(null);
        setNotice("Tu as quitté le salon public.");
    }, []);

    const handleCopyShare = useCallback(async () => {
        if (!shareUrl) return;
        try {
            await navigator.clipboard.writeText(shareUrl);
            setNotice("Lien du salon copié.");
        } catch {
            setNotice("Copie impossible : sélectionne le lien pour le copier.");
        }
    }, [shareUrl]);

    const handleMapSelect = useCallback(
        (position: { x?: unknown; y?: unknown } | null) => {
            if (!roomState || roomState.state !== "IN_PROGRESS" || hasGuessed || isSpectator) {
                return;
            }
            if (
                !position ||
                typeof position.x !== "number" ||
                typeof position.y !== "number" ||
                !Number.isFinite(position.x) ||
                !Number.isFinite(position.y)
            ) {
                setSelectedGuess(null);
                return;
            }
            setSelectedGuess({
                x: Math.trunc(position.x),
                y: Math.trunc(position.y),
            });
        },
        [hasGuessed, isSpectator, roomState],
    );

    const submitGuess = useCallback(() => {
        if (!roomState || roomState.state !== "IN_PROGRESS" || isSpectator) return;
        if (!selectedGuess || hasGuessed) return;
        const worldId = roomState.gameMode === "NORMAL" ? NORMAL_WORLD_ID : selectedWorldId;
        socketRef.current?.emit("geoguesser:guess:submit", {
            x: selectedGuess.x,
            y: selectedGuess.y,
            worldId,
        });
    }, [hasGuessed, isSpectator, roomState, selectedGuess, selectedWorldId]);

    const emitSettings = useCallback((patch: Partial<Pick<PublicRoomState, "maxRounds" | "timePerRound" | "gameMode">>) => {
        socketRef.current?.emit("geoguesser:room:settings", patch);
    }, []);

    const startGame = useCallback(() => {
        const room = roomState;
        if (!room) return;
        socketRef.current?.emit("geoguesser:game:start", {
            maxRounds: room.maxRounds,
            timePerRound: room.timePerRound,
            gameMode: room.gameMode,
        });
    }, [roomState]);

    const nextRound = useCallback(() => {
        socketRef.current?.emit("geoguesser:game:next-round");
    }, []);

    const serverState = roomState?.state ?? null;
    const phase: "idle" | ServerState = serverState ?? "idle";
    const token = roomState?.currentMapToken ?? null;
    const roundTimeSeconds =
        gameMode === "SPECIAL" ? 10 : (roomState?.timePerRound ?? 30);
    const timeLeft = roomState?.timeLeft ?? 0;
    const timerPercent = Math.max(
        0,
        Math.min(100, roundTimeSeconds > 0 ? (timeLeft / roundTimeSeconds) * 100 : 0),
    );

    const targetMap = useMemo(() => {
        if (serverState !== "RESULT" || !roomState?.currentMapId) return null;
        return allMaps.find((map) => map.id === roomState.currentMapId) ?? null;
    }, [allMaps, roomState?.currentMapId, serverState]);

    const targetZoneName = useMemo(() => {
        if (!targetMap) return null;
        const subArea = subAreasById.get(targetMap.subAreaId);
        return localizedName(subArea?.name);
    }, [subAreasById, targetMap]);

    const showGameBoard =
        (phase === "IN_PROGRESS" || phase === "RESULT") && worldMap !== null && activeWorld !== null;

    const ownGuessForMap = useMemo(() => {
        if (serverState !== "RESULT" || !me?.lastGuess || me.lastGuess.hidden) return null;
        if (typeof me.lastGuess.x !== "number" || typeof me.lastGuess.y !== "number") return null;
        return {
            x: me.lastGuess.x,
            y: me.lastGuess.y,
            worldId: me.lastGuess.worldId ?? NORMAL_WORLD_ID,
            distance: me.lastGuess.distance ?? 0,
        };
    }, [me?.lastGuess, serverState]);

    const mapGuessResult = useMemo(() => {
        if (phase !== "RESULT" || !targetMap) return null;
        return {
            target: {
                x: targetMap.x,
                y: targetMap.y,
                worldMap: targetMap.worldMap,
                worldId: targetMap.worldMap,
            },
            guess: ownGuessForMap,
        };
    }, [ownGuessForMap, phase, targetMap]);

    const sortedFinalPlayers = useMemo(
        () =>
            [...players]
                .filter((participant) => !participant.isSpectator)
                .sort((a, b) => b.score - a.score || a.userName.localeCompare(b.userName)),
        [players],
    );

    return (
        <div className="da-guesser-panel da-guesser-rooms" aria-labelledby="guesser-rooms-titre">
            <div className="da-guesser-room-head">
                <div className="min-w-0 space-y-1">
                    <p className="da-worldmap-kicker">Salons publics</p>
                    <h3 id="guesser-rooms-titre" className="da-worldmap-section-title">
                        Créer ou rejoindre un salon
                    </h3>
                    <p className="da-worldmap-note">
                        Parties publiques sans compte. L'hôte est choisi côté serveur, la carte
                        cible reste scellée pendant la manche et le chronomètre est géré par le
                        serveur.
                    </p>
                </div>
                <div className="da-guesser-room-head-actions">
                    {roomState && (
                        <span className="da-guesser-chip">
                            <Users className="h-4 w-4" aria-hidden="true" />
                            {players.filter((participant) => !participant.isSpectator).length} / 8
                        </span>
                    )}
                    <button
                        type="button"
                        className="da-map-cta da-guesser-help"
                        onClick={tutorial.openTutorial}
                        title="Ouvrir le tutoriel Sigil-Guesser"
                    >
                        <HelpCircle className="h-4 w-4" aria-hidden="true" />
                        Comment jouer ?
                    </button>
                </div>
            </div>

            <p className="sr-only" role="status" aria-live="polite">
                {error ??
                    notice ??
                    (roomState
                        ? `Salon ${roomState.id}, état ${roomState.state}, round ${roomState.currentRound} sur ${roomState.maxRounds}.`
                        : "Aucun salon public en cours.")}
            </p>

            {error && (
                <p className="da-guesser-error" role="alert">
                    {error}
                </p>
            )}
            {notice && !error && <p className="da-worldmap-note">{notice}</p>}

            {phase === "idle" && (
                <div className="da-guesser-room-form">
                    <label className="da-guesser-field">
                        <span className="da-worldmap-kicker">Pseudo public (optionnel)</span>
                        <input
                            type="text"
                            className="da-guesser-input"
                            value={pseudoInput}
                            onChange={(event) => setPseudoInput(event.target.value)}
                            maxLength={20}
                            minLength={3}
                            placeholder="Joueur-AB12"
                            autoComplete="off"
                            spellCheck={false}
                            disabled={busy}
                        />
                        <span className="da-worldmap-note">
                            3 à 20 caractères, lettres/chiffres/espaces/tirets. Pas de donnée
                            personnelle, pas de pseudo réservé.
                        </span>
                    </label>

                    <div className="da-guesser-room-actions">
                        <button
                            type="button"
                            className="da-map-cta"
                            data-variant="main"
                            onClick={() => void handleCreate()}
                            disabled={busy || mapLoading}
                        >
                            {busy ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                                <Plus className="h-4 w-4" aria-hidden="true" />
                            )}
                            Créer un salon public
                        </button>
                    </div>

                    <div className="da-guesser-room-join">
                        <label className="da-guesser-field">
                            <span className="da-worldmap-kicker">Code du salon</span>
                            <input
                                type="text"
                                className="da-guesser-input"
                                value={joinCodeInput}
                                onChange={(event) => setJoinCodeInput(event.target.value)}
                                placeholder="ABC123"
                                maxLength={24}
                                autoComplete="off"
                                spellCheck={false}
                                disabled={busy}
                            />
                        </label>
                        <label className="da-guesser-checkbox">
                            <input
                                type="checkbox"
                                checked={spectatorInput}
                                onChange={(event) => setSpectatorInput(event.target.checked)}
                                disabled={busy}
                            />
                            <span>
                                <Eye className="h-4 w-4" aria-hidden="true" />
                                Rejoindre comme spectateur
                            </span>
                        </label>
                        <button
                            type="button"
                            className="da-map-cta"
                            onClick={() => void handleJoin()}
                            disabled={busy || mapLoading}
                        >
                            <LogIn className="h-4 w-4" aria-hidden="true" />
                            Rejoindre le salon
                        </button>
                    </div>

                    <p className="da-worldmap-note">
                        Le cookie invité est httpOnly, chiffré et anonyme : il ne contient ni e-mail,
                        ni identifiant Discord, ni adresse IP. Les scores des salons publics à
                        plusieurs alimentent le classement public pendant 90 jours.
                    </p>
                </div>
            )}

            {phase !== "idle" && roomState && (
                <div className="da-guesser-room-active">
                    <div className="da-guesser-room-bar da-guesser-room-bar-sticky">
                        <span className="da-guesser-room-code" aria-label="Code du salon public">
                            {roomState.id}
                        </span>
                        {shareUrl && (
                            <div className="da-guesser-share">
                                <input
                                    type="text"
                                    className="da-guesser-input da-guesser-share-input"
                                    value={shareUrl}
                                    readOnly
                                    aria-label="Lien de partage du salon"
                                    onFocus={(event) => event.currentTarget.select()}
                                />
                                <button
                                    type="button"
                                    className="da-map-cta"
                                    onClick={() => void handleCopyShare()}
                                >
                                    <Copy className="h-4 w-4" aria-hidden="true" />
                                    Copier
                                </button>
                            </div>
                        )}
                        <div className="da-guesser-room-bar-actions">
                            <button
                                type="button"
                                className="da-map-cta da-guesser-help"
                                onClick={tutorial.openTutorial}
                                title="Comment jouer ?"
                                aria-label="Comment jouer ?"
                            >
                                <HelpCircle className="h-4 w-4" aria-hidden="true" />
                                <span className="da-guesser-help-label">Aide</span>
                            </button>
                            <button
                                type="button"
                                className="da-map-cta da-guesser-quit"
                                onClick={handleLeave}
                                title="Quitter la partie et revenir aux salons publics"
                            >
                                <LogOut className="h-4 w-4" aria-hidden="true" />
                                Quitter la partie
                            </button>
                        </div>
                    </div>

                    {!connected && (
                        <p className="da-guesser-error" role="alert">
                            Connexion temps réel interrompue.
                        </p>
                    )}

                    <div className="da-guesser-status">
                        <span className="da-guesser-chip">
                            <Users className="h-4 w-4" aria-hidden="true" />
                            {roomState.gameMode === "SPECIAL" ? "Spécial" : "Normal"}
                        </span>
                        <span className="da-guesser-chip">
                            <MapPin className="h-4 w-4" aria-hidden="true" />
                            Round {Math.max(1, roomState.currentRound)} / {roomState.maxRounds}
                        </span>
                        {(phase === "IN_PROGRESS" || phase === "RESULT") && (
                            <span
                                className="da-guesser-chip"
                                data-tone={
                                    phase === "IN_PROGRESS" && timeLeft <= 5 ? "warn" : undefined
                                }
                                role="timer"
                                aria-label={`Temps restant : ${timeLeft} secondes`}
                            >
                                <Timer className="h-4 w-4" aria-hidden="true" />
                                {phase === "IN_PROGRESS" ? `${timeLeft} s` : "—"}
                            </span>
                        )}
                        {me && !isSpectator && (
                            <span className="da-guesser-chip">
                                <Trophy className="h-4 w-4" aria-hidden="true" />
                                {me.score} pts
                            </span>
                        )}
                        {isSpectator && (
                            <span className="da-guesser-chip">
                                <Eye className="h-4 w-4" aria-hidden="true" />
                                Spectateur
                            </span>
                        )}
                    </div>

                    {(phase === "LOBBY" || phase === "COUNTDOWN") && (
                        <div className="da-guesser-lobby">
                            <ul className="da-guesser-room-players" aria-label="Participants du salon">
                                {roomState.participants.map((participant) => (
                                    <li
                                        key={participant.userId}
                                        className="da-guesser-room-player"
                                    >
                                        <span className="da-guesser-room-player-name">
                                            {participant.userId === roomState.hostId && (
                                                <Crown
                                                    className="h-4 w-4"
                                                    aria-hidden="true"
                                                />
                                            )}
                                            {participant.userName}
                                        </span>
                                        <span className="da-worldmap-note">
                                            {participant.isSpectator
                                                ? "Spectateur"
                                                : participant.userId === roomState.hostId
                                                  ? "Hôte"
                                                  : "Joueur"}
                                            {!participant.isConnected ? " · déconnecté" : ""}
                                        </span>
                                    </li>
                                ))}
                            </ul>

                            {isHost && phase === "LOBBY" && (
                                <div className="da-guesser-room-settings">
                                    <label className="da-guesser-field">
                                        <span className="da-worldmap-kicker">Mode</span>
                                        <select
                                            className="da-guesser-world-select"
                                            value={roomState.gameMode}
                                            onChange={(event) =>
                                                emitSettings({
                                                    gameMode: event.target.value as GameMode,
                                                })
                                            }
                                        >
                                            <option value="NORMAL">Normal · 30 s</option>
                                            <option value="SPECIAL">Spécial · 10 s</option>
                                        </select>
                                    </label>
                                    <label className="da-guesser-field">
                                        <span className="da-worldmap-kicker">Manches</span>
                                        <select
                                            className="da-guesser-world-select"
                                            value={roomState.maxRounds}
                                            onChange={(event) =>
                                                emitSettings({
                                                    maxRounds: Number(event.target.value),
                                                })
                                            }
                                        >
                                            {ROUND_OPTIONS.map((rounds) => (
                                                <option key={rounds} value={rounds}>
                                                    {rounds} manches
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="da-guesser-field">
                                        <span className="da-worldmap-kicker">Temps par manche</span>
                                        <select
                                            className="da-guesser-world-select"
                                            value={roomState.timePerRound}
                                            onChange={(event) =>
                                                emitSettings({
                                                    timePerRound: Number(event.target.value),
                                                })
                                            }
                                        >
                                            {TIME_OPTIONS.map((seconds) => (
                                                <option key={seconds} value={seconds}>
                                                    {seconds} s
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                </div>
                            )}

                            {phase === "COUNTDOWN" ? (
                                <p className="da-worldmap-lead" role="status">
                                    La partie démarre dans {Math.max(0, timeLeft)} s…
                                </p>
                            ) : isHost ? (
                                <div className="da-guesser-actions">
                                    <button
                                        type="button"
                                        className="da-map-cta"
                                        data-variant="main"
                                        onClick={startGame}
                                        disabled={busy}
                                    >
                                        <Play className="h-4 w-4" aria-hidden="true" />
                                        Lancer la partie
                                    </button>
                                </div>
                            ) : (
                                <p className="da-worldmap-note">
                                    En attente du lancement par l'hôte
                                    {roomState.hostId
                                        ? ` (${roomState.participants.find((participant) => participant.userId === roomState.hostId)?.userName ?? "hôte"})`
                                        : ""}
                                    .
                                </p>
                            )}
                        </div>
                    )}

                    {showGameBoard && (
                        <div className="da-guesser-board">
                            <div className="da-guesser-panel">
                                {phase === "IN_PROGRESS" && token && (
                                    <>
                                        <div className="da-guesser-tile-frame">
                                            {tileStatus === "error" ? (
                                                <div
                                                    className="da-guesser-tile-fallback"
                                                    role="alert"
                                                >
                                                    <AlertTriangle
                                                        className="h-5 w-5"
                                                        aria-hidden="true"
                                                    />
                                                    <p className="da-guesser-error">
                                                        Impossible de charger la tuile HD de ce round.
                                                    </p>
                                                    <div className="da-guesser-actions">
                                                        <button
                                                            type="button"
                                                            className="da-map-cta"
                                                            data-variant="main"
                                                            onClick={() => {
                                                                setTileStatus("loading");
                                                                setTileAttempt(
                                                                    (attempt) => attempt + 1,
                                                                );
                                                            }}
                                                        >
                                                            <RotateCcw
                                                                className="h-4 w-4"
                                                                aria-hidden="true"
                                                            />
                                                            Réessayer la tuile
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <>
                                                    <Image
                                                        key={`${token}-${tileAttempt}`}
                                                        src={`/api/games/geoguesser/round/${token}`}
                                                        alt="Tuile HD du round à localiser sur la carte"
                                                        width={900}
                                                        height={563}
                                                        unoptimized
                                                        priority
                                                        className="da-guesser-tile-img"
                                                        onLoad={() => setTileStatus("ready")}
                                                        onError={() => setTileStatus("error")}
                                                    />
                                                    {tileStatus === "loading" && (
                                                        <p
                                                            className="da-guesser-tile-loading"
                                                            role="status"
                                                        >
                                                            Chargement de la tuile HD…
                                                        </p>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                        <div
                                            className="da-guesser-timerbar"
                                            role="progressbar"
                                            aria-label="Temps restant dans le round"
                                            aria-valuemin={0}
                                            aria-valuemax={roundTimeSeconds}
                                            aria-valuenow={timeLeft}
                                        >
                                            <span
                                                className="da-guesser-timerfill"
                                                style={{ width: `${timerPercent}%` }}
                                            />
                                        </div>
                                        <p className="da-worldmap-note">
                                            {isSpectator
                                                ? "Mode spectateur : observe la partie en direct."
                                                : hasGuessed
                                                  ? "Position envoyée. En attente des autres joueurs…"
                                                  : "Clique sur la carte pour placer ta position puis valide avant la fin du chronomètre."}
                                        </p>
                                    </>
                                )}

                                {phase === "RESULT" && (
                                    <>
                                        <p className="da-worldmap-kicker">
                                            Round {roomState.currentRound} terminé
                                        </p>
                                        <h4 className="da-worldmap-section-title">
                                            {targetMap
                                                ? targetZoneName ?? "Solution du round"
                                                : "Résultat du round"}
                                        </h4>
                                        {targetMap && (
                                            <p className="da-guesser-coords">
                                                Solution : ({targetMap.x}, {targetMap.y})
                                            </p>
                                        )}
                                        <ul
                                            className="da-guesser-room-players"
                                            aria-label="Scores après le round"
                                        >
                                            {sortedFinalPlayers.map((participant) => (
                                                <li
                                                    key={participant.userId}
                                                    className="da-guesser-room-player"
                                                >
                                                    <span className="da-guesser-room-player-name">
                                                        {participant.userName}
                                                    </span>
                                                    <span className="da-guesser-ladder-score">
                                                        {participant.score} pts
                                                        {participant.lastGuess &&
                                                        !participant.lastGuess.hidden &&
                                                        typeof participant.lastGuess.score ===
                                                            "number" ? (
                                                            <span className="da-worldmap-note">
                                                                {" "}
                                                                (+
                                                                {
                                                                    participant.lastGuess
                                                                        .score
                                                                }
                                                                )
                                                            </span>
                                                        ) : null}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                        {isHost ? (
                                            <div className="da-guesser-actions">
                                                <button
                                                    type="button"
                                                    className="da-map-cta"
                                                    data-variant="main"
                                                    onClick={nextRound}
                                                >
                                                    <CheckCircle2
                                                        className="h-4 w-4"
                                                        aria-hidden="true"
                                                    />
                                                    {roomState.currentRound >= roomState.maxRounds
                                                        ? "Voir le classement final"
                                                        : "Manche suivante"}
                                                </button>
                                            </div>
                                        ) : (
                                            <p className="da-worldmap-note">
                                                En attente de l'hôte pour continuer.
                                            </p>
                                        )}
                                    </>
                                )}
                            </div>

                            <div className="da-guesser-panel da-guesser-map-panel">
                                {gameMode === "SPECIAL" &&
                                    (phase === "IN_PROGRESS" || phase === "RESULT") && (
                                        <div
                                            className="da-guesser-world-picker da-guesser-world-readonly"
                                            role="status"
                                            aria-label={`Monde de la carte : ${selectedWorldLabel}`}
                                        >
                                            <span className="da-worldmap-kicker">
                                                <Globe2 className="h-4 w-4" aria-hidden="true" />
                                                {phase === "RESULT"
                                                    ? "Monde de la solution"
                                                    : "Monde fourni automatiquement"}
                                            </span>
                                            <strong className="da-guesser-world-readonly-name">
                                                Monde de la carte : {selectedWorldLabel}
                                            </strong>
                                        </div>
                                    )}
                                <div className="da-guesser-map">
                                    <LeafletMapCore
                                        key={`${roomState.currentRound}-${phase}-${selectedWorldId}`}
                                        activeWorld={activeWorld}
                                        selectedWorldId={selectedWorldId}
                                        activeMaps={activeMaps}
                                        mapsByCoords={mapsByCoords}
                                        subAreasById={subAreasById}
                                        dungeonsByMapId={EMPTY_DUNGEONS_BY_MAP}
                                        groupedDungeons={[]}
                                        showDebugGrid={false}
                                        showGameOverlays={phase === "RESULT"}
                                        guessResult={mapGuessResult}
                                        selectedPosition={
                                            phase === "RESULT" ? null : selectedGuess
                                                ? {
                                                      x: selectedGuess.x,
                                                      y: selectedGuess.y,
                                                      displayX: selectedGuess.x,
                                                      displayY: selectedGuess.y,
                                                  }
                                                : null
                                        }
                                        setSelectedPosition={handleMapSelect}
                                        setSelectedDungeon={() => {}}
                                        mapsBySubAreaId={mapsBySubAreaId}
                                        isMiniMap={true}
                                        hideUI={false}
                                        interactive={
                                            phase === "RESULT" ||
                                            (phase === "IN_PROGRESS" &&
                                                !isSpectator &&
                                                !hasGuessed)
                                        }
                                        isSpectator={phase !== "IN_PROGRESS" || isSpectator}
                                        participants={undefined}
                                        currentUserId={undefined}
                                        zoneHighlight={false}
                                        pinnedSubareaId={null}
                                        highlightMarker={null}
                                        showPassages={false}
                                        showZaaps={false}
                                        zaaps={undefined}
                                        isOverlay={false}
                                        autoCopyTravel={false}
                                    />
                                </div>
                                {mapError && (
                                    <p className="da-guesser-error" role="alert">
                                        {mapError}{" "}
                                        <button
                                            type="button"
                                            className="da-map-cta"
                                            onClick={() => setMapReloadKey((key) => key + 1)}
                                        >
                                            Réessayer
                                        </button>
                                    </p>
                                )}
                                {phase === "IN_PROGRESS" && !isSpectator && (
                                    <div className="da-guesser-actions">
                                        <span className="da-guesser-coords">
                                            {selectedGuess
                                                ? `Position choisie : (${selectedGuess.x}, ${selectedGuess.y})`
                                                : "Clique sur la carte pour placer ta position."}
                                        </span>
                                        <button
                                            type="button"
                                            className="da-map-cta"
                                            data-variant="main"
                                            onClick={submitGuess}
                                            disabled={!selectedGuess || hasGuessed}
                                        >
                                            {hasGuessed ? (
                                                <CheckCircle2
                                                    className="h-4 w-4"
                                                    aria-hidden="true"
                                                />
                                            ) : (
                                                <Target
                                                    className="h-4 w-4"
                                                    aria-hidden="true"
                                                />
                                            )}
                                            {hasGuessed
                                                ? "Réponse envoyée"
                                                : "Valider ma position"}
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {phase === "FINISHED" && (
                        <div className="da-guesser-finished">
                            <p className="da-worldmap-kicker">Partie publique terminée</p>
                            <h4 className="da-worldmap-section-title">
                                Classement du salon
                            </h4>
                            <ol className="da-guesser-ladder-list">
                                {sortedFinalPlayers.map((participant, index) => (
                                    <li
                                        key={participant.userId}
                                        className="da-guesser-ladder-row"
                                    >
                                        <span className="da-guesser-ladder-rank">
                                            {index + 1}
                                        </span>
                                        <span className="da-guesser-ladder-pseudo">
                                            {participant.userName}
                                        </span>
                                        <span className="da-guesser-ladder-score">
                                            <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                                            {participant.score} pts
                                        </span>
                                    </li>
                                ))}
                            </ol>
                            {sortedFinalPlayers.length > 1 && (
                                <p className="da-worldmap-note">
                                    Les scores de cette partie publique sont enregistrés sous ton
                                    pseudo invité dans le classement public (90 jours). Les
                                    classements de guilde ne sont jamais touchés.
                                </p>
                            )}
                            <div className="da-guesser-actions">
                                <button type="button" className="da-map-cta" onClick={handleLeave}>
                                    <Share2 className="h-4 w-4" aria-hidden="true" />
                                    Retour aux salons publics
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
            <MiniGameTutorial
                gameId="guesser"
                open={tutorial.open}
                onClose={tutorial.closeTutorial}
                viewerKey="guest"
                block="emeraude"
            />
        </div>
    );
}
