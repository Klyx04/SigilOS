/**
 * Skull King — scoring de manche (classique 2024 et Rascal + Grapeshot/Cannonball).
 * Recalculable à partir des plis enregistrés (`roundTricks`) et des mises.
 * Décisions §1.10 : bonus perdus si mise ratée (classique) ; Rascal tout/moitié/rien
 * avec `Math.round` sur les demi-bonus impairs (ex. -5/2 = -2,5 -> -2) ; Butin
 * uniquement si les DEUX mises sont exactes (jamais de demi-alliance) ; pari de
 * Rascal gagné/perdu selon mise exacte (même à 1 près il est perdu).
 */

import { getCard, type CardId } from "./catalog";
import { getPlayRole } from "./resolve-trick";
import {
    SkullKingError,
    type BonusLine,
    type GameState,
    type RoundScoreBreakdown,
    type ScoringMode,
    type Stance,
    type TrickRecord,
} from "./types";

export interface PlayerScoreInput {
    bid: number;
    tricksWon: number;
    cardsDealt: number;
    scoringMode: ScoringMode;
    stance: Stance;
    bonusLines: readonly BonusLine[];
    sideBetAmount: 0 | 10 | 20 | null;
}

export interface PlayerScoreResult {
    outcome: "exact" | "glancing" | "miss";
    base: number;
    bonusTotal: number;
    sideBet: number;
    total: number;
}

/** Applique le barème (base + bonus + pari annexe) pour un joueur. */
export function computePlayerScore(input: PlayerScoreInput): PlayerScoreResult {
    const { bid, tricksWon, cardsDealt, scoringMode, stance, bonusLines, sideBetAmount } = input;
    if (!Number.isInteger(bid) || bid < 0 || bid > cardsDealt) {
        throw new SkullKingError("INVALID_BID", "Mise invalide au scoring.");
    }
    if (!Number.isInteger(tricksWon) || tricksWon < 0) {
        throw new SkullKingError("INVALID_ACTION", "Nombre de plis invalide au scoring.");
    }

    let outcome: "exact" | "glancing" | "miss";
    let base: number;
    let multiplier: number;

    if (scoringMode === "classic") {
        const exact = tricksWon === bid;
        outcome = exact ? "exact" : "miss";
        multiplier = exact ? 1 : 0;
        if (bid === 0) {
            base = tricksWon === 0 ? 10 * cardsDealt : -10 * cardsDealt;
        } else {
            base = exact ? 20 * bid : -10 * Math.abs(bid - tricksWon);
        }
    } else {
        const diff = Math.abs(bid - tricksWon);
        if (stance === "cannonball") {
            outcome = diff === 0 ? "exact" : "miss";
            base = diff === 0 ? 15 * cardsDealt : 0;
            multiplier = diff === 0 ? 1 : 0;
        } else {
            if (diff === 0) {
                outcome = "exact";
                base = 10 * cardsDealt;
                multiplier = 1;
            } else if (diff === 1) {
                outcome = "glancing";
                base = 5 * cardsDealt;
                multiplier = 0.5;
            } else {
                outcome = "miss";
                base = 0;
                multiplier = 0;
            }
        }
    }

    const bonusTotal = bonusLines.reduce(
        (sum, line) => sum + Math.round(line.points * multiplier),
        0,
    );

    let sideBet = 0;
    if (sideBetAmount !== null && sideBetAmount > 0) {
        const exact = tricksWon === bid;
        sideBet = exact ? sideBetAmount : -sideBetAmount;
    }

    return { outcome, base, bonusTotal, sideBet, total: base + bonusTotal + sideBet };
}

function addLine(lines: BonusLine[], line: BonusLine): void {
    lines.push(line);
}

/**
 * Calcule les lignes de bonus brutes d'un joueur à partir des plis de la manche
 * (hors alliance Butin qui dépend des deux mises, ajoutée ensuite).
 */
