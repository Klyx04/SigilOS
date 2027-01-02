"use client";

import React, { useEffect, useState } from "react";
import { Coins, Crown, Feather, Flag, Lock, Map } from "lucide-react";
import type { PlayerView, TrickPlayView } from "@/lib/games/skull-king/view";
import {
    SKULL_KING_BOARD_DESKTOP,
    SKULL_KING_BOARD_MOBILE,
    type SkullKingLobbyPlayerMessage,
    type SkullKingTimerMessage,
} from "@/lib/games/skull-king/protocol";
import { suitLabelFr } from "@/lib/games/skull-king/catalog";
import {
    SKULL_KING_RESOLUTION_EFFECT_LABELS,
    phaseNominalLabel,
    resolutionEffectKind,
    seatGridColumns,
    timerRemainingMs,
    timerRingFraction,
    type SkullKingResolutionEffect,
} from "@/lib/games/skull-king/ui";
import type { SkullKingAudioCue } from "@/lib/games/skull-king/audio-cues";
import { SkullKingCardBack, SkullKingCardFace, safeCardName } from "./SkullKingCard";
import { SkullKingPortraitFace } from "./SkullKingPortrait";
import SkullKingScene from "./SkullKingScene";

/** Source unique des libellés de phase : délègue à `ui.ts`, jamais d'identifiant brut. */
export function phaseLabel(phase: string | null | undefined): string {
    return phaseNominalLabel(phase);
}

/** Picto Lucide d'une couleur : jamais la lettre brute G/Y/B/K. */
export function SuitIcon({ suit, size = 12 }: { suit: string; size?: number }) {
    const Icon = suit === "G" ? Feather : suit === "Y" ? Coins : suit === "B" ? Map : Flag;
    return <Icon size={size} aria-hidden="true" />;
}

function seatName(view: PlayerView, seat: number): string {
    const player = view.players.find((entry) => entry.seat === seat);
    if (player) return player.name;
    if (view.ghost && view.ghost.seat === seat) return "Fantôme de Barbe-Grise";
    return `Siège ${seat + 1}`;
}

function bidLabel(
    view: PlayerView,
    player: PlayerView["players"][number],
    selfSeat: number | null,
): string {
    if (view.bidsRevealed) {
        return `Mise ${player.bid ?? 0}`;
    }
    if (selfSeat !== null && player.seat === selfSeat) {
        return view.self?.bid !== null && view.self?.bid !== undefined
            ? `Mise ${view.self.bid}`
            : "Mise à faire";
    }
    return "Mise ?";
}

/** Contrat visible pour la pastille « Plis x / y » : jamais la mise d'un adversaire avant révélation. */
function contractFor(
    view: PlayerView,
    player: PlayerView["players"][number],
    selfSeat: number | null,
): number | null {
    if (view.bidsRevealed) return player.bid;
    if (selfSeat !== null && player.seat === selfSeat) return view.self?.bid ?? null;
    return null;
}

/** Position en arc d'un siège : léger pivot et abaissement vers les extrémités. */
function seatArcStyle(index: number, count: number, columns: number): React.CSSProperties {
    if (count <= 1) return {};
    const cols = Math.max(1, columns);
    const row = Math.floor(index / cols);
    const col = index % cols;
    const firstRowCount = Math.min(count, cols);
    const rowCount = row === 0 ? firstRowCount : Math.max(1, count - firstRowCount);
    const spread = Math.max(1, rowCount - 1);
    const position = (col - (rowCount - 1) / 2) / (spread / 2);
    const bounded = Math.max(-1, Math.min(1, rowCount <= 1 ? 0 : position));
    const tilt = Math.round(bounded * 6 * 10) / 10;
    const lift = Math.round(bounded * bounded * 10);
    return {
        "--da-sk-seat-tilt": `${tilt}deg`,
        "--da-sk-seat-lift": `${lift}px`,
    } as React.CSSProperties;
}

