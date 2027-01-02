"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { io, type Socket } from "socket.io-client";
import {
    BookMarked,
    BookOpen,
    Check,
    Clock,
    Copy,
    Crown,
    Ellipsis,
    Eye,
    Keyboard,
    LogOut,
    Maximize2,
    Minimize2,
    RotateCcw,
    ScrollText,
    Table2,
    Users,
    Volume2,
    VolumeX,
    ZoomIn,
} from "lucide-react";
import { buildWsUrl } from "@/lib/socket-utils";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import {
    DEFAULT_SKULL_KING_CONFIG,
    shouldConfirmLeave,
    suitLabelFr,
    type GameEvent,
    type SkullKingConfig,
} from "@/lib/games/skull-king";
import {
    cardBlockReasonLabel,
    getCardPlayability,
    getPlayableCardIdsFromView,
    getRequiredDeclaration,
    type CardDeclarationField,
} from "@/lib/games/skull-king/client-playable";
import {
    dealAnimationMs,
    dealStaggerMs,
    formatTimerTotal,
    isPlayCardDrag,
    phaseNominalLabel,
    resolutionEffectKind,
    timerRemainingMs,
    timerRingFraction,
    timerTotalSeconds,
} from "@/lib/games/skull-king/ui";
import { shouldPlaySkullKingTick } from "@/lib/games/skull-king/sound";
import {
    resolveSkullKingKeyboardAction,
    type SkullKingKeyboardContext,
} from "@/lib/games/skull-king/keyboard";
import type { PlayerView } from "@/lib/games/skull-king/view";
import {
    feedContextFromView,
    feedEntriesForEvent,
    lobbyFeedEntries,
    mergeFeedEntries,
    viewFeedEntries,
    type SkullKingFeedBatch,
    type SkullKingFeedContext,
    type SkullKingFeedEntry,
} from "@/lib/games/skull-king/feed";
import {
    mergeSkullKingChatMessages,
    normalizeSkullKingChatText,
    type BotLevel,
    type SkullKingActiveRoomMessage,
    type SkullKingChatMessage,
    type SkullKingErrorPayload,
    type SkullKingEventPayload,
    type SkullKingLobbyPlayerMessage,
    type SkullKingPreset,
    type SkullKingPresetId,
    type SkullKingPrivatePayload,
    type SkullKingRoomSummary,
    type SkullKingStateMessage,
    type SkullKingTempo,
    type SkullKingTimerMessage,
} from "@/lib/games/skull-king/protocol";
import { MiniGameShell } from "@/components/games/shell/MiniGameShell";
import { MiniGameHeader } from "@/components/games/shell/MiniGameHeader";
import {
    MiniGameButton,
    MiniGameChip,
    MiniGamePanel,
} from "@/components/games/shell/MiniGamePrimitives";
import { MiniGameTutorial } from "@/components/games/tutorial/MiniGameTutorial";
import { useMiniGameTutorial } from "@/components/games/tutorial/useMiniGameTutorial";
import {
    SkullKingCardFace,
    cardBackPreloadUrls,
    cardPreloadUrlsForHand,
    preloadImages,
    safeCardLabel,
    safeCardName,
} from "./SkullKingCard";
import { SkullKingTable, SuitIcon, phaseLabel } from "./SkullKingTable";
import { probeWebgl2, shouldEnableScene } from "./scene/choreography";
import { SkullKingLeaveDialog } from "./SkullKingLeaveDialog";
import { SkullKingReference } from "./SkullKingReference";
import { SkullKingCardZoom } from "./SkullKingCardZoom";
import { SkullKingBiddingModal } from "./SkullKingBiddingModal";
import {
    SkullKingHandOverlay,
    SKULL_KING_HAND_OVERLAY_MS,
} from "./SkullKingHandOverlay";
import { SkullKingCardMemo } from "./SkullKingCardMemo";
import {
    SkullKingRoomBrowser,
    SkullKingLobbyRoom,
    configSummary,
} from "./SkullKingLobby";
import { SkullKingAbilityPrompt, type SkullKingAbilityIntent } from "./SkullKingAbilityPrompt";
import { SkullKingGameEnd, SkullKingRoundScore } from "./SkullKingScore";
import {
    SkullKingScoreboard,
    SKULL_KING_SCOREBOARD_ID,
} from "./SkullKingScoreboard";
import { SkullKingLiveAssist, nextTimerMilestone } from "./SkullKingLiveAssist";
import { SkullKingFeed } from "./SkullKingFeed";
import { SkullKingTurnBanner } from "./SkullKingTurnBanner";
import { SkullKingShortcutsDialog } from "./SkullKingShortcutsDialog";
import { parseChatHistoryPayload, parseChatMessagePayload } from "./SkullKingChat";
import { useSkullKingSound } from "./useSkullKingSound";

function seatPlayerName(view: PlayerView, seat: number): string {
    if (view.ghost && view.ghost.seat === seat) return "Le Fantôme de Barbe-Grise";
    return view.players.find((player) => player.seat === seat)?.name ?? `Siège ${seat + 1}`;
}

function feedContextForState(state: SkullKingStateMessage | null): SkullKingFeedContext {
    if (!state) return {};
    if (state.view) return feedContextFromView(state.view);
    return {
        players: state.lobby.players.map((player, seat) => ({ seat, name: player.name })),
    };
}

/** Synchronise `?room=SK-...` dans l'URL (F5 réutilise `initialRoomId`) et nettoie en sortie. */
function syncRoomUrl(roomId: string | null, spectate = false): void {
    if (typeof window === "undefined") return;
    try {
        const url = new URL(window.location.href);
        if (roomId) {
            url.searchParams.set("room", roomId);
        } else {
            url.searchParams.delete("room");
        }
        if (roomId && spectate) {
            url.searchParams.set("spectate", "1");
        } else {
            url.searchParams.delete("spectate");
        }
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    } catch {
        // URL indisponible (environnement de test) : rien à synchroniser.
    }
}

/**
 * Compte à rebours sobre et accessible : lit l'échéance serveur (`deadlineAt`) et
 * l'offset d'horloge (`serverTime`), tick léger côté client, aucun aria-live sur le
 * nombre qui défile (`role="timer"` est muet par défaut).
 */
function ActionTimer({
    timer,
    serverTime,
    serverOffset,
    view,
}: {
    timer: SkullKingTimerMessage;
    serverTime: number;
    serverOffset: number;
    view: PlayerView;
}) {
    // `null` au premier rendu (SSR + hydratation) : le temps restant est alors
    // calculé depuis l'heure serveur du message, identique des deux côtés.
    const [now, setNow] = useState<number | null>(null);
    useEffect(() => {
        setNow(Date.now());
        const interval = setInterval(() => {
            if (typeof document !== "undefined" && document.hidden) return;
            setNow(Date.now());
        }, 250);
        const onVisibility = () => {
            if (typeof document !== "undefined" && !document.hidden) setNow(Date.now());
        };
        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", onVisibility);
        }
        return () => {
            clearInterval(interval);
            if (typeof document !== "undefined") {
                document.removeEventListener("visibilitychange", onVisibility);
            }
        };
    }, [timer.deadlineAt, timer.kind, timer.seat]);
    const remainingMs = timerRemainingMs(
        timer.deadlineAt,
        serverTime,
        serverOffset,
        now,
    );
    const seconds = Math.ceil(remainingMs / 1000);
    const phaseText = phaseNominalLabel(view.phase);
    const seatName = timer.seat !== null ? seatPlayerName(view, timer.seat) : null;
    const reserveSeconds =
        timer.kind === "card" && timer.reserveMs !== undefined && timer.reserveMs > 0
            ? Math.ceil(timer.reserveMs / 1000)
            : null;
    const ringFraction = timerRingFraction(remainingMs, timer.durationMs);
    const totalSeconds = timerTotalSeconds(timer.durationMs);
    const totalLabel = totalSeconds !== null ? ` sur ${formatTimerTotal(totalSeconds)}` : "";
    const reserveLabel =
        reserveSeconds !== null
            ? `, réserve ${reserveSeconds} seconde${reserveSeconds > 1 ? "s" : ""}`
            : "";
    const label = `${phaseText}${seatName ? ` — ${seatName}` : ""} : ${seconds} seconde${seconds > 1 ? "s" : ""} restante${seconds > 1 ? "s" : ""}${totalLabel}${reserveLabel}`;
    return (
        <span
            className="da-sk-timer"
            role="timer"
            aria-label={label}
            data-kind={timer.kind}
            data-urgent={remainingMs <= 5000 ? "true" : undefined}
        >
            <Clock size={15} aria-hidden="true" />
            <span className="da-sk-timer-kind">
                {phaseText}
                {seatName ? ` · ${seatName}` : ""}
            </span>
            <span className="da-sk-timer-clock">
                {ringFraction !== null ? (
                    <span className="da-sk-timer-gauge" aria-hidden="true">
                        <span
                            className="da-sk-timer-gauge-fill"
                            style={{ width: `${Math.round(ringFraction * 100)}%` }}
                        />
                    </span>
                ) : null}
                <strong className="da-sk-timer-value">{seconds}s</strong>
                {totalSeconds !== null ? (
                    <span className="da-sk-timer-total">sur {formatTimerTotal(totalSeconds)}</span>
                ) : null}
            </span>
            {reserveSeconds !== null ? (
                <span className="da-sk-timer-reserve">réserve {reserveSeconds}s</span>
            ) : null}
        </span>
    );
}

function describeEvent(event: GameEvent, view: PlayerView | null): string {
    const name = (seat: number | undefined) =>
        seat === undefined || !view ? "Un joueur" : seatPlayerName(view, seat);
    switch (event.type) {
        case "GAME_STARTED":
            return "La partie commence !";
        case "ROUND_STARTED":
            return `Manche ${event.round} : ${event.cardsDealt} carte${(event.cardsDealt ?? 0) > 1 ? "s" : ""} distribuée${(event.cardsDealt ?? 0) > 1 ? "s" : ""} à chaque joueur.`;
        case "BIDS_REVEALED":
            return `Les mises sont révélées : ${(event.bids ?? [])
                .map((bid) => `${name(bid.seat)} ${bid.bid}`)
                .join(", ")}.`;
        case "CARD_PLAYED":
            return `${name(event.seat)} joue ${event.cardId ? safeCardName(event.cardId) : "une carte"}.`;
        case "TRICK_RESOLVED":
            if (event.destroyed) return "La Tortue Colossale de Moon détruit le pli.";
            if (event.discarded) return "Le pli est écarté.";
            if (event.winnerSeat !== null && event.winnerSeat !== undefined) {
                return `Pli remporté par ${name(event.winnerSeat)}.`;
            }
            return "Pli résolu.";
        case "POWER_USED":
            return `${name(event.seat)} active un pouvoir de pirate.`;
        case "POWER_DECLINED":
            return `${name(event.seat)} passe son pouvoir.`;
        case "FORCED_CARD_SET":
            return `${name(event.targetSeat)} devra jouer une carte forcée au prochain pli.`;
        case "PEEKED":
            return `${name(event.seat)} consulte la pioche en privé.`;
        case "ROUND_SCORED":
            return `Manche ${event.round} terminée — découvre les scores.`;
        case "GAME_ENDED":
            return "Partie terminée.";
        case "GAME_ABORTED":
            return "Partie annulée.";
        case "REMATCH_STARTED":
            return "Nouvelle partie lancée !";
        default:
            return "";
    }
}

