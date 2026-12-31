"use client";

import React from "react";
import Link from "next/link";
import { Bot, Crown, Play, RotateCcw, Trophy } from "lucide-react";
import { MAX_TIEBREAK_ROUNDS, TOTAL_ROUNDS } from "@/lib/games/skull-king";
import type { BonusLine, RoundScoreBreakdown } from "@/lib/games/skull-king";
import type { PlayerView } from "@/lib/games/skull-king/view";
import {
    classAvatarUrl,
    type SkullKingLobbyPlayerMessage,
} from "@/lib/games/skull-king/protocol";
import {
    MiniGameButton,
    MiniGameChip,
    MiniGamePanel,
} from "@/components/games/shell/MiniGamePrimitives";
import { SkullKingVoteBar } from "./SkullKingVoteBar";

const BONUS_LABELS: Record<BonusLine["kind"], string> = {
    fourteenStandard: "14 couleur capturé",
    fourteenTrump: "14 noir (atout) capturé",
    mermaidByPirate: "Sirène capturée par un Pirate",
    pirateBySkullKing: "Pirate capturé par le Chouque",
    skullKingByMermaid: "Chouque capturé par une Sirène",
    secondCaptured: "Kaponor capturé",
    eightCaptured: "8 de la Marée capturé",
    sevenCaptured: "7 de la Marée capturé",
    lootAlliance: "Alliance de l'Œuf de Kokoko",
    davyCreatures: "Créature au Casier des Noyés",
};

const OUTCOME_LABELS: Record<RoundScoreBreakdown["outcome"], string> = {
    exact: "Mise exacte",
    glancing: "À un pli près",
    miss: "Mise ratée",
};

function playerFor(view: PlayerView, seat: number) {
    return view.players.find((player) => player.seat === seat);
}

function playerName(view: PlayerView, seat: number): string {
    return playerFor(view, seat)?.name ?? `Siège ${seat + 1}`;
}

function avatarFor(
    view: PlayerView,
    seat: number,
    lobbyPlayers: SkullKingLobbyPlayerMessage[],
): { isBot: boolean; avatar: string } {
    const player = playerFor(view, seat);
    const lobby = player
        ? lobbyPlayers.find((entry) => entry.id === player.id)
        : undefined;
    return {
        isBot: Boolean(player?.isBot),
        avatar: lobby?.avatar || classAvatarUrl(seat),
    };
}

function formatSigned(value: number): string {
    return `${value > 0 ? "+" : ""}${value}`;
}

