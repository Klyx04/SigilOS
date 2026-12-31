/**
 * Skull King — feuille de marque en direct (`buildScoreboard`).
 *
 * Modèle pur, dérivé uniquement de `PlayerView` (vue filtrée par joueur) et de
 * l'état de salon (`absent` / `left`). Il ne lit JAMAIS de main, de pioche, de
 * carte forcée ou de carte vue en privé, et masque les mises adverses tant que
 * `bidsRevealed` est faux, même si la vue amont les exposait par erreur.
 */

import { MAX_TIEBREAK_ROUNDS, TOTAL_ROUNDS } from "./deck";
import type {
    RoundScoreBreakdown,
    ScoreOutcome,
} from "./types";
import type { PlayerView } from "./view";

/** 10 manches règlementaires + jusqu'à 5 manches de départage. */
export const SCOREBOARD_ROUNDS_MAX = TOTAL_ROUNDS + MAX_TIEBREAK_ROUNDS;

export type ScoreboardPlayerStatus = "active" | "absent" | "left";

export type ScoreboardCellState = "played" | "current" | "upcoming";

export interface ScoreboardLobbyPlayer {
    id: string;
    absent?: boolean;
    left?: boolean;
}

export interface ScoreboardRoundCell {
    round: number;
    state: ScoreboardCellState;
    /** `null` si masquée, pas encore posée ou manquante. */
    bid: number | null;
    /** Vrai quand la mise est volontairement masquée (adversaire avant révélation). */
    bidHidden: boolean;
    bidSubmitted: boolean;
    tricksWon: number | null;
    score: number | null;
    bonusTotal: number;
    sideBet: number;
    outcome: ScoreOutcome | null;
}

export interface ScoreboardPlayerRow {
    id: string;
    name: string;
    seat: number;
    isBot: boolean;
    isSelf: boolean;
    status: ScoreboardPlayerStatus;
    /** Rang courant, ex æquo au même rang (1, 1, 3). */
    rank: number;
    /** Vrai si au moins un autre joueur partage ce rang. */
    tied: boolean;
    isLeader: boolean;
    /** Total cumulé confirmé par le serveur (`player.score`). */
    total: number;
    cells: ScoreboardRoundCell[];
}

export interface Scoreboard {
    totalRounds: number;
    rounds: number[];
    /** Manche affichée comme active (bornée à 1..totalRounds). */
    activeRound: number;
    phase: PlayerView["phase"];
    /** Vrai tant que la partie n'est ni terminée ni annulée. */
    live: boolean;
    spectator: boolean;
    hasHiddenBids: boolean;
    players: ScoreboardPlayerRow[];
    leaderIds: string[];
}

export const SCOREBOARD_STATUS_LABELS: Record<ScoreboardPlayerStatus, string> = {
    active: "Actif",
    absent: "Absent",
    left: "Parti",
};

export const SCOREBOARD_OUTCOME_LABELS: Record<ScoreOutcome, string> = {
    exact: "Mise exacte",
    glancing: "À un pli près",
    miss: "Mise ratée",
};

export function formatSignedScore(value: number): string {
    return `${value > 0 ? "+" : ""}${value}`;
}

function clampRoundCount(value: number): number {
    if (!Number.isFinite(value)) return 1;
    return Math.min(SCOREBOARD_ROUNDS_MAX, Math.max(1, Math.trunc(value)));
}

function clampActiveRound(value: number, totalRounds: number): number {
    if (!Number.isFinite(value)) return 1;
    return Math.min(totalRounds, Math.max(1, Math.trunc(value)));
}

function pluralize(count: number, singular: string, plural: string): string {
    return count > 1 ? plural : singular;
}