function statusLine(view: PlayerView | null, isSpectator: boolean): string {
    if (!view) return "";
    if (isSpectator && view.phase !== "ROUND_SCORING" && view.phase !== "GAME_END") {
        return `Mode spectateur — ${phaseLabel(view.phase)}.`;
    }
    switch (view.phase) {
        case "BIDDING":
            return view.self?.bidSubmitted
                ? "Mise enregistrée — en attente des autres joueurs."
                : "Choisis ta mise : le nombre exact de plis que tu vas remporter.";
        case "BID_REVEAL":
            return "Les mises sont révélées.";
        case "TRICK_PLAY":
            if (view.self && view.turnSeat === view.self.seat) {
                return "C'est à toi — clique une carte puis valide.";
            }
            if (view.turnSeat !== null) {
                const turnPlayer = view.players.find((player) => player.seat === view.turnSeat);
                const thinking = turnPlayer?.isBot ? " · réfléchit…" : "";
                return `Au tour de ${seatPlayerName(view, view.turnSeat)}${thinking}`;
            }
            return "Pli en cours.";
        case "TRICK_RESOLVE":
            return "Résolution du pli...";
        case "ABILITY_PENDING":
            return view.pendingAbility
                ? `${seatPlayerName(view, view.pendingAbility.playerId)} doit choisir un pouvoir.`
                : "Pouvoir en attente.";
        case "ROUND_SCORING":
            return `Manche ${view.round} terminée — consulte les scores.`;
        case "GAME_END":
            return "Partie terminée — découvre le classement.";
        default:
            return phaseLabel(view.phase);
    }
}

