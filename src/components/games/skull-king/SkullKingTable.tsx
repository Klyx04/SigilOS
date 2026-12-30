"use client";

import React from "react";
import { Bot, Crown, Lock } from "lucide-react";
import type { PlayerView, TrickPlayView } from "@/lib/games/skull-king/view";
import {
    classAvatarUrl,
    SKULL_KING_BOARD_DESKTOP,
    SKULL_KING_BOARD_MOBILE,
    type SkullKingLobbyPlayerMessage,
} from "@/lib/games/skull-king/protocol";
import { SkullKingCardBack, SkullKingCardFace, safeCardName } from "./SkullKingCard";

const PHASE_LABELS: Record<string, string> = {
    LOBBY: "Salon",
    BIDDING: "Mise en cours",
    BID_REVEAL: "Révélation des mises",
    TRICK_PLAY: "Pli en cours",
    TRICK_RESOLVE: "Résolution du pli",
    ABILITY_PENDING: "Pouvoir en attente",
    ROUND_SCORING: "Score de la manche",
    GAME_END: "Fin de partie",
    ABORTED: "Partie annulée",
};

export function phaseLabel(phase: string | null | undefined): string {
    return phase ? (PHASE_LABELS[phase] ?? phase) : "Salon";
}

function seatName(view: PlayerView, seat: number): string {
    const player = view.players.find((entry) => entry.seat === seat);
    if (player) return player.name;
    if (view.ghost && view.ghost.seat === seat) return "Fantôme de Barbe-Grise";
    return `Siège ${seat + 1}`;
}

