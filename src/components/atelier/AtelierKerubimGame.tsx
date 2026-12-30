"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { io, type Socket } from "socket.io-client";
import {
    Check,
    Clock,
    Crown,
    Hammer,
    HelpCircle,
    Loader2,
    LogOut,
    Package,
    Play,
    RotateCcw,
    Trophy,
    Users,
    X,
} from "lucide-react";
import { buildWsUrl } from "@/lib/socket-utils";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { cn } from "@/lib/utils";
import { MiniGameShell } from "@/components/games/shell/MiniGameShell";
import { MiniGameHeader } from "@/components/games/shell/MiniGameHeader";
import {
    MiniGameButton,
    MiniGameChip,
    MiniGamePanel,
} from "@/components/games/shell/MiniGamePrimitives";
import { MiniGameTutorial } from "@/components/games/tutorial/MiniGameTutorial";
import { useMiniGameTutorial } from "@/components/games/tutorial/useMiniGameTutorial";

type AtelierPhase = "LOBBY" | "PLAYING" | "ROUND_END" | "FINISHED";

interface PlayerView {
    userId: string;
    userName: string;
    userAvatar?: string;
    isConnected: boolean;
    isReady: boolean;
    hasAnswered?: boolean;
    score?: number;
}

interface IngredientHiddenView {
    hidden: true;
}

interface IngredientVisibleView {
    name: string;
    iconUrl: string;
    quantity: number;
}

type RecipeIngredientView = IngredientHiddenView | IngredientVisibleView;

interface RoundView {
    round: number;
    totalRounds: number;
    endsAt: number;
    durationMs: number;
    resultName: string;
    resultIconUrl: string;
    resultTypeName: string;
    level: number;
    jobName: string | null;
    ingredients: RecipeIngredientView[];
    options: string[];
}

interface RevealResultView {
    userId: string;
    userName: string;
    optionIndex: number | null;
    correct: boolean;
    points: number;
}

interface RevealView {
    round: number;
    totalRounds: number;
    correctIndex: number;
    correctName: string;
    correctIconUrl: string;
    options: { name: string; iconUrl: string }[];
    recipe: {
        resultName: string;
        resultIconUrl: string;
        resultTypeName?: string;
        level: number;
        jobName: string | null;
        ingredients: { name: string; iconUrl: string; quantity: number }[];
    };
    results: RevealResultView[];
}

interface LeaderboardEntry {
    rank: number;
    userId: string;
    userName: string;
    userAvatar?: string;
    score: number;
}

interface SyncState {
    roomId: string;
    state: AtelierPhase;
    hostUserId: string | null;
    currentRound: number;
    totalRounds: number;
    maxRounds: number;
    timePerRound: number;
    phaseEndsAt?: number | null;
    players: PlayerView[];
    round?: RoundView | null;
    reveal?: RevealView | null;
    leaderboard?: LeaderboardEntry[];
}

interface RoomSummary {
    roomId: string;
    playerCount: number;
    maxPlayers: number;
    hostName: string;
    state: string;
    maxRounds: number;
    timePerRound: number;
}

const ROUND_CHOICES = [5, 10, 15, 20] as const;
const TIME_CHOICES = [10, 15, 20, 30] as const;
const REVEAL_DURATION_MS = 5000;

function isHiddenIngredient(ingredient: RecipeIngredientView): ingredient is IngredientHiddenView {
    return "hidden" in ingredient && ingredient.hidden === true;
}

function defaultRoomId(guildId: string): string {
    const safe = guildId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 50);
    return `ATL-${safe || "GUILDE"}`;
}