export default function SkullKingGame({
    guildId,
    userId,
    initialRoomId,
    initialSpectate = false,
}: {
    guildId: string;
    userId: string;
    initialRoomId?: string;
    initialSpectate?: boolean;
}) {
    const reducedMotion = useReducedMotion();
    const [socket, setSocket] = useState<Socket | null>(null);
    const [connected, setConnected] = useState(false);
    const [state, setState] = useState<SkullKingStateMessage | null>(null);
    const [roomList, setRoomList] = useState<SkullKingRoomSummary[]>([]);
    const [activeRoom, setActiveRoom] = useState<SkullKingActiveRoomMessage | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
    const [bidValue, setBidValue] = useState<number | null>(null);
    const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
    const [referenceOpen, setReferenceOpen] = useState(false);
    const [helpMenuOpen, setHelpMenuOpen] = useState(false);
    const [moreMenuOpen, setMoreMenuOpen] = useState(false);
    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    const [zoomCardId, setZoomCardId] = useState<string | null>(null);
    const [zoomContext, setZoomContext] = useState<string | undefined>(undefined);
    const [bidModalDismissed, setBidModalDismissed] = useState(false);
    const [handOverlay, setHandOverlay] = useState<{
        mode: "auto" | "manual";
    } | null>(null);
    const [memoOpen, setMemoOpen] = useState(false);
    const [scoreboardOpen, setScoreboardOpen] = useState(false);
    const [copied, setCopied] = useState(false);
    const [linkCopied, setLinkCopied] = useState(false);
    const [serverOffset, setServerOffset] = useState(0);
    const [liveMessage, setLiveMessage] = useState("");
    const [assistMessage, setAssistMessage] = useState("");
    const [timerAnnouncement, setTimerAnnouncement] = useState({ seq: 0, text: "" });
    const [lastEvent, setLastEvent] = useState<GameEvent | null>(null);
    const [feedEntries, setFeedEntries] = useState<SkullKingFeedEntry[]>([]);
    const [feedSheetOpen, setFeedSheetOpen] = useState(false);
    const [chatMessages, setChatMessages] = useState<SkullKingChatMessage[]>([]);
    const [privateNotice, setPrivateNotice] = useState<string | null>(null);
    const [draftConfig, setDraftConfig] = useState<SkullKingConfig>({
        ...DEFAULT_SKULL_KING_CONFIG,
    });
    const [presetId, setPresetId] = useState<SkullKingPresetId | null>("classique");
    const [dealing, setDealing] = useState(false);
    const [dragCardId, setDragCardId] = useState<string | null>(null);
    const [dragY, setDragY] = useState(0);
    const [dragPoint, setDragPoint] = useState<{ x: number; y: number } | null>(null);
    const [fullscreenSupported, setFullscreenSupported] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [webgl2Available, setWebgl2Available] = useState(false);
    const stateRef = useRef<SkullKingStateMessage | null>(null);
    const feedSeqRef = useRef(0);
    const previousViewRef = useRef<PlayerView | null>(null);
    const previousLobbyPlayersRef = useRef<SkullKingLobbyPlayerMessage[] | null>(null);
    const actionSeqRef = useRef(0);
    const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const dealKeyRef = useRef<string | null>(null);
    const dragRef = useRef<{
        cardId: string;
        pointerId: number;
        startX: number;
        startY: number;
    } | null>(null);
    const suppressClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const suppressClickRef = useRef<string | null>(null);
    const previousTurnRef = useRef(false);
    const titleBaseRef = useRef<string | null>(null);
    const lastTickSecondRef = useRef<number | null>(null);
    const dealSoundReadyRef = useRef(false);
    const dealSoundKeyRef = useRef<string | null>(null);
    const timerAnnounceRef = useRef<{ key: string; announced: Set<number> }>({
        key: "",
        announced: new Set(),
    });
    const timerSeqRef = useRef(0);
    const assistKeyRef = useRef<string | null>(null);
    const handRef = useRef<HTMLDivElement | null>(null);
    const handOverlayReadyRef = useRef(false);
    const handOverlayKeyRef = useRef<string | null>(null);
    const handOverlayRoundRef = useRef<number | null>(null);
    const keyboardRuntimeRef = useRef<{
        context: SkullKingKeyboardContext;
        focusCard: (cardId: string) => void;
        playSelected: () => void;
        selectBid: (value: number) => void;
        confirmBid: () => void;
        toggleTutorial: () => void;
        toggleScoreboard: () => void;
        openHelp: () => void;
        closeModal: () => void;
        escape: () => void;
    } | null>(null);
    const resolutionSoundReadyRef = useRef(false);
    const resolutionSoundKeyRef = useRef<string | null>(null);
    const scoreSoundReadyRef = useRef(false);
    const scoreSoundKeyRef = useRef<string | null>(null);
    const abilitySoundReadyRef = useRef(false);
    const abilitySoundKeyRef = useRef<string | null>(null);
    const initialJoinRef = useRef<{ roomId: string; spectate: boolean } | null>(
        initialRoomId ? { roomId: initialRoomId, spectate: initialSpectate } : null,
    );

    const ambienceMode = state
        ? state.status === "IN_GAME"
            ? ("game" as const)
            : ("lobby" as const)
        : null;
    const {
        muted,
        toggleMuted,
        play: playSound,
        playCard,
        playEvent,
        playCues,
    } = useSkullKingSound({
        active: Boolean(state),
        mode: ambienceMode,
        reducedMotion,
        quality: reducedMotion ? "low" : "high",
    });

    useEffect(() => {
        stateRef.current = state;
    }, [state]);

    const applyFeedBatch = useCallback((batch: SkullKingFeedBatch) => {
        feedSeqRef.current = batch.nextSeq;
        if (batch.entries.length === 0) return;
        setFeedEntries((previous) => mergeFeedEntries(previous, batch.entries));
    }, []);

    const resetFeed = useCallback(() => {
        feedSeqRef.current = 0;
        previousViewRef.current = null;
        previousLobbyPlayersRef.current = null;
        setFeedEntries([]);
        setFeedSheetOpen(false);
    }, []);

    const resetChat = useCallback(() => {
        setChatMessages([]);
    }, []);

    useEffect(() => {
        setWebgl2Available(probeWebgl2());
    }, []);

    const sceneEnabled = shouldEnableScene({
        quality: reducedMotion ? "low" : "high",
        reducedMotion,
        webgl2: webgl2Available,
    });
    const sceneEnabledRef = useRef(false);
    useEffect(() => {
        sceneEnabledRef.current = sceneEnabled;
    }, [sceneEnabled]);

    useEffect(() => {
        if (typeof document === "undefined") return;
        const syncFullscreen = () => {
            setFullscreenSupported(Boolean(document.fullscreenEnabled));
            setIsFullscreen(Boolean(document.fullscreenElement));
        };
        syncFullscreen();
        document.addEventListener("fullscreenchange", syncFullscreen);
        return () => document.removeEventListener("fullscreenchange", syncFullscreen);
    }, []);

    const tutorial = useMiniGameTutorial({
        gameId: "skullking",
        viewerKey: userId,
        // Jamais pendant une partie : uniquement dans le navigateur de salons ou le lobby.
        canAutoOpen: !initialRoomId && (!state || state.status === "LOBBY"),
    });

    useEffect(() => {
        if (!helpMenuOpen && !moreMenuOpen) return;
        const closeMenus = () => {
            setHelpMenuOpen(false);
            setMoreMenuOpen(false);
        };
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (target instanceof Element && target.closest(".da-sk-menu-wrap")) return;
            closeMenus();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") closeMenus();
        };
        document.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [helpMenuOpen, moreMenuOpen]);

    useEffect(() => {
        const s = io(buildWsUrl(), {
            path: "/socket.io/",
            transports: ["websocket", "polling"],
            withCredentials: true,
            query: { guildId },
        });
        setSocket(s);

        s.on("connect", () => {
            setConnected(true);
            setPending(false);
            const current = stateRef.current;
            if (current?.roomId) {
                s.emit("skullking:room:join", {
                    roomId: current.roomId,
                    ...(current.lobby.you?.isSpectator ? { spectate: true } : {}),
                });
            } else if (initialJoinRef.current) {
                const join = initialJoinRef.current;
                s.emit("skullking:room:join", {
                    roomId: join.roomId,
                    ...(join.spectate ? { spectate: true } : {}),
                });
            } else {
                s.emit("skullking:room:list", {});
            }
        });
        s.on("disconnect", () => {
            setConnected(false);
            setPending(false);
        });
        s.on("connect_error", () => {
            setConnected(false);
            setPending(false);
            setError("Connexion au serveur de jeu impossible.");
        });
        s.on("skullking:state", (payload: SkullKingStateMessage) => {
            initialJoinRef.current = null;
            const previousRoomId = stateRef.current?.roomId ?? null;
            if (previousRoomId !== null && previousRoomId !== payload.roomId) {
                resetChat();
            }
            const context = feedContextForState(payload);
            const now = Date.now();
            const previousView = previousViewRef.current;
            if (payload.view) {
                const reference =
                    previousView === null && feedSeqRef.current > 0 ? payload.view : previousView;
                applyFeedBatch(
                    viewFeedEntries(payload.view, reference, context, feedSeqRef.current, now),
                );
                previousViewRef.current = payload.view;
            } else {
                previousViewRef.current = null;
            }
            applyFeedBatch(
                lobbyFeedEntries(
                    payload.lobby.players,
                    previousLobbyPlayersRef.current,
                    feedSeqRef.current,
                    now,
                ),
            );
            previousLobbyPlayersRef.current = payload.lobby.players;
            setState(payload);
            setActiveRoom(null);
            setServerOffset(payload.serverTime - Date.now());
            setPending(false);
            setError(null);
        });
        s.on("skullking:room:list", (list: SkullKingRoomSummary[]) => {
            setRoomList(Array.isArray(list) ? list : []);
            setPending(false);
        });
        s.on("skullking:room:active", (payload: SkullKingActiveRoomMessage | null) => {
            setActiveRoom(payload && typeof payload.roomId === "string" ? payload : null);
        });
        s.on("skullking:event", (payload: SkullKingEventPayload) => {
            if (!payload?.event) return;
            const event = payload.event;
            applyFeedBatch(
                feedEntriesForEvent(
                    event,
                    feedContextForState(stateRef.current),
                    feedSeqRef.current,
                    Date.now(),
                ),
            );
            setLastEvent(event);
            const snapView = stateRef.current?.view ?? null;
            const selfSeat = snapView?.self?.seat ?? null;
            const playerCount = snapView
                ? snapView.players.length + (snapView.ghost ? 1 : 0)
                : 0;
            const isBotSeat = (seat?: number) =>
                seat !== undefined &&
                Boolean(
                    snapView?.players.some(
                        (player) => player.seat === seat && player.isBot,
                    ),
                );
            if (event.type === "CARD_PLAYED") {
                if (event.cardId) {
                    playCard(event.cardId, {
                        seat: event.seat ?? null,
                        selfSeat,
                        playerCount,
                        isBot: isBotSeat(event.seat),
                    });
                } else if (!sceneEnabledRef.current) {
                    playSound("land");
                }
            } else if (event.type === "BIDS_REVEALED") {
                if (!sceneEnabledRef.current) playEvent("bid-reveal");
            } else if (event.type === "POWER_USED") {
                playEvent("power", {
                    seat: event.seat ?? null,
                    selfSeat,
                    playerCount,
                    isBot: isBotSeat(event.seat),
                });
            } else if (
                event.type === "POWER_DECLINED" ||
                event.type === "FORCED_CARD_SET" ||
                event.type === "PEEKED"
            ) {
                const seat = event.seat ?? event.targetSeat ?? null;
                playEvent("ability", {
                    seat,
                    selfSeat,
                    playerCount,
                    isBot: isBotSeat(seat ?? undefined),
                });
            } else if (event.type === "GAME_ENDED") {
                const selfWon =
                    selfSeat !== null && (event.winnerSeats ?? []).includes(selfSeat);
                if (!sceneEnabledRef.current) {
                    playEvent(selfWon ? "game-win" : "game-lose");
                }
            }
        });
        s.on("skullking:chat-message", (payload: unknown) => {
            const message = parseChatMessagePayload(payload);
            if (!message) return;
            setChatMessages((previous) => mergeSkullKingChatMessages(previous, [message]));
        });
        s.on("skullking:chat-history", (payload: unknown) => {
            const history = parseChatHistoryPayload(payload);
            setChatMessages((previous) => mergeSkullKingChatMessages(previous, history));
        });
        s.on("skullking:private", (payload: SkullKingPrivatePayload) => {
            if (payload?.kind === "peek") {
                setPrivateNotice(
                    `Pioche consultée en privé : ${payload.cards.length} carte${payload.cards.length > 1 ? "s" : ""} non distribuée${payload.cards.length > 1 ? "s" : ""}.`,
                );
            } else if (payload?.kind === "forced") {
                setPrivateNotice(`Carte forcée par Mamie Voudou : ${safeCardName(payload.cardId)}.`);
            }
        });
        s.on("skullking:error", (payload: SkullKingErrorPayload) => {
            setPending(false);
            if (payload?.code === "STALE_VERSION") {
                s.emit("skullking:sync:request", {});
                setError("La partie a évolué — resynchronisation en cours.");
                return;
            }
            if (
                payload?.code === "ROOM_NOT_FOUND" ||
                payload?.code === "KICKED" ||
                payload?.code === "PLAYER_LEFT"
            ) {
                // Salon disparu (redémarrage serveur) ou exclu : on ne garde pas une table morte.
                initialJoinRef.current = null;
                stateRef.current = null;
                setState(null);
                setSelectedCardId(null);
                setBidValue(null);
                setPrivateNotice(null);
                setLastEvent(null);
                setLiveMessage("");
                setScoreboardOpen(false);
                setMemoOpen(false);
                setHandOverlay(null);
                setBidModalDismissed(false);
                handOverlayReadyRef.current = false;
                handOverlayKeyRef.current = null;
                handOverlayRoundRef.current = null;
                setAssistMessage("");
                setTimerAnnouncement({ seq: 0, text: "" });
                assistKeyRef.current = null;
                timerAnnounceRef.current = { key: "", announced: new Set() };
                resetFeed();
                resetChat();
                setActiveRoom(null);
                syncRoomUrl(null);
                setError(
                    payload.code === "ROOM_NOT_FOUND"
                        ? "Ce salon n'existe plus (le serveur a peut-être redémarré). Retour aux salons."
                        : payload.message || "Action impossible pour le moment.",
                );
                s.emit("skullking:room:list", {});
                return;
            }
            setError(payload?.message ?? "Action impossible pour le moment.");
        });

        return () => {
            s.removeAllListeners();
            s.disconnect();
        };
    }, [
        applyFeedBatch,
        guildId,
        playCard,
        playEvent,
        playSound,
        resetChat,
        resetFeed,
    ]);

    useEffect(() => {
        return () => {
            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
            if (suppressClickTimerRef.current) clearTimeout(suppressClickTimerRef.current);
        };
    }, []);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const clearDrag = () => {
            if (dragRef.current === null) return;
            dragRef.current = null;
            setDragCardId(null);
            setDragY(0);
        };
        window.addEventListener("pointerup", clearDrag);
        window.addEventListener("pointercancel", clearDrag);
        return () => {
            window.removeEventListener("pointerup", clearDrag);
            window.removeEventListener("pointercancel", clearDrag);
        };
    }, []);

    const view = state?.view ?? null;
    const lobby = state?.lobby ?? null;
    const isLobby = state?.status === "LOBBY";
    const isSpectator = Boolean(lobby?.you?.isSpectator);
    const mySeat = view?.self?.seat ?? null;
    const selfLobbyPlayer = lobby?.players.find((player) => player.id === lobby?.you?.playerId) ?? null;
    const selfAbsent = Boolean(view && !isSpectator && selfLobbyPlayer?.absent && !selfLobbyPlayer.left);
    const shellMode: "game" | "lobby" | "browser" =
        state && view && !isLobby ? "game" : isLobby ? "lobby" : "browser";
    const isGameMode = shellMode === "game";

    useEffect(() => {
        if (state?.roomId) syncRoomUrl(state.roomId, isSpectator);
    }, [state?.roomId, isSpectator]);

    const handKey = view?.self?.hand.join("|") ?? "";
    const dealPhase = view?.phase ?? null;
    const dealRound = view?.round ?? null;
    const dealCards = view?.cardsDealt ?? null;
    const dealHandCount = view?.self?.hand.length ?? 0;

    useEffect(() => {
        setSelectedCardId((current) => {
            if (!current) return null;
            return handKey.split("|").includes(current) ? current : null;
        });
    }, [view?.version, handKey]);

    useEffect(() => {
        setBidValue(null);
        setBidModalDismissed(false);
    }, [view?.round, view?.cardsDealt, view?.phase]);

    const openZoomCard = useCallback((cardId: string, context?: string) => {
        setZoomContext(context);
        setZoomCardId(cardId);
    }, []);
    const closeZoomCard = useCallback(() => {
        setZoomCardId(null);
        setZoomContext(undefined);
    }, []);

    useEffect(() => {
        // La fiche/zoom reste ouverte même si la carte ne vient pas de la main
        // (carte posée sur le pli ou aide-mémoire) ; seule la fermeture la vide.
        if (!view) {
            setZoomCardId(null);
            setZoomContext(undefined);
        }
    }, [view]);

    // Overlay « main en grand » au tout début de chaque manche, jamais à
    // l'hydratation ni sur un simple état reçu à l'identique (reconnexion).
    const overlayRoundKey =
        view && view.self ? `${view.round}:${view.cardsDealt}` : null;
    const overlayPhase = view?.phase ?? null;
    useEffect(() => {
        if (!view || !view.self) {
            handOverlayReadyRef.current = false;
            handOverlayKeyRef.current = null;
            handOverlayRoundRef.current = null;
            return;
        }
        if (isSpectator || selfAbsent || !overlayRoundKey) {
            handOverlayReadyRef.current = true;
            handOverlayKeyRef.current = overlayRoundKey;
            handOverlayRoundRef.current = view.round;
            return;
        }
        if (!handOverlayReadyRef.current) {
            handOverlayReadyRef.current = true;
            handOverlayKeyRef.current = overlayRoundKey;
            handOverlayRoundRef.current = view.round;
            return;
        }
        const previousRound = handOverlayRoundRef.current;
        handOverlayRoundRef.current = view.round;
        if (previousRound !== null && view.round < previousRound) {
            handOverlayKeyRef.current = null;
        }
        if (handOverlayKeyRef.current === overlayRoundKey) return;
        handOverlayKeyRef.current = overlayRoundKey;
        if (overlayPhase === "BIDDING" || overlayPhase === "ROUND_START") {
            setHandOverlay({ mode: "auto" });
        }
    }, [isSpectator, overlayPhase, overlayRoundKey, selfAbsent, view]);

    useEffect(() => {
        if (!handOverlay) return;
        if (!view?.self || view.self.hand.length === 0) setHandOverlay(null);
    }, [handOverlay, view?.self]);

    useEffect(() => {
        const canDeal =
            dealPhase === "BIDDING" &&
            dealRound !== null &&
            dealCards !== null &&
            dealHandCount > 0;
        if (!canDeal) {
            setDealing(false);
            if (dealPhase === null) {
                dealKeyRef.current = null;
                dealSoundReadyRef.current = false;
                dealSoundKeyRef.current = null;
            }
            return;
        }
        const key = `${dealRound}:${dealCards}`;
        if (dealKeyRef.current === key) return;
        dealKeyRef.current = key;
        if (!dealSoundReadyRef.current) {
            // Première main (hydratation / reprise de partie) : pas de bruit de distribution.
            dealSoundReadyRef.current = true;
            dealSoundKeyRef.current = key;
        } else if (dealSoundKeyRef.current !== key) {
            dealSoundKeyRef.current = key;
            if (!sceneEnabledRef.current) playSound("deal");
        }
        setDealing(true);
        const timeout = setTimeout(() => setDealing(false), dealAnimationMs(dealHandCount));
        return () => clearTimeout(timeout);
    }, [dealPhase, dealRound, dealCards, dealHandCount, playSound]);

    useEffect(() => {
        preloadImages(cardBackPreloadUrls());
    }, []);

    useEffect(() => {
        if (!handKey) return;
        preloadImages(cardPreloadUrlsForHand(handKey.split("|")));
    }, [handKey]);

    useEffect(() => {
        if (!lastEvent) return;
        const message = describeEvent(lastEvent, view);
        if (message) setLiveMessage(message);
    }, [lastEvent, view]);

    const playableIds = useMemo(
        () => new Set<string>(view ? getPlayableCardIdsFromView(view) : []),
        [view],
    );
    const selectableCardIds = useMemo(() => {
        if (!view?.self || pending) return [];
        return view.self.hand.filter(
            (cardId) => getCardPlayability(view, cardId, selfAbsent).selectable,
        );
    }, [pending, selfAbsent, view]);
    const activeSeat = view ? (view.pendingAbility?.playerId ?? view.turnSeat) : null;
    const isMyTurn = Boolean(
        view && view.phase === "TRICK_PLAY" && mySeat !== null && view.turnSeat === mySeat,
    );
    const myPrompt =
        view?.phase === "ABILITY_PENDING" &&
        view.pendingAbility?.prompt &&
        view.self &&
        !selfAbsent &&
        view.pendingAbility.playerId === view.self.seat
            ? view.pendingAbility.prompt
            : null;
    const myTurnActive = Boolean(
        view &&
            view.self &&
            !selfAbsent &&
            ((view.phase === "TRICK_PLAY" && view.turnSeat === view.self.seat) ||
                myPrompt !== null),
    );
    const selectedCard =
        selectedCardId && view?.self?.hand.includes(selectedCardId) ? selectedCardId : null;
    const isSelectedPlayable = Boolean(
        selectedCard && isMyTurn && !selfAbsent && playableIds.has(selectedCard),
    );
    const selectedDeclaration: CardDeclarationField | null = selectedCard
        ? getRequiredDeclaration(selectedCard, view?.trick?.demandedSuit ?? null)
        : null;
    const showHand = Boolean(
        view?.self &&
            view.phase !== "ROUND_SCORING" &&
            view.phase !== "GAME_END" &&
            myPrompt === null,
    );
    const bidPanelOpen = Boolean(
        view &&
            view.phase === "BIDDING" &&
            !isSpectator &&
            !selfAbsent &&
            view.self &&
            !view.self.bidSubmitted,
    );
    const handOverlayOpen = Boolean(handOverlay && view?.self && view.self.hand.length > 0);
    const bidModalOpen = Boolean(
        bidPanelOpen && view && !bidModalDismissed && !handOverlayOpen,
    );
    const lastWinnerTick = view ? view.round * 100 + view.roundTricks.length : 0;

    const dismissBidModal = useCallback(() => {
        if (typeof document !== "undefined" && document.querySelectorAll('[role="dialog"]').length > 1) {
            return;
        }
        setBidModalDismissed(true);
    }, []);

    const closeHandOverlay = useCallback(() => {
        if (typeof document !== "undefined" && document.querySelectorAll('[role="dialog"]').length > 1) {
            return;
        }
        setHandOverlay(null);
    }, []);

    useEffect(() => {
        // À mon tour, une pré-sélection devenue illégale (couleur demandée) est abandonnée.
        if (!isMyTurn || !selectedCardId) return;
        if (!playableIds.has(selectedCardId)) setSelectedCardId(null);
    }, [isMyTurn, playableIds, selectedCardId]);

    useEffect(() => {
        const wasMyTurn = previousTurnRef.current;
        previousTurnRef.current = myTurnActive;
        if (!myTurnActive || wasMyTurn) return;
        if (!sceneEnabledRef.current) playSound("turn");
        if (muted) return;
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
            try {
                navigator.vibrate(120);
            } catch {
                // Vibration indisponible : alerte visuelle et sonore conservées.
            }
        }
    }, [myTurnActive, muted, playSound]);

    useEffect(() => {
        if (typeof document === "undefined") return;
        if (myTurnActive) {
            if (titleBaseRef.current === null) {
                titleBaseRef.current = document.title;
                document.title = `À toi de jouer — ${document.title}`;
            }
        } else if (titleBaseRef.current !== null) {
            document.title = titleBaseRef.current;
            titleBaseRef.current = null;
        }
        return () => {
            if (titleBaseRef.current !== null) {
                document.title = titleBaseRef.current;
                titleBaseRef.current = null;
            }
        };
    }, [myTurnActive]);

    useEffect(() => {
        if (!scoreboardOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setScoreboardOpen(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [scoreboardOpen]);

    useEffect(() => {
        if (!view || !view.self || isSpectator || selfAbsent) {
            assistKeyRef.current = null;
            return;
        }
        let key: string | null = null;
        let message = "";
        if (bidPanelOpen) {
            key = `bid:${view.round}:${view.cardsDealt}:${view.self.seat}`;
            message = "Choisis ta mise.";
        } else if (myPrompt) {
            key = `ability:${view.round}:${view.self.seat}:${view.pendingAbility?.kind ?? ""}:${myPrompt.sourceCardId}:${myPrompt.kind}`;
            message = "Choisis un pouvoir.";
        } else if (isMyTurn) {
            key = `turn:${view.round}:${view.self.seat}:${view.trick?.index ?? 0}:${view.trick?.plays.length ?? 0}`;
            message = "C'est à ton tour de jouer.";
        }
        if (!key || key === assistKeyRef.current) return;
        assistKeyRef.current = key;
        setAssistMessage(message);
    }, [bidPanelOpen, isMyTurn, isSpectator, myPrompt, selfAbsent, view]);

    useEffect(() => {
        const timer = state?.timer ?? null;
        const serverTimeNow = state?.serverTime ?? 0;
        const ownBidClock = Boolean(
            timer?.kind === "bid" &&
                view?.phase === "BIDDING" &&
                view.self &&
                !view.self.bidSubmitted,
        );
        const ownSeatClock = Boolean(
            timer &&
                mySeat !== null &&
                timer.seat === mySeat &&
                (timer.kind === "card" || timer.kind === "ability"),
        );
        if (!timer || (!ownBidClock && !ownSeatClock) || isSpectator || selfAbsent) {
            lastTickSecondRef.current = null;
            timerAnnounceRef.current = { key: "", announced: new Set() };
            return;
        }
        const timerKey = `${timer.kind}:${timer.deadlineAt}:${timer.seat ?? "all"}:${view?.phase ?? ""}:${view?.round ?? 0}:${mySeat ?? "none"}`;
        if (timerAnnounceRef.current.key !== timerKey) {
            timerAnnounceRef.current = { key: timerKey, announced: new Set() };
        }
        const check = () => {
            if (typeof document !== "undefined" && document.hidden) return;
            const remaining = timerRemainingMs(
                timer.deadlineAt,
                serverTimeNow,
                serverOffset,
                Date.now(),
            );
            const seconds = Math.ceil(remaining / 1000);
            if (
                shouldPlaySkullKingTick({
                    seconds,
                    lastTickSecond: lastTickSecondRef.current,
                    reducedMotion,
                })
            ) {
                lastTickSecondRef.current = seconds;
                playSound("tick", { seconds });
            }
            const milestone = nextTimerMilestone(
                seconds,
                timerAnnounceRef.current.announced,
            );
            if (!milestone) return;
            for (const threshold of milestone.passed) {
                timerAnnounceRef.current.announced.add(threshold);
            }
            timerSeqRef.current += 1;
            setTimerAnnouncement({ seq: timerSeqRef.current, text: milestone.message });
        };
        check();
        const interval = setInterval(check, 250);
        return () => clearInterval(interval);
    }, [
        state?.timer,
        state?.serverTime,
        mySeat,
        serverOffset,
        playSound,
        reducedMotion,
        isSpectator,
        selfAbsent,
        view,
    ]);

    useEffect(() => {
        if (!view) return;
        const resolution = view.lastResolution;
        const key = resolution ? `${view.round}:${resolution.trickIndex}` : null;
        if (!resolutionSoundReadyRef.current) {
            // Premier état reçu (reprise de partie) : on pose la référence sans jouer.
            resolutionSoundReadyRef.current = true;
            resolutionSoundKeyRef.current = key;
            return;
        }
        if (!resolution || !key) {
            resolutionSoundKeyRef.current = null;
            return;
        }
        if (resolutionSoundKeyRef.current === key) return;
        resolutionSoundKeyRef.current = key;
        const effect = resolutionEffectKind(resolution.plays, resolution.activeCreature);
        if (effect) {
            if (!sceneEnabledRef.current) playSound(effect);
            return;
        }
        const selfSeat = view.self?.seat ?? null;
        const winnerSeat = resolution.winnerSeat;
        const winnerIsSelf =
            winnerSeat !== null && selfSeat !== null && winnerSeat === selfSeat;
        if (winnerIsSelf) {
            if (!sceneEnabledRef.current) {
                playSound("collect", { delayMs: 40 });
                playSound("win", { delayMs: 170 });
            }
            return;
        }
        if (winnerSeat !== null) {
            if (!sceneEnabledRef.current) {
                playEvent("collect-other", {
                    delayMs: 40,
                    seat: winnerSeat,
                    selfSeat,
                    playerCount: view.players.length + (view.ghost ? 1 : 0),
                    isBot: view.players.some(
                        (player) => player.seat === winnerSeat && player.isBot,
                    ),
                });
            }
            return;
        }
        if (!sceneEnabledRef.current) playEvent("collect-other", { delayMs: 40 });
    }, [view, playEvent, playSound]);

    useEffect(() => {
        if (!view) return;
        const score = view.roundScore;
        const key =
            view.phase === "ROUND_SCORING" && score && score.length > 0
                ? `${view.round}:${view.phase}`
                : null;
        if (!scoreSoundReadyRef.current) {
            // Hydratation / reprise directe sur l'écran de score : silencieux.
            scoreSoundReadyRef.current = true;
            scoreSoundKeyRef.current = key;
            return;
        }
        if (!key) {
            scoreSoundKeyRef.current = null;
            return;
        }
        if (scoreSoundKeyRef.current === key) return;
        scoreSoundKeyRef.current = key;
        if (!score || !view.self) return;
        if (sceneEnabledRef.current) return;
        const seat = view.self.seat;
        const mine = score.find((entry) => entry.seat === seat);
        if (!mine) return;
        if (mine.outcome === "miss") {
            playSound("bid-lose");
            return;
        }
        playSound("bid-win");
        playEvent(mine.total >= 30 ? "score-big" : "score", { delayMs: 240 });
    }, [view, playEvent, playSound]);

    useEffect(() => {
        if (!view) return;
        const pending = view.pendingAbility ?? null;
        const key =
            view.phase === "ABILITY_PENDING" && pending
                ? `${view.round}:${view.trick?.index ?? 0}:${pending.playerId}:${pending.kind}`
                : null;
        if (!abilitySoundReadyRef.current) {
            // Hydratation / reprise directe sur un pouvoir : silencieux.
            abilitySoundReadyRef.current = true;
            abilitySoundKeyRef.current = key;
            return;
        }
        if (!key) {
            abilitySoundKeyRef.current = null;
            return;
        }
        if (abilitySoundKeyRef.current === key) return;
        abilitySoundKeyRef.current = key;
        const selfSeat = view.self?.seat ?? null;
        const playerCount = view.players.length + (view.ghost ? 1 : 0);
        playEvent("ability", {
            seat: pending?.playerId ?? null,
            selfSeat,
            playerCount,
            isBot: view.players.some(
                (player) =>
                    player.seat === pending?.playerId && player.isBot,
            ),
        });
    }, [playEvent, view]);

    const nextActionId = useCallback(() => {
        actionSeqRef.current += 1;
        return `sk-${Date.now().toString(36)}-${actionSeqRef.current}`;
    }, []);

    const emitWithPending = useCallback(
        (event: string, payload: unknown) => {
            if (!socket) {
                setError("Connexion en cours...");
                return false;
            }
            setPending(true);
            setError(null);
            socket.emit(event, payload);
            return true;
        },
        [socket],
    );

    const handleJoin = useCallback(
        (roomId: string, spectate = false) => {
            emitWithPending("skullking:room:join", {
                roomId: roomId.trim().toUpperCase(),
                ...(spectate ? { spectate: true } : {}),
            });
        },
        [emitWithPending],
    );

    const handleCreate = useCallback(() => {
        emitWithPending("skullking:room:create", { config: draftConfig });
    }, [draftConfig, emitWithPending]);

    const handleList = useCallback(() => {
        emitWithPending("skullking:room:list", {});
    }, [emitWithPending]);

    const handleLeave = useCallback(() => {
        setLeaveConfirmOpen(false);
        socket?.emit("skullking:room:leave", {});
        initialJoinRef.current = null;
        stateRef.current = null;
        setState(null);
        setActiveRoom(null);
        setSelectedCardId(null);
        setBidValue(null);
        setPrivateNotice(null);
        setLastEvent(null);
        setLiveMessage("");
        setScoreboardOpen(false);
        setMemoOpen(false);
        setHandOverlay(null);
        setBidModalDismissed(false);
        handOverlayReadyRef.current = false;
        handOverlayKeyRef.current = null;
        handOverlayRoundRef.current = null;
        setAssistMessage("");
        setTimerAnnouncement({ seq: 0, text: "" });
        assistKeyRef.current = null;
        timerAnnounceRef.current = { key: "", announced: new Set() };
        resetFeed();
        resetChat();
        setError(null);
        setPending(false);
        setDealing(false);
        dealKeyRef.current = null;
        dragRef.current = null;
        suppressClickRef.current = null;
        setDragCardId(null);
        setDragY(0);
        syncRoomUrl(null);
        socket?.emit("skullking:room:list", {});
    }, [resetChat, resetFeed, socket]);

    const handleSendChat = useCallback(
        (text: string): boolean => {
            const current = stateRef.current;
            if (!socket || !current) return false;
            const normalized = normalizeSkullKingChatText(text);
            if (!normalized) return false;
            socket.emit("skullking:chat", { roomId: current.roomId, text: normalized });
            return true;
        },
        [socket],
    );

    const isGameInProgress = shouldConfirmLeave(state?.status, view?.phase);
    const requestLeave = useCallback(() => {
        if (isGameInProgress) {
            setLeaveConfirmOpen(true);
            return;
        }
        handleLeave();
    }, [handleLeave, isGameInProgress]);

    const handleCopyCode = useCallback(() => {
        const roomId = stateRef.current?.roomId;
        if (!roomId) return;
        if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
            setError("Copie impossible — sélectionne le code à la main.");
            return;
        }
        navigator.clipboard
            .writeText(roomId)
            .then(() => {
                setCopied(true);
                setLinkCopied(false);
                if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                copyTimerRef.current = setTimeout(() => {
                    setCopied(false);
                    setLinkCopied(false);
                }, 1800);
            })
            .catch(() => setError("Copie impossible — sélectionne le code à la main."));
    }, []);

    const handleCopyLink = useCallback(() => {
        const roomId = stateRef.current?.roomId;
        if (!roomId) return;
        if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
            setError("Copie impossible — sélectionne le lien à la main.");
            return;
        }
        const link = `${window.location.origin}/dashboard/${guildId}/mini-jeux/skull-king?room=${roomId}`;
        navigator.clipboard
            .writeText(link)
            .then(() => {
                setLinkCopied(true);
                setCopied(false);
                if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                copyTimerRef.current = setTimeout(() => {
                    setLinkCopied(false);
                    setCopied(false);
                }, 1800);
            })
            .catch(() => setError("Copie impossible — sélectionne le lien à la main."));
    }, [guildId]);

    const handleTempoChange = useCallback(
        (tempo: SkullKingTempo) => {
            emitWithPending("skullking:room:tempo", { tempo });
        },
        [emitWithPending],
    );

    const handleKickPlayer = useCallback(
        (playerId: string) => {
            emitWithPending("skullking:room:kick", { playerId });
        },
        [emitWithPending],
    );

    const handleReclaim = useCallback(() => {
        emitWithPending("skullking:room:reclaim", {});
    }, [emitWithPending]);

    const handleConfigUpdate = useCallback(
        (partial: Partial<SkullKingConfig>) => {
            emitWithPending("skullking:room:config", { config: partial });
        },
        [emitWithPending],
    );

    const handleReady = useCallback(
        (ready: boolean) => {
            emitWithPending("skullking:room:ready", { ready });
        },
        [emitWithPending],
    );

    const handleAddBot = useCallback(
        (level: BotLevel) => {
            emitWithPending("skullking:room:add-bot", { level });
        },
        [emitWithPending],
    );

    const handleRemoveBot = useCallback(
        (botId: string) => {
            emitWithPending("skullking:room:remove-bot", { botId });
        },
        [emitWithPending],
    );

    const handleStart = useCallback(() => {
        emitWithPending("skullking:room:start", {});
    }, [emitWithPending]);

    const handleRematch = useCallback(() => {
        emitWithPending("skullking:room:rematch", {});
    }, [emitWithPending]);

    const handleVoteRematch = useCallback(
        (vote: boolean) => {
            emitWithPending("skullking:vote-rematch", { vote });
        },
        [emitWithPending],
    );

    const handleVoteAbort = useCallback(
        (vote: boolean) => {
            emitWithPending("skullking:vote-abort", { vote });
        },
        [emitWithPending],
    );

    const handleSubmitBid = useCallback(() => {
        if (!view || pending || bidValue === null) return;
        // Mise simultanée : pas d'`expectedVersion` (le serveur ne l'exige pas pour la mise).
        emitWithPending("skullking:bid", {
            value: bidValue,
            actionId: nextActionId(),
        });
    }, [bidValue, emitWithPending, nextActionId, pending, view]);

    const submitCardPlay = useCallback(
        (
            cardId: string,
            declaration?: {
                tigress?: "pirate" | "escape";
                zeroFourteen?: 0 | 14;
                wildSuit?: "G" | "Y" | "B";
            },
        ) => {
            if (!view || !view.self || !isMyTurn || selfAbsent || pending) return;
            if (!playableIds.has(cardId)) return;
            const payload: Record<string, unknown> = {
                cardId,
                actionId: nextActionId(),
                expectedVersion: view.version,
            };
            if (declaration?.tigress !== undefined) payload.tigress = declaration.tigress;
            if (declaration?.zeroFourteen !== undefined) {
                payload.zeroFourteen = declaration.zeroFourteen;
            }
            if (declaration?.wildSuit !== undefined) payload.wildSuit = declaration.wildSuit;
            if (emitWithPending("skullking:play-card", payload)) {
                setSelectedCardId(null);
            }
        },
        [
            emitWithPending,
            isMyTurn,
            nextActionId,
            pending,
            playableIds,
            selfAbsent,
            view,
        ],
    );

    const handlePlayCard = useCallback(
        (declaration?: {
            tigress?: "pirate" | "escape";
            zeroFourteen?: 0 | 14;
            wildSuit?: "G" | "Y" | "B";
        }) => {
            if (!selectedCard) return;
            submitCardPlay(selectedCard, declaration);
        },
        [selectedCard, submitCardPlay],
    );

    /** Double-clic ou glisser vers le haut : pose directe si aucune déclaration n'est requise. */
    const playCardByGesture = useCallback(
        (cardId: string) => {
            if (!view || !view.self || pending || selfAbsent) return;
            if (!isMyTurn) {
                setSelectedCardId(cardId);
                return;
            }
            if (!playableIds.has(cardId)) return;
            const declaration = getRequiredDeclaration(cardId, view.trick?.demandedSuit ?? null);
            setSelectedCardId(cardId);
            if (declaration) return;
            submitCardPlay(cardId);
        },
        [isMyTurn, pending, playableIds, selfAbsent, submitCardPlay, view],
    );

    const handleCardPointerDown = useCallback(
        (event: React.PointerEvent<HTMLButtonElement>, cardId: string) => {
            if (event.button !== 0 || pending) return;
            suppressClickRef.current = null;
            setDragCardId(null);
            setDragY(0);
            setDragPoint(null);
            dragRef.current = {
                cardId,
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
            };
            try {
                event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
                // Capture pointeur optionnelle selon les navigateurs.
            }
        },
        [pending],
    );

    const handleCardPointerMove = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const dy = event.clientY - drag.startY;
        if (dy < 0) {
            setDragCardId(drag.cardId);
            setDragY(Math.max(-96, dy));
            setDragPoint({ x: event.clientX, y: event.clientY });
        } else {
            setDragCardId(null);
            setDragY(0);
            setDragPoint(null);
        }
    }, []);

    const finishCardPointer = useCallback(
        (event: React.PointerEvent<HTMLButtonElement>, cardId: string, cancelled: boolean) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId || drag.cardId !== cardId) return;
            dragRef.current = null;
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            setDragCardId(null);
            setDragY(0);
            setDragPoint(null);
            if (!cancelled && isPlayCardDrag(dx, dy)) {
                suppressClickRef.current = cardId;
                if (suppressClickTimerRef.current) clearTimeout(suppressClickTimerRef.current);
                suppressClickTimerRef.current = setTimeout(() => {
                    if (suppressClickRef.current === cardId) suppressClickRef.current = null;
                }, 0);
                playCardByGesture(cardId);
            }
        },
        [playCardByGesture],
    );

    const handleCardClick = useCallback((cardId: string) => {
        if (suppressClickRef.current === cardId) {
            suppressClickRef.current = null;
            return;
        }
        setSelectedCardId((current) => (current === cardId ? null : cardId));
    }, []);

    const handleAbility = useCallback(
        (intent: SkullKingAbilityIntent) => {
            if (!view || pending) return;
            emitWithPending("skullking:ability", {
                ...intent,
                actionId: nextActionId(),
                expectedVersion: view.version,
            });
        },
        [emitWithPending, nextActionId, pending, view],
    );

    const handleStance = useCallback(
        (stance: "grapeshot" | "cannonball") => {
            if (!view || pending) return;
            emitWithPending("skullking:stance", {
                stance,
                actionId: nextActionId(),
                expectedVersion: view.version,
            });
        },
        [emitWithPending, nextActionId, pending, view],
    );

    const handleContinueRound = useCallback(() => {
        if (!view || !view.self || pending) return;
        const confirmed = new Set(stateRef.current?.scoreConfirmations ?? []);
        if (confirmed.has(view.self.id)) return;
        emitWithPending("skullking:continue-round", {
            actionId: nextActionId(),
        });
    }, [emitWithPending, nextActionId, pending, view]);

    const handlePresetSelect = useCallback((preset: SkullKingPreset) => {
        setPresetId(preset.id);
        setDraftConfig({ ...preset.config });
    }, []);

    const handleDraftConfigChange = useCallback((partial: Partial<SkullKingConfig>) => {
        setPresetId(null);
        setDraftConfig((previous) => ({ ...previous, ...partial }));
    }, []);

    const toggleFullscreen = useCallback(() => {
        if (typeof document === "undefined") return;
        const target = document.getElementById("skull-king-page");
        const run = async () => {
            if (document.fullscreenElement) {
                if (typeof document.exitFullscreen === "function") {
                    await document.exitFullscreen();
                }
                return;
            }
            if (target && typeof target.requestFullscreen === "function") {
                await target.requestFullscreen();
            }
        };
        void run().catch(() => {
            // Plein écran refusé ou indisponible : fullscreenchange resynchronise l'état.
        });
    }, []);

    const focusHandCard = useCallback((cardId: string) => {
        setSelectedCardId(cardId);
        const root = handRef.current;
        if (!root) return;
        const buttons = root.querySelectorAll<HTMLButtonElement>("[data-sk-card]");
        for (const button of buttons) {
            if (button.dataset.skCard === cardId) {
                button.focus({ preventScroll: true });
                button.scrollIntoView?.({ block: "nearest", inline: "nearest" });
                break;
            }
        }
    }, []);

    const playKeyboardSelected = useCallback(() => {
        if (!selectedCard || !isMyTurn || selfAbsent || pending) return;
        if (!playableIds.has(selectedCard)) return;
        if (selectedDeclaration) {
            const declarationButton = document.querySelector<HTMLButtonElement>(
                ".da-sk-declare button:not([disabled])",
            );
            declarationButton?.focus();
            return;
        }
        handlePlayCard();
    }, [
        handlePlayCard,
        isMyTurn,
        pending,
        playableIds,
        selectedCard,
        selectedDeclaration,
        selfAbsent,
    ]);

    const selectKeyboardBid = useCallback(
        (value: number) => {
            if (!bidPanelOpen || pending) return;
            setBidValue(value);
        },
        [bidPanelOpen, pending],
    );

    const confirmKeyboardBid = useCallback(() => {
        if (!bidPanelOpen || pending || bidValue === null) return;
        handleSubmitBid();
    }, [bidPanelOpen, bidValue, handleSubmitBid, pending]);

    const closeActiveModal = useCallback(() => {
        if (leaveConfirmOpen) {
            setLeaveConfirmOpen(false);
            return;
        }
        if (tutorial.open) {
            tutorial.closeTutorial();
            return;
        }
        if (memoOpen) setMemoOpen(false);
    }, [leaveConfirmOpen, memoOpen, tutorial]);

    const handleKeyboardEscape = useCallback(() => {
        if (leaveConfirmOpen) {
            setLeaveConfirmOpen(false);
            return;
        }
        if (tutorial.open) {
            tutorial.closeTutorial();
            return;
        }
        if (selectedCardId) setSelectedCardId(null);
    }, [leaveConfirmOpen, selectedCardId, tutorial]);

    const toggleTutorialByKeyboard = useCallback(() => {
        if (tutorial.open) tutorial.closeTutorial();
        else tutorial.openTutorial();
    }, [tutorial]);

    const toggleScoreboardByKeyboard = useCallback(() => {
        setScoreboardOpen((open) => !open);
    }, []);

    useEffect(() => {
        keyboardRuntimeRef.current = {
            context: {
                phase: view?.phase ?? null,
                isMyTurn,
                bidPanelOpen,
                cardsDealt: view?.cardsDealt,
                hand: view?.self?.hand ?? [],
                selectableCardIds,
                playableCardIds: [...playableIds],
                selectedCardId: selectedCard,
                spectator: isSpectator,
                absent: selfAbsent,
                tutorialOpen: tutorial.open,
                leaveDialogOpen: leaveConfirmOpen,
            },
            focusCard: focusHandCard,
            playSelected: playKeyboardSelected,
            selectBid: selectKeyboardBid,
            confirmBid: confirmKeyboardBid,
            toggleTutorial: toggleTutorialByKeyboard,
            toggleScoreboard: toggleScoreboardByKeyboard,
            openHelp: tutorial.openTutorial,
            closeModal: closeActiveModal,
            escape: handleKeyboardEscape,
        };
    });

    useEffect(() => {
        if (typeof window === "undefined") return;
        const onKeyDown = (event: KeyboardEvent) => {
            const runtime = keyboardRuntimeRef.current;
            if (!runtime) return;
            const activeElement = document.activeElement;
            const focusedCardId =
                activeElement instanceof HTMLElement
                    ? activeElement.getAttribute("data-sk-card")
                    : null;
            const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
            const modalOpen = dialogs.length > 0;
            const bidModalOnTop =
                dialogs.length === 1 &&
                dialogs[0]?.getAttribute("data-sk-modal") === "bid";
            const action = resolveSkullKingKeyboardAction(event, {
                ...runtime.context,
                focusedCardId: focusedCardId ?? runtime.context.selectedCardId,
                modalOpen,
                bidModalOpen: bidModalOnTop,
            });
            if (!action) return;
            switch (action.type) {
                case "focus-card":
                    event.preventDefault();
                    runtime.focusCard(action.cardId);
                    break;
                case "select-bid":
                    event.preventDefault();
                    runtime.selectBid(action.value);
                    break;
                case "confirm-bid":
                    event.preventDefault();
                    runtime.confirmBid();
                    break;
                case "play-selected":
                    event.preventDefault();
                    runtime.playSelected();
                    break;
                case "toggle-tutorial":
                    event.preventDefault();
                    runtime.toggleTutorial();
                    break;
                case "toggle-scoreboard":
                    event.preventDefault();
                    runtime.toggleScoreboard();
                    break;
                case "open-help":
                    event.preventDefault();
                    runtime.openHelp();
                    break;
                case "close-modal":
                    event.preventDefault();
                    runtime.closeModal();
                    break;
                case "escape":
                    event.preventDefault();
                    runtime.escape();
                    break;
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    const statusText = selfAbsent
        ? "Tu es absent : un bot joue à ta place jusqu'à ton retour."
        : statusLine(view, isSpectator);
    const feedChat = {
        messages: chatMessages,
        onSend: handleSendChat,
        disabled: !socket,
        isSpectator,
        viewerId: userId,
    };

    return (
        <MiniGameShell
            block="emeraude"
            quality={reducedMotion ? "low" : "high"}
            data-reduced={reducedMotion ? "true" : "false"}
            data-mode={shellMode}
            className="da-sk-root flex min-h-0 flex-1 flex-col overflow-hidden"
        >
            <MiniGameHeader
                icon={<Crown className="h-5 w-5" aria-hidden="true" />}
                kicker="L'Arène des Sigils · Le Chouque"
                title="Le Chouque"
                subtitle="Le jeu de plis à contrat exact du Bateau du Chouque : mise juste, lecture de la mer et coups de sabre maudit."
                compact={isGameMode}
                actions={
                    <>
                        <div className="da-sk-menu-wrap">
                            <MiniGameButton
                                variant={helpMenuOpen ? "main" : "ghost"}
                                size="sm"
                                className="da-sk-hdr-btn"
                                aria-haspopup="menu"
                                aria-expanded={helpMenuOpen}
                                aria-controls="da-sk-help-menu"
                                aria-label="Aide"
                                onClick={() => {
                                    setHelpMenuOpen((open) => !open);
                                    setMoreMenuOpen(false);
                                }}
                            >
                                <BookOpen size={15} aria-hidden="true" />
                                <span className="da-sk-btn-label">Aide</span>
                            </MiniGameButton>
                            {helpMenuOpen ? (
                                <div
                                    id="da-sk-help-menu"
                                    className="da-sk-menu da-sk-help-menu"
                                    role="menu"
                                    aria-label="Aide"
                                >
                                    <button
                                        type="button"
                                        role="menuitem"
                                        className="da-sk-menu-item"
                                        aria-label="Aide et tutoriel"
                                        onClick={() => {
                                            setHelpMenuOpen(false);
                                            tutorial.openTutorial();
                                        }}
                                    >
                                        <BookOpen size={15} aria-hidden="true" />
                                        <span>Tutoriel</span>
                                    </button>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        className="da-sk-menu-item"
                                        aria-label="Aide et référence du jeu"
                                        onClick={() => {
                                            setHelpMenuOpen(false);
                                            setReferenceOpen(true);
                                        }}
                                    >
                                        <BookOpen size={15} aria-hidden="true" />
                                        <span>Règles &amp; référence</span>
                                    </button>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        className="da-sk-menu-item"
                                        aria-label="Aide-mémoire des cartes"
                                        disabled={!view}
                                        onClick={() => {
                                            setHelpMenuOpen(false);
                                            setMemoOpen(true);
                                        }}
                                    >
                                        <BookMarked size={15} aria-hidden="true" />
                                        <span>Aide-mémoire</span>
                                    </button>
                                    <button
                                        type="button"
                                        role="menuitem"
                                        className="da-sk-menu-item"
                                        aria-label="Raccourcis clavier"
                                        onClick={() => {
                                            setHelpMenuOpen(false);
                                            setShortcutsOpen(true);
                                        }}
                                    >
                                        <Keyboard size={15} aria-hidden="true" />
                                        <span>Raccourcis</span>
                                    </button>
                                </div>
                            ) : null}
                        </div>
                        <div className="da-sk-menu-wrap">
                            <MiniGameButton
                                variant={moreMenuOpen ? "main" : "ghost"}
                                size="sm"
                                className="da-sk-hdr-btn"
                                aria-haspopup="menu"
                                aria-expanded={moreMenuOpen}
                                aria-controls="da-sk-more-menu"
                                aria-label="Plus d'options"
                                onClick={() => {
                                    setMoreMenuOpen((open) => !open);
                                    setHelpMenuOpen(false);
                                }}
                            >
                                <Ellipsis size={16} aria-hidden="true" />
                                <span className="da-sk-btn-label">Plus</span>
                            </MiniGameButton>
                            {moreMenuOpen ? (
                                <div
                                    id="da-sk-more-menu"
                                    className="da-sk-menu da-sk-more-menu"
                                    role="menu"
                                    aria-label="Plus d'options"
                                >
                                    <button
                                        type="button"
                                        role="menuitemcheckbox"
                                        className="da-sk-menu-item"
                                        aria-label={
                                            muted ? "Réactiver les sons" : "Couper les sons"
                                        }
                                        aria-checked={muted}
                                        onClick={() => {
                                            setMoreMenuOpen(false);
                                            toggleMuted();
                                        }}
                                    >
                                        {muted ? (
                                            <VolumeX size={15} aria-hidden="true" />
                                        ) : (
                                            <Volume2 size={15} aria-hidden="true" />
                                        )}
                                        <span>
                                            {muted ? "Réactiver les sons" : "Couper les sons"}
                                        </span>
                                    </button>
                                    {fullscreenSupported ? (
                                        <button
                                            type="button"
                                            role="menuitemcheckbox"
                                            className="da-sk-menu-item"
                                            aria-checked={isFullscreen}
                                            aria-label={
                                                isFullscreen
                                                    ? "Quitter le plein écran"
                                                    : "Plein écran"
                                            }
                                            onClick={() => {
                                                setMoreMenuOpen(false);
                                                toggleFullscreen();
                                            }}
                                        >
                                            {isFullscreen ? (
                                                <Minimize2 size={15} aria-hidden="true" />
                                            ) : (
                                                <Maximize2 size={15} aria-hidden="true" />
                                            )}
                                            <span>
                                                {isFullscreen
                                                    ? "Quitter le plein écran"
                                                    : "Plein écran"}
                                            </span>
                                        </button>
                                    ) : null}
                                    {state ? (
                                        <button
                                            type="button"
                                            role="menuitem"
                                            className="da-sk-menu-item"
                                            aria-label="Quitter la partie"
                                            onClick={() => {
                                                setMoreMenuOpen(false);
                                                requestLeave();
                                            }}
                                        >
                                            <LogOut size={15} aria-hidden="true" />
                                            <span>Quitter</span>
                                        </button>
                                    ) : (
                                        <Link
                                            href={`/dashboard/${guildId}/mini-jeux`}
                                            className="da-sk-menu-item"
                                            role="menuitem"
                                            aria-label="Retour à l'Arène"
                                        >
                                            <LogOut size={15} aria-hidden="true" />
                                            <span>Retour à l&apos;Arène</span>
                                        </Link>
                                    )}
                                </div>
                            ) : null}
                        </div>
                    </>
                }
            />

            {error ? (
                <p className="da-mg-error" role="alert">
                    {error}
                </p>
            ) : null}

            {state?.notice ? (
                <p className="da-sk-note da-sk-host-notice" role="status">
                    L&apos;hôte a changé : {state.notice.hostName} devient l&apos;hôte du salon.
                </p>
            ) : null}

            {state && view ? (
                <div className="da-sk-hud">
                    <div className="da-sk-hud-meta">
                        <MiniGameChip tone="acc">
                            Manche {view.round}/{view.totalRounds}
                        </MiniGameChip>
                        <MiniGameChip>{phaseLabel(view.phase)}</MiniGameChip>
                        <MiniGameChip>
                            {view.cardsDealt} carte{view.cardsDealt > 1 ? "s" : ""} en main
                        </MiniGameChip>
                        <MiniGameChip>
                            <Users size={13} aria-hidden="true" />
                            {lobby?.players.length ?? view.players.length}/
                            {lobby?.maxPlayers ?? 8}
                        </MiniGameChip>
                        {lobby && lobby.spectators > 0 ? (
                            <MiniGameChip>
                                Spectateur{lobby.spectators > 1 ? "s" : ""} {lobby.spectators}
                            </MiniGameChip>
                        ) : null}
                        {isSpectator ? <MiniGameChip tone="amber">Mode spectateur</MiniGameChip> : null}
                    </div>
                    <div className="da-sk-hud-actions">
                        <MiniGameButton
                            variant={scoreboardOpen ? "main" : "ghost"}
                            size="sm"
                            className="da-sk-hud-scores"
                            aria-expanded={scoreboardOpen}
                            aria-controls={SKULL_KING_SCOREBOARD_ID}
                            aria-keyshortcuts="S"
                            onClick={() => setScoreboardOpen((open) => !open)}
                        >
                            <Table2 size={15} aria-hidden="true" />
                            <span className="da-sk-hud-scores-label">
                                <span className="da-sk-hud-scores-long">Tableau des scores</span>
                                <span className="da-sk-hud-scores-short" aria-hidden="true">
                                    Scores
                                </span>
                            </span>
                            {view.self ? (
                                <span className="da-sk-hud-scores-total">
                                    {view.self.score} pts
                                </span>
                            ) : null}
                        </MiniGameButton>
                        {state.timer ? (
                            <ActionTimer
                                timer={state.timer}
                                serverTime={state.serverTime}
                                serverOffset={serverOffset}
                                view={view}
                            />
                        ) : null}
                        <MiniGameButton
                            variant="ghost"
                            size="sm"
                            className="da-sk-feed-toggle"
                            aria-expanded={feedSheetOpen}
                            aria-controls={feedSheetOpen ? "da-sk-feed-sheet" : undefined}
                            onClick={() => setFeedSheetOpen((open) => !open)}
                        >
                            <ScrollText size={15} aria-hidden="true" />
                            <span className="da-sk-feed-toggle-label">
                                Fil<span className="da-sk-feed-toggle-rest"> de la partie</span>
                            </span>{" "}
                            ({feedEntries.length})
                        </MiniGameButton>
                        <div className="da-sk-hud-room">
                            <span className="da-sk-hud-room-label">Salon</span>
                            <MiniGameButton
                                variant="ghost"
                                size="sm"
                                className="da-sk-hud-code"
                                onClick={handleCopyCode}
                                aria-label={`Copier le code du salon ${state.roomId}`}
                            >
                                {copied ? (
                                    <Check size={13} aria-hidden="true" />
                                ) : (
                                    <Copy size={13} aria-hidden="true" />
                                )}
                                <span>{state.roomId}</span>
                            </MiniGameButton>
                        </div>
                        <span className="da-sk-hud-config">{configSummary(view.config)}</span>
                    </div>
                </div>
            ) : null}

            {state && view ? (
                <div
                    className="da-sk-status-row"
                    data-absent={selfAbsent ? "true" : undefined}
                >
                    <p className="da-sk-status" role="status">
                        {statusText}
                    </p>
                    <SkullKingTurnBanner
                        view={view}
                        status={state?.status ?? null}
                        selfSeat={mySeat}
                    />
                    {selfAbsent ? (
                        <MiniGameButton
                            variant="main"
                            size="sm"
                            className="da-sk-reclaim-btn"
                            disabled={pending}
                            onClick={handleReclaim}
                        >
                            <RotateCcw size={15} aria-hidden="true" />
                            Je reviens
                        </MiniGameButton>
                    ) : null}
                    <p className="sr-only" role="status" aria-live="polite" data-sk-live="event">
                        {liveMessage}
                    </p>
                    <SkullKingLiveAssist
                        assistMessage={assistMessage}
                        timerMessage={timerAnnouncement.text}
                        timerSeq={timerAnnouncement.seq}
                    />
                </div>
            ) : null}

            <div
                className="da-mg-content da-sk-content"
                onPointerDownCapture={() => {
                    if (dealing) setDealing(false);
                }}
            >
                {!state ? (
                    <SkullKingRoomBrowser
                        roomList={roomList}
                        activeRoom={activeRoom}
                        connected={connected}
                        busy={pending}
                        draftConfig={draftConfig}
                        presetId={presetId}
                        onPresetSelect={handlePresetSelect}
                        onDraftConfigChange={handleDraftConfigChange}
                        onCreate={handleCreate}
                        onJoin={handleJoin}
                        onList={handleList}
                        viewerId={userId}
                        guildId={guildId}
                    />
                ) : isLobby ? (
                    <SkullKingLobbyRoom
                        state={state}
                        guildId={guildId}
                        busy={pending}
                        copied={copied}
                        linkCopied={linkCopied}
                        onCopyCode={handleCopyCode}
                        onCopyLink={handleCopyLink}
                        onConfigUpdate={handleConfigUpdate}
                        onTempoChange={handleTempoChange}
                        onReady={handleReady}
                        onAddBot={handleAddBot}
                        onRemoveBot={handleRemoveBot}
                        onKick={handleKickPlayer}
                        onStart={handleStart}
                        onLeave={handleLeave}
                    />
                ) : view ? (
                    <div className="da-sk-game-layout">
                    <div
                        className="da-sk-playfield"
                        data-my-turn={myTurnActive ? "true" : "false"}
                        data-phase={view.phase}
                        data-self-absent={selfAbsent ? "true" : undefined}
                    >
                        {isSpectator ? (
                            <p className="da-sk-note" role="status">
                                Tu observes cette table en spectateur : les mains restent cachées et
                                aucune action n&apos;est possible.
                            </p>
                        ) : null}
                        {privateNotice ? (
                            <p className="da-sk-note" role="status">
                                {privateNotice}
                            </p>
                        ) : null}

                        <SkullKingTable
                            view={view}
                            lobbyPlayers={lobby?.players ?? []}
                            activeSeat={activeSeat}
                            lastWinnerTick={lastWinnerTick}
                            timer={state.timer}
                            serverTime={state.serverTime}
                            serverOffset={serverOffset}
                            sceneEnabled={sceneEnabled}
                            onSceneCues={playCues}
                            onCardClick={(cardId) =>
                                openZoomCard(cardId, "Carte posée sur le pli")
                            }
                        />

                        {view.phase === "BIDDING" &&
                        view.self &&
                        !view.self.bidSubmitted &&
                        !isSpectator &&
                        !selfAbsent &&
                        !bidModalOpen &&
                        !handOverlayOpen ? (
                            <div className="da-sk-bid-reopen">
                                <MiniGameButton
                                    variant="main"
                                    size="sm"
                                    onClick={() => setBidModalDismissed(false)}
                                >
                                    Choisir ma mise ({view.cardsDealt + 1} choix)
                                </MiniGameButton>
                            </div>
                        ) : null}

                        {view.phase === "BIDDING" && view.self?.bidSubmitted ? (
                            <p className="da-sk-bid-wait" role="status">
                                <span className="da-sk-stat" data-tone="bid">
                                    Mise enregistrée
                                    {view.self.bid !== null ? ` : ${view.self.bid}` : ""}
                                </span>
                                <span className="da-sk-muted">En attente des autres mises…</span>
                            </p>
                        ) : null}

                        {view.phase === "BID_REVEAL" ? (
                            <MiniGamePanel strong className="da-sk-action-panel">
                                <div className="da-sk-section-head">
                                    <div>
                                        <p className="da-sk-kicker">Révélation des mises</p>
                                        <h2 className="da-sk-section-title">Les contrats sont posés</h2>
                                    </div>
                                    <MiniGameChip tone="ok">Mises révélées</MiniGameChip>
                                </div>
                                {view.config.scoringMode === "rascal" &&
                                view.config.cannonball &&
                                !isSpectator &&
                                !selfAbsent &&
                                view.self &&
                                !view.self.stanceChosen ? (
                                    <>
                                        <p className="da-sk-muted">
                                            Choix simultané Grapeshot / Cannonball : Grapeshot suit
                                            le barème Rascal (moitié à un pli d&apos;écart), Cannonball
                                            rapporte 15 points par carte mais exige une mise exacte.
                                        </p>
                                        <div className="da-sk-action-row">
                                            <MiniGameButton
                                                variant="main"
                                                disabled={pending}
                                                onClick={() => handleStance("grapeshot")}
                                            >
                                                Grapeshot (Rascal standard)
                                            </MiniGameButton>
                                            <MiniGameButton
                                                variant="ghost"
                                                disabled={pending}
                                                onClick={() => handleStance("cannonball")}
                                            >
                                                Cannonball (15/carte si exact)
                                            </MiniGameButton>
                                        </div>
                                    </>
                                ) : (
                                    <p className="da-sk-muted">
                                        {view.config.scoringMode === "rascal" &&
                                        view.config.cannonball
                                            ? selfAbsent
                                                ? "Absence en cours : un bot choisit à ta place."
                                                : "En attente des choix Grapeshot / Cannonball..."
                                            : "Les plis vont commencer..."}
                                    </p>
                                )}
                            </MiniGamePanel>
                        ) : null}

                        {view.phase === "ABILITY_PENDING" ? (
                            myPrompt ? (
                                <SkullKingAbilityPrompt
                                    view={view}
                                    prompt={myPrompt}
                                    busy={pending}
                                    onAction={handleAbility}
                                />
                            ) : (
                                <MiniGamePanel strong className="da-sk-action-panel">
                                    <div className="da-sk-section-head">
                                        <div>
                                            <p className="da-sk-kicker">Pouvoir en attente</p>
                                            <h2 className="da-sk-section-title">
                                                {view.pendingAbility
                                                    ? view.self &&
                                                      view.pendingAbility.playerId === view.self.seat &&
                                                      selfAbsent
                                                        ? "Absence : un bot choisit ton pouvoir"
                                                        : `${seatPlayerName(view, view.pendingAbility.playerId)} choisit un pouvoir`
                                                    : "Pouvoir en attente"}
                                            </h2>
                                        </div>
                                        <MiniGameChip tone="acc">{phaseLabel(view.phase)}</MiniGameChip>
                                    </div>
                                    <p className="da-sk-muted">
                                        La table attend la décision du joueur concerné.
                                    </p>
                                </MiniGamePanel>
                            )
                        ) : null}

                        {view.phase === "ROUND_SCORING" ? (
                            <SkullKingRoundScore
                                view={view}
                                lobbyPlayers={lobby?.players ?? []}
                                scoreConfirmations={state.scoreConfirmations}
                                busy={pending}
                                canAct={!isSpectator && Boolean(view.self) && !selfAbsent}
                                onContinue={handleContinueRound}
                                onOpenScoreboard={() => setScoreboardOpen(true)}
                            />
                        ) : null}

                        {view.phase === "GAME_END" ? (
                            <SkullKingGameEnd
                                view={view}
                                lobbyPlayers={lobby?.players ?? []}
                                guildId={guildId}
                                isHost={Boolean(lobby?.you?.isHost)}
                                isSpectator={isSpectator}
                                busy={pending}
                                onRematch={handleRematch}
                                onLeave={handleLeave}
                                voting={{
                                    activeHumanIds: (lobby?.players ?? [])
                                        .filter(
                                            (player) =>
                                                !player.isBot && !player.absent && !player.left,
                                        )
                                        .map((player) => player.id),
                                    rematchVotes: state.rematchVotes ?? [],
                                    abortVotes: state.abortVotes ?? [],
                                    viewerId: lobby?.you?.userId ?? null,
                                    onVoteRematch: handleVoteRematch,
                                    onVoteAbort: handleVoteAbort,
                                }}
                            />
                        ) : null}

                        {showHand && view.self && view.self.hand.length === 0 ? (
                            <div className="da-sk-hand-dock da-sk-hand-dock-empty" data-empty="true">
                                <MiniGamePanel className="da-sk-hand-panel da-sk-hand-panel-empty">
                                    <p className="da-sk-hand-empty">
                                        Main vide — le pli se termine.
                                    </p>
                                </MiniGamePanel>
                            </div>
                        ) : showHand && view.self ? (
                            <div
                                className="da-sk-hand-dock"
                                data-my-turn={myTurnActive ? "true" : "false"}
                            >
                                <MiniGamePanel className="da-sk-hand-panel">
                                    <div className="da-sk-hand-head">
                                    <div className="da-sk-section-head">
                                        <div>
                                            <p className="da-sk-kicker">Ta main</p>
                                            <h2 className="da-sk-section-title">
                                                {view.self.hand.length} carte
                                                {view.self.hand.length > 1 ? "s" : ""}
                                            </h2>
                                        </div>
                                    </div>
                                    <div className="da-sk-hand-tools">
                                        <MiniGameButton
                                            variant="ghost"
                                            size="sm"
                                            className="da-sk-hand-see"
                                            aria-label="Voir ma main en grand"
                                            onClick={() =>
                                                setHandOverlay({ mode: "manual" })
                                            }
                                        >
                                            <Eye size={15} aria-hidden="true" />
                                            Voir ma main
                                        </MiniGameButton>
                                    </div>
                                    {isMyTurn && !selfAbsent ? (
                                        <p className="da-sk-hand-hint" role="status">
                                            {selectedCard && isSelectedPlayable
                                                ? "Valide ta carte ci-dessous."
                                                : "Clique une carte puis valide."}
                                        </p>
                                    ) : view.phase === "BIDDING" ? (
                                        <p className="da-sk-hand-hint">
                                            Choisis ta mise pour lancer la manche.
                                        </p>
                                    ) : null}
                                    {dealing ? (
                                        <div className="da-sk-action-row">
                                            <MiniGameButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => setDealing(false)}
                                            >
                                                Passer la distribution
                                            </MiniGameButton>
                                        </div>
                                    ) : null}
                                    {selectedCard &&
                                    !isMyTurn &&
                                    view.phase === "TRICK_PLAY" &&
                                    !selfAbsent ? (
                                        <p className="da-sk-note" role="status">
                                            Carte pré-sélectionnée : elle sera prête à ton tour si elle
                                            reste jouable.
                                        </p>
                                    ) : null}
                                    {view.self.forcedCard ? (
                                        <p className="da-sk-note" role="status">
                                            Carte forcée par Mamie Voudou :{" "}
                                            <strong>{safeCardName(view.self.forcedCard)}</strong>. Tu dois
                                            la jouer à ce pli.
                                        </p>
                                    ) : null}
                                </div>
                                <div
                                    ref={handRef}
                                    className="da-sk-hand"
                                    role="group"
                                    aria-label="Ta main"
                                    data-dealing={dealing ? "true" : undefined}
                                    style={
                                        {
                                            "--da-sk-deal-step": `${dealStaggerMs(view.self.hand.length)}ms`,
                                        } as React.CSSProperties
                                    }
                                >
                                    {view.self.hand.map((cardId, index) => {
                                        const isPlayable =
                                            isMyTurn && !selfAbsent && playableIds.has(cardId);
                                        const isSelected = selectedCard === cardId;
                                        const isForced = view.self?.forcedCard === cardId;
                                        const playability = getCardPlayability(view, cardId, selfAbsent);
                                        const canSelect = playability.selectable && !pending;
                                        const blockLabel = cardBlockReasonLabel(
                                            playability.reason,
                                            view,
                                        );
                                        const showLockReason =
                                            isMyTurn &&
                                            !selfAbsent &&
                                            !isPlayable &&
                                            (playability.reason === "follow-suit" ||
                                                playability.reason === "forced");
                                        const isDragging = dragCardId === cardId;
                                        const cardStyle = {
                                            "--da-sk-deal-i": index,
                                            ...(isDragging
                                                ? { "--da-sk-drag-y": `${dragY}px` }
                                                : {}),
                                        } as React.CSSProperties;
                                        return (
                                            <div key={cardId} className="da-sk-hand-item">
                                                <button
                                                    type="button"
                                                    className="da-sk-hand-card"
                                                    data-playable={isPlayable ? "true" : "false"}
                                                    data-selected={isSelected ? "true" : undefined}
                                                    data-forced={isForced ? "true" : undefined}
                                                    data-selectable={playability.selectable ? "true" : "false"}
                                                    data-dragging={isDragging ? "true" : undefined}
                                                    data-sk-card={cardId}
                                                    aria-pressed={isSelected}
                                                    aria-label={`${safeCardLabel(cardId)}${
                                                        isPlayable
                                                            ? ", jouable"
                                                            : playability.reason === "not-turn"
                                                              ? ", pré-sélectionnable"
                                                              : blockLabel
                                                                ? `, non jouable : ${blockLabel}`
                                                                : ", non jouable"
                                                    }${isSelected ? ", sélectionnée" : ""}`}
                                                    disabled={!canSelect}
                                                    style={cardStyle}
                                                    onPointerDown={(event) =>
                                                        handleCardPointerDown(event, cardId)
                                                    }
                                                    onPointerMove={handleCardPointerMove}
                                                    onPointerUp={(event) =>
                                                        finishCardPointer(event, cardId, false)
                                                    }
                                                    onPointerCancel={(event) =>
                                                        finishCardPointer(event, cardId, true)
                                                    }
                                                    onDoubleClick={() => {
                                                        suppressClickRef.current = null;
                                                        playCardByGesture(cardId);
                                                    }}
                                                    onClick={() => handleCardClick(cardId)}
                                                >
                                                    <SkullKingCardFace cardId={cardId} size={280} loading="eager" />
                                                    {showLockReason ? (
                                                        <span className="da-sk-hand-reason">
                                                            {blockLabel}
                                                        </span>
                                                    ) : null}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="da-sk-hand-zoom"
                                                    aria-label={`Agrandir : ${safeCardName(cardId)}`}
                                                    title={`Agrandir : ${safeCardName(cardId)}`}
                                                    onPointerDown={(event) => event.stopPropagation()}
                                                    onDoubleClick={(event) => event.stopPropagation()}
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        openZoomCard(cardId);
                                                    }}
                                                >
                                                    <ZoomIn size={18} aria-hidden="true" />
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>

                                {view.self.peekedCards && view.self.peekedCards.length > 0 ? (
                                    <div className="da-sk-peek">
                                        <h3 className="da-sk-peek-title">
                                            Pioche consultée en privé ({view.self.peekedCards.length})
                                        </h3>
                                        <div className="da-sk-peek-cards">
                                            {view.self.peekedCards.map((cardId) => (
                                                <div key={cardId} className="da-sk-peek-card">
                                                    <SkullKingCardFace cardId={cardId} size={280} />
                                                    <span>{safeCardName(cardId)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : null}

                                {selectedCard && isMyTurn && !selfAbsent && isSelectedPlayable ? (
                                    <div className="da-sk-declare" role="group" aria-label="Validation de la carte">
                                        <p className="da-sk-declare-text">
                                            Carte choisie : <strong>{safeCardLabel(selectedCard)}</strong>
                                            {selectedDeclaration === "tigress"
                                                ? " — déclare Pirate ou Fuite avant de la poser."
                                                : selectedDeclaration === "zeroFourteen"
                                                  ? " — déclare 0 ou 14 avant de la poser."
                                                  : selectedDeclaration === "wildSuit"
                                                    ? " — choisis la couleur du 15 joker (jamais noir)."
                                                    : " — prête à être posée sur le pli."}
                                        </p>
                                        <div className="da-sk-action-row">
                                            {selectedDeclaration === "tigress" ? (
                                                <>
                                                    <MiniGameButton
                                                        variant="main"
                                                        disabled={pending}
                                                        onClick={() =>
                                                            handlePlayCard({ tigress: "pirate" })
                                                        }
                                                    >
                                                        Déclarer Pirate
                                                    </MiniGameButton>
                                                    <MiniGameButton
                                                        variant="ghost"
                                                        disabled={pending}
                                                        onClick={() =>
                                                            handlePlayCard({ tigress: "escape" })
                                                        }
                                                    >
                                                        Déclarer Fuite
                                                    </MiniGameButton>
                                                </>
                                            ) : selectedDeclaration === "zeroFourteen" ? (
                                                <>
                                                    <MiniGameButton
                                                        variant="main"
                                                        disabled={pending}
                                                        onClick={() =>
                                                            handlePlayCard({ zeroFourteen: 0 })
                                                        }
                                                    >
                                                        Déclarer 0
                                                    </MiniGameButton>
                                                    <MiniGameButton
                                                        variant="ghost"
                                                        disabled={pending}
                                                        onClick={() =>
                                                            handlePlayCard({ zeroFourteen: 14 })
                                                        }
                                                    >
                                                        Déclarer 14
                                                    </MiniGameButton>
                                                </>
                                            ) : selectedDeclaration === "wildSuit" ? (
                                                <>
                                                    <MiniGameButton
                                                        variant="main"
                                                        disabled={pending}
                                                        data-suit="G"
                                                        onClick={() =>
                                                            handlePlayCard({ wildSuit: "G" })
                                                        }
                                                    >
                                                        <SuitIcon suit="G" />
                                                        {suitLabelFr("G")}
                                                    </MiniGameButton>
                                                    <MiniGameButton
                                                        variant="ghost"
                                                        disabled={pending}
                                                        data-suit="Y"
                                                        onClick={() =>
                                                            handlePlayCard({ wildSuit: "Y" })
                                                        }
                                                    >
                                                        <SuitIcon suit="Y" />
                                                        {suitLabelFr("Y")}
                                                    </MiniGameButton>
                                                    <MiniGameButton
                                                        variant="ghost"
                                                        disabled={pending}
                                                        data-suit="B"
                                                        onClick={() =>
                                                            handlePlayCard({ wildSuit: "B" })
                                                        }
                                                    >
                                                        <SuitIcon suit="B" />
                                                        {suitLabelFr("B")}
                                                    </MiniGameButton>
                                                </>
                                            ) : (
                                                <MiniGameButton
                                                    variant="main"
                                                    disabled={pending}
                                                    onClick={() => handlePlayCard()}
                                                >
                                                    Jouer cette carte
                                                </MiniGameButton>
                                            )}
                                            <MiniGameButton
                                                variant="ghost"
                                                disabled={pending}
                                                onClick={() => setSelectedCardId(null)}
                                            >
                                                Annuler
                                            </MiniGameButton>
                                        </div>
                                    </div>
                                ) : null}
                                </MiniGamePanel>
                            </div>
                        ) : null}
                        {dragCardId && dragPoint && dragY < -8 ? (
                            <div
                                className="da-sk-drag-ghost"
                                aria-hidden="true"
                                style={{
                                    left: `${dragPoint.x}px`,
                                    top: `${dragPoint.y}px`,
                                }}
                            >
                                <SkullKingCardFace
                                    cardId={dragCardId}
                                    size={280}
                                    loading="eager"
                                />
                            </div>
                        ) : null}
                        {scoreboardOpen ? (
                            <SkullKingScoreboard
                                id={SKULL_KING_SCOREBOARD_ID}
                                view={view}
                                lobbyPlayers={lobby?.players ?? []}
                                onClose={() => setScoreboardOpen(false)}
                            />
                        ) : null}
                        {feedSheetOpen ? (
                            <SkullKingFeed
                                id="da-sk-feed-sheet"
                                variant="sheet"
                                entries={feedEntries}
                                chat={feedChat}
                                onClose={() => setFeedSheetOpen(false)}
                            />
                        ) : null}
                    </div>
                    <SkullKingFeed variant="sidebar" entries={feedEntries} chat={feedChat} />
                    </div>
                ) : (
                    <p className="da-sk-muted">Chargement de la table...</p>
                )}
            </div>

            <MiniGameTutorial
                gameId="skullking"
                open={tutorial.open}
                onClose={tutorial.closeTutorial}
                viewerKey={userId}
                block="emeraude"
            />

            <SkullKingReference
                open={referenceOpen}
                onClose={() => setReferenceOpen(false)}
            />

            <SkullKingLeaveDialog
                open={leaveConfirmOpen}
                busy={pending}
                onCancel={() => setLeaveConfirmOpen(false)}
                onConfirm={handleLeave}
            />

            {view ? (
                <>
                    <SkullKingBiddingModal
                        open={bidModalOpen}
                        view={view}
                        bidValue={bidValue}
                        pending={pending}
                        onSelectBid={setBidValue}
                        onSubmit={handleSubmitBid}
                        onDismiss={dismissBidModal}
                        onZoomCard={(cardId) => openZoomCard(cardId)}
                        focusSuspended={zoomCardId !== null}
                        timerSlot={
                            state?.timer ? (
                                <ActionTimer
                                    timer={state.timer}
                                    serverTime={state.serverTime}
                                    serverOffset={serverOffset}
                                    view={view}
                                />
                            ) : null
                        }
                    />
                    <SkullKingHandOverlay
                        open={handOverlayOpen && Boolean(view.self)}
                        hand={view.self?.hand ?? []}
                        round={view.round}
                        cardsDealt={view.cardsDealt}
                        autoDismissMs={
                            handOverlay?.mode === "auto" ? SKULL_KING_HAND_OVERLAY_MS : 0
                        }
                        onClose={closeHandOverlay}
                        onZoomCard={(cardId) => {
                            // L'utilisateur a choisi une carte : l'overlay a fini son rôle,
                            // ce qui évite aussi un timer de fermeture bloqué derrière le zoom.
                            setHandOverlay(null);
                            openZoomCard(cardId);
                        }}
                    />
                    <SkullKingCardMemo
                        open={memoOpen}
                        view={view}
                        onClose={() => setMemoOpen(false)}
                        onZoomCard={(cardId) => {
                            setMemoOpen(false);
                            openZoomCard(cardId, "Aide-mémoire");
                        }}
                    />
                </>
            ) : null}

            <SkullKingCardZoom
                open={zoomCardId !== null}
                cardId={zoomCardId}
                hand={zoomContext ? [] : (view?.self?.hand ?? [])}
                contextLabel={zoomContext}
                timerSlot={
                    state?.timer && view ? (
                        <ActionTimer
                            timer={state.timer}
                            serverTime={state.serverTime}
                            serverOffset={serverOffset}
                            view={view}
                        />
                    ) : null
                }
                onNavigate={zoomContext ? undefined : setZoomCardId}
                onClose={closeZoomCard}
            />
            <SkullKingShortcutsDialog
                open={shortcutsOpen}
                onClose={() => setShortcutsOpen(false)}
            />
        </MiniGameShell>
    );
}