/** Libellé accessible complet d'une case (joueur, manche, mise, plis, score). */
export function scoreboardCellLabel(
    playerName: string,
    cell: ScoreboardRoundCell,
): string {
    const prefix = `${playerName}, manche ${cell.round}`;
    if (cell.state === "upcoming") return `${prefix} : à venir`;
    const bidText = cell.bidHidden
        ? "mise masquée"
        : cell.bid === null
          ? "mise en attente"
          : `mise ${cell.bid}`;
    const tricks =
        cell.tricksWon === null
            ? "aucun pli joué"
            : `${cell.tricksWon} ${pluralize(cell.tricksWon, "pli remporté", "plis remportés")}`;
    if (cell.state === "current" && cell.score === null) {
        return `${prefix} (en cours) : ${bidText}, ${tricks}`;
    }
    const scoreText =
        cell.score === null ? "" : `, score ${formatSignedScore(cell.score)}`;
    const outcomeText = cell.outcome
        ? ` (${SCOREBOARD_OUTCOME_LABELS[cell.outcome]})`
        : "";
    const bonusText =
        cell.bonusTotal !== 0
            ? `, bonus ${formatSignedScore(cell.bonusTotal)}`
            : "";
    const sideText =
        cell.sideBet !== 0 ? `, pari ${formatSignedScore(cell.sideBet)}` : "";
    return `${prefix} : ${bidText}, ${tricks}${scoreText}${outcomeText}${bonusText}${sideText}`;
}

/** Libellé accessible d'une ligne joueur (identité, statut, rang, total). */
export function scoreboardRowLabel(row: ScoreboardPlayerRow): string {
    const tags: string[] = [];
    if (row.isSelf) tags.push("toi");
    if (row.isBot) tags.push("bot");
    if (row.status !== "active") {
        tags.push(SCOREBOARD_STATUS_LABELS[row.status].toLowerCase());
    }
    const tagText = tags.length > 0 ? ` (${tags.join(", ")})` : "";
    const rankText = `${row.rank}${row.rank === 1 ? "er" : "e"}${row.tied ? " ex æquo" : ""}`;
    return `${row.name}${tagText}, rang ${rankText}, total ${row.total} points`;
}

function breakdownByRound(view: PlayerView, totalRounds: number): Map<number, Map<number, RoundScoreBreakdown>> {
    const byRound = new Map<number, Map<number, RoundScoreBreakdown>>();
    const addEntry = (round: number, scores: readonly RoundScoreBreakdown[]) => {
        if (!Number.isInteger(round) || round < 1 || round > totalRounds) return;
        const bySeat = new Map<number, RoundScoreBreakdown>();
        for (const breakdown of scores) bySeat.set(breakdown.seat, breakdown);
        byRound.set(round, bySeat);
    };
    for (const entry of view.roundHistory) addEntry(entry.round, entry.scores);
    if (view.roundScore && Number.isInteger(view.round)) {
        // `roundHistory` contient déjà la manche scorée ; sinon on complète.
        if (!byRound.has(view.round)) addEntry(view.round, view.roundScore);
    }
    return byRound;
}

function buildCell(params: {
    round: number;
    activeRound: number;
    live: boolean;
    bidsRevealed: boolean;
    isSelf: boolean;
    selfBid: number | null;
    player: {
        bid: number | null;
        bidSubmitted: boolean;
        tricksWon: number;
    };
    breakdown: RoundScoreBreakdown | undefined;
}): ScoreboardRoundCell {
    const {
        round,
        activeRound,
        live,
        bidsRevealed,
        isSelf,
        selfBid,
        player,
        breakdown,
    } = params;
    const isActive = round === activeRound;
    const state: ScoreboardCellState = breakdown
        ? isActive && live
            ? "current"
            : "played"
        : isActive && live
          ? "current"
          : round < activeRound || !live
            ? "played"
            : "upcoming";

    if (breakdown) {
        return {
            round,
            state,
            bid: breakdown.bid,
            bidHidden: false,
            bidSubmitted: true,
            tricksWon: breakdown.tricksWon,
            score: breakdown.total,
            bonusTotal: breakdown.bonusTotal,
            sideBet: breakdown.sideBet,
            outcome: breakdown.outcome,
        };
    }

    if (state === "upcoming") {
        return {
            round,
            state,
            bid: null,
            bidHidden: false,
            bidSubmitted: false,
            tricksWon: null,
            score: null,
            bonusTotal: 0,
            sideBet: 0,
            outcome: null,
        };
    }

    if (state === "current") {
        const hidden = !bidsRevealed && !isSelf;
        const ownBid = isSelf ? (selfBid ?? player.bid) : player.bid;
        return {
            round,
            state,
            bid: hidden ? null : ownBid,
            bidHidden: hidden,
            bidSubmitted: player.bidSubmitted,
            tricksWon: player.tricksWon,
            score: null,
            bonusTotal: 0,
            sideBet: 0,
            outcome: null,
        };
    }

    // Manche passée sans détail (historique incomplet) : aucune valeur inventée.
    return {
        round,
        state,
        bid: null,
        bidHidden: false,
        bidSubmitted: false,
        tricksWon: null,
        score: null,
        bonusTotal: 0,
        sideBet: 0,
        outcome: null,
    };
}