function SeatTimerRing({
    timer,
    serverTime,
    serverOffset,
}: {
    timer: SkullKingTimerMessage;
    serverTime: number;
    serverOffset: number;
}) {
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
    const fraction = timerRingFraction(remainingMs, timer.durationMs);
    if (fraction === null) return null;
    const radius = 20;
    const circumference = 2 * Math.PI * radius;
    return (
        <svg
            className="da-sk-turn-ring"
            viewBox="0 0 48 48"
            aria-hidden="true"
            data-urgent={remainingMs <= 5000 ? "true" : undefined}
        >
            <circle className="da-sk-turn-ring-track" cx="24" cy="24" r={radius} />
            <circle
                className="da-sk-turn-ring-value"
                cx="24"
                cy="24"
                r={radius}
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - fraction)}
            />
        </svg>
    );
}

function SeatCard({
    view,
    player,
    selfSeat,
    activeSeat,
    lobbyPlayer,
    timer,
    serverTime,
    serverOffset,
    arcStyle,
    winnerSeat,
    nextLeaderSeat,
    stakeLeader,
}: {
    view: PlayerView;
    player: PlayerView["players"][number];
    selfSeat: number | null;
    activeSeat: number | null;
    lobbyPlayer?: SkullKingLobbyPlayerMessage;
    timer?: SkullKingTimerMessage | null;
    serverTime?: number;
    serverOffset?: number;
    arcStyle?: React.CSSProperties;
    /** Siège gagnant du dernier pli résolu (pulse). */
    winnerSeat?: number | null;
    /** Entameur du pli affiché / du pli suivant. */
    nextLeaderSeat?: number | null;
    stakeLeader?: boolean;
}) {
    const isSelf = selfSeat !== null && player.seat === selfSeat;
    const isActive = activeSeat !== null && player.seat === activeSeat;
    const isAbsent = !player.isBot && Boolean(lobbyPlayer?.absent);
    const hasLeft = !player.isBot && Boolean(lobbyPlayer?.left);
    const isDisconnected = !player.isBot && lobbyPlayer?.connected === false && !isAbsent;
    const botActive = isActive && (player.isBot || isAbsent || hasLeft);
    const selfAbsent = isSelf && isAbsent && !hasLeft;
    const isWinner = winnerSeat !== null && winnerSeat !== undefined && winnerSeat === player.seat;
    const isLeader =
        stakeLeader !== false &&
        nextLeaderSeat !== null &&
        nextLeaderSeat !== undefined &&
        nextLeaderSeat === player.seat;
    const cardsLabel = `${player.handCount} carte${player.handCount > 1 ? "s" : ""}`;
    const contract = contractFor(view, player, selfSeat);
    const contractLabel = contract === null ? "?" : String(contract);
    const contractState =
        contract === null
            ? undefined
            : player.tricksWon === contract
              ? "hit"
              : player.tricksWon > contract
                ? "over"
                : "under";
    const tricksLabel = `${player.tricksWon} pli${player.tricksWon > 1 ? "s" : ""}`;
    const turnHint = isActive
        ? `À jouer${isSelf ? " — À toi" : botActive ? " · réfléchit…" : ""}`
        : null;
    return (
        <div
            className="da-sk-seat"
            data-seat={player.seat}
            data-self={isSelf ? "true" : undefined}
            data-active={isActive ? "true" : undefined}
            data-bot={player.isBot ? "true" : undefined}
            data-connected={lobbyPlayer?.connected === false ? "false" : "true"}
            data-absent={isAbsent ? "true" : undefined}
            style={arcStyle}
            data-my-turn={isSelf && isActive ? "true" : undefined}
            data-thinking={botActive ? "true" : undefined}
            data-winner={isWinner ? "true" : undefined}
            data-leader={isLeader ? "true" : undefined}
            role="group"
            aria-label={`${player.name}${isSelf ? " (toi)" : ""} : ${player.score} points, ${bidLabel(view, player, selfSeat)}, plis ${player.tricksWon} sur ${contractLabel}${isWinner ? ", gagnant du dernier pli" : ""}${isLeader ? ", entame le pli" : ""}`}
        >
            <div className="da-sk-seat-head">
                <span className="da-sk-avatar">
                    <SkullKingPortraitFace
                        name={player.name}
                        avatar={lobbyPlayer?.avatar ?? null}
                        isBot={player.isBot}
                        botLevel={lobbyPlayer?.botLevel}
                    />
                    {isActive &&
                    timer &&
                    timer.seat === player.seat &&
                    (timer.kind === "card" || timer.kind === "ability") &&
                    serverTime !== undefined &&
                    serverOffset !== undefined ? (
                        <SeatTimerRing
                            timer={timer}
                            serverTime={serverTime}
                            serverOffset={serverOffset}
                        />
                    ) : null}
                    {isActive ? <span className="da-sk-seat-chevron" aria-hidden="true" /> : null}
                </span>
                <span className="da-sk-seat-identity">
                    <span className="da-sk-seat-name">
                        {player.name}
                        {isSelf ? <span className="da-sk-mini-tag">Toi</span> : null}
                        {lobbyPlayer?.isHost ? (
                            <span className="da-sk-mini-tag" data-tone="host">
                                <Crown size={11} aria-hidden="true" />
                                Hôte
                            </span>
                        ) : null}
                    </span>
                    <span className="da-sk-seat-meta">
                        {player.isBot
                            ? lobbyPlayer?.botLevel === "amiral"
                                ? "Bot · Amiral"
                                : lobbyPlayer?.botLevel === "capitaine"
                                  ? "Bot · Capitaine"
                                  : "Bot · Mousse"
                            : hasLeft
                              ? "A quitté · bot"
                              : isAbsent
                                ? "Absent · bot"
                                : lobbyPlayer?.connected === false
                                  ? "Déconnecté (grâce en cours)"
                                  : "Joueur"}
                    </span>
                </span>
            </div>
            <div className="da-sk-seat-stats">
                <span className="da-sk-stat" data-tone="score">
                    {player.score} pts
                </span>
                <span
                    className="da-sk-stat"
                    data-tone="bid"
                    data-bid-revealed={
                        view.bidsRevealed && view.phase === "BID_REVEAL" ? "true" : undefined
                    }
                >
                    {bidLabel(view, player, selfSeat)}
                </span>
                <span
                    className="da-sk-stat da-sk-tricks-pill"
                    data-tone="contract"
                    data-tricks-state={contractState}
                    aria-label={`Plis ${player.tricksWon} / ${contractLabel} — ${tricksLabel} remporté${player.tricksWon > 1 ? "s" : ""} sur ${contractLabel} misé${contract === 1 ? "" : "s"}`}
                >
                    Plis {player.tricksWon} / {contractLabel}
                </span>
                <span className="da-sk-stat" data-tone="cards">
                    {cardsLabel}
                </span>
            </div>
            <div className="da-sk-seat-flags">
                {isLeader ? (
                    <span className="da-sk-leader-tag">Entame</span>
                ) : null}
                {selfAbsent ? (
                    <span className="da-sk-seat-absent-tag">Bot actif · Je reviens</span>
                ) : null}
                {isAbsent ? (
                    <span className="da-sk-stat" data-tone="warn">
                        {hasLeft ? "Parti · bot" : "Absent · bot"}
                    </span>
                ) : null}
                {isDisconnected ? (
                    <span className="da-sk-stat" data-tone="warn">
                        Déconnecté
                    </span>
                ) : null}
                {player.hasForcedCard ? (
                    <span className="da-sk-stat" data-tone="warn">
                        Carte forcée
                    </span>
                ) : null}
            </div>
            {turnHint ? <span className="sr-only da-sk-seat-turn-hint">{turnHint}</span> : null}
        </div>
    );
}