function collectCardBonuses(roundTricks: readonly TrickRecord[], seat: number): BonusLine[] {
    const lines: BonusLine[] = [];

    for (const trick of roundTricks) {
        if (trick.winnerSeat === seat && trick.winningPlayIndex !== null) {
            const winnerPlay = trick.plays[trick.winningPlayIndex];
            const winnerRole = winnerPlay ? getPlayRole(winnerPlay) : null;
            const captured = trick.plays.filter((play) => play.removed === null);

            for (const play of captured) {
                const card = getCard(play.cardId);
                if (card.kind === "number" && !card.isZeroFourteen && card.rank === 14) {
                    if (card.suit === "K") {
                        addLine(lines, { kind: "fourteenTrump", points: 20, cardId: play.cardId });
                    } else {
                        addLine(lines, { kind: "fourteenStandard", points: 10, cardId: play.cardId });
                    }
                }
                if (card.isExtraCopy && card.rank === 8) {
                    addLine(lines, { kind: "eightCaptured", points: 5, cardId: play.cardId });
                }
                if (card.isExtraCopy && card.rank === 7) {
                    addLine(lines, { kind: "sevenCaptured", points: -5, cardId: play.cardId });
                }
            }

            if (winnerRole === "pirate") {
                for (const play of captured) {
                    if (getPlayRole(play) === "mermaid") {
                        addLine(lines, { kind: "mermaidByPirate", points: 20, cardId: play.cardId });
                    }
                }
            } else if (winnerRole === "skullKing") {
                for (const play of captured) {
                    const card = getCard(play.cardId);
                    if (getPlayRole(play) === "pirate") {
                        addLine(lines, { kind: "pirateBySkullKing", points: 30, cardId: play.cardId });
                    }
                    if (card.id === "X_FIRST_MATE") {
                        addLine(lines, { kind: "secondCaptured", points: 30, cardId: play.cardId });
                    }
                }
            } else if (winnerRole === "mermaid") {
                for (const play of captured) {
                    const card = getCard(play.cardId);
                    if (card.id === "X_SKULL_KING") {
                        addLine(lines, { kind: "skullKingByMermaid", points: 40, cardId: play.cardId });
                    }
                    if (card.id === "X_FIRST_MATE") {
                        addLine(lines, { kind: "secondCaptured", points: 30, cardId: play.cardId });
                    }
                }
            }
            // Second / First Mate : ne gagne aucun bonus pour avoir capturé des Pirates.
        }

        if (trick.davySeat === seat) {
            for (const cardId of trick.davyDestroyedCardIds) {
                addLine(lines, { kind: "davyCreatures", points: 20, cardId });
            }
        }
    }

    return lines;
}

function humanSeatMap(state: GameState): Map<number, GameState["players"][number]> {
    const map = new Map<number, GameState["players"][number]>();
    for (const player of state.players) map.set(player.seat, player);
    return map;
}

/** Calcule les scores détaillés de la manche en cours (sans les appliquer). */
export function computeRoundScores(state: GameState): RoundScoreBreakdown[] {
    const bySeat = humanSeatMap(state);
    const bonusesBySeat = new Map<number, BonusLine[]>();
    for (const player of state.players) {
        bonusesBySeat.set(player.seat, collectCardBonuses(state.roundTricks, player.seat));
    }

    // Alliances Butin : +20 pour le joueur du Butin ET le gagnant, uniquement si
    // les DEUX mises sont exactes (FAQ 2024, y compris sous Rascal).
    for (const trick of state.roundTricks) {
        for (const alliance of trick.lootAlliances) {
            const lootPlayer = bySeat.get(alliance.lootSeat);
            const winnerPlayer = bySeat.get(alliance.winnerSeat);
            if (!lootPlayer || !winnerPlayer) continue; // fantôme non scoré
            if (lootPlayer.seat === winnerPlayer.seat) continue;
            const bothExact =
                lootPlayer.bid !== null &&
                winnerPlayer.bid !== null &&
                lootPlayer.tricksWon === lootPlayer.bid &&
                winnerPlayer.tricksWon === winnerPlayer.bid;
            if (!bothExact) continue;
            bonusesBySeat.get(lootPlayer.seat)!.push({ kind: "lootAlliance", points: 20 });
            bonusesBySeat.get(winnerPlayer.seat)!.push({ kind: "lootAlliance", points: 20 });
        }
    }

    const breakdowns: RoundScoreBreakdown[] = [];
    for (const player of state.players) {
        if (player.bid === null) {
            throw new SkullKingError("INVALID_BID", `Mise manquante au scoring pour le siège ${player.seat}.`);
        }
        const bonusLines = bonusesBySeat.get(player.seat) ?? [];
        const stance: Stance = player.stance ?? "grapeshot";
        const scored = computePlayerScore({
            bid: player.bid,
            tricksWon: player.tricksWon,
            cardsDealt: state.cardsDealt,
            scoringMode: state.config.scoringMode,
            stance,
            bonusLines,
            sideBetAmount: player.rascalBet,
        });
        breakdowns.push({
            round: state.round,
            seat: player.seat,
            bid: player.bid,
            tricksWon: player.tricksWon,
            cardsDealt: state.cardsDealt,
            scoringMode: state.config.scoringMode,
            stance,
            outcome: scored.outcome,
            base: scored.base,
            bonusLines,
            bonusTotal: scored.bonusTotal,
            sideBet: scored.sideBet,
            total: scored.total,
        });
    }
    return breakdowns;
}

/** Bonus bruts utiles aux tests/UI : liste des cartes capturées d'un pli. */
export function getCapturedCardIds(trick: TrickRecord): CardId[] {
    return trick.plays.filter((play) => play.removed === null).map((play) => play.cardId);
}