/**
 * Construit la feuille de marque (colonnes 1..totalRounds, lignes joueurs) à
 * partir de la vue filtrée. Aucune donnée secrète n'est lue ni dérivée.
 */
export function buildScoreboard(
    view: PlayerView,
    lobbyPlayers: readonly ScoreboardLobbyPlayer[] | null | undefined = null,
): Scoreboard {
    const totalRounds = clampRoundCount(view.totalRounds);
    const rounds = Array.from({ length: totalRounds }, (_, index) => index + 1);
    const activeRound = clampActiveRound(view.round, totalRounds);
    const live =
        view.phase !== "GAME_END" &&
        view.phase !== "ABORTED" &&
        view.phase !== "LOBBY";
    const selfId = view.self?.id ?? null;
    const selfSeat = view.self?.seat ?? null;
    const selfBid = view.self?.bid ?? null;
    const lobbyById = new Map(
        (lobbyPlayers ?? []).map((player) => [player.id, player]),
    );
    const history = breakdownByRound(view, totalRounds);

    const orderedPlayers = [...view.players].sort((a, b) => a.seat - b.seat);
    const rows: ScoreboardPlayerRow[] = orderedPlayers.map((player) => {
        const isSelf =
            (selfSeat !== null && player.seat === selfSeat) ||
            (selfId !== null && player.id === selfId);
        const lobby = lobbyById.get(player.id);
        const status: ScoreboardPlayerStatus = lobby?.left
            ? "left"
            : lobby?.absent
              ? "absent"
              : "active";
        const cells = rounds.map((round) =>
            buildCell({
                round,
                activeRound,
                live,
                bidsRevealed: view.bidsRevealed,
                isSelf,
                selfBid,
                player: {
                    bid: player.bid,
                    bidSubmitted: player.bidSubmitted,
                    tricksWon: player.tricksWon,
                },
                breakdown: history.get(round)?.get(player.seat),
            }),
        );
        return {
            id: player.id,
            name: player.name,
            seat: player.seat,
            isBot: player.isBot,
            isSelf,
            status,
            rank: 0,
            tied: false,
            isLeader: false,
            total: player.score,
            cells,
        };
    });

    // Classement courant : ex æquo au même rang (1, 1, 3).
    const ranked = [...rows].sort((a, b) => b.total - a.total || a.seat - b.seat);
    let currentRank = 0;
    let previousTotal: number | null = null;
    ranked.forEach((row, index) => {
        if (previousTotal === null || row.total !== previousTotal) {
            currentRank = index + 1;
            previousTotal = row.total;
        }
        row.rank = currentRank;
    });
    const rankCounts = new Map<number, number>();
    for (const row of rows) {
        rankCounts.set(row.rank, (rankCounts.get(row.rank) ?? 0) + 1);
    }
    for (const row of rows) {
        row.tied = (rankCounts.get(row.rank) ?? 0) > 1;
        row.isLeader = row.rank === 1;
    }

    const hasHiddenBids = rows.some((row) =>
        row.cells.some((cell) => cell.bidHidden),
    );

    return {
        totalRounds,
        rounds,
        activeRound,
        phase: view.phase,
        live,
        spectator: view.self === null,
        hasHiddenBids,
        players: rows,
        leaderIds: rows.filter((row) => row.isLeader).map((row) => row.id),
    };
}