function TrickCard({
    play,
    label,
    isWinner,
    isRemoved,
    origin,
    collecting,
    onOpen,
}: {
    play: TrickPlayView;
    label: string;
    isWinner: boolean;
    isRemoved: boolean;
    origin: "self" | "seat";
    collecting: boolean;
    onOpen?: (cardId: string) => void;
}) {
    const declaration = play.tigress
        ? play.tigress === "pirate"
            ? "Pirate"
            : "Fuite"
        : play.zeroFourteen !== undefined
          ? String(play.zeroFourteen)
          : play.wildSuit
            ? `Couleur : ${suitLabelFr(play.wildSuit)}`
            : null;
    return (
        <button
            type="button"
            className="da-sk-trick-card"
            data-seat={play.seat}
            data-card-id={play.cardId}
            data-clickable={onOpen ? "true" : undefined}
            data-winner={isWinner ? "true" : undefined}
            data-removed={isRemoved ? "true" : undefined}
            data-origin={origin}
            data-collecting={collecting ? "true" : undefined}
            aria-label={`${label} joue ${safeCardName(play.cardId)}${declaration ? ` (${declaration})` : ""} — ouvrir la fiche`}
            title={`${label} · ${safeCardName(play.cardId)}`}
            onClick={() => onOpen?.(play.cardId)}
        >
            <span className="da-sk-trick-card-img">
                <SkullKingCardFace cardId={play.cardId} size={420} loading="eager" />
            </span>
            <span className="da-sk-trick-card-owner">{label}</span>
            {declaration ? (
                <span
                    className="da-sk-trick-card-decl"
                    data-suit={play.wildSuit ?? undefined}
                >
                    {play.wildSuit ? <SuitIcon suit={play.wildSuit} size={11} /> : null}
                    {declaration}
                </span>
            ) : null}
        </button>
    );
}

