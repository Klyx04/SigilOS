"use client";

import React, { useEffect, useState, useRef, useMemo, useLayoutEffect, useCallback } from "react";
import Image from "next/image";
import { io, Socket } from "socket.io-client";
import { buildWsUrl } from "@/lib/socket-utils";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { useSession } from "next-auth/react";
import {
    Loader2,
    Heart,
    Zap,
    Timer,
    Users,
    LayoutGrid,
    Send,
    AlertCircle,
    Info,
    Trophy,
    Settings,
    Sparkles,
    CheckCircle2,
    XCircle,
    HelpCircle,
    Orbit,
    ArrowLeft,
    Volume2,
    VolumeX,
    Bot,
    Check,
    RotateCcw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { ShareRoomButton } from "../shared/ShareRoomButton";
import { useBombSounds } from "./useBombSounds";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { MiniGameShell } from "@/components/games/shell/MiniGameShell";
import { MiniGameDialog } from "@/components/games/shell/MiniGameDialog";
import { MiniGameHeader } from "@/components/games/shell/MiniGameHeader";
import { MiniGameChip } from "@/components/games/shell/MiniGamePrimitives";
import { MiniGameTutorial } from "@/components/games/tutorial/MiniGameTutorial";
import { useMiniGameTutorial } from "@/components/games/tutorial/useMiniGameTutorial";
import {
    BOMB_CONFIG_BOUNDS,
    bombConfigsEqual,
    createBombConfigCoalescer,
    mergeBombConfig,
    type BombConfigPatch,
    type BombRoomConfig,
} from "@/lib/bomb-config";

const DIFFICULTY_LABELS: Record<string, string> = {
    easy: "Facile",
    medium: "Normal",
    hard: "Expert",
};

class BombErrorBoundary extends React.Component<{children: React.ReactNode}, {hasError: boolean, error: Error | null}> {
    constructor(props: {children: React.ReactNode}) {
        super(props);
        this.state = { hasError: false, error: null };
    }
    static getDerivedStateFromError(error: Error) {
        return { hasError: true, error };
    }
    render() {
        if (this.state.hasError) {
            return (
                <div data-da="wakfu" data-block="emeraude" className="da-portal da-minijeux-error">
                    <h2 className="da-minijeux-title text-2xl">Erreur Fatale (Frontend)</h2>
                    <pre>
                        {this.state.error?.message}
                        {"\n\n"}
                        {this.state.error?.stack}
                    </pre>
                    <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="da-minijeux-btn"
                        data-variant="main"
                    >
                        Rafraîchir la page
                    </button>
                </div>
            );
        }
        return this.props.children;
    }
}

/** Tutoriel partagé entre l'écran de création et la salle (une seule source). */
function BombTutorialModal({
    viewerKey,
    onClose,
}: {
    viewerKey?: string;
    onClose: () => void;
}) {
    return (
        <MiniGameTutorial
            gameId="bomb"
            open
            onClose={onClose}
            viewerKey={viewerKey}
            block="emeraude"
        />
    );
}

export default function BombGame({
    roomId: initialRoomId,
    guildId,
    userName: propUserName,
    userAvatar: propUserAvatar,
    initialSpectate = false,
}: {
    roomId?: string,
    guildId: string,
    userName?: string,
    userAvatar?: string,
    /** Lien « Regarder » (`?spectate=true`) : arrive en spectateur, sans input de mot. */
    initialSpectate?: boolean,
}) {
    const { data: session, status: sessionStatus } = useSession();
    const [socket, setSocket] = useState<Socket | null>(null);
    const [gameState, setGameState] = useState<any>(null);
    const [wordInput, setWordInput] = useState("");
    const [lobbyRooms, setLobbyRooms] = useState<any[]>([]);
    const [explosionFlash, setExplosionFlash] = useState(false);
    const [isShaking, setIsShaking] = useState(false);
    const [winnerData, setWinnerData] = useState<any>(null);
    const [leaderboard, setLeaderboard] = useState<any[]>([]);
    const [showGameEnd, setShowGameEnd] = useState(false);
    const [showOptions, setShowOptions] = useState(false);
    const [showQuitConfirm, setShowQuitConfirm] = useState(false);
    const [bloodSplats, setBloodSplats] = useState<any[]>([]);
    const [winnerName, setWinnerName] = useState<string | null>(null);
    const [localTimeLeft, setLocalTimeLeft] = useState<number>(0);
    const [explosionPlayerId, setExplosionPlayerId] = useState<string | null>(null);
    const [typingMap, setTypingMap] = useState<Record<string, string>>({});
    const [isSuddenDeath, setIsSuddenDeath] = useState(false);
    const [showSuddenDeathFlash, setShowSuddenDeathFlash] = useState(false);
    const [myStreak, setMyStreak] = useState(0);
    const [validatedStamp, setValidatedStamp] = useState<{ id: number; word: string; points?: number } | null>(null);
    const [isCreatingRoom, setIsCreatingRoom] = useState(false);
    const [explosionCount, setExplosionCount] = useState(0);

    const inputRef = useRef<HTMLInputElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const socketRef = useRef<Socket | null>(null);
    const sessionRef = useRef(session);
    useEffect(() => { sessionRef.current = session; }, [session]);
    const creatingRoomRef = useRef(false);
    const createRoomTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [roomConfig, setRoomConfig] = useState<BombRoomConfig | null>(null);
    const roomConfigRef = useRef<BombRoomConfig | null>(null);
    const configInteractingRef = useRef(false);
    const configCoalescerRef = useRef<ReturnType<typeof createBombConfigCoalescer> | null>(null);
    const typingThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingTypingRef = useRef<string | null>(null);

    const reducedMotion = useReducedMotion();
    const reducedMotionRef = useRef(reducedMotion);
    useEffect(() => {
        reducedMotionRef.current = reducedMotion;
    }, [reducedMotion]);
    const {
        open: showTutorial,
        openTutorial,
        closeTutorial,
    } = useMiniGameTutorial({
        gameId: "bomb",
        viewerKey: session?.user?.id,
        canAutoOpen:
            sessionStatus !== "loading" &&
            (gameState?.state === "LOBBY" ||
                (!gameState && !initialRoomId && !isCreatingRoom)),
    });
    const shakeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const stampTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const suddenDeathTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const explosionTimeoutsRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

    const haptic = useCallback((pattern: number | number[]) => {
        if (reducedMotionRef.current) return;
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
            try {
                navigator.vibrate(pattern);
            } catch {
                // Haptique non supportée : aucun impact sur le jeu.
            }
        }
    }, []);

    const resetCreatingRoom = useCallback(() => {
        creatingRoomRef.current = false;
        setIsCreatingRoom(false);
        if (createRoomTimeoutRef.current) {
            clearTimeout(createRoomTimeoutRef.current);
            createRoomTimeoutRef.current = null;
        }
    }, []);

    /** Resynchronise la config locale avec le serveur uniquement hors interaction. */
    const syncLocalConfig = useCallback((next: BombRoomConfig | null) => {
        if (bombConfigsEqual(roomConfigRef.current, next)) return;
        roomConfigRef.current = next;
        setRoomConfig(next);
    }, []);

    const getConfigCoalescer = useCallback(() => {
        if (!configCoalescerRef.current) {
            configCoalescerRef.current = createBombConfigCoalescer({
                emit: (patch) => {
                    socketRef.current?.emit("bomb:update-config", patch);
                },
            });
        }
        return configCoalescerRef.current;
    }, []);

    const flushConfig = useCallback(() => {
        configCoalescerRef.current?.flush();
    }, []);

    const triggerShake = useCallback(() => {
        if (reducedMotionRef.current || typeof window === "undefined") return;
        if (shakeTimeoutRef.current) clearTimeout(shakeTimeoutRef.current);
        setIsShaking(false);
        window.requestAnimationFrame(() => {
            setIsShaking(true);
            shakeTimeoutRef.current = setTimeout(() => setIsShaking(false), 320);
        });
    }, []);

    const [masterVolume, setMasterVolume] = useState(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('bomb_master_volume');
            return saved ? parseFloat(saved) : 0.5;
        }
        return 0.5;
    });
    const [tickVolume, setTickVolume] = useState(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('bomb_tick_volume');
            return saved ? parseFloat(saved) : 0.8;
        }
        return 0.8;
    });
    const [showAudioSettings, setShowAudioSettings] = useState(false);

    useEffect(() => {
        localStorage.setItem('bomb_master_volume', masterVolume.toString());
    }, [masterVolume]);

    useEffect(() => {
        localStorage.setItem('bomb_tick_volume', tickVolume.toString());
    }, [tickVolume]);

    // Plein écran automatique pendant les parties (Sigil Bomb) — l'état visuel
    // est porté par les classes du conteneur ; une seule fermeture reste affichée.
    const applyFullscreen = (fs: boolean) => {
        const el = document.getElementById('sigil-bomb-page');
        if (el) el.classList.toggle('worldmap-fullscreen', fs);
        document.body.classList.toggle('map-fullscreen', fs);
    };
    useEffect(() => {
        const inGame = gameState?.state === 'PLAYING' || gameState?.state === 'COUNTDOWN' || gameState?.state === 'STARTING';
        applyFullscreen(inGame);
    }, [gameState?.state]);
    // Nettoyage du plein écran à la sortie (retour dashboard = normal)
    useEffect(() => {
        return () => {
            const el = document.getElementById('sigil-bomb-page');
            if (el) el.classList.remove('worldmap-fullscreen');
            document.body.classList.remove('map-fullscreen');
        };
    }, []);

    // Nettoyage des timers UI au démontage.
    useEffect(() => {
        return () => {
            if (shakeTimeoutRef.current) clearTimeout(shakeTimeoutRef.current);
            if (stampTimeoutRef.current) clearTimeout(stampTimeoutRef.current);
            if (suddenDeathTimeoutRef.current) clearTimeout(suddenDeathTimeoutRef.current);
            if (createRoomTimeoutRef.current) clearTimeout(createRoomTimeoutRef.current);
            if (typingThrottleRef.current) clearTimeout(typingThrottleRef.current);
            explosionTimeoutsRef.current.forEach(clearTimeout);
            explosionTimeoutsRef.current = [];
            configCoalescerRef.current?.dispose();
            configCoalescerRef.current = null;
        };
    }, []);

    const { playTick, playUrgentTick, playExplosion, playSuccess, playDoubleKill, playTripleKill, playRampage, playGodlike, playSuddenDeath } = useBombSounds(masterVolume, tickVolume);
    // Les fonctions son sont recréées quand le volume change, mais les handlers socket sont
    // enregistrés une seule fois → on passe par une ref pour TOUJOURS utiliser le volume courant
    // (sinon l'ajustement du volume ne fait rien : le handler garde l'ancien volume).
    const soundRef = useRef({ playTick, playUrgentTick, playExplosion, playSuccess, playDoubleKill, playTripleKill, playRampage, playGodlike, playSuddenDeath });
    useEffect(() => {
        soundRef.current = { playTick, playUrgentTick, playExplosion, playSuccess, playDoubleKill, playTripleKill, playRampage, playGodlike, playSuddenDeath };
    });

    // WebSocket Connection — wait for session to fully load before connecting
    useEffect(() => {
        if (sessionStatus === 'loading') return; // Wait — don't connect until session is known
        if (!session?.user?.id) return;          // Not authenticated

        const s = io(buildWsUrl(), {
            path: "/socket.io/",
            transports: ["websocket", "polling"],
            withCredentials: true,
            query: { guildId }
        });
        socketRef.current = s;
        setSocket(s);

        s.on("connect", () => {
            const user = sessionRef.current?.user;
            if (!user) return;
            if (initialRoomId) {
                s.emit("bomb:room:join", {
                    roomId: initialRoomId,
                    playerObj: {
                        userId: user.id,
                        discordId: (user as any).discordId,
                        userName: propUserName || user.name,
                        userAvatar: propUserAvatar || user.image,
                        guildId,
                        isSpectator: initialSpectate === true,
                    }
                });
            } else {
                s.emit("bomb:room:list");
            }
        });

        s.on("bomb:sync", (state) => {
            resetCreatingRoom();
            setGameState(state);
            // Config locale : jamais écrasée pendant un glissement ou tant qu'un
            // patch optimiste attend son envoi (sinon le slider revient en arrière).
            if (
                state.config &&
                !configInteractingRef.current &&
                !configCoalescerRef.current?.hasPending()
            ) {
                syncLocalConfig(state.config);
            }
            setIsSuddenDeath(state.isSuddenDeath || false);
            // Timer logic: prioritize timeLeft from server, fallback to config if playing
            let newTime = state.timeLeft;
            if ((newTime === undefined || newTime === null || newTime === 0) && state.state === 'PLAYING') {
                newTime = state.turnTimeMax ?? state.config?.turnTime ?? 12;
            }
            setLocalTimeLeft(newTime ?? 0);

            // CLEANUP: If server says we are in LOBBY, ensure game end overlay is closed
            if (state.state === 'LOBBY') {
                setShowGameEnd(false);
            }
        });
        s.on("bomb:game-end", (data) => {
            setWinnerData(data);
            setWinnerName(data.winnerName || null);
            setLeaderboard(data.leaderboard || []);
            setShowGameEnd(true);
        });
        s.on("bomb:tick", (data) => {
            setLocalTimeLeft(data.timeLeft);
            if (data.timeLeft <= 3) soundRef.current.playUrgentTick();
            else soundRef.current.playTick();
        });
        s.on("bomb:room:list", (list) => setLobbyRooms(list));
        s.on("bomb:explosion", (data) => {
            setExplosionFlash(true);
            setExplosionCount((count) => count + 1);
            triggerShake();
            haptic(60);
            setExplosionPlayerId(data.playerId);
            soundRef.current.playExplosion();
            const newSplats = Array.from({ length: 5 }).map(() => ({
                id: Math.random(),
                x: Math.random() * 100,
                y: Math.random() * 100,
                scale: 0.5 + Math.random() * 1.5,
                rotate: Math.random() * 360
            }));
            setBloodSplats(prev => [...prev.slice(-10), ...newSplats]);
            if (data.playerId === s.id) setMyStreak(0);
            const flashTimer = setTimeout(() => { setExplosionFlash(false); }, 800);
            const splatTimer = setTimeout(() => { setBloodSplats([]); setExplosionPlayerId(null); }, 2500);
            explosionTimeoutsRef.current.push(flashTimer, splatTimer);
        });
        s.on("bomb:word-success", (data) => {
            setWordInput("");
            setTypingMap({});
            triggerShake();
            // Only increment streak + play sounds for our own words
            const isMe = data?.playerId === s.id;
            if (isMe) {
                setValidatedStamp({
                    id: Date.now(),
                    word: data?.word || "",
                    points: typeof data?.points === "number" ? data.points : undefined,
                });
                if (stampTimeoutRef.current) clearTimeout(stampTimeoutRef.current);
                stampTimeoutRef.current = setTimeout(() => setValidatedStamp(null), 1200);
                haptic(20);
                setMyStreak(prev => {
                    const next = prev + 1;
                    if (next >= 10) {
                        soundRef.current.playGodlike();
                        toast("GODLIKE ! Tu es inarrêtable !", {
                            duration: 3000,
                            icon: <Trophy size={14} className="da-minijeux-amber" aria-hidden="true" />,
                        });
                    } else if (next >= 5) {
                        soundRef.current.playRampage();
                        toast("RAMPAGE ! " + next + " mots d'affilée !", {
                            duration: 2500,
                            icon: <Zap size={14} className="da-minijeux-amber" aria-hidden="true" />,
                        });
                    } else if (next === 3) {
                        soundRef.current.playTripleKill();
                        toast("TRIPLE ! En feu !", {
                            duration: 2000,
                            icon: <Zap size={14} className="da-minijeux-amber" aria-hidden="true" />,
                        });
                    } else if (next === 2) {
                        soundRef.current.playDoubleKill();
                    } else {
                        soundRef.current.playSuccess();
                    }
                    return next;
                });
            } else {
                soundRef.current.playSuccess();
            }
        });
        s.on("bomb:typing-update", (data: { playerId: string; text: string }) => {
            setTypingMap(prev => ({ ...prev, [data.playerId]: data.text }));
        });
        s.on("bomb:typing-reset", () => {
            setTypingMap({});
        });
        s.on("bomb:word-error", (data) => {
            resetCreatingRoom();
            toast.error(data.message);
        });
        s.on("bomb:bonus-life", (data) => {
            if (data.playerId === s.id) {
                toast("ALPHABET COMPLÉTÉ ! +1 VIE", {
                    icon: <Sparkles size={14} className="da-minijeux-amber" aria-hidden="true" />,
                });
            }
        });

        s.on("bomb:sudden-death", (data) => {
            setIsSuddenDeath(true);
            setShowSuddenDeathFlash(true);
            soundRef.current.playSuddenDeath();
            haptic([40, 40, 40]);
            toast.error("MORT SUBITE : TEMPS RÉDUIT !", {
                description: `Le temps de réflexion est réduit de ${data.reductionPercent}%. Bonne chance.`,
                duration: 5000,
            });
            if (suddenDeathTimeoutRef.current) clearTimeout(suddenDeathTimeoutRef.current);
            suddenDeathTimeoutRef.current = setTimeout(() => setShowSuddenDeathFlash(false), 3000);
        });
        s.on("bomb:sudden-death-soon", (data) => {
            toast.warning(`Mort subite dans ~${data.exchangesLeft} échange(s)...`, {
                description: `Le temps de réflexion sera réduit de ${data.reductionPercent}%. Préparez-vous !`,
                duration: 6000,
            });
        });

        return () => {
            if (socketRef.current === s) socketRef.current = null;
            configCoalescerRef.current?.dispose();
            configCoalescerRef.current = null;
            configInteractingRef.current = false;
            s.disconnect();
        };
    }, [sessionStatus, session?.user?.id, initialRoomId, initialSpectate, guildId, triggerShake, haptic, resetCreatingRoom, syncLocalConfig]);

    const prevState = useRef<string | null>(null);
    useLayoutEffect(() => {
        if (gameState?.state === 'PLAYING') {
            const currentP = gameState?.players?.[gameState.currentTurnIndex];

            // Trigger turn-change shake for feedback — but NOT on the very first turn of the game
            if (prevState.current === 'PLAYING') {
                triggerShake();
                haptic(12);
            }

            if (currentP?.id === socket?.id && inputRef.current) {
                inputRef.current.focus();
            }
        }
        prevState.current = gameState?.state || null;
    }, [gameState?.currentTurnIndex, gameState?.state, socket?.id, triggerShake, haptic]);

    // Safety: Monitor gameState state to clean up UI blockers
    useEffect(() => {
        if (gameState?.state === 'LOBBY') {
            setShowGameEnd(false);
        } else if (gameState?.state === 'STARTING') {
            setShowGameEnd(false);
            setShowOptions(false);
            closeTutorial();
        }
    }, [gameState?.state, closeTutorial]);

    const handleCreateRoom = (isSolo = false) => {
        if (creatingRoomRef.current || isCreatingRoom) return;
        const id = Math.random().toString(36).substring(2, 9).toUpperCase();
        const user = sessionRef.current?.user;
        if (!user || !socket) return;
        creatingRoomRef.current = true;
        setIsCreatingRoom(true);
        if (createRoomTimeoutRef.current) clearTimeout(createRoomTimeoutRef.current);
        createRoomTimeoutRef.current = setTimeout(() => {
            createRoomTimeoutRef.current = null;
            creatingRoomRef.current = false;
            setIsCreatingRoom(false);
            toast.error("La salle n'a pas pu être créée à temps. Réessaie.");
        }, 15_000);
        socket.emit("bomb:room:join", {
            roomId: id,
            playerObj: {
                userId: user.id,
                discordId: (user as any).discordId,
                userName: propUserName || user.name,
                userAvatar: propUserAvatar || user.image,
                guildId,
                isSoloMode: isSolo // Passed directly so server applies it synchronously on room creation
            }
        });
        window.history.replaceState(null, "", `?room=${id}`);
    };

    const handleJoinRoom = (id: string) => {
        const user = sessionRef.current?.user;
        if (!user) return;
        socket?.emit("bomb:room:join", {
            roomId: id,
            playerObj: {
                userId: user.id,
                discordId: (user as any).discordId,
                userName: propUserName || user.name,
                userAvatar: propUserAvatar || user.image,
                guildId
            }
        });
        window.history.replaceState(null, "", `?room=${id}`);
    };

    const applyConfigPatch = (patch: BombConfigPatch, mode: "drag" | "discrete" = "drag") => {
        const base = roomConfigRef.current ?? gameState?.config ?? null;
        const next = mergeBombConfig(base, patch);
        if (next && !bombConfigsEqual(roomConfigRef.current, next)) {
            roomConfigRef.current = next;
            setRoomConfig(next);
        }
        const coalescer = getConfigCoalescer();
        if (mode === "discrete") coalescer.queueDiscrete(patch);
        else coalescer.queue(patch);
    };
    const startConfigInteraction = () => {
        configInteractingRef.current = true;
    };
    const endConfigInteraction = () => {
        configInteractingRef.current = false;
        flushConfig();
    };
    const closeOptionsModal = () => {
        endConfigInteraction();
        setShowOptions(false);
    };
    const openOptionsModal = () => {
        if (!configCoalescerRef.current?.hasPending() && gameState?.config) {
            syncLocalConfig(gameState.config);
        }
        setShowOptions(true);
    };
    const configSliderInteraction = {
        onPointerDown: startConfigInteraction,
        onPointerUp: endConfigInteraction,
        onPointerCancel: endConfigInteraction,
        onKeyDown: startConfigInteraction,
        onKeyUp: endConfigInteraction,
        onBlur: endConfigInteraction,
    };
    const handleStartGame = () => {
        flushConfig();
        socketRef.current?.emit("bomb:start-game");
    };
    const handleToggleReady = () => socket?.emit("bomb:toggle-ready");
    const handleRestart = (e?: React.MouseEvent) => {
        if (e) e.preventDefault();
        clearPendingTyping();
        setShowGameEnd(false);
        setWinnerName(null);
        setLeaderboard([]);
        setIsSuddenDeath(false);
        setShowSuddenDeathFlash(false);
        setValidatedStamp(null);
        setGameState((prev: any) => prev ? { ...prev, currentSyllable: "" } : null);
        socket?.emit("bomb:restart");
    };
    const handleLeave = (e?: React.MouseEvent) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }

        // Force cleanup of all UI blockers
        clearPendingTyping();
        configCoalescerRef.current?.dispose();
        setShowGameEnd(false);
        setShowOptions(false);
        closeTutorial();
        setShowQuitConfirm(false);
        resetCreatingRoom();

        // Emit leave and disconnect socket to be sure
        socket?.emit("bomb:leave");
        socket?.disconnect();

        // Clear state
        setGameState(null);

        // Clean URL properly to prevent auto-rejoin logic from firing
        const url = new URL(window.location.href);
        url.searchParams.delete('room'); // legacy
        url.searchParams.delete('roomId');
        url.searchParams.delete('spectate');
        window.history.replaceState(null, "", url.pathname);

        // Hard redirect after short delay to ensure clean state if still stuck
        const doRedirect = () => { window.location.href = `/dashboard/${guildId}/mini-jeux#mini-jeux`; }; // nosemgrep
        setTimeout(doRedirect, 100);
    };
    const emitTypingThrottled = (val: string) => {
        pendingTypingRef.current = val;
        if (typingThrottleRef.current) return;
        const send = () => {
            const pending = pendingTypingRef.current;
            pendingTypingRef.current = null;
            if (pending !== null) socketRef.current?.emit("bomb:typing", pending);
        };
        send();
        typingThrottleRef.current = setTimeout(() => {
            typingThrottleRef.current = null;
            if (pendingTypingRef.current !== null) send();
        }, 100);
    };
    const clearPendingTyping = () => {
        if (typingThrottleRef.current) {
            clearTimeout(typingThrottleRef.current);
            typingThrottleRef.current = null;
        }
        pendingTypingRef.current = null;
    };
    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (initialSpectate) return;
        const val = e.target.value;
        setWordInput(val);
        emitTypingThrottled(val);
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (initialSpectate) return;
        const cleaned = wordInput.trim().replace(/\s\s+/g, ' ');
        if (!cleaned) return;
        clearPendingTyping();
        socket?.emit("bomb:submit-word", cleaned);
        setWordInput("");
        setTypingMap({});
    };

    // Helper to highlight matching syllable in a word (recursively handles multi-part words)
    const highlightCompoundWord = (word: string, syllable: string) => {
        if (!syllable || !word) return <span className="da-minijeux-muted">...</span>;

        const stopWords = ['de', 'du', "d'", 'la', 'le', "l'", 'les', 'des', 'au', 'aux', 'en', 'sur', 'sous', 'vers', 'par', 'pour'];
        const parts = word.split(' ');

        return (
            <div className="da-minijeux-word-parts">
                {parts.map((part, idx) => {
                    const normalizedPart = part.toUpperCase();
                    const normalizedSyllable = syllable.toUpperCase();
                    const index = normalizedPart.indexOf(normalizedSyllable);
                    const isStopWord = stopWords.includes(part.toLowerCase());

                    return (
                        <div
                            key={`${part}-${idx}`}
                            className="da-minijeux-word-part"
                            data-stop={isStopWord ? "true" : undefined}
                            data-match={!isStopWord && index !== -1 ? "true" : undefined}
                        >
                            {index === -1 ? (
                                <span>{part}</span>
                            ) : (
                                <span>
                                    {part.substring(0, index)}
                                    <span className="da-minijeux-syllable-hit">
                                        {part.substring(index, index + syllable.length)}
                                    </span>
                                    {part.substring(index + syllable.length)}
                                </span>
                            )}
                        </div>
                    );
                })}
            </div>
        );
    };

    // Calculate player positions in circle (Responsive & Unified)
    const playerPositions = useMemo(() => {
        if (!gameState?.players) return [];
        const allPlayers = gameState.players;
        const activePlayers = allPlayers.filter((p: any) => !p.isSpectator);
        const spectators = allPlayers.filter((p: any) => p.isSpectator);

        const activeCount = activePlayers.length || 1;
        const specCount = spectators.length;

        return allPlayers.map((p: any) => {
            if (!p.isSpectator) {
                const activeIndex = activePlayers.findIndex((ap: any) => ap.id === p.id);
                const angle = (activeIndex / activeCount) * 2 * Math.PI - Math.PI / 2;
                const baseRadius = activeCount <= 4 ? 38 : 40;
                return {
                    x: Math.cos(angle) * baseRadius,
                    y: Math.sin(angle) * baseRadius,
                    scale: activeCount > 6 ? 0.85 : 1.0,
                    opacity: 1,
                    isSpec: false
                };
            } else {
                // Spectators in an outer, wider circle, smaller
                const specIndex = spectators.findIndex((sp: any) => sp.id === p.id);
                const angle = (specIndex / (specCount || 1)) * 2 * Math.PI + Math.PI / 4;
                const specRadius = 46;
                return {
                    x: Math.cos(angle) * specRadius,
                    y: Math.sin(angle) * specRadius,
                    scale: 0.4,
                    opacity: 0.5,
                    isSpec: true
                };
            }
        });
    }, [gameState?.players?.length, gameState?.state]);

    // --- Session still loading ---
    if (sessionStatus === 'loading') {
        return (
            <div data-da="wakfu" data-block="emeraude" className="da-portal da-minijeux-root h-full w-full flex flex-col items-center justify-center">
                <div className="da-minijeux-scene" aria-hidden="true" />
                <div className="da-minijeux-loading">
                    <Loader2 className="w-10 h-10 da-minijeux-spin da-minijeux-acc" aria-hidden="true" />
                    <p className="da-minijeux-kicker">Authentification...</p>
                </div>
            </div>
        );
    }

    // Initial Loading / Joining
    if (!gameState) {
        if (initialRoomId) {
            return (
                <div data-da="wakfu" data-block="emeraude" className="da-portal da-minijeux-root h-full w-full flex flex-col">
                    <div className="da-minijeux-scene" aria-hidden="true" />
                    <div className="da-minijeux-loading">
                        <Loader2 className="w-10 h-10 da-minijeux-spin da-minijeux-acc" aria-hidden="true" />
                        <div className="flex flex-col items-center gap-2">
                            <h2 className="da-minijeux-title text-2xl">Connexion au salon...</h2>
                            <p className="da-minijeux-kicker">Syllaburation en cours</p>
                        </div>
                        <button
                            type="button"
                            onClick={(e) => handleLeave(e)}
                            className="da-minijeux-btn"
                            data-variant="ghost"
                        >
                            Quitter (Annuler)
                        </button>
                    </div>
                </div>
            );
        }

        // ── ROOM LIST / CREATE SCREEN ────────────────────────────────
        return (
            <div
                data-da="wakfu"
                data-block="emeraude"
                data-quality={reducedMotion ? "low" : "high"}
                className="da-portal da-minijeux-root h-full w-full flex flex-col"
            >
                <div className="da-minijeux-scene" aria-hidden="true" />
                <div className="da-minijeux-shell da-minijeux-scroll">
                    <div className="da-minijeux-panel da-minijeux-lobby-panel">
                        <button
                            type="button"
                            onClick={() => { window.location.href = `/dashboard/${guildId}/mini-jeux#mini-jeux`; }}
                            className="da-minijeux-btn da-minijeux-backbtn"
                            data-variant="ghost"
                            data-size="sm"
                        >
                            <ArrowLeft size={14} aria-hidden="true" />
                            Retour aux jeux
                        </button>

                        <MiniGameHeader
                            align="center"
                            className="da-minijeux-lobby-header"
                            icon={
                                <Image
                                    src="/assets/dofus/classes/13.png"
                                    width={64}
                                    height={64}
                                    className="da-minijeux-lobby-bomb"
                                    alt="Bombe Roublard"
                                    priority
                                />
                            }
                            kicker="Le défi de la Reine des Voleurs"
                            title="Sigil-Bomb"
                            titleClassName="text-4xl sm:text-5xl"
                            actions={<MiniGameChip tone="acc">Multijoueur</MiniGameChip>}
                        />

                        <div className="da-minijeux-lobby-intro">
                            <p className="da-minijeux-lobby-lead">
                                Attrape la bombe, trouve un mot qui contient la syllabe et passe-la avant l&apos;explosion !
                            </p>
                            <ol className="da-minijeux-lobby-steps" aria-label="Déroulé d'une manche">
                                <li className="da-minijeux-lobby-step">
                                    <span className="da-minijeux-lobby-step-num" aria-hidden="true">1</span>
                                    <span className="da-minijeux-title text-xs">Syllabe</span>
                                    <span className="da-minijeux-lobby-step-desc">Elle s&apos;affiche au centre de la table.</span>
                                </li>
                                <li className="da-minijeux-lobby-step">
                                    <span className="da-minijeux-lobby-step-num" aria-hidden="true">2</span>
                                    <span className="da-minijeux-title text-xs">Mot</span>
                                    <span className="da-minijeux-lobby-step-desc">Tape un mot valide qui la contient.</span>
                                </li>
                                <li className="da-minijeux-lobby-step">
                                    <span className="da-minijeux-lobby-step-num" aria-hidden="true">3</span>
                                    <span className="da-minijeux-title text-xs">Passe la bombe</span>
                                    <span className="da-minijeux-lobby-step-desc">Le joueur suivant hérite de la mèche.</span>
                                </li>
                            </ol>
                            <div className="da-minijeux-lobby-help">
                                <button
                                    type="button"
                                    onClick={openTutorial}
                                    className="da-minijeux-btn"
                                    data-variant="ghost"
                                    data-size="sm"
                                >
                                    <HelpCircle size={15} aria-hidden="true" />
                                    Comment jouer ?
                                </button>
                            </div>
                        </div>

                        <div className="da-minijeux-room-grid">
                            <button
                                type="button"
                                onClick={() => handleCreateRoom(false)}
                                className="da-minijeux-choice-card"
                                data-variant="main"
                                disabled={isCreatingRoom}
                                aria-busy={isCreatingRoom ? "true" : undefined}
                            >
                                {isCreatingRoom ? (
                                    <>
                                        <Loader2 className="w-8 h-8 da-minijeux-spin" aria-hidden="true" />
                                        <span className="da-minijeux-title text-sm">Préparation de la salle…</span>
                                    </>
                                ) : (
                                    <>
                                        <Image
                                            src="/assets/dofus/classes/13.png"
                                            width={56}
                                            height={56}
                                            className="da-minijeux-choice-bomb"
                                            alt="Bombe Roublard"
                                        />
                                        <span className="da-minijeux-title text-sm">Créer une salle</span>
                                    </>
                                )}
                            </button>
                            <button
                                type="button"
                                onClick={() => socket?.emit("bomb:room:list")}
                                className="da-minijeux-choice-card"
                                disabled={isCreatingRoom}
                            >
                                <Users className="w-8 h-8" aria-hidden="true" />
                                <span className="da-minijeux-title text-sm">Voir les salons</span>
                            </button>
                        </div>

                        {lobbyRooms.length > 0 && (
                            <div className="flex flex-col gap-2 border-t pt-4" style={{ borderColor: "var(--da-line)" }}>
                                <h3 className="da-minijeux-kicker">Salons disponibles</h3>
                                <div className="da-minijeux-room-list da-minijeux-scroll">
                                    {lobbyRooms.map(room => (
                                        <button
                                            key={room.roomId}
                                            type="button"
                                            onClick={() => handleJoinRoom(room.roomId)}
                                            className="da-minijeux-room-card"
                                        >
                                            <div className="flex min-w-0 flex-col items-start">
                                                <span className="da-minijeux-title truncate text-sm">{room.hostName || room.roomId}</span>
                                                <span className="da-minijeux-kicker mt-1">{room.playerCount} JOUEURS • {room.state}</span>
                                            </div>
                                            <LayoutGrid className="w-5 h-5 da-minijeux-muted shrink-0" aria-hidden="true" />
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                {showTutorial && (
                    <BombTutorialModal
                        viewerKey={session?.user?.id}
                        onClose={closeTutorial}
                    />
                )}
            </div>
        );
    }

    // Use session ID as primary, fallback to socket ID
    const myPlayer = gameState.players?.find((p: any) => (p.userId && p.userId === session?.user?.id) || p.id === socket?.id);
    const currentPlayer = gameState?.players?.[gameState?.currentTurnIndex];

    // Resilient Host Check: check by userId first, then socketId, or if only one human is left
    const isHost = (myPlayer?.userId && myPlayer.userId === gameState.hostUserId) ||
                   (myPlayer?.id === gameState.hostId) ||
                   (socket?.id === gameState.hostId) ||
                   (gameState.players?.filter((p: any) => !p.isBot).length === 1 && !myPlayer?.isSpectator);

    if (!gameState || !gameState.players || !gameState.config) {
        return (
            <div data-da="wakfu" data-block="emeraude" className="da-portal da-minijeux-root h-full w-full flex items-center justify-center">
                <div className="da-minijeux-scene" aria-hidden="true" />
                <Loader2 className="w-8 h-8 da-minijeux-spin da-minijeux-acc" aria-hidden="true" />
            </div>
        );
    }

    const isMyTurn = currentPlayer?.id === socket?.id;
    const spectatorsCount = gameState.players?.filter((p: any) => p.isSpectator).length || 0;
    const activePlayers = gameState.players?.filter((p: any) => !p.isSpectator) || [];
    const activePlayersCount = activePlayers.length;
    const activeConfig = roomConfig ?? gameState.config;
    const isSoloMode = activeConfig?.isSoloMode;
    const hasEnoughPlayers = activePlayersCount >= 2 || (activePlayersCount === 1 && isSoloMode);
    const allReady = hasEnoughPlayers && activePlayers.every((p: any) => p.isHost || p.isReady || p.isBot);

    const isPlaying = gameState.state === 'PLAYING';
    const isMatchActive = gameState.state === 'PLAYING' || gameState.state === 'STARTING';

    const turnTimeMax = Math.max(1, gameState.turnTimeMax ?? gameState.config?.turnTime ?? 12);
    const timerPercent = Math.min(100, Math.max(0, (localTimeLeft / turnTimeMax) * 100));
    const showTimer = (gameState.state === 'PLAYING' || gameState.state === 'STARTING') && localTimeLeft >= 0;
    const typingPlayerId = Object.keys(typingMap).find(id => typingMap[id]?.length > 0) || (wordInput?.length > 0 ? socket?.id : null);
    const typingText = typingPlayerId === socket?.id ? wordInput : (typingMap[typingPlayerId || ""] || "");
    const typingPlayer = gameState.players.find((pl: any) => pl.id === typingPlayerId);

    return (
        <BombErrorBoundary>
            <MiniGameShell
                ref={containerRef}
                block="emeraude"
                quality={reducedMotion ? "low" : "high"}
                className={cn("h-full w-full", isShaking && "da-minijeux-shake")}
            >

                {/* QUIT CONFIRMATION DIALOG */}
                <MiniGameDialog
                    open={showQuitConfirm}
                    onClose={() => setShowQuitConfirm(false)}
                    titleId="bomb-quit-title"
                    descriptionId="bomb-quit-desc"
                >
                    <div className="da-minijeux-dialog-head">
                        <h2
                            id="bomb-quit-title"
                            className="da-minijeux-dialog-title da-minijeux-warn"
                        >
                            <AlertCircle className="w-5 h-5" aria-hidden="true" />
                            Quitter la partie ?
                        </h2>
                    </div>
                    <div className="da-minijeux-dialog-body">
                        <p
                            id="bomb-quit-desc"
                            className="da-minijeux-muted text-xs leading-relaxed"
                        >
                            {isHost && activePlayers.filter((p: any) => !p.isBot).length > 1
                                ? "Vous êtes l'hôte. Quitter la partie transférera automatiquement les droits d'hôte au joueur suivant sans arrêter la partie pour les autres joueurs."
                                : "Êtes-vous sûr de vouloir quitter la partie en cours ? Tout progrès sera perdu."}
                        </p>
                    </div>
                    <div className="da-minijeux-dialog-foot">
                        <button
                            type="button"
                            onClick={() => setShowQuitConfirm(false)}
                            className="da-minijeux-btn"
                            data-variant="ghost"
                        >
                            Annuler
                        </button>
                        <button
                            type="button"
                            onClick={(e) => {
                                setShowQuitConfirm(false);
                                handleLeave(e);
                            }}
                            className="da-minijeux-btn"
                            data-variant="danger"
                        >
                            Quitter
                        </button>
                    </div>
                </MiniGameDialog>

                {/* BARRE SUPÉRIEURE : marque du jeu, partage/spectateurs et contrôles */}
                <div className="da-minijeux-topbar">
                <div className="da-mg-game-brand">
                    <span className="da-mg-game-brand-icon">
                        <Image
                            src="/assets/dofus/classes/13.png"
                            width={28}
                            height={28}
                            alt=""
                            aria-hidden="true"
                        />
                    </span>
                    <div className="min-w-0">
                        <p className="da-mg-header-kicker">Sigil-Bomb</p>
                        <p className="da-minijeux-title text-sm">La mêlée des mots</p>
                    </div>
                </div>
                {/* CONTROLS */}
                <div className="da-minijeux-controls">
                    {gameState.state === 'LOBBY' && isHost && (
                        <button
                            type="button"
                            onClick={() => (showOptions ? closeOptionsModal() : openOptionsModal())}
                            className="da-minijeux-iconbtn"
                            data-tone={showOptions ? "active" : undefined}
                            title="Paramètres de la partie"
                            aria-label="Paramètres de la partie"
                        >
                            <Settings size={20} aria-hidden="true" />
                        </button>
                    )}
                    {/* Quit button — visible anytime for all players, now triggers confirmation dialog */}
                    <button
                        type="button"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setShowQuitConfirm(true);
                        }}
                        className="da-minijeux-iconbtn"
                        data-tone="danger"
                        title="Quitter la partie"
                        aria-label="Quitter la partie"
                    >
                        <XCircle size={20} aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowAudioSettings(!showAudioSettings)}
                        className="da-minijeux-iconbtn"
                        data-tone={showAudioSettings ? "active" : undefined}
                        title="Paramètres audio"
                        aria-label="Paramètres audio"
                    >
                        {masterVolume === 0 ? <VolumeX size={20} aria-hidden="true" /> : <Volume2 size={20} aria-hidden="true" />}
                    </button>
                    <button
                        type="button"
                        onClick={openTutorial}
                        className="da-minijeux-iconbtn"
                        title="Aide et Tutoriel"
                        aria-label="Aide et Tutoriel"
                    >
                        <HelpCircle size={20} aria-hidden="true" />
                    </button>
                </div>

                {/* TOP STATS */}
                <div className="da-minijeux-stats">
                    <div className="da-minijeux-share">
                        <ShareRoomButton roomId={gameState.id} />
                    </div>
                    {spectatorsCount > 0 && (
                        <div className="da-minijeux-spectators">
                            <Orbit size={12} className="da-minijeux-acc" aria-hidden="true" />
                            {spectatorsCount} Spectateur{spectatorsCount > 1 ? 's' : ''}
                        </div>
                    )}
                </div>
                </div>

                <main className="da-minijeux-main">
                    {/* Éclat d'explosion peint sec (aucun flou, one-shot) + bulle BOUM */}
                    {explosionFlash && (
                        <>
                            <div key={`burst-${explosionCount}`} className="da-minijeux-explosion" aria-hidden="true" />
                            <div key={`boom-${explosionCount}`} className="da-minijeux-boom" aria-hidden="true">
                                BOUM !
                            </div>
                        </>
                    )}
                    {bloodSplats.map((splat) => (
                        <span
                            key={splat.id}
                            className="da-minijeux-splat"
                            aria-hidden="true"
                            style={{
                                left: `${splat.x}%`,
                                top: `${splat.y}%`,
                                transform: `rotate(${splat.rotate}deg) scale(${splat.scale})`,
                            }}
                        />
                    ))}

                    {/* Sudden Death Flash Overlay */}
                    {showSuddenDeathFlash && (
                        <div className="da-minijeux-sudden-flash" role="status">
                            <h2>SUDDEN DEATH</h2>
                            <p>-30% TURN TIME</p>
                        </div>
                    )}

                    {/* Tampon VALIDÉ (one-shot) */}
                    {validatedStamp && (
                        <div key={validatedStamp.id} className="da-minijeux-stamp" role="status" aria-live="polite">
                            <span className="da-minijeux-stamp-star" data-pos="1" aria-hidden="true" />
                            <span className="da-minijeux-stamp-star" data-pos="2" aria-hidden="true" />
                            <span className="da-minijeux-stamp-star" data-pos="3" aria-hidden="true" />
                            VALIDÉ
                            {validatedStamp.word && <small>{validatedStamp.word}</small>}
                            {typeof validatedStamp.points === "number" && (
                                <strong className="da-minijeux-stamp-points">+{validatedStamp.points} pts</strong>
                            )}
                        </div>
                    )}

                    {/* Panneau syllabe + feed de frappe (dans le flux sur mobile, à gauche sur grand écran) */}
                    {isPlaying && (
                        <div className="da-minijeux-play-hud">
                            <div className="da-minijeux-panel da-minijeux-panel-strong da-minijeux-syllable-card">
                                <span className="da-minijeux-kicker">Syllabe</span>
                                <div className="da-minijeux-syllable-tile">
                                    <span
                                        key={gameState.currentSyllable}
                                        className="da-minijeux-syllable"
                                        data-urgent={localTimeLeft <= 3 ? "true" : undefined}
                                    >
                                        {gameState.currentSyllable}
                                    </span>
                                </div>

                                {/* COMPOUND WORD INDICATOR */}
                                {gameState.currentSyllablePartCount > 1 && (
                                    <span className="da-minijeux-chip" data-tone="acc">
                                        {gameState.currentSyllablePartCount} Mots
                                    </span>
                                )}

                                {myStreak >= 2 && (
                                    <span key={myStreak} className="da-minijeux-streak">
                                        <Zap size={10} aria-hidden="true" />
                                        Série ×{myStreak}
                                    </span>
                                )}

                                {myPlayer && !myPlayer.isSpectator && (
                                    <div className="da-minijeux-score-chip" aria-label="Ton score">
                                        <span>Score</span>
                                        <strong>{myPlayer.score ?? 0}</strong>
                                        <span>pts</span>
                                    </div>
                                )}

                                {/* COMPOUND WORD PRE-COMPLETION HINTS */}
                                {gameState.currentSyllablePartCount > 1 && gameState.currentSyllableHintParts && (
                                    <div className="da-minijeux-hints">
                                        {gameState.currentSyllableHintParts.map((hint: string | null, idx: number) => (
                                            <div
                                                key={`hint-${idx}`}
                                                className="da-minijeux-hint"
                                                data-found={hint ? "true" : undefined}
                                            >
                                                {hint ? hint : <span className="da-minijeux-muted">···</span>}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* TYPING FEED */}
                            {typingPlayerId && typingText && typingPlayer && (
                                <div className="da-minijeux-typing">
                                    <div className="da-minijeux-typing-head">
                                        <div className="da-minijeux-typing-avatar">
                                            <MemberAvatar src={typingPlayer.userAvatar} name={typingPlayer.userName} />
                                        </div>
                                        <div className="flex min-w-0 flex-col">
                                            <span className="da-minijeux-title text-[11px] truncate">{typingPlayer.userName}</span>
                                            <span className="da-minijeux-kicker">En train d&apos;écrire...</span>
                                        </div>
                                    </div>
                                    <div className="da-minijeux-typing-word">
                                        {highlightCompoundWord(typingText, gameState.currentSyllable)}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ─── ARÈNE ─── */}
                    <div className="da-minijeux-arena-wrap">
                        <div className="da-minijeux-arena">
                            {/* Table de jeu peinte (cadre, cercle des sièges) */}
                            <div className="da-minijeux-table" aria-hidden="true" />
                            {/* CENTER HUD — Lobby: player list. STARTING: countdown. PLAYING: invisible. */}
                            <div className="da-minijeux-center-hud">
                                {gameState.state === 'LOBBY' ? (
                                    <div className="flex w-full flex-col items-center gap-2">
                                        <p className="da-minijeux-kicker mb-1">Joueurs dans le salon</p>
                                        <div className="da-minijeux-lobby-list">
                                            {gameState.players?.filter((p: any) => !p.isSpectator).map((p: any) => (
                                                <div key={p.id} className="da-minijeux-player-row">
                                                    <MemberAvatar src={p.userAvatar} name={p.userName} className="da-minijeux-avatar-sm" />
                                                    <span className="da-minijeux-title flex-1 truncate text-[11px]">{p.userName}</span>
                                                    {p.isReady ? (
                                                        <span className="da-minijeux-chip" data-tone="ok">Prêt</span>
                                                    ) : (
                                                        <span className="da-minijeux-chip">...</span>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : gameState.state === 'STARTING' ? (
                                    <div className="flex flex-col items-center gap-2">
                                        <span key={localTimeLeft} className="da-minijeux-countdown-num">
                                            {localTimeLeft}
                                        </span>
                                        <p className="da-minijeux-kicker da-minijeux-acc-ink">Préparez-vous...</p>
                                    </div>
                                ) : gameState.state === 'PLAYING' ? (
                                    <div aria-hidden="true" />
                                ) : (
                                    <div className="flex w-full flex-col items-center gap-3">
                                        {/* Trophy + Winner */}
                                        <div className="flex flex-col items-center gap-1">
                                            <Trophy size={36} className="da-minijeux-amber" aria-hidden="true" />
                                            <p className="da-minijeux-kicker">Gagnant</p>
                                            <h2 className="da-minijeux-title text-lg">{winnerName || 'Personne'}</h2>
                                        </div>

                                        {/* Leaderboard */}
                                        {leaderboard.length > 0 && (
                                            <div className="da-minijeux-leaderboard da-minijeux-scroll w-full">
                                                {leaderboard.map((entry: any, i: number) => (
                                                    <div
                                                        key={entry.id}
                                                        className="da-minijeux-leader-row"
                                                        data-rank={i === 0 ? "1" : undefined}
                                                    >
                                                        <span className="da-minijeux-rank" data-rank={i === 0 ? "1" : undefined}>
                                                            #{i + 1}
                                                        </span>
                                                        <MemberAvatar src={entry.avatar} name={entry.name} className="da-minijeux-avatar-sm" />
                                                        <span className="da-minijeux-title flex-1 truncate text-[11px]">{entry.name}</span>
                                                        <span className="da-minijeux-leader-score">
                                                            <strong className="da-minijeux-acc-ink">{entry.score ?? 0}</strong> pts
                                                            <small>{entry.wordsFound} mots</small>
                                                        </span>
                                                        <div className="flex gap-0.5">
                                                            {[...Array(Math.max(0, entry.lives))].map((_, li) => (
                                                                <Heart key={li} size={9} className="da-minijeux-life" fill="currentColor" aria-hidden="true" />
                                                            ))}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {/* Actions */}
                                        <div className="flex flex-wrap justify-center gap-2 pt-1">
                                            {isHost ? (
                                                <button
                                                    type="button"
                                                    onClick={handleRestart}
                                                    className="da-minijeux-btn"
                                                    data-variant="main"
                                                    data-size="sm"
                                                >
                                                    Rejouer
                                                </button>
                                            ) : (
                                                <div className="da-minijeux-chip" data-tone="acc">
                                                    <Loader2 size={10} className="da-minijeux-spin" aria-hidden="true" />
                                                    Attente de l&apos;hôte...
                                                </div>
                                            )}
                                            <button
                                                type="button"
                                                onClick={(e) => handleLeave(e)}
                                                className="da-minijeux-btn"
                                                data-variant="ghost"
                                                data-size="sm"
                                            >
                                                Quitter
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* ─── MATCH INTERFACE (ARENA) ─── */}
                            {isMatchActive && (
                                <div className="da-minijeux-arena-fill">
                                    {gameState.players.map((p: any, i: number) => {
                                        const pos = playerPositions[i];
                                        if (!pos) return null;

                                        const isActive = p.id === currentPlayer?.id && gameState.state === 'PLAYING';
                                        const isExploding = p.id === explosionPlayerId;
                                        const isBottom = pos.y > 0;
                                        const scale = p.isSpectator ? 0.55 : (isActive ? pos.scale * 1.08 : pos.scale);

                                        return (
                                            <div
                                                key={p.id}
                                                className="da-minijeux-player"
                                                data-disconnected={!(p.isConnected || p.isBot) ? "true" : undefined}
                                                style={{
                                                    left: `${50 + pos.x}%`,
                                                    top: `${50 + pos.y}%`,
                                                    transform: `translate(-50%, -50%) scale(${scale})`,
                                                    opacity: p.isConnected || p.isBot ? (p.isSpectator ? 0.55 : 1) : 0.4,
                                                }}
                                            >
                                                <div
                                                    className="da-minijeux-avatar"
                                                    data-active={isActive ? "true" : undefined}
                                                    data-exploding={isExploding ? "true" : undefined}
                                                    data-ready={p.isReady ? "true" : undefined}
                                                    data-out={p.lives === 0 || p.isSpectator ? "true" : undefined}
                                                >
                                                    <MemberAvatar src={p.userAvatar} name={p.userName} className="da-minijeux-avatar-img" />

                                                    {/* STATUS INDICATORS */}
                                                    {gameState.state === 'LOBBY' && !p.isSpectator && (
                                                        <span className="da-minijeux-player-status">
                                                            {p.isReady
                                                                ? <CheckCircle2 size={16} className="da-minijeux-ok" aria-hidden="true" />
                                                                : <XCircle size={16} className="da-minijeux-muted" aria-hidden="true" />}
                                                        </span>
                                                    )}

                                                    {/* LIVES */}
                                                    <div className="da-minijeux-lives" data-position={isBottom ? "bottom" : "top"}>
                                                        {[...Array(gameState.config?.startingLives || 3)].map((_, li) => (
                                                            li < p.lives
                                                                ? <Heart key={li} size={10} className="da-minijeux-life" fill="currentColor" aria-hidden="true" />
                                                                : <Heart key={li} size={10} className="da-minijeux-life" data-empty="true" aria-hidden="true" />
                                                        ))}
                                                    </div>

                                                    {/* PLAYER NAME + SCORE */}
                                                    <div className="da-minijeux-player-label" data-position={isBottom ? "bottom" : "top"}>
                                                        <span
                                                            className="da-minijeux-player-name"
                                                            data-active={isActive ? "true" : undefined}
                                                        >
                                                            {p.userName}
                                                        </span>
                                                        {!p.isSpectator && (
                                                            <span className="da-minijeux-player-score">
                                                                {(p.score ?? 0) > 0 ? `${p.score} pts` : "—"}
                                                                {(p.combo ?? 0) >= 2 ? ` · ×${p.combo}` : ""}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}

                                    {/* ANIMATED BOMB & DIRECTION ARROW */}
                                    {gameState.state === 'PLAYING' && (
                                        <>
                                            {(() => {
                                                const currentIdx = activePlayers.findIndex((ap: any) => ap.id === currentPlayer?.id);
                                                if (currentIdx === -1 || activePlayers.length === 0) return null;
                                                // Player 0 at Top = 0 degrees CSS rotation if laser div points up
                                                const targetAngleDeg = (currentIdx / activePlayers.length) * 360;

                                                return (
                                                    <div
                                                        className="da-minijeux-beam-wrap"
                                                        style={{ transform: `rotate(${targetAngleDeg}deg)` }}
                                                        aria-hidden="true"
                                                    >
                                                        <div className="da-minijeux-beam">
                                                            <span className="da-minijeux-beam-arrow">
                                                                <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                                                                    <path d="M12 2L20 12H16V22H8V12H4L12 2Z" fill="currentColor" />
                                                                </svg>
                                                            </span>
                                                        </div>
                                                    </div>
                                                );
                                            })()}

                                            <div
                                                key={`bomb-${gameState.currentTurnIndex}-${currentPlayer?.id ?? "none"}`}
                                                className="da-minijeux-bomb"
                                                data-urgent={localTimeLeft <= 3 ? "true" : undefined}
                                                data-tension={localTimeLeft <= 3 ? "high" : localTimeLeft <= 6 ? "mid" : undefined}
                                            >
                                                <span className="da-minijeux-bomb-spark" aria-hidden="true" />
                                                <Image
                                                    src="/assets/dofus/classes/13.png"
                                                    width={160}
                                                    height={160}
                                                    className="da-minijeux-bomb-img"
                                                    alt="Bombe"
                                                    priority
                                                />
                                            </div>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* TIMER LINÉAIRE (dans le flux : ne chevauche jamais l'input mobile) */}
                    {showTimer && (
                        <div className="da-minijeux-timer" data-urgent={localTimeLeft <= 3 ? "true" : undefined}>
                            <div className="da-minijeux-timer-head">
                                <span className="flex items-center gap-1.5">
                                    <Timer size={13} aria-hidden="true" />
                                    Temps Restant
                                </span>
                                <span className="da-minijeux-timer-value">{localTimeLeft}s</span>
                            </div>
                            <div
                                className="da-minijeux-gauge"
                                role="progressbar"
                                aria-label="Temps restant"
                                aria-valuemin={0}
                                aria-valuemax={turnTimeMax}
                                aria-valuenow={Math.max(0, localTimeLeft)}
                            >
                                <span className="da-minijeux-gauge-fill" style={{ width: `${timerPercent}%` }} />
                            </div>
                        </div>
                    )}

                    {/* ─── LOBBY ACTION BAR ─── */}
                    {gameState.state === 'LOBBY' && (
                        <div className="da-minijeux-lobby-bar">
                            {isHost ? (
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                    <button
                                        type="button"
                                        onClick={openOptionsModal}
                                        className="da-minijeux-iconbtn"
                                        title="Paramètres de la partie"
                                        aria-label="Paramètres de la partie"
                                    >
                                        <Settings size={18} aria-hidden="true" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleStartGame}
                                        disabled={!allReady}
                                        className="da-minijeux-btn"
                                        data-variant="main"
                                        data-size="lg"
                                    >
                                        <Zap size={15} aria-hidden="true" />
                                        {allReady ? "Lancer l'Épreuve" : !hasEnoughPlayers ? "Attente de joueurs" : "En attente des joueurs"}
                                    </button>
                                </div>
                            ) : (
                                !myPlayer?.isSpectator && (
                                    <button
                                        type="button"
                                        onClick={handleToggleReady}
                                        className="da-minijeux-btn"
                                        data-variant={myPlayer?.isReady ? "ok" : "ghost"}
                                        data-size="lg"
                                    >
                                        {myPlayer?.isReady ? (
                                            <>
                                                <Check size={15} aria-hidden="true" />
                                                Prêt !
                                            </>
                                        ) : "Se mettre Prêt"}
                                    </button>
                                )
                            )}
                        </div>
                    )}

                    {/* ─── GAME END OVERLAY (WINNER SCREEN) ─── */}
                    {showGameEnd && gameState && (
                        <div className="da-minijeux-end-overlay" role="dialog" aria-modal="true" aria-labelledby="bomb-end-title">
                            <div className="da-minijeux-end-card">
                                <div className="flex flex-col items-center gap-2">
                                    <Trophy size={56} className="da-minijeux-amber" aria-hidden="true" />
                                    <h2 id="bomb-end-title" className="da-minijeux-title text-3xl">Victoire !</h2>

                                    <div className="da-minijeux-winner-avatar mt-1">
                                        <MemberAvatar src={winnerData?.winnerAvatar} name={winnerData?.winnerName} />
                                    </div>
                                    <p className="da-minijeux-title text-lg da-minijeux-acc-ink">
                                        {winnerData?.winnerName || winnerName || "Fin de partie"}
                                    </p>
                                    <p className="da-minijeux-kicker">Épreuve Terminée</p>
                                    <p className="da-minijeux-end-score">
                                        <strong>{winnerData?.winnerScore ?? 0}</strong> pts
                                        <span> · </span>
                                        {winnerData?.wordsFound ?? 0} mots
                                    </p>
                                </div>

                                <div className="da-minijeux-end-board">
                                    <h3 className="da-minijeux-kicker">Classement de la session</h3>
                                    <div className="da-minijeux-leaderboard da-minijeux-scroll">
                                        {leaderboard.map((entry, i) => (
                                            <div
                                                key={entry?.id || `leaderboard-${i}`}
                                                className="da-minijeux-leader-row"
                                                data-rank={i === 0 ? "1" : undefined}
                                            >
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <span
                                                        className="da-minijeux-rank"
                                                        data-rank={i === 0 ? "1" : undefined}
                                                    >
                                                        #{i + 1}
                                                    </span>
                                                    <MemberAvatar
                                                        src={entry?.avatar}
                                                        name={entry?.name}
                                                        className="da-minijeux-avatar-sm"
                                                    />
                                                    <span className="da-minijeux-title truncate text-[11px]">
                                                        {entry?.name || 'Anonyme'}
                                                    </span>
                                                </div>
                                                <span className="da-minijeux-leader-score">
                                                    <strong className="da-minijeux-acc-ink">{entry?.score ?? 0}</strong> pts
                                                    <small>{entry?.wordsFound ?? 0} mots</small>
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="flex flex-col gap-2">
                                    <button
                                        type="button"
                                        onClick={handleRestart}
                                        className="da-minijeux-btn w-full"
                                        data-variant="main"
                                        data-size="lg"
                                    >
                                        <RotateCcw size={15} aria-hidden="true" />
                                        Rejouer l&apos;Épreuve
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowGameEnd(false)}
                                        className="da-minijeux-btn w-full"
                                        data-variant="ghost"
                                    >
                                        Retour au Salon
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </main>

                {/* INPUT AREA (Fixed at bottom) — masquée pour les spectateurs */}
                {!myPlayer?.isSpectator && (
                    <footer className="da-minijeux-footer">
                        <div className="da-minijeux-footer-inner">
                            <form onSubmit={handleSubmit} className="da-minijeux-word-form">
                                <input
                                    ref={inputRef}
                                    type="text"
                                    value={wordInput}
                                    onChange={handleInputChange}
                                    disabled={!isMyTurn || gameState.state !== 'PLAYING'}
                                    placeholder={
                                        gameState.state !== 'PLAYING'
                                            ? "En attente du lancement..."
                                            : isMyTurn
                                                ? "Tape ton mot ici..."
                                                : `Tour de ${currentPlayer?.userName ?? ''}...`
                                    }
                                    className="da-minijeux-input da-minijeux-word-input"
                                    data-active={isMyTurn && gameState.state === 'PLAYING' ? "true" : undefined}
                                    aria-label="Proposer un mot"
                                />
                                {isMyTurn && gameState.state === 'PLAYING' && (
                                    <button
                                        type="submit"
                                        className="da-minijeux-iconbtn da-minijeux-send"
                                        data-tone="active"
                                        aria-label="Envoyer le mot"
                                    >
                                        <Send size={20} aria-hidden="true" />
                                    </button>
                                )}
                            </form>

                            {/* Indicateur de tour */}
                            <div
                                className="da-minijeux-turn"
                                data-mine={isMyTurn && isPlaying ? "true" : undefined}
                                aria-live="polite"
                            >
                                {isPlaying ? (
                                    isMyTurn ? (
                                        <>
                                            <Zap size={12} aria-hidden="true" />
                                            À toi de jouer
                                        </>
                                    ) : (
                                        <>
                                            <Timer size={12} aria-hidden="true" />
                                            Tour de {currentPlayer?.userName ?? "..."}
                                        </>
                                    )
                                ) : gameState.state === 'STARTING' ? (
                                    "Préparation..."
                                ) : (
                                    "En attente du lancement..."
                                )}
                            </div>

                            {/* LAST WORDS HISTORY (Combat Log Style) */}
                            <div className="da-minijeux-history">
                                {gameState.lastFoundWords?.map((found: any, i: number) => (
                                    <div
                                        key={`${found.word}-${i}`}
                                        className="da-minijeux-history-item"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="da-minijeux-title flex max-w-[150px] items-center gap-1.5 truncate text-[10px]">
                                                {found.isBot && <Bot size={12} className="da-minijeux-muted shrink-0" aria-hidden="true" />}
                                                {found.playerName}
                                            </span>
                                            <span className="da-minijeux-chip" data-tone="ok">Validé</span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="da-minijeux-history-word min-w-0">
                                                {highlightCompoundWord(found.word, gameState.currentSyllable)}
                                            </div>
                                            {typeof found.points === "number" && (
                                                <span className="da-minijeux-history-points">+{found.points}</span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div className="da-minijeux-info-row">
                                {gameState.state === 'PLAYING' ? (
                                    <>
                                        <span className="da-minijeux-info-pill" data-tone={isMyTurn ? "acc" : undefined}>
                                            <Info size={12} aria-hidden="true" />
                                            Contient{' '}
                                            <strong>&ldquo;{gameState.currentSyllable}&rdquo;</strong>
                                        </span>
                                        {gameState.currentSyllableCategory && gameState.config?.dictionaryMode !== 'dofus' && (
                                            <span className="da-minijeux-info-pill" data-tone="acc">
                                                Indice : {gameState.currentSyllableCategory}
                                            </span>
                                        )}
                                        <span className="da-minijeux-info-pill">
                                            <AlertCircle size={12} aria-hidden="true" />
                                            Dict. {gameState.config?.dictionaryMode === 'dofus' ? 'Dofus' : gameState.config?.dictionaryMode === 'mixed' ? 'Mixte' : 'FR'}
                                        </span>
                                        {gameState.currentSyllableDifficulty && (
                                            <span className="da-minijeux-info-pill" data-tone="acc">
                                                <Sparkles size={12} aria-hidden="true" />
                                                Palier {DIFFICULTY_LABELS[gameState.currentSyllableDifficulty] ?? gameState.currentSyllableDifficulty}
                                            </span>
                                        )}
                                        {isSuddenDeath && (
                                            <span className="da-minijeux-chip" data-tone="warn">Mort subite</span>
                                        )}
                                    </>
                                ) : (
                                    <span className="da-minijeux-muted">Lance la partie pour commencer</span>
                                )}
                            </div>

                            {/* ALPHABET PROGRESS — visible pendant PLAYING */}
                            {gameState.state === 'PLAYING' && myPlayer && (
                                <div className="flex flex-col gap-1.5">
                                    <div className="flex items-center justify-between px-1">
                                        <span className="da-minijeux-kicker flex items-center gap-1.5">
                                            <Sparkles size={10} className="da-minijeux-amber" aria-hidden="true" />
                                            Vie Bonus
                                        </span>
                                        <span className="da-minijeux-kicker">
                                            {myPlayer.alphabet?.length ?? 0}/26 lettres
                                        </span>
                                    </div>
                                    <div className="da-minijeux-alphabet">
                                        {"ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(char => (
                                            <span
                                                key={char}
                                                className="da-minijeux-letter"
                                                data-found={myPlayer?.alphabet?.includes(char) ? "true" : undefined}
                                            >
                                                {char}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </footer>
                )}

                {/* --- CONFIGURATION MODAL (Host Only) --- */}
                {showOptions && isHost && (
                    <MiniGameDialog
                        open
                        titleId="bomb-options-title"
                        descriptionId="bomb-options-desc"
                        className="da-minijeux-dialog-settings"
                        onClose={closeOptionsModal}
                    >
                        <MiniGameHeader
                            as="h2"
                            headingId="bomb-options-title"
                            className="da-minijeux-dialog-head"
                            icon={<Settings size={20} aria-hidden="true" />}
                            kicker="Sigil-Bomb · Réglages de l'hôte"
                            title="Configuration"
                            actions={(
                                <button
                                    type="button"
                                    onClick={closeOptionsModal}
                                    className="da-minijeux-iconbtn"
                                    aria-label="Fermer la configuration"
                                >
                                    <XCircle size={18} aria-hidden="true" />
                                </button>
                            )}
                        />

                        <div className="da-minijeux-dialog-body">
                            <p id="bomb-options-desc" className="da-minijeux-settings-intro">
                                Ajustez la manche avant de lancer l&apos;Épreuve. Chaque réglage est appliqué au salon et visible par tous les joueurs.
                            </p>

                            <section className="da-minijeux-settings-panel" aria-labelledby="bomb-settings-mode-title">
                                <div className="da-minijeux-settings-head">
                                    <h3 id="bomb-settings-mode-title" className="da-minijeux-settings-title">
                                        <Bot size={14} aria-hidden="true" />
                                        Mode de jeu
                                    </h3>
                                </div>
                                <div className="da-minijeux-settings-row">
                                    <div className="min-w-0">
                                        <span className="da-minijeux-field-label">Mode Solo (Robot Crâ-Mée)</span>
                                        <p id="bomb-solo-help" className="da-minijeux-settings-help">
                                            Permet de jouer seul contre un bot. Une partie solo n&apos;est jamais classée.
                                        </p>
                                    </div>
                                    <button
                                        id="bomb-solo-mode"
                                        type="button"
                                        role="switch"
                                        aria-checked={!!activeConfig?.isSoloMode}
                                        aria-label="Mode Solo (Robot Crâ-Mée)"
                                        aria-describedby="bomb-solo-help"
                                        onClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            applyConfigPatch({ isSoloMode: !activeConfig?.isSoloMode }, "discrete");
                                        }}
                                        className="da-minijeux-switch"
                                    >
                                        <span />
                                    </button>
                                </div>
                            </section>

                            <section className="da-minijeux-settings-panel" aria-labelledby="bomb-settings-rhythm-title">
                                <div className="da-minijeux-settings-head">
                                    <h3 id="bomb-settings-rhythm-title" className="da-minijeux-settings-title">
                                        <Timer size={14} aria-hidden="true" />
                                        Rythme de la partie
                                    </h3>
                                </div>

                                <div className="da-minijeux-field">
                                    <div className="da-minijeux-field-head">
                                        <label htmlFor="bomb-starting-lives" className="da-minijeux-field-label">Vies de départ</label>
                                        <span className="da-minijeux-field-value">
                                            {activeConfig?.startingLives ?? 3}
                                            <Heart size={12} fill="currentColor" aria-hidden="true" />
                                        </span>
                                    </div>
                                    <input
                                        id="bomb-starting-lives"
                                        type="range"
                                        min={BOMB_CONFIG_BOUNDS.startingLives.min}
                                        max={BOMB_CONFIG_BOUNDS.startingLives.max}
                                        step="1"
                                        value={activeConfig?.startingLives ?? 3}
                                        aria-valuetext={`${activeConfig?.startingLives ?? 3} ${((activeConfig?.startingLives ?? 3) > 1) ? "vies" : "vie"}`}
                                        aria-describedby="bomb-starting-lives-help"
                                        onChange={(e) => {
                                            e.stopPropagation();
                                            applyConfigPatch({ startingLives: parseInt(e.target.value, 10) });
                                        }}
                                        {...configSliderInteraction}
                                        className="da-minijeux-range"
                                    />
                                    <div className="da-minijeux-range-scale" aria-hidden="true">
                                        <span>{BOMB_CONFIG_BOUNDS.startingLives.min}</span>
                                        <span>{BOMB_CONFIG_BOUNDS.startingLives.max}</span>
                                    </div>
                                    <p id="bomb-starting-lives-help" className="da-minijeux-settings-help">
                                        Nombre de vies avant l&apos;élimination. Chaque explosion retire une vie.
                                    </p>
                                </div>

                                <div className="da-minijeux-field">
                                    <div className="da-minijeux-field-head">
                                        <label htmlFor="bomb-turn-time" className="da-minijeux-field-label">Temps par tour</label>
                                        <span className="da-minijeux-field-value">{activeConfig?.turnTime ?? 12}s</span>
                                    </div>
                                    <input
                                        id="bomb-turn-time"
                                        type="range"
                                        min={BOMB_CONFIG_BOUNDS.turnTime.min}
                                        max={BOMB_CONFIG_BOUNDS.turnTime.max}
                                        step="1"
                                        value={activeConfig?.turnTime ?? 12}
                                        aria-valuetext={`${activeConfig?.turnTime ?? 12} secondes`}
                                        aria-describedby="bomb-turn-time-help"
                                        onChange={(e) => {
                                            e.stopPropagation();
                                            applyConfigPatch({ turnTime: parseInt(e.target.value, 10) });
                                        }}
                                        {...configSliderInteraction}
                                        className="da-minijeux-range"
                                    />
                                    <div className="da-minijeux-range-scale" aria-hidden="true">
                                        <span>{BOMB_CONFIG_BOUNDS.turnTime.min} s</span>
                                        <span>{BOMB_CONFIG_BOUNDS.turnTime.max} s</span>
                                    </div>
                                    <p id="bomb-turn-time-help" className="da-minijeux-settings-help">
                                        Durée maximale de la mèche au début d&apos;un tour, avant la mort subite.
                                    </p>
                                </div>

                                <div className="da-minijeux-field">
                                    <div className="da-minijeux-field-head">
                                        <label htmlFor="bomb-min-turn" className="da-minijeux-field-label">Mèche minimale transmise</label>
                                        <span className="da-minijeux-field-value">{activeConfig?.minTurnDuration ?? 2}s</span>
                                    </div>
                                    <input
                                        id="bomb-min-turn"
                                        type="range"
                                        min={BOMB_CONFIG_BOUNDS.minTurnDuration.min}
                                        max={BOMB_CONFIG_BOUNDS.minTurnDuration.max}
                                        step="1"
                                        value={activeConfig?.minTurnDuration ?? 2}
                                        aria-valuetext={`${activeConfig?.minTurnDuration ?? 2} secondes`}
                                        aria-describedby="bomb-min-turn-help"
                                        onChange={(e) => {
                                            e.stopPropagation();
                                            applyConfigPatch({ minTurnDuration: parseInt(e.target.value, 10) });
                                        }}
                                        {...configSliderInteraction}
                                        className="da-minijeux-range"
                                    />
                                    <div className="da-minijeux-range-scale" aria-hidden="true">
                                        <span>{BOMB_CONFIG_BOUNDS.minTurnDuration.min} s</span>
                                        <span>{BOMB_CONFIG_BOUNDS.minTurnDuration.max} s</span>
                                    </div>
                                    <p id="bomb-min-turn-help" className="da-minijeux-settings-help">
                                        Temps minimal conservé par le joueur suivant quand la bombe est transmise.
                                    </p>
                                </div>
                            </section>

                            <section className="da-minijeux-settings-panel" aria-labelledby="bomb-settings-words-title">
                                <div className="da-minijeux-settings-head">
                                    <h3 id="bomb-settings-words-title" className="da-minijeux-settings-title">
                                        <Sparkles size={14} aria-hidden="true" />
                                        Mots et difficulté
                                    </h3>
                                </div>

                                <div className="da-minijeux-field">
                                    <span id="bomb-syllable-label" className="da-minijeux-field-label">Difficulté des syllabes</span>
                                    <div className="da-minijeux-choice-row" data-inline="true" role="group" aria-labelledby="bomb-syllable-label">
                                        {([
                                            { id: 'easy', label: 'Facile' },
                                            { id: 'medium', label: 'Normal' },
                                            { id: 'hard', label: 'Expert' },
                                        ] as const).map(level => (
                                            <button
                                                key={level.id}
                                                type="button"
                                                aria-pressed={activeConfig?.syllableDifficulty === level.id}
                                                onClick={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    applyConfigPatch({ syllableDifficulty: level.id }, "discrete");
                                                }}
                                                className="da-minijeux-choice"
                                            >
                                                <span>{level.label}</span>
                                                {activeConfig?.syllableDifficulty === level.id && <Check size={13} aria-hidden="true" />}
                                            </button>
                                        ))}
                                    </div>
                                    <p className="da-minijeux-settings-help">
                                        La difficulté des syllabes monte par paliers au fil des échanges ; « Expert » reste exigeant du début à la fin.
                                    </p>
                                </div>

                                <div className="da-minijeux-field">
                                    <span id="bomb-dictionary-label" className="da-minijeux-field-label">Mode Dictionnaire</span>
                                    <div className="da-minijeux-choice-row" role="group" aria-labelledby="bomb-dictionary-label">
                                        {([
                                            { id: 'dofus', label: 'Strict (Dofus Items & Mobs)' },
                                            { id: 'mixed', label: 'Mixte (Dofus + Dictionnaire FR)' },
                                            { id: 'fr', label: 'Général (FR Uniquement)' }
                                        ] as const).map(mode => (
                                            <button
                                                key={mode.id}
                                                type="button"
                                                aria-pressed={activeConfig?.dictionaryMode === mode.id}
                                                onClick={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    applyConfigPatch({ dictionaryMode: mode.id }, "discrete");
                                                }}
                                                className="da-minijeux-choice"
                                            >
                                                <span>{mode.label}</span>
                                                {activeConfig?.dictionaryMode === mode.id && <Check size={13} aria-hidden="true" />}
                                            </button>
                                        ))}
                                    </div>
                                    <p className="da-minijeux-settings-help">
                                        Strict : noms Dofus uniquement. Mixte : Dofus et mots français courants. Général : français uniquement.
                                    </p>
                                </div>
                            </section>

                            <section className="da-minijeux-settings-panel" aria-labelledby="bomb-settings-sudden-title">
                                <div className="da-minijeux-settings-head">
                                    <h3 id="bomb-settings-sudden-title" className="da-minijeux-settings-title">
                                        <Zap size={14} aria-hidden="true" />
                                        Mort subite
                                    </h3>
                                </div>
                                <div className="da-minijeux-settings-row">
                                    <div className="min-w-0">
                                        <span className="da-minijeux-field-label">Mort subite (temps réduit)</span>
                                        <p id="bomb-sudden-help" className="da-minijeux-settings-help">
                                            Quand il ne reste que deux joueurs, la mèche maximale est réduite de 30 % après le nombre d&apos;échanges choisi.
                                        </p>
                                    </div>
                                    <button
                                        id="bomb-sudden-death"
                                        type="button"
                                        role="switch"
                                        aria-checked={!!activeConfig?.suddenDeathEnabled}
                                        aria-label="Mort subite"
                                        aria-describedby="bomb-sudden-help"
                                        onClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            applyConfigPatch({ suddenDeathEnabled: !activeConfig?.suddenDeathEnabled }, "discrete");
                                        }}
                                        className="da-minijeux-switch"
                                    >
                                        <span />
                                    </button>
                                </div>
                                {activeConfig?.suddenDeathEnabled && (
                                    <div className="da-minijeux-field">
                                        <div className="da-minijeux-field-head">
                                            <label htmlFor="bomb-sudden-exchanges" className="da-minijeux-field-label">
                                                Échanges avant réduction
                                            </label>
                                            <span className="da-minijeux-field-value">{activeConfig?.suddenDeathExchanges ?? 12}</span>
                                        </div>
                                        <input
                                            id="bomb-sudden-exchanges"
                                            type="range"
                                            min={BOMB_CONFIG_BOUNDS.suddenDeathExchanges.min}
                                            max={BOMB_CONFIG_BOUNDS.suddenDeathExchanges.max}
                                            step="1"
                                            value={activeConfig?.suddenDeathExchanges ?? 12}
                                            aria-valuetext={`${activeConfig?.suddenDeathExchanges ?? 12} échanges`}
                                            aria-describedby="bomb-sudden-exchanges-help"
                                            onChange={(e) => {
                                                e.stopPropagation();
                                                applyConfigPatch({ suddenDeathExchanges: parseInt(e.target.value, 10) });
                                            }}
                                            {...configSliderInteraction}
                                            className="da-minijeux-range"
                                        />
                                        <div className="da-minijeux-range-scale" aria-hidden="true">
                                            <span>{BOMB_CONFIG_BOUNDS.suddenDeathExchanges.min}</span>
                                            <span>{BOMB_CONFIG_BOUNDS.suddenDeathExchanges.max}</span>
                                        </div>
                                        <p id="bomb-sudden-exchanges-help" className="da-minijeux-settings-help">
                                            Nombre d&apos;échanges entre les deux derniers joueurs avant l&apos;activation de la mort subite.
                                        </p>
                                    </div>
                                )}
                            </section>
                        </div>

                        <div className="da-minijeux-dialog-foot">
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    closeOptionsModal();
                                    handleStartGame();
                                }}
                                disabled={!allReady}
                                className="da-minijeux-btn"
                                data-variant="main"
                                data-size="lg"
                            >
                                <Zap size={15} aria-hidden="true" />
                                {allReady ? "Lancer l'Épreuve" : !hasEnoughPlayers ? "Attente de joueurs (ou Mode Solo)" : "En attente des joueurs"}
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    closeOptionsModal();
                                }}
                                className="da-minijeux-btn"
                                data-variant="ghost"
                            >
                                Fermer
                            </button>
                        </div>
                    </MiniGameDialog>
                )}

                {/* --- AUDIO SETTINGS MODAL --- */}
                {showAudioSettings && (
                    <MiniGameDialog
                        open
                        titleId="bomb-audio-title"
                        descriptionId="bomb-audio-desc"
                        className="da-minijeux-dialog-settings"
                        onClose={() => setShowAudioSettings(false)}
                    >
                        <MiniGameHeader
                            as="h2"
                            headingId="bomb-audio-title"
                            className="da-minijeux-dialog-head"
                            icon={<Volume2 size={20} aria-hidden="true" />}
                            kicker="Sigil-Bomb · Préférences locales"
                            title="Audio"
                            actions={(
                                <button
                                    type="button"
                                    onClick={() => setShowAudioSettings(false)}
                                    className="da-minijeux-iconbtn"
                                    aria-label="Fermer les paramètres audio"
                                >
                                    <XCircle size={18} aria-hidden="true" />
                                </button>
                            )}
                        />

                        <div className="da-minijeux-dialog-body">
                            <p id="bomb-audio-desc" className="da-minijeux-settings-intro">
                                Ces volumes restent enregistrés dans votre navigateur et ne modifient rien pour les autres joueurs.
                            </p>
                            <section className="da-minijeux-settings-panel" aria-labelledby="bomb-audio-levels-title">
                                <div className="da-minijeux-settings-head">
                                    <h3 id="bomb-audio-levels-title" className="da-minijeux-settings-title">
                                        <Volume2 size={14} aria-hidden="true" />
                                        Volumes
                                    </h3>
                                </div>
                                <div className="da-minijeux-field">
                                    <div className="da-minijeux-field-head">
                                        <label htmlFor="bomb-master-volume" className="da-minijeux-field-label">Volume Général</label>
                                        <span className="da-minijeux-field-value">{Math.round(masterVolume * 100)}%</span>
                                    </div>
                                    <input
                                        id="bomb-master-volume"
                                        type="range"
                                        min="0"
                                        max="1"
                                        step="0.05"
                                        value={masterVolume}
                                        aria-valuetext={`${Math.round(masterVolume * 100)} %`}
                                        aria-describedby="bomb-master-volume-help"
                                        onChange={(e) => setMasterVolume(parseFloat(e.target.value))}
                                        className="da-minijeux-range"
                                    />
                                    <div className="da-minijeux-range-scale" aria-hidden="true">
                                        <span>0 %</span>
                                        <span>100 %</span>
                                    </div>
                                    <p id="bomb-master-volume-help" className="da-minijeux-settings-help">
                                        Règle le volume global des effets sonores de Sigil-Bomb.
                                    </p>
                                </div>

                                <div className="da-minijeux-field">
                                    <div className="da-minijeux-field-head">
                                        <label htmlFor="bomb-tick-volume" className="da-minijeux-field-label">Volume du Tic-Tac</label>
                                        <span className="da-minijeux-field-value">{Math.round(tickVolume * 100)}%</span>
                                    </div>
                                    <input
                                        id="bomb-tick-volume"
                                        type="range"
                                        min="0"
                                        max="1"
                                        step="0.05"
                                        value={tickVolume}
                                        aria-valuetext={`${Math.round(tickVolume * 100)} %`}
                                        aria-describedby="bomb-tick-volume-help"
                                        onChange={(e) => setTickVolume(parseFloat(e.target.value))}
                                        className="da-minijeux-range"
                                    />
                                    <div className="da-minijeux-range-scale" aria-hidden="true">
                                        <span>0 %</span>
                                        <span>100 %</span>
                                    </div>
                                    <p id="bomb-tick-volume-help" className="da-minijeux-settings-help">
                                        Ajuste spécifiquement le bruit du temps qui s&apos;écoule et le tic-tac d&apos;urgence.
                                    </p>
                                </div>
                            </section>
                        </div>

                        <div className="da-minijeux-dialog-foot">
                            <button
                                type="button"
                                onClick={() => {
                                    setShowAudioSettings(false);
                                    playTick();
                                }}
                                className="da-minijeux-btn"
                                data-variant="main"
                                data-size="lg"
                            >
                                Enregistrer
                            </button>
                        </div>
                    </MiniGameDialog>
                )}

                {/* TUTORIAL MODAL */}
                {showTutorial && (
                    <BombTutorialModal
                        viewerKey={session?.user?.id}
                        onClose={closeTutorial}
                    />
                )}
            </MiniGameShell>
        </BombErrorBoundary>
    );
}