export function SkullKingRoundScore({
    view,
    lobbyPlayers,
    scoreConfirmations,
    busy,
    canAct,
    onContinue,
    onOpenScoreboard,
}: {
    view: PlayerView;
    lobbyPlayers: SkullKingLobbyPlayerMessage[];
    scoreConfirmations: string[];
    busy: boolean;
    canAct: boolean;
    onContinue: () => void;
    /** Ouvre le tableau des scores complet (récap de fin de manche compact). */
    onOpenScoreboard?: () => void;
}) {
    const scores = view.roundScore ?? [];
    const isFinalRound = view.round >= view.totalRounds;
    const maxScore = view.players.length > 0 ? Math.max(...view.players.map((p) => p.score)) : 0;
    const tiedAtTop = view.players.filter((p) => p.score === maxScore).length > 1;
    const isTiebreakNext =
        isFinalRound && tiedAtTop && view.round - TOTAL_ROUNDS < MAX_TIEBREAK_ROUNDS;
    const confirmed = new Set(scoreConfirmations);
    const selfConfirmed = view.self ? confirmed.has(view.self.id) : false;
    const confirmedCount = view.players.filter((player) => confirmed.has(player.id)).length;
    const pendingNames = view.players
        .filter((player) => {
            const lobby = lobbyPlayers.find((entry) => entry.id === player.id);
            const auto = player.isBot || Boolean(lobby?.absent) || Boolean(lobby?.left);
            return !auto && !confirmed.has(player.id);
        })
        .map((player) => player.name);
    return (
        <MiniGamePanel strong className="da-sk-score-panel da-sk-sheet" data-sheet="score">
            <div className="da-sk-section-head">
                <div>
                    <p className="da-sk-kicker">
                        {view.round > TOTAL_ROUNDS ? "Manche de départage" : "Fin de manche"}
                    </p>
                    <h2 className="da-sk-section-title">
                        Score de la manche {view.round} · {view.cardsDealt} carte
                        {view.cardsDealt > 1 ? "s" : ""} distribuée
                        {view.cardsDealt > 1 ? "s" : ""}
                    </h2>
                </div>
                <div className="da-sk-score-chips">
                    <MiniGameChip tone="acc">{view.config.scoringMode === "rascal" ? "Rascal" : "Classique"}</MiniGameChip>
                    <MiniGameChip tone={pendingNames.length === 0 ? "ok" : "amber"}>
                        Confirmations {confirmedCount}/{view.players.length}
                    </MiniGameChip>
                </div>
            </div>

            <div className="da-sk-score-list" aria-live="polite">
                {scores.map((breakdown) => {
                    const visual = avatarFor(view, breakdown.seat, lobbyPlayers);
                    const player = playerFor(view, breakdown.seat);
                    const playerReady = Boolean(player && confirmed.has(player.id));
                    const isMe = Boolean(view.self && breakdown.seat === view.self.seat);
                    return (
                        <article
                            key={breakdown.seat}
                            className="da-sk-score-card da-sk-score-row"
                            data-me={isMe ? "true" : undefined}
                        >
                            <details className="da-sk-score-details">
                                <summary className="da-sk-score-summary">
                                    <span className="da-sk-avatar">
                                        {visual.isBot ? (
                                            <span className="da-sk-avatar-bot" aria-hidden="true">
                                                <Bot size={18} />
                                            </span>
                                        ) : (
                                            <img
                                                src={visual.avatar}
                                                alt=""
                                                loading="lazy"
                                                decoding="async"
                                            />
                                        )}
                                    </span>
                                    <span className="da-sk-score-summary-id">
                                        <strong className="da-sk-score-name">
                                            {playerName(view, breakdown.seat)}
                                        </strong>
                                        <span className="da-sk-score-summary-meta">
                                            Mise {breakdown.bid} · {breakdown.tricksWon} pli
                                            {breakdown.tricksWon > 1 ? "s" : ""}
                                        </span>
                                    </span>
                                    <span className="da-sk-score-summary-tags">
                                        {playerReady ? (
                                            <span className="da-sk-mini-tag" data-tone="ok">
                                                Prêt
                                            </span>
                                        ) : (
                                            <span className="da-sk-mini-tag" data-tone="amber">
                                                En attente
                                            </span>
                                        )}
                                        <span
                                            className="da-sk-score-total"
                                            data-tone={breakdown.total >= 0 ? "ok" : "warn"}
                                        >
                                            {formatSigned(breakdown.total)}
                                        </span>
                                        <span className="da-sk-score-cumul">
                                            Total {player?.score ?? 0}
                                        </span>
                                        <span className="da-sk-score-detail-toggle">
                                            Détail
                                        </span>
                                    </span>
                                </summary>
                                <div className="da-sk-score-detail-body">
                                    <header className="da-sk-score-card-head">
                                        <div className="da-sk-score-card-identity">
                                            <span className="da-sk-muted">
                                                {OUTCOME_LABELS[breakdown.outcome]}
                                                {breakdown.stance === "cannonball"
                                                    ? " · Cannonball"
                                                    : ""}
                                            </span>
                                        </div>
                                    </header>
                                    <dl className="da-sk-score-grid">
                                        <div>
                                            <dt>Mise</dt>
                                            <dd>{breakdown.bid}</dd>
                                        </div>
                                        <div>
                                            <dt>Plis</dt>
                                            <dd>{breakdown.tricksWon}</dd>
                                        </div>
                                        <div>
                                            <dt>Base</dt>
                                            <dd>{formatSigned(breakdown.base)}</dd>
                                        </div>
                                        <div>
                                            <dt>Bonus</dt>
                                            <dd>{formatSigned(breakdown.bonusTotal)}</dd>
                                        </div>
                                        <div>
                                            <dt>Pari</dt>
                                            <dd>{formatSigned(breakdown.sideBet)}</dd>
                                        </div>
                                        <div>
                                            <dt>Cumul</dt>
                                            <dd>{player?.score ?? 0}</dd>
                                        </div>
                                    </dl>
                                    {breakdown.bonusLines.length > 0 ? (
                                        <ul className="da-sk-bonus-list">
                                            {breakdown.bonusLines.map((line, index) => (
                                                <li key={`${line.kind}-${index}`}>
                                                    <span>{BONUS_LABELS[line.kind]}</span>
                                                    <strong
                                                        data-tone={
                                                            line.points >= 0 ? "ok" : "warn"
                                                        }
                                                    >
                                                        {formatSigned(line.points)}
                                                    </strong>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : null}
                                </div>
                            </details>
                        </article>
                    );
                })}
            </div>

            <div className="da-sk-score-actions">
                {canAct ? (
                    <MiniGameButton
                        variant={selfConfirmed ? "ghost" : "main"}
                        disabled={busy || selfConfirmed}
                        onClick={onContinue}
                    >
                        {selfConfirmed ? null : <Play size={15} aria-hidden="true" />}
                        {selfConfirmed
                            ? "En attente…"
                            : isTiebreakNext
                              ? "Manche de départage"
                              : isFinalRound
                                ? "Voir le classement"
                                : "Manche suivante"}
                    </MiniGameButton>
                ) : (
                    <p className="da-sk-muted">
                        Mode spectateur — la suite avance dès que les joueurs ont confirmé.
                    </p>
                )}
                {onOpenScoreboard ? (
                    <MiniGameButton
                        variant="ghost"
                        size="sm"
                        onClick={onOpenScoreboard}
                        aria-controls="da-sk-scoreboard"
                    >
                        Voir le tableau complet
                    </MiniGameButton>
                ) : null}
                <p className="da-sk-muted" role="status">
                    {pendingNames.length > 0
                        ? `En attente de : ${pendingNames.join(", ")}. La manche avance quand tout le monde a confirmé ou à la fin du chrono.`
                        : "Tous les joueurs actifs ont confirmé."}
                </p>
            </div>
        </MiniGamePanel>
    );
}

export interface SkullKingGameEndVoting {
    activeHumanIds: string[];
    rematchVotes: string[];
    abortVotes: string[];
    viewerId: string | null;
    onVoteRematch: (vote: boolean) => void;
    onVoteAbort: (vote: boolean) => void;
}

export function SkullKingGameEnd({
    view,
    lobbyPlayers,
    guildId,
    isHost,
    isSpectator,
    busy,
    onRematch,
    onLeave,
    voting,
}: {
    view: PlayerView;
    lobbyPlayers: SkullKingLobbyPlayerMessage[];
    guildId: string;
    isHost: boolean;
    isSpectator: boolean;
    busy: boolean;
    onRematch: () => void;
    onLeave: () => void;
    /** Fourni par le jeu en ligne : barre de votes visible et validée serveur. */
    voting?: SkullKingGameEndVoting;
}) {
    const ranking = [...view.players].sort(
        (a, b) => b.score - a.score || a.seat - b.seat,
    );
    const winnerSeats = new Set(view.winnerSeats ?? []);
    const winners = ranking.filter((player) => winnerSeats.has(player.seat));
    const shared = winners.length > 1;

    return (
        <MiniGamePanel strong className="da-sk-end-panel da-sk-sheet" data-sheet="end">
            <div className="da-sk-section-head">
                <div>
                    <p className="da-sk-kicker">Fin de la traversée</p>
                    <h2 className="da-sk-section-title">
                        {shared
                            ? "Victoire partagée !"
                            : winners[0]
                              ? `${winners[0].name} remporte la partie !`
                              : "Partie terminée"}
                    </h2>
                </div>
                <MiniGameChip tone="amber">
                    <Trophy size={13} aria-hidden="true" />
                    {view.round} manches
                </MiniGameChip>
            </div>

            <div className="da-sk-ranking" aria-live="polite">
                {ranking.map((player, index) => {
                    const visual = avatarFor(view, player.seat, lobbyPlayers);
                    const isWinner = winnerSeats.has(player.seat);
                    return (
                        <div
                            key={player.id}
                            className="da-sk-ranking-row"
                            data-winner={isWinner ? "true" : undefined}
                            data-me={
                                view.self && player.seat === view.self.seat ? "true" : undefined
                            }
                        >
                            <span className="da-sk-rank">{index + 1}</span>
                            <span className="da-sk-avatar">
                                {visual.isBot ? (
                                    <span className="da-sk-avatar-bot" aria-hidden="true">
                                        <Bot size={18} />
                                    </span>
                                ) : (
                                    <img src={visual.avatar} alt="" loading="lazy" decoding="async" />
                                )}
                            </span>
                            <span className="da-sk-ranking-name">
                                {player.name}
                                {isWinner ? (
                                    <span className="da-sk-mini-tag" data-tone="host">
                                        <Crown size={11} aria-hidden="true" />
                                        {shared ? "Vainqueur ex æquo" : "Vainqueur"}
                                    </span>
                                ) : null}
                                {player.isBot ? (
                                    <span className="da-sk-mini-tag" data-tone="bot">
                                        Bot
                                    </span>
                                ) : null}
                            </span>
                            <span className="da-sk-ranking-score">{player.score} pts</span>
                        </div>
                    );
                })}
            </div>

            {voting ? (
                <SkullKingVoteBar
                    activeHumanIds={voting.activeHumanIds}
                    rematchVotes={voting.rematchVotes}
                    abortVotes={voting.abortVotes}
                    viewerId={voting.viewerId}
                    isHost={isHost}
                    canVote={
                        !isSpectator &&
                        voting.viewerId !== null &&
                        voting.activeHumanIds.includes(voting.viewerId)
                    }
                    busy={busy}
                    onVoteRematch={voting.onVoteRematch}
                    onVoteAbort={voting.onVoteAbort}
                    onRematch={onRematch}
                />
            ) : null}

            <div className="da-sk-score-actions">
                {!voting ? (
                    isHost ? (
                        <MiniGameButton variant="main" disabled={busy} onClick={onRematch}>
                            <RotateCcw size={15} aria-hidden="true" />
                            Rejouer
                        </MiniGameButton>
                    ) : !isSpectator ? (
                        <p className="da-sk-muted">
                            En attente de l&apos;hôte pour relancer une partie.
                        </p>
                    ) : null
                ) : null}
                <Link
                    href={`/dashboard/${guildId}/mini-jeux`}
                    className="da-minijeux-btn"
                    data-variant="ghost"
                >
                    Retour à l&apos;Arène
                </Link>
                <MiniGameButton variant="ghost" onClick={onLeave}>
                    Quitter le salon
                </MiniGameButton>
            </div>
        </MiniGamePanel>
    );
}