function seatCoordinates(
    players: PlayerView["players"],
    seat: number,
    selfSeat: number | null,
): { x: number; y: number } {
    const sorted = [...players].sort((a, b) => a.seat - b.seat);
    if (selfSeat !== null) {
        if (seat === selfSeat) return { x: 50, y: 76 };
        const others = sorted.filter((entry) => entry.seat !== selfSeat);
        const idx = others.findIndex((entry) => entry.seat === seat);
        const total = sorted.length;
        const angle = 90 + ((idx + 1) * 360) / Math.max(1, total);
        const rad = (angle * Math.PI) / 180;
        return { x: 50 + 36 * Math.cos(rad), y: 45 + 29 * Math.sin(rad) };
    }
    const idx = sorted.findIndex((entry) => entry.seat === seat);
    const total = sorted.length;
    const angle = -90 + (idx * 360) / Math.max(1, total);
    const rad = (angle * Math.PI) / 180;
    return { x: 50 + 36 * Math.cos(rad), y: 45 + 29 * Math.sin(rad) };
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

function SeatCard({
    view,
    player,
    selfSeat,
    activeSeat,
    lobbyPlayer,
}: {
    view: PlayerView;
    player: PlayerView["players"][number];
    selfSeat: number | null;
    activeSeat: number | null;
    lobbyPlayer?: SkullKingLobbyPlayerMessage;
}) {
    const isSelf = selfSeat !== null && player.seat === selfSeat;
    const isActive = activeSeat !== null && player.seat === activeSeat;
    const isAbsent = !player.isBot && Boolean(lobbyPlayer?.absent);
    const hasLeft = !player.isBot && Boolean(lobbyPlayer?.left);
    const isDisconnected = !player.isBot && lobbyPlayer?.connected === false && !isAbsent;
    const coords = seatCoordinates(view.players, player.seat, selfSeat);
    const avatar = lobbyPlayer?.avatar || classAvatarUrl(player.seat);
    const style = {
        "--da-sk-seat-x": `${coords.x}%`,
        "--da-sk-seat-y": `${coords.y}%`,
    } as React.CSSProperties;
    const tricksLabel = `${player.tricksWon} pli${player.tricksWon > 1 ? "s" : ""}`;
    const cardsLabel = `${player.handCount} carte${player.handCount > 1 ? "s" : ""}`;
    return (
        <div
            className="da-sk-seat"
            data-self={isSelf ? "true" : undefined}
            data-active={isActive ? "true" : undefined}
            data-bot={player.isBot ? "true" : undefined}
            data-connected={lobbyPlayer?.connected === false ? "false" : "true"}
            data-absent={isAbsent ? "true" : undefined}
            style={style}
        >
            <div className="da-sk-seat-head">
                <span className="da-sk-avatar">
                    {player.isBot ? (
                        <span className="da-sk-avatar-bot" aria-hidden="true">
                            <Bot size={18} />
                        </span>
                    ) : (
                        <img src={avatar} alt="" loading="lazy" decoding="async" />
                    )}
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
                            ? lobbyPlayer?.botLevel === "capitaine"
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
                <span className="da-sk-stat" data-tone="bid">
                    {bidLabel(view, player, selfSeat)}
                </span>
                <span className="da-sk-stat" data-tone="tricks">
                    {tricksLabel}
                </span>
                <span className="da-sk-stat" data-tone="cards">
                    {cardsLabel}
                </span>
            </div>
            <div className="da-sk-seat-flags">
                {isActive ? <span className="da-sk-turn-tag">À jouer</span> : null}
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
        </div>
    );
}

function TrickCard({
    play,
    label,
    isWinner,
    isRemoved,
}: {
    play: TrickPlayView;
    label: string;
    isWinner: boolean;
    isRemoved: boolean;
}) {
    const declaration = play.tigress
        ? play.tigress === "pirate"
            ? "Pirate"
            : "Fuite"
        : play.zeroFourteen !== undefined
          ? String(play.zeroFourteen)
          : play.wildSuit
            ? `Couleur ${play.wildSuit}`
            : null;
    return (
        <div
            className="da-sk-trick-card"
            role="group"
            data-winner={isWinner ? "true" : undefined}
            data-removed={isRemoved ? "true" : undefined}
            aria-label={`${label} joue ${safeCardName(play.cardId)}${declaration ? ` (${declaration})` : ""}`}
        >
            <span className="da-sk-trick-card-img">
                <SkullKingCardFace cardId={play.cardId} size={420} />
            </span>
            <span className="da-sk-trick-card-owner">{label}</span>
            {declaration ? <span className="da-sk-trick-card-decl">{declaration}</span> : null}
        </div>
    );
}

export function SkullKingTable({
    view,
    lobbyPlayers,
    activeSeat,
    lastWinnerTick,
}: {
    view: PlayerView;
    lobbyPlayers: SkullKingLobbyPlayerMessage[];
    activeSeat: number | null;
    /** Change à chaque pli résolu pour relancer le flash du gagnant. */
    lastWinnerTick: number;
}) {
    const selfSeat = view.self?.seat ?? null;
    const trick = view.trick;
    const lastResolution = view.lastResolution;
    const plays: Array<TrickPlayView & { removed?: string | null }> = trick
        ? trick.plays
        : (lastResolution?.plays ?? []);
    const winningPlayIndex = trick ? null : (lastResolution?.winningPlayIndex ?? null);
    const winnerSeat = trick ? null : (lastResolution?.winnerSeat ?? null);
    const leaderSeat = trick ? trick.leaderSeat : (lastResolution?.leaderSeat ?? null);
    const trickIndex = trick ? trick.index : (lastResolution?.trickIndex ?? null);
    const demandedSuit = trick?.demandedSuit ?? null;
    const suitOpen = trick?.suitOpen ?? false;
    const suitLockedFree = trick?.suitLockedFree ?? false;

    const trickTitle = trick
        ? `Pli ${trick.index + 1}`
        : lastResolution
          ? "Dernier pli"
          : "Table";

    let trickOutcome = "";
    if (!trick && lastResolution) {
        if (lastResolution.destroyed) {
            trickOutcome = "Pli détruit par le Kraken";
        } else if (lastResolution.discarded) {
            trickOutcome = "Pli écarté";
        } else if (lastResolution.winnerSeat !== null) {
            trickOutcome = `Pli remporté par ${seatName(view, lastResolution.winnerSeat)}`;
        }
    } else if (trick && trick.plays.length === 0 && trick.leaderSeat !== null) {
        trickOutcome = `${seatName(view, trick.leaderSeat)} entame le pli`;
    }

    return (
        <div className="da-sk-stage" data-round={view.round}>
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

            <div
                className="da-sk-seats"
                role="group"
                aria-label="Joueurs autour de la table"
            >
                {view.players.map((player) => (
                    <SeatCard
                        key={player.id}
                        view={view}
                        player={player}
                        selfSeat={selfSeat}
                        activeSeat={activeSeat}
                        lobbyPlayer={lobbyPlayers.find((entry) => entry.id === player.id)}
                    />
                ))}
                {view.ghost ? (
                    <div className="da-sk-seat da-sk-ghost-seat" data-bot="true">
                        <div className="da-sk-seat-head">
                            <span className="da-sk-avatar">
                                <span className="da-sk-avatar-bot" aria-hidden="true">
                                    <Bot size={18} />
                                </span>
                            </span>
                            <span className="da-sk-seat-identity">
                                <span className="da-sk-seat-name">Fantôme de Barbe-Grise</span>
                                <span className="da-sk-seat-meta">
                                    {view.ghost.handCount} carte{view.ghost.handCount > 1 ? "s" : ""}
                                </span>
                            </span>
                        </div>
                        <div className="da-sk-seat-stats">
                            <span className="da-sk-stat" data-tone="tricks">
                                {view.ghost.tricksWon} pli{view.ghost.tricksWon > 1 ? "s" : ""}
                            </span>
                        </div>
                    </div>
                ) : null}
            </div>

            <div className="da-sk-center">
                <div className="da-sk-center-head">
                    <span className="da-sk-center-title">{trickTitle}</span>
                    <span className="da-sk-stat" data-tone="phase">
                        {phaseLabel(view.phase)}
                    </span>
                </div>

                {plays.length > 0 ? (
                    <div
                        className="da-sk-trick"
                        key={`${view.round}-${trickIndex ?? "none"}-${winnerSeat ?? "cur"}-${lastWinnerTick}`}
                        data-resolved={trick ? undefined : "true"}
                    >
                        {plays.map((play, index) => (
                            <TrickCard
                                key={`${play.seat}-${play.cardId}-${index}`}
                                play={play}
                                label={seatName(view, play.seat)}
                                isWinner={winningPlayIndex === index}
                                isRemoved={Boolean(play.removed)}
                            />
                        ))}
                    </div>
                ) : (
                    <div className="da-sk-trick-empty">
                        {trick ? (
                            <>
                                <SkullKingCardFace cardId="X_SKULL_KING" size={280} />
                                <p>Aucune carte posée sur ce pli.</p>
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
                        <span className="da-sk-stat" data-tone="suit">
                            Couleur demandée : {demandedSuit}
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
                    ) : leaderSeat !== null ? (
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
        </div>
    );
}