export function SkullKingTable({
    view,
    lobbyPlayers,
    activeSeat,
    lastWinnerTick,
    timer = null,
    serverTime = 0,
    serverOffset = 0,
    sceneEnabled = false,
    onSceneCues,
    onCardClick,
}: {
    view: PlayerView;
    lobbyPlayers: SkullKingLobbyPlayerMessage[];
    activeSeat: number | null;
    /** Change à chaque pli résolu pour relancer le flash du gagnant. */
    lastWinnerTick: number;
    timer?: SkullKingTimerMessage | null;
    serverTime?: number;
    serverOffset?: number;
    /** Couche décorative PixiJS (qualité haute, sans reduced-motion, WebGL2). */
    sceneEnabled?: boolean;
    /** Cues audio planifiés par la timeline v5 de la scène. */
    onSceneCues?: (cues: readonly SkullKingAudioCue[]) => void;
    /** Ouvre la fiche/zoom d'une carte posée sur le pli. */
    onCardClick?: (cardId: string) => void;
}) {
    const selfSeat = view.self?.seat ?? null;
    const trick = view.trick;
    const lastResolution = view.lastResolution;
    // Le dernier pli résolu reste à l'écran pendant la résolution, au score et
    // en fin de partie. En revanche, dès qu'un nouveau pli est vide en TRICK_PLAY
    // et que le joueur doit l'entamer, on montre le pli courant (et non
    // l'ancien) : sinon le centre reste bloqué sur « Dernier pli » pendant que
    // le chrono tourne.
    const staleResolution =
        lastResolution !== null &&
        view.phase === "TRICK_PLAY" &&
        trick !== null &&
        trick.plays.length === 0 &&
        trick.index > lastResolution.trickIndex;
    const resolved =
        lastResolution !== null &&
        !staleResolution &&
        (trick === null || trick.plays.length === 0)
            ? lastResolution
            : null;
    const showingResolution = resolved !== null;
    const activeTrick = resolved ? null : trick;
    const plays: Array<TrickPlayView & { removed?: string | null }> = resolved
        ? resolved.plays
        : (activeTrick?.plays ?? []);
    const winningPlayIndex = resolved ? resolved.winningPlayIndex : null;
    const winnerSeat = resolved ? resolved.winnerSeat : null;
    const leaderSeat = resolved ? resolved.leaderSeat : (activeTrick?.leaderSeat ?? null);
    const nextLeaderSeat = resolved
        ? resolved.nextLeaderSeat
        : activeTrick && activeTrick.plays.length === 0
          ? activeTrick.leaderSeat
          : null;
    const trickIndex = resolved ? resolved.trickIndex : (activeTrick?.index ?? null);
    const demandedSuit = resolved ? null : (activeTrick?.demandedSuit ?? null);
    const suitOpen = resolved ? false : (activeTrick?.suitOpen ?? false);
    const suitLockedFree = resolved ? false : (activeTrick?.suitLockedFree ?? false);
    const sortedPlayers = [...view.players].sort((a, b) => a.seat - b.seat);
    const selfPlayer =
        selfSeat !== null
            ? sortedPlayers.find((player) => player.seat === selfSeat) ?? null
            : null;
    const enemies = sortedPlayers.filter(
        (player) => selfPlayer === null || player.seat !== selfPlayer.seat,
    );
    const enemyCount = enemies.length + (view.ghost ? 1 : 0);
    const seatColumns = seatGridColumns(enemyCount);
    const seatsStyle = {
        "--da-sk-seat-cols": String(seatColumns),
    } as React.CSSProperties;

    const effectKind = resolved
        ? resolutionEffectKind(resolved.plays, resolved.activeCreature)
        : null;
    const effectKey =
        resolved && effectKind ? `${view.round}:${resolved.trickIndex}:${effectKind}` : null;
    const [activeEffect, setActiveEffect] = useState<{
        key: string;
        kind: SkullKingResolutionEffect;
    } | null>(() => (effectKey && effectKind ? { key: effectKey, kind: effectKind } : null));
    useEffect(() => {
        if (!effectKey || !effectKind) {
            setActiveEffect(null);
            return;
        }
        setActiveEffect((current) =>
            current?.key === effectKey ? current : { key: effectKey, kind: effectKind },
        );
        const timeout = setTimeout(() => {
            setActiveEffect((current) => (current?.key === effectKey ? null : current));
        }, 700);
        return () => clearTimeout(timeout);
    }, [effectKey, effectKind]);

    const resolvedKey = resolved
        ? `${view.round}:${resolved.trickIndex}:${resolved.winnerSeat ?? "none"}:${resolved.destroyed ? 1 : 0}:${resolved.discarded ? 1 : 0}`
        : null;
    const canCollect =
        showingResolution &&
        view.phase !== "ROUND_SCORING" &&
        view.phase !== "GAME_END" &&
        view.phase !== "TRICK_RESOLVE" &&
        view.phase !== "BIDDING";
    const [collected, setCollected] = useState(false);
    useEffect(() => {
        setCollected(false);
        if (!resolvedKey || !canCollect) return;
        const timeout = setTimeout(() => setCollected(true), 1_200);
        return () => clearTimeout(timeout);
    }, [resolvedKey, canCollect]);
    const collectDirection =
        winnerSeat !== null && selfSeat !== null && winnerSeat === selfSeat ? "self" : "seat";

    const trickTitle = resolved
        ? `Dernier pli (Pli ${resolved.trickIndex + 1})`
        : activeTrick
          ? `Pli ${activeTrick.index + 1}`
          : "Table";

    let trickOutcome = "";
    if (resolved) {
        if (resolved.destroyed) {
            trickOutcome = "Pli détruit par la Tortue Colossale de Moon";
        } else if (resolved.discarded) {
            trickOutcome = "Pli écarté";
        } else if (resolved.winnerSeat !== null) {
            trickOutcome = `Pli remporté par ${seatName(view, resolved.winnerSeat)}`;
        }
    } else if (activeTrick && activeTrick.plays.length === 0 && activeTrick.leaderSeat !== null) {
        trickOutcome = `${seatName(view, activeTrick.leaderSeat)} entame le pli`;
    }

    return (
        <div
            className="da-sk-stage da-sk-stage-fit"
            data-round={view.round}
            data-phase={view.phase}
            data-table-shape="oval"
        >
            <picture className="da-sk-board-bg">
                <source media="(max-width: 767px)" srcSet={SKULL_KING_BOARD_MOBILE} />
                <img
                    src={SKULL_KING_BOARD_DESKTOP}
                    alt=""
                    aria-hidden="true"
                    loading="eager"
                    decoding="async"
                />
            </picture>
            <div className="da-sk-board-veil" aria-hidden="true" />

            {sceneEnabled ? <SkullKingScene view={view} onCues={onSceneCues} /> : null}

            <div
                className="da-sk-seats"
                role="group"
                aria-label="Adversaires autour de la table"
                style={seatsStyle}
                data-count={enemyCount}
                data-layout="arc"
            >
                {enemies.map((player, index) => (
                    <SeatCard
                        key={player.id}
                        view={view}
                        player={player}
                        selfSeat={selfSeat}
                        activeSeat={activeSeat}
                        lobbyPlayer={lobbyPlayers.find((entry) => entry.id === player.id)}
                        timer={timer}
                        serverTime={serverTime}
                        serverOffset={serverOffset}
                        arcStyle={seatArcStyle(index, enemyCount, seatColumns)}
                        winnerSeat={winnerSeat}
                        nextLeaderSeat={nextLeaderSeat}
                    />
                ))}
                {view.ghost ? (
                    <div
                        className="da-sk-seat da-sk-ghost-seat"
                        data-seat={view.ghost.seat}
                        data-bot="true"
                        style={seatArcStyle(enemies.length, enemyCount, seatColumns)}
                    >
                        <div className="da-sk-seat-head">
                            <span className="da-sk-avatar">
                                <SkullKingPortraitFace
                                    name="Fantôme de Barbe-Grise"
                                    isBot
                                    botLevel="mousse"
                                />
                            </span>
                            <span className="da-sk-seat-identity">
                                <span className="da-sk-seat-name">Fantôme de Barbe-Grise</span>
                                <span className="da-sk-seat-meta">
                                    {view.ghost.handCount} carte{view.ghost.handCount > 1 ? "s" : ""}
                                </span>
                            </span>
                        </div>
                        <div className="da-sk-seat-stats">
                            <span
                                className="da-sk-stat da-sk-tricks-pill"
                                data-tone="contract"
                                aria-label={`Plis ${view.ghost.tricksWon} / ? — ${view.ghost.tricksWon} pli${view.ghost.tricksWon > 1 ? "s" : ""} remporté${view.ghost.tricksWon > 1 ? "s" : ""}`}
                            >
                                Plis {view.ghost.tricksWon} / ?
                            </span>
                        </div>
                    </div>
                ) : null}
            </div>

            <div className="da-sk-center" data-display={showingResolution ? "resolved" : activeTrick ? "current" : "empty"}>
                <div className="da-sk-center-head">
                    <span className="da-sk-center-title">{trickTitle}</span>
                    <span className="da-sk-stat" data-tone="phase">
                        {phaseLabel(view.phase)}
                    </span>
                </div>

                {activeEffect ? (
                    <div className="da-sk-effect" data-kind={activeEffect.kind} aria-hidden="true">
                        <SkullKingCardFace
                            cardId={
                                activeEffect.kind === "kraken"
                                    ? "X_KRAKEN"
                                    : activeEffect.kind === "whale"
                                      ? "X_WHALE"
                                      : "X_SKULL_KING"
                            }
                            size={280}
                            loading="eager"
                        />
                        <span className="da-sk-effect-label">
                            {SKULL_KING_RESOLUTION_EFFECT_LABELS[activeEffect.kind]}
                        </span>
                    </div>
                ) : null}

                {plays.length > 0 ? (
                    <div
                        className="da-sk-trick"
                        key={`${view.round}-${trickIndex ?? "none"}-${winnerSeat ?? "cur"}-${lastWinnerTick}`}
                        data-resolved={showingResolution ? "true" : undefined}
                        data-collect-dir={showingResolution ? collectDirection : undefined}
                        data-count={plays.length}
                    >
                        {plays.map((play, index) => (
                            <TrickCard
                                key={`${play.seat}-${play.cardId}-${index}`}
                                play={play}
                                label={seatName(view, play.seat)}
                                isWinner={winningPlayIndex === index}
                                isRemoved={Boolean(play.removed)}
                                origin={play.seat === selfSeat ? "self" : "seat"}
                                collecting={collected && showingResolution}
                                onOpen={onCardClick}
                            />
                        ))}
                    </div>
                ) : (
                    <div className="da-sk-trick-empty">
                        {activeTrick ? (
                            <>
                                <p>Aucune carte posée sur ce pli.</p>
                                {leaderSeat !== null && leaderSeat === selfSeat ? (
                                    <p className="da-sk-trick-empty-self" role="status">
                                        À toi d&apos;entamer le pli.
                                    </p>
                                ) : null}
                            </>
                        ) : (
                            <p>Les cartes posées apparaîtront ici.</p>
                        )}
                    </div>
                )}

                {trickOutcome ? (
                    <p className="da-sk-trick-outcome" data-winner={winnerSeat !== null ? "true" : undefined}>
                        {trickOutcome}
                    </p>
                ) : null}

                <div className="da-sk-suit-row">
                    {demandedSuit ? (
                        <span className="da-sk-stat" data-tone="suit" data-suit={demandedSuit}>
                            <SuitIcon suit={demandedSuit} />
                            {`Couleur demandée : ${suitLabelFr(demandedSuit)}`}
                        </span>
                    ) : suitOpen ? (
                        <span className="da-sk-stat" data-tone="suit">
                            Couleur à définir
                        </span>
                    ) : suitLockedFree ? (
                        <span className="da-sk-stat" data-tone="suit">
                            <Lock size={11} aria-hidden="true" />
                            Aucune couleur à suivre
                        </span>
                    ) : leaderSeat !== null && !activeTrick ? (
                        <span className="da-sk-stat" data-tone="suit">
                            Entame : {seatName(view, leaderSeat)}
                        </span>
                    ) : null}
                </div>

                <div className="da-sk-piles">
                    <div
                        className="da-sk-pile"
                        role="group"
                        aria-label={`Pioche : ${view.drawPileCount} cartes`}
                        data-empty={view.drawPileCount === 0 ? "true" : undefined}
                    >
                        <SkullKingCardBack size={280} />
                        <span className="da-sk-stat" data-tone="pile">
                            Pioche {view.drawPileCount}
                        </span>
                    </div>
                    <div
                        className="da-sk-pile"
                        role="group"
                        aria-label={`Défausse : ${view.discardPileCount} cartes`}
                        data-empty={view.discardPileCount === 0 ? "true" : undefined}
                    >
                        <SkullKingCardBack size={280} />
                        <span className="da-sk-stat" data-tone="pile">
                            Défausse {view.discardPileCount}
                        </span>
                    </div>
                </div>
            </div>

            {selfPlayer ? (
                <div className="da-sk-self" role="group" aria-label="Ton siège">
                    <SeatCard
                        view={view}
                        player={selfPlayer}
                        selfSeat={selfSeat}
                        activeSeat={activeSeat}
                        lobbyPlayer={lobbyPlayers.find((entry) => entry.id === selfPlayer.id)}
                        timer={timer}
                        serverTime={serverTime}
                        serverOffset={serverOffset}
                        winnerSeat={winnerSeat}
                        nextLeaderSeat={nextLeaderSeat}
                        stakeLeader={true}
                    />
                </div>
            ) : null}
        </div>
    );
}
