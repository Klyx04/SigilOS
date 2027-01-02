"use client";

import React from "react";
import { Bot, X } from "lucide-react";
import {
    buildScoreboard,
    formatSignedScore,
    scoreboardCellLabel,
    scoreboardRowLabel,
    SCOREBOARD_STATUS_LABELS,
} from "@/lib/games/skull-king/scoreboard";
import {
    classAvatarUrl,
    type SkullKingLobbyPlayerMessage,
} from "@/lib/games/skull-king/protocol";
import type { PlayerView } from "@/lib/games/skull-king/view";
import {
    MiniGameButton,
    MiniGameChip,
    MiniGamePanel,
} from "@/components/games/shell/MiniGamePrimitives";

export const SKULL_KING_SCOREBOARD_ID = "da-sk-scoreboard";

function playerAvatar(
    lobbyPlayers: readonly SkullKingLobbyPlayerMessage[],
    playerId: string,
    seat: number,
): string {
    const lobby = lobbyPlayers.find((entry) => entry.id === playerId);
    return lobby?.avatar || classAvatarUrl(seat);
}

export function SkullKingScoreboard({
    view,
    lobbyPlayers = [],
    onClose,
    id = SKULL_KING_SCOREBOARD_ID,
    className,
}: {
    view: PlayerView;
    lobbyPlayers?: readonly SkullKingLobbyPlayerMessage[];
    onClose?: () => void;
    id?: string;
    className?: string;
}) {
    const board = buildScoreboard(view, lobbyPlayers);
    const rootClassName = ["da-sk-scoreboard-panel", "da-sk-sheet", className]
        .filter(Boolean)
        .join(" ");

    return (
        <MiniGamePanel
            strong
            id={id}
            className={rootClassName}
            data-sheet="scoreboard"
            role="region"
            aria-label="Feuille de marque"
        >
            <div className="da-sk-section-head">
                <div>
                    <p className="da-sk-kicker">Feuille de marque</p>
                    <h2 className="da-sk-section-title">Tableau des scores</h2>
                </div>
                <div className="da-sk-score-chips">
                    <MiniGameChip tone="acc">
                        Manche {board.activeRound}/{board.totalRounds}
                    </MiniGameChip>
                    {board.spectator ? <MiniGameChip>Mode spectateur</MiniGameChip> : null}
                    {onClose ? (
                        <MiniGameButton
                            variant="ghost"
                            size="sm"
                            onClick={onClose}
                            aria-label="Fermer le tableau des scores"
                        >
                            <X size={14} aria-hidden="true" />
                            Fermer
                        </MiniGameButton>
                    ) : null}
                </div>
            </div>

            <p className="da-sk-sb-legend">
                Dans chaque case : mise, plis remportés, puis score de la manche signé
                (bonus et pari annexes précisés dessous).
            </p>
            <p className="da-sk-sb-scroll-hint" data-sk-scroll-hint="true">
                Les {board.rounds.length} manches se lisent en ligne ; la colonne Joueur reste fixe
                pendant le défilement.
            </p>
            {board.hasHiddenBids ? (
                <p className="da-sk-sb-legend">
                    Les mises adverses restent masquées (« ? ») jusqu&apos;à leur révélation.
                </p>
            ) : null}

            <div
                className="da-sk-scoreboard-scroll"
                role="region"
                aria-label="Tableau des scores, défilement horizontal et vertical"
                tabIndex={0}
            >
                <table className="da-sk-scoreboard">
                    <caption className="da-sk-sb-caption">
                        Feuille de marque de la partie — {board.totalRounds} manche
                        {board.totalRounds > 1 ? "s" : ""}, manche {board.activeRound}{" "}
                        {board.live ? "en cours" : "terminée"}
                    </caption>
                    <thead>
                        <tr>
                            <th scope="col" className="da-sk-sb-corner">
                                Joueur
                            </th>
                            {board.rounds.map((round) => {
                                const current = round === board.activeRound;
                                return (
                                    <th
                                        key={round}
                                        scope="col"
                                        className="da-sk-sb-round"
                                        data-current={current ? "true" : undefined}
                                        aria-current={current ? "step" : undefined}
                                    >
                                        <span>Manche {round}</span>
                                        {current ? (
                                            <span className="da-sk-sb-current-tag">
                                                {board.live ? "en cours" : "dernière"}
                                            </span>
                                        ) : null}
                                    </th>
                                );
                            })}
                            <th scope="col" className="da-sk-sb-total-col">
                                Total
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {board.players.map((row) => {
                            const avatar = playerAvatar(lobbyPlayers, row.id, row.seat);
                            return (
                                <tr
                                    key={row.id}
                                    data-me={row.isSelf ? "true" : undefined}
                                    data-status={row.status}
                                    data-rank={row.rank}
                                >
                                    <th
                                        scope="row"
                                        className="da-sk-sb-player"
                                        aria-label={scoreboardRowLabel(row)}
                                    >
                                        <span className="da-sk-sb-player-inner">
                                            <span className="da-sk-avatar" aria-hidden="true">
                                                {row.isBot ? (
                                                    <span className="da-sk-avatar-bot">
                                                        <Bot size={16} />
                                                    </span>
                                                ) : (
                                                    <img
                                                        src={avatar}
                                                        alt=""
                                                        loading="lazy"
                                                        decoding="async"
                                                    />
                                                )}
                                            </span>
                                            <span className="da-sk-sb-identity">
                                                <span className="da-sk-sb-name">{row.name}</span>
                                                <span className="da-sk-sb-tags">
                                                    {row.isSelf ? (
                                                        <span
                                                            className="da-sk-mini-tag"
                                                            data-tone="host"
                                                        >
                                                            Toi
                                                        </span>
                                                    ) : null}
                                                    {row.isBot ? (
                                                        <span
                                                            className="da-sk-mini-tag"
                                                            data-tone="bot"
                                                        >
                                                            Bot
                                                        </span>
                                                    ) : null}
                                                    {row.status !== "active" ? (
                                                        <span
                                                            className="da-sk-mini-tag"
                                                            data-tone="warn"
                                                        >
                                                            {SCOREBOARD_STATUS_LABELS[row.status]}
                                                        </span>
                                                    ) : null}
                                                </span>
                                                <span className="da-sk-sb-rank">
                                                    {row.rank}
                                                    <span aria-hidden="true">
                                                        {row.rank === 1 ? "er" : "e"}
                                                    </span>
                                                    {row.tied ? " ex æquo" : ""}
                                                </span>
                                            </span>
                                        </span>
                                    </th>
                                    {row.cells.map((cell) => (
                                        <td
                                            key={cell.round}
                                            className="da-sk-sb-cell"
                                            data-current={
                                                cell.round === board.activeRound
                                                    ? "true"
                                                    : undefined
                                            }
                                            data-state={cell.state}
                                            data-me={row.isSelf ? "true" : undefined}
                                            aria-label={scoreboardCellLabel(row.name, cell)}
                                        >
                                            <span aria-hidden="true" className="da-sk-sb-line">
                                                <span className="da-sk-sb-bid">
                                                    {cell.state === "upcoming"
                                                        ? "–"
                                                        : cell.bidHidden
                                                          ? "?"
                                                          : cell.bid === null
                                                            ? "–"
                                                            : cell.bid}
                                                </span>
                                                {cell.state !== "upcoming" ? (
                                                    <>
                                                        <span className="da-sk-sb-sep">·</span>
                                                        <span className="da-sk-sb-tricks">
                                                            {cell.tricksWon ?? "–"}
                                                        </span>
                                                    </>
                                                ) : null}
                                            </span>
                                            {cell.score !== null ? (
                                                <span
                                                    aria-hidden="true"
                                                    className="da-sk-sb-score"
                                                    data-tone={cell.score >= 0 ? "ok" : "warn"}
                                                >
                                                    {formatSignedScore(cell.score)}
                                                </span>
                                            ) : cell.state === "current" ? (
                                                <span
                                                    aria-hidden="true"
                                                    className="da-sk-sb-live"
                                                >
                                                    {board.live ? "en cours" : "—"}
                                                </span>
                                            ) : null}
                                            {cell.bonusTotal !== 0 || cell.sideBet !== 0 ? (
                                                <span aria-hidden="true" className="da-sk-sb-bonus">
                                                    {cell.bonusTotal !== 0
                                                        ? `bonus ${formatSignedScore(cell.bonusTotal)}`
                                                        : null}
                                                    {cell.bonusTotal !== 0 && cell.sideBet !== 0
                                                        ? " · "
                                                        : null}
                                                    {cell.sideBet !== 0
                                                        ? `pari ${formatSignedScore(cell.sideBet)}`
                                                        : null}
                                                </span>
                                            ) : null}
                                        </td>
                                    ))}
                                    <td
                                        className="da-sk-sb-total"
                                        data-me={row.isSelf ? "true" : undefined}
                                        data-leader={row.isLeader ? "true" : undefined}
                                        aria-label={`Total cumulé de ${row.name} : ${row.total} points`}
                                    >
                                        <strong aria-hidden="true">{row.total}</strong>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            <ul className="da-sk-sb-ranking" aria-label="Classement courant">
                {board.players.map((row) => (
                    <li key={row.id} data-me={row.isSelf ? "true" : undefined}>
                        <span>
                            {row.name}
                            {row.isSelf ? " (toi)" : ""}
                            {row.isBot ? " · bot" : ""}
                            {row.status !== "active"
                                ? ` · ${SCOREBOARD_STATUS_LABELS[row.status]}`
                                : ""}
                        </span>
                        <span>
                            {row.rank}
                            {row.rank === 1 ? "er" : "e"}
                            {row.tied ? " ex æquo" : ""} · {row.total} pts
                        </span>
                    </li>
                ))}
            </ul>
        </MiniGamePanel>
    );
}