function randomRoomId(): string {
    return `ATL-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

function ItemIcon({
    src,
    alt,
    className,
}: {
    src?: string;
    alt: string;
    className?: string;
}) {
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        setFailed(false);
    }, [src]);

    if (!src || failed) {
        return (
            <span className={cn("da-mg-icon-fallback", className)} role="img" aria-label={alt}>
                <Package className="h-1/2 w-1/2" aria-hidden="true" />
            </span>
        );
    }

    return (
        // eslint-disable-next-line @next/next/no-img-element -- icônes locales d'objets Dofus résolues côté serveur
        <img
            src={src}
            alt={alt}
            className={className}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            onLoad={(event) => {
                // Le proxy d'assets renvoie un PNG transparent 1×1 quand l'icône manque :
                // on bascule alors sur le pictogramme local plutôt qu'un carré vide.
                const image = event.currentTarget;
                if (image.naturalWidth <= 1 || image.naturalHeight <= 1) setFailed(true);
            }}
        />
    );
}

export default function AtelierKerubimGame({
    guildId,
    userId,
    initialRoomId,
}: {
    guildId: string;
    userId: string;
    userName: string;
    userAvatar?: string;
    initialRoomId?: string;
}) {
    const reduceMotion = useReducedMotion();
    const socketRef = useRef<Socket | null>(null);
    const [connected, setConnected] = useState(false);
    const [sync, setSync] = useState<SyncState | null>(null);
    const [rooms, setRooms] = useState<RoomSummary[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [selectedOption, setSelectedOption] = useState<number | null>(null);
    const [pendingKey, setPendingKey] = useState<string | null>(null);
    const [now, setNow] = useState(() => Date.now());
    const answeredKeyRef = useRef<string | null>(null);

    const joinRoom = useCallback((roomId: string) => {
        const socket = socketRef.current;
        if (!socket) return;
        setError(null);
        setSelectedOption(null);
        socket.emit("atelier:room:join", { roomId });
    }, []);

    useEffect(() => {
        const socket = io(buildWsUrl(), {
            path: "/socket.io/",
            transports: ["websocket", "polling"],
            withCredentials: true,
            query: { guildId },
        });
        socketRef.current = socket;

        const initial = initialRoomId ?? defaultRoomId(guildId);

        const handleConnect = () => {
            setConnected(true);
            socket.emit("atelier:room:list");
            joinRoom(initial);
        };
        const handleDisconnect = () => setConnected(false);
        const handleConnectError = () => {
            setConnected(false);
            setError("Connexion au serveur de jeu impossible.");
        };
        const handleJoined = (data: { roomId?: string }) => {
            if (data?.roomId) {
                setError(null);
            }
        };
        const handleSync = (state: SyncState) => {
            setSync(state);
            setError(null);
        };
        const handleRoomList = (list: RoomSummary[]) => {
            setRooms(Array.isArray(list) ? list : []);
        };
        const handleError = (payload: { message?: string }) => {
            setError(payload?.message || "Erreur du salon.");
        };

        socket.on("connect", handleConnect);
        socket.on("disconnect", handleDisconnect);
        socket.on("connect_error", handleConnectError);
        socket.on("atelier:room:joined", handleJoined);
        socket.on("atelier:sync", handleSync);
        socket.on("atelier:room:list", handleRoomList);
        socket.on("atelier:error", handleError);

        return () => {
            socket.removeAllListeners();
            socket.disconnect();
            socketRef.current = null;
            setConnected(false);
        };
    }, [guildId, initialRoomId, joinRoom]);

    const phase = sync?.state ?? null;
    const me = useMemo(
        () => sync?.players.find((player) => player.userId === userId) ?? null,
        [sync, userId],
    );
    const isHost = Boolean(sync?.hostUserId && sync.hostUserId === userId);
    const tutorial = useMiniGameTutorial({
        gameId: "atelier",
        viewerKey: userId,
        canAutoOpen: phase === null || phase === "LOBBY",
    });
    const activePlayers = useMemo(
        () => (sync ? sync.players.filter((player) => player.isConnected) : []),
        [sync],
    );
    const currentKey =
        phase === "PLAYING" && sync?.round
            ? `${sync.currentRound}-${sync.round.endsAt}`
            : "";
    const answeredNow = Boolean(
        currentKey && (me?.hasAnswered || pendingKey === currentKey),
    );

    useEffect(() => {
        if (answeredKeyRef.current && answeredKeyRef.current !== currentKey) {
            answeredKeyRef.current = null;
        }
        setSelectedOption(null);
    }, [currentKey]);

    const endsAt =
        phase === "PLAYING"
            ? sync?.round?.endsAt ?? null
            : phase === "ROUND_END"
              ? sync?.phaseEndsAt ?? null
              : null;
    const durationMs =
        phase === "PLAYING"
            ? Math.max(1, sync?.round?.durationMs ?? 1)
            : REVEAL_DURATION_MS;

    useEffect(() => {
        if (!endsAt) return;
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 100);
        return () => window.clearInterval(timer);
    }, [endsAt]);

    const remainingMs = endsAt ? Math.max(0, endsAt - now) : 0;
    const remainingSeconds = Math.ceil(remainingMs / 1000);
    const seepPercent = endsAt
        ? Math.max(0, Math.min(100, (remainingMs / durationMs) * 100))
        : 0;

    const submitAnswer = useCallback(
        (optionIndex: number) => {
            if (!sync || sync.state !== "PLAYING" || !sync.round) return;
            if (sync.players.find((player) => player.userId === userId)?.hasAnswered) return;
            const key = `${sync.currentRound}-${sync.round.endsAt}`;
            if (answeredKeyRef.current === key) return;
            answeredKeyRef.current = key;
            setPendingKey(key);
            setSelectedOption(optionIndex);
            setError(null);
            socketRef.current?.emit("atelier:answer", {
                round: sync.currentRound,
                optionIndex,
            });
        },
        [sync, userId],
    );

    useEffect(() => {
        if (phase !== "PLAYING") return;
        const handler = (event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const target = event.target as HTMLElement | null;
            const tag = target?.tagName ?? "";
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
            if (event.key >= "1" && event.key <= "5") {
                const index = Number(event.key) - 1;
                setSelectedOption(index);
                event.preventDefault();
                return;
            }
            if (event.key === "Enter" && selectedOption !== null) {
                submitAnswer(selectedOption);
                event.preventDefault();
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, [phase, selectedOption, submitAnswer]);

    const handleLeave = useCallback(() => {
        const socket = socketRef.current;
        if (!socket) return;
        socket.emit("atelier:room:leave");
        socket.emit("atelier:room:list");
        setSync(null);
        setPendingKey(null);
        setSelectedOption(null);
        setError(null);
    }, []);

    let liveMessage = "";
    if (phase === "LOBBY" && sync) {
        liveMessage = `Salon ${sync.roomId}, ${activePlayers.length} joueur(s).`;
    } else if (phase === "PLAYING" && sync?.round) {
        liveMessage = `Manche ${sync.round.round} sur ${sync.round.totalRounds}. Objet à fabriquer : ${sync.round.resultName}.`;
    } else if (phase === "ROUND_END" && sync?.reveal) {
        const result = sync.reveal.results.find((entry) => entry.userId === userId);
        liveMessage = result?.correct
            ? `Bonne réponse ! ${result.points} points.`
            : `Raté. La bonne réponse était ${sync.reveal.correctName}.`;
    } else if (phase === "FINISHED" && sync?.leaderboard?.[0]) {
        liveMessage = `Partie terminée. Victoire de ${sync.leaderboard[0].userName} avec ${sync.leaderboard[0].score} points.`;
    }

    const renderHeader = () => (
        <MiniGameHeader
            className="da-atelier-header"
            icon={<Hammer className="h-5 w-5" aria-hidden="true" />}
            kicker="La recette mystère"
            title="L'Atelier de Kerubim"
            subtitle="Reconstituez la recette légendaire en retrouvant l'ingrédient masqué."
            actions={
                <>
                    {sync ? (
                        <MiniGameChip>
                            <Users className="h-3.5 w-3.5" aria-hidden="true" />
                            {activePlayers.length}/8
                        </MiniGameChip>
                    ) : null}
                    {phase === "PLAYING" || phase === "ROUND_END" ? (
                        <MiniGameChip tone={remainingSeconds <= 5 ? "warn" : undefined}>
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            {remainingSeconds}s
                        </MiniGameChip>
                    ) : null}
                    <MiniGameButton
                        variant="ghost"
                        onClick={tutorial.openTutorial}
                        aria-label="Aide et tutoriel"
                    >
                        <HelpCircle className="h-4 w-4" aria-hidden="true" />
                        Comment jouer ?
                    </MiniGameButton>
                    <Link
                        href={`/dashboard/${guildId}/mini-jeux`}
                        className="da-minijeux-btn"
                        data-variant="ghost"
                        onClick={() => socketRef.current?.emit("atelier:room:leave")}
                    >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        Quitter
                    </Link>
                </>
            }
        />
    );

    const renderRoomBrowser = () => (
        <MiniGamePanel className="da-atelier-browser">
            <div className="da-mg-section-head">
                <MiniGameChip tone="acc">Salons</MiniGameChip>
                <h2 className="da-minijeux-title text-xl md:text-2xl">Choisir un établi</h2>
                <p className="da-mg-muted">
                    Jouez en solo pour vous entraîner, ou retrouvez votre guilde dans le salon commun.
                </p>
            </div>
            <div className="flex flex-wrap gap-2">
                <MiniGameButton
                    variant="main"
                    disabled={!connected}
                    onClick={() => joinRoom(defaultRoomId(guildId))}
                >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    Rejoindre le salon de la guilde
                </MiniGameButton>
                <MiniGameButton
                    variant="ghost"
                    disabled={!connected}
                    onClick={() => joinRoom(randomRoomId())}
                >
                    <Hammer className="h-4 w-4" aria-hidden="true" />
                    Créer un salon privé
                </MiniGameButton>
            </div>
            {!connected ? (
                <p className="da-mg-wait" role="status">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Connexion au serveur de jeu…
                </p>
            ) : null}
            {rooms.length > 0 ? (
                <ul className="da-mg-room-list">
                    {rooms.map((room) => (
                        <li key={room.roomId} className="da-mg-room-row">
                            <div className="min-w-0">
                                <p className="da-mg-room-name">{room.roomId}</p>
                                <p className="da-mg-meta">
                                    Hôte {room.hostName} · {room.playerCount}/{room.maxPlayers} joueurs ·{" "}
                                    {room.maxRounds} manches · {room.timePerRound}s
                                </p>
                            </div>
                            <MiniGameButton variant="ghost" onClick={() => joinRoom(room.roomId)}>
                                Rejoindre
                            </MiniGameButton>
                        </li>
                    ))}
                </ul>
            ) : null}
        </MiniGamePanel>
    );

    const renderLobby = (state: SyncState) => {
        const canStart =
            isHost &&
            activePlayers.length > 0 &&
            activePlayers.every((player) => player.userId === state.hostUserId || player.isReady);

        return (
            <section className="da-mg-lobby grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <MiniGamePanel>
                    <div className="da-mg-section-head">
                        <p className="da-minijeux-kicker">Établi partagé</p>
                        <h2 className="da-minijeux-title text-xl md:text-2xl">{state.roomId}</h2>
                        <p className="da-mg-muted">
                            {activePlayers.length === 1
                                ? "Vous êtes seul : lancez la partie en solo pour vous entraîner."
                                : "Tous les joueurs doivent être prêts avant de lancer la partie."}
                        </p>
                    </div>
                    <ul className="da-mg-players">
                        {state.players.map((player) => (
                            <li key={player.userId} className="da-mg-player">
                                <span className="da-mg-avatar">
                                    <MemberAvatar src={player.userAvatar} name={player.userName} />
                                </span>
                                <span className="da-mg-player-name">
                                    {player.userName}
                                    {player.userId === state.hostUserId ? (
                                        <Crown className="h-3.5 w-3.5" aria-label="Hôte" />
                                    ) : null}
                                </span>
                                <MiniGameChip tone={player.isReady ? "ok" : undefined}>
                                    {player.isReady ? "Prêt" : "En attente"}
                                </MiniGameChip>
                            </li>
                        ))}
                    </ul>
                </MiniGamePanel>

                <MiniGamePanel>
                    <div className="da-mg-section-head">
                        <p className="da-minijeux-kicker">Réglages</p>
                    </div>
                    {isHost ? (
                        <div className="da-mg-settings">
                            <label className="da-mg-field">
                                <span>Manches</span>
                                <select
                                    className="da-mg-select"
                                    value={state.maxRounds}
                                    onChange={(event) =>
                                        socketRef.current?.emit("atelier:room:settings", {
                                            maxRounds: Number(event.target.value),
                                        })
                                    }
                                >
                                    {ROUND_CHOICES.map((value) => (
                                        <option key={value} value={value}>
                                            {value} manches
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="da-mg-field">
                                <span>Temps par manche</span>
                                <select
                                    className="da-mg-select"
                                    value={state.timePerRound}
                                    onChange={(event) =>
                                        socketRef.current?.emit("atelier:room:settings", {
                                            timePerRound: Number(event.target.value),
                                        })
                                    }
                                >
                                    {TIME_CHOICES.map((value) => (
                                        <option key={value} value={value}>
                                            {value} secondes
                                        </option>
                                    ))}
                                </select>
                            </label>
                        </div>
                    ) : (
                        <p className="da-mg-muted">
                            {state.maxRounds} manches · {state.timePerRound} secondes par manche.
                            L&apos;hôte peut ajuster ces réglages.
                        </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                        {isHost ? (
                            <MiniGameButton
                                variant="main"
                                disabled={!canStart}
                                onClick={() => socketRef.current?.emit("atelier:game:start")}
                            >
                                <Play className="h-4 w-4" aria-hidden="true" />
                                Lancer la partie
                            </MiniGameButton>
                        ) : (
                            <MiniGameButton
                                variant={me?.isReady ? "ghost" : "main"}
                                onClick={() => socketRef.current?.emit("atelier:toggle-ready")}
                            >
                                {me?.isReady ? (
                                    <X className="h-4 w-4" aria-hidden="true" />
                                ) : (
                                    <Check className="h-4 w-4" aria-hidden="true" />
                                )}
                                {me?.isReady ? "Annuler prêt" : "Je suis prêt"}
                            </MiniGameButton>
                        )}
                    </div>
                    {isHost && !canStart ? (
                        <p className="da-mg-help">Tous les joueurs doivent être prêts.</p>
                    ) : null}
                </MiniGamePanel>
            </section>
        );
    };

    const renderPlaying = (state: SyncState) => {
        const round = state.round;
        if (!round) return null;
        return (
            <section className="da-mg-play grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                <MiniGamePanel>
                    <div className="da-mg-section-head">
                        <p className="da-minijeux-kicker">Objet à fabriquer</p>
                    </div>
                    <div className="da-mg-item-card">
                        <ItemIcon
                            src={round.resultIconUrl}
                            alt={round.resultName}
                            className="da-mg-item-icon"
                        />
                        <div className="min-w-0">
                            <h2 className="da-mg-item-name">{round.resultName}</h2>
                            <p className="da-mg-meta">
                                Niveau {round.level}
                                {round.jobName ? ` · ${round.jobName}` : ""}
                                {round.resultTypeName ? ` · ${round.resultTypeName}` : ""}
                            </p>
                        </div>
                    </div>

                    <div className="da-mg-section-head">
                        <p className="da-minijeux-kicker">Recette mystère</p>
                    </div>
                    <ul className="da-mg-recipe">
                        {round.ingredients.map((ingredient, index) => (
                            <li
                                key={index}
                                className={cn(
                                    "da-mg-recipe-item",
                                    isHiddenIngredient(ingredient) && "da-mg-recipe-hidden",
                                )}
                            >
                                {isHiddenIngredient(ingredient) ? (
                                    <>
                                        <span
                                            className="da-mg-question"
                                            aria-label="Ingrédient mystère"
                                        >
                                            ?
                                        </span>
                                        <span className="da-mg-ing-name">Ingrédient mystère</span>
                                    </>
                                ) : (
                                    <>
                                        <ItemIcon
                                            src={ingredient.iconUrl}
                                            alt={ingredient.name}
                                            className="da-mg-ing-icon"
                                        />
                                        <span className="da-mg-ing-name">{ingredient.name}</span>
                                        {ingredient.quantity > 1 ? (
                                            <span className="da-mg-qty">×{ingredient.quantity}</span>
                                        ) : null}
                                    </>
                                )}
                            </li>
                        ))}
                    </ul>
                </MiniGamePanel>

                <MiniGamePanel>
                    <p className="da-minijeux-kicker">
                        Manche {round.round}/{round.totalRounds} · Quel est l&apos;ingrédient
                        masqué ?
                    </p>
                    <div className="da-mg-options">
                        {round.options.map((iconUrl, index) => {
                            const selected = selectedOption === index;
                            return (
                                <button
                                    key={`${iconUrl}-${index}`}
                                    type="button"
                                    className={cn("da-mg-option", selected && "is-selected")}
                                    disabled={answeredNow}
                                    aria-label={`Proposition ${index + 1}`}
                                    aria-pressed={selected}
                                    onClick={() => submitAnswer(index)}
                                >
                                    <ItemIcon
                                        src={iconUrl}
                                        alt=""
                                        className="da-mg-option-icon"
                                    />
                                    <span className="da-mg-option-key" aria-hidden="true">
                                        {index + 1}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {answeredNow ? (
                        <p className="da-mg-wait" role="status">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Réponse envoyée — attendez la fin du chrono.
                        </p>
                    ) : (
                        <p className="da-mg-help">
                            Cliquez une icône, ou appuyez sur 1 à 5 puis Entrée.
                        </p>
                    )}

                    <ul className="da-mg-progress">
                        {state.players.map((player) => (
                            <li key={player.userId}>
                                <MiniGameChip tone={player.hasAnswered ? "ok" : undefined}>
                                    {player.hasAnswered ? (
                                        <Check className="h-3 w-3" aria-hidden="true" />
                                    ) : (
                                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                    )}
                                    {player.userId === userId ? "Vous" : player.userName}
                                </MiniGameChip>
                            </li>
                        ))}
                    </ul>
                </MiniGamePanel>
            </section>
        );
    };

    const renderReveal = (state: SyncState) => {
        const reveal = state.reveal;
        if (!reveal) return null;
        const myResult = reveal.results.find((entry) => entry.userId === userId);
        const chosenIndex = myResult?.optionIndex ?? null;
        const leaderboard = [...reveal.results].sort((a, b) => b.points - a.points);

        return (
            <section className="da-mg-reveal grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <MiniGamePanel>
                    <p className="da-minijeux-kicker">
                        Manche {reveal.round}/{reveal.totalRounds} terminée
                    </p>
                    <div
                        className="da-mg-verdict"
                        data-correct={myResult?.correct ? "true" : "false"}
                    >
                        {myResult?.correct ? (
                            <Check className="h-5 w-5" aria-hidden="true" />
                        ) : (
                            <X className="h-5 w-5" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                            <p className="da-mg-verdict-title">
                                {myResult?.correct
                                    ? `Bonne réponse ! +${myResult.points} pts`
                                    : myResult
                                      ? "Raté !"
                                      : "Manche terminée"}
                            </p>
                            <p className="da-mg-meta">
                                La bonne réponse était{" "}
                                <strong className="da-minijeux-ink">{reveal.correctName}</strong>.
                            </p>
                        </div>
                    </div>

                    <div className="da-mg-item-card">
                        <ItemIcon
                            src={reveal.correctIconUrl}
                            alt={reveal.correctName}
                            className="da-mg-item-icon"
                        />
                        <div className="min-w-0">
                            <h3 className="da-mg-item-name">{reveal.recipe.resultName}</h3>
                            <p className="da-mg-meta">
                                Niveau {reveal.recipe.level}
                                {reveal.recipe.jobName ? ` · ${reveal.recipe.jobName}` : ""}
                            </p>
                        </div>
                    </div>

                    <p className="da-minijeux-kicker">Recette complète</p>
                    <ul className="da-mg-recipe">
                        {reveal.recipe.ingredients.map((ingredient, index) => (
                            <li key={index} className="da-mg-recipe-item">
                                <ItemIcon
                                    src={ingredient.iconUrl}
                                    alt={ingredient.name}
                                    className="da-mg-ing-icon"
                                />
                                <span className="da-mg-ing-name">{ingredient.name}</span>
                                {ingredient.quantity > 1 ? (
                                    <span className="da-mg-qty">×{ingredient.quantity}</span>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                </MiniGamePanel>

                <MiniGamePanel>
                    <p className="da-minijeux-kicker">Propositions</p>
                    <div className="da-mg-options">
                        {reveal.options.map((option, index) => {
                            const isCorrect = index === reveal.correctIndex;
                            const isWrongPick = index === chosenIndex && !isCorrect;
                            return (
                                <div
                                    key={`${option.iconUrl}-${index}`}
                                    className={cn(
                                        "da-mg-option is-static",
                                        isCorrect && "is-correct",
                                        isWrongPick && "is-wrong",
                                    )}
                                    aria-label={`${option.name}${isCorrect ? " (bonne réponse)" : ""}`}
                                >
                                    <ItemIcon
                                        src={option.iconUrl}
                                        alt={option.name}
                                        className="da-mg-option-icon"
                                    />
                                    <span className="da-mg-option-name">{option.name}</span>
                                </div>
                            );
                        })}
                    </div>

                    <p className="da-minijeux-kicker">Scores de la manche</p>
                    <ol className="da-mg-leaderboard">
                        {leaderboard.map((entry) => (
                            <li key={entry.userId} className="da-mg-leader-row">
                                <span className="da-mg-player-name">
                                    {entry.userId === userId ? "Vous" : entry.userName}
                                </span>
                                <span className="da-mg-score">
                                    {entry.correct ? `+${entry.points}` : "+0"}
                                </span>
                            </li>
                        ))}
                    </ol>
                    <p className="da-mg-wait">
                        <Clock className="h-4 w-4" aria-hidden="true" />
                        Manche suivante dans {remainingSeconds}s
                    </p>
                </MiniGamePanel>
            </section>
        );
    };

    const renderFinished = (state: SyncState) => {
        const leaderboard = state.leaderboard ?? [];
        const winner = leaderboard[0];
        return (
            <MiniGamePanel className="da-mg-finished">
                <div className="flex items-center gap-2">
                    <Trophy className="h-6 w-6" aria-hidden="true" />
                    <h2 className="da-minijeux-title text-2xl md:text-3xl">Partie terminée</h2>
                </div>
                {winner ? (
                    <p className="da-mg-muted">
                        Victoire de{" "}
                        <strong className="da-minijeux-ink">{winner.userName}</strong> avec{" "}
                        <span className="da-mono">{winner.score}</span> points.
                    </p>
                ) : null}
                <ol className="da-mg-leaderboard">
                    {leaderboard.map((entry) => (
                        <li
                            key={entry.userId}
                            className="da-mg-leader-row"
                            data-me={entry.userId === userId ? "true" : "false"}
                        >
                            <span className="da-mg-rank">{entry.rank}</span>
                            <span className="da-mg-avatar">
                                <MemberAvatar src={entry.userAvatar} name={entry.userName} />
                            </span>
                            <span className="da-mg-player-name">
                                {entry.userId === userId
                                    ? `${entry.userName} (vous)`
                                    : entry.userName}
                            </span>
                            <span className="da-mg-score">{entry.score} pts</span>
                        </li>
                    ))}
                </ol>
                <div className="flex flex-wrap items-center gap-2">
                    {isHost ? (
                        <MiniGameButton
                            variant="main"
                            onClick={() => socketRef.current?.emit("atelier:restart")}
                        >
                            <RotateCcw className="h-4 w-4" aria-hidden="true" />
                            Rejouer
                        </MiniGameButton>
                    ) : (
                        <p className="da-mg-wait">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            En attente de l&apos;hôte pour rejouer…
                        </p>
                    )}
                    <MiniGameButton variant="ghost" onClick={handleLeave}>
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        Quitter le salon
                    </MiniGameButton>
                </div>
            </MiniGamePanel>
        );
    };

    return (
        <>
            <MiniGameShell
                block="ocre"
                quality={reduceMotion ? "low" : "high"}
                data-reduced={reduceMotion ? "true" : "false"}
                className="da-atelier-root flex min-h-0 flex-1 flex-col overflow-hidden"
            >
                {renderHeader()}
                {error ? (
                    <p className="da-mg-error" role="alert">
                        {error}
                    </p>
                ) : null}
                {phase === "PLAYING" ? (
                    <div className="da-mg-seve-wrap" aria-hidden="true">
                        <div
                            className="da-mg-seve"
                            data-low={remainingSeconds <= 5 ? "true" : "false"}
                            style={{ width: `${seepPercent}%` }}
                        />
                    </div>
                ) : null}
                <main className="da-mg-content">
                    {!sync
                        ? renderRoomBrowser()
                        : phase === "LOBBY"
                          ? renderLobby(sync)
                          : phase === "PLAYING"
                            ? renderPlaying(sync)
                            : phase === "ROUND_END"
                              ? renderReveal(sync)
                              : renderFinished(sync)}
                </main>
                <p className="sr-only" role="status" aria-live="polite">
                    {liveMessage}
                </p>
            </MiniGameShell>
            {tutorial.open && (
                <MiniGameTutorial
                    gameId="atelier"
                    open
                    onClose={tutorial.closeTutorial}
                    viewerKey={userId}
                    block="ocre"
                />
            )}
        </>
    );
}
