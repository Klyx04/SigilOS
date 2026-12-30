/**
 * Skull King — bots purs facultatifs (Mousse aléatoire légale + mise heuristique,
 * Capitaine espérance simple). Aucune I/O ; le hasard passe uniquement par le RNG
 * injecté. Utiles pour l'UI solo et les simulations.
 */

import { getCard, type CardId } from "./catalog";
import { getLegalActions, getPlayerById, getPlayableOptionsForSeat } from "./legal-moves";
import { pickOne, type RngInput } from "./rng";
import type { GameState, SkullKingAction } from "./types";

function clampBid(value: number, cardsDealt: number): number {
    return Math.max(0, Math.min(cardsDealt, Math.trunc(value)));
}

/** Estimation simple du nombre de plis remportables avec la main courante. */
export function estimateTricks(hand: readonly CardId[]): number {
    let expected = 0;
    for (const cardId of hand) {
        const card = getCard(cardId);
        if (card.kind === "number") {
            if (card.isZeroFourteen) {
                expected += 0.25;
            } else if (card.suit === "K") {
                expected += (card.rank ?? 0) >= 8 ? 1 : card.rank === 7 ? 0.5 : 0.25;
            } else if ((card.rank ?? 0) >= 12) {
                expected += 1;
            } else if ((card.rank ?? 0) >= 9) {
                expected += 0.5;
            } else {
                expected += 0.15;
            }
        } else if (card.isWild15) {
            expected += 1;
        } else if (card.isSkullKing || card.isPirate || card.isSecond || card.isMermaid) {
            expected += 0.75;
        } else if (card.isTigress) {
            expected += 0.5;
        } else if (card.isCreature || card.isLoot || card.isNeverWinner) {
            expected += 0;
        } else if (card.isEscape) {
            expected += 0;
        } else {
            expected += 0.25;
        }
    }
    return expected;
}

/** Mise heuristique bornée 0..cartesDealt (Mousse / Capitaine). */
export function chooseBid(state: GameState, playerId: string): number {
    const player = getPlayerById(state, playerId);
    if (!player) return 0;
    const expected = estimateTricks(player.hand);
    return clampBid(Math.round(expected), state.cardsDealt);
}

/**
 * Action Mousse : mise heuristique pendant BIDDING, sinon action légale tirée
 * au hasard par le RNG injecté (toujours légale).
 */
export function chooseMousseAction(state: GameState, playerId: string, rng: RngInput): SkullKingAction | null {
    const actions = getLegalActions(state, playerId);
    if (actions.length === 0) return null;
    if (actions.every((action) => action.type === "SUBMIT_BID")) {
        const bid = chooseBid(state, playerId);
        const matching = actions.find(
            (action): action is Extract<SkullKingAction, { type: "SUBMIT_BID" }> =>
                action.type === "SUBMIT_BID" && action.bid === bid,
        );
        return matching ?? actions[0];
    }
    return pickOne(actions, rng);
}

/** Choisit une carte légale au hasard via le RNG injecté (null hors tour de jeu). */
export function chooseCard(state: GameState, playerId: string, rng: RngInput): SkullKingAction | null {
    const actions = getLegalActions(state, playerId).filter(
        (action): action is Extract<SkullKingAction, { type: "PLAY_CARD" }> =>
            action.type === "PLAY_CARD",
    );
    if (actions.length === 0) return null;
    return pickOne(actions, rng);
}

/**
 * Action Capitaine : même cadre légal que Mousse, mais privilégie une carte
 * basse / non gagnante pour economiser les atouts et les spéciales.
 */
export function chooseCaptainAction(state: GameState, playerId: string, rng: RngInput): SkullKingAction | null {
    const actions = getLegalActions(state, playerId);
    if (actions.length === 0) return null;
    if (actions.every((action) => action.type === "SUBMIT_BID")) {
        const bid = chooseBid(state, playerId);
        const matching = actions.find(
            (action): action is Extract<SkullKingAction, { type: "SUBMIT_BID" }> =>
                action.type === "SUBMIT_BID" && action.bid === bid,
        );
        return matching ?? actions[0];
    }
    const plays = actions.filter(
        (action): action is Extract<SkullKingAction, { type: "PLAY_CARD" }> => action.type === "PLAY_CARD",
    );
    if (plays.length > 0) {
        const player = getPlayerById(state, playerId);
        if (player) {
            const options = getPlayableOptionsForSeat(state, player.seat).filter((option) => {
                const card = getCard(option.cardId);
                // Évite de gaspiller les spéciales fortes sur un pli sans enjeu.
                return option.cardId !== undefined && (card.kind === "number" || card.isEscape);
            });
            const pool = options.length > 0
                ? plays.filter((play) =>
                      options.some(
                          (option) =>
                              option.cardId === play.cardId &&
                              option.tigress === play.tigress &&
                              option.zeroFourteen === play.zeroFourteen &&
                              option.wildSuit === play.wildSuit,
                      ),
                  )
                : [];
            if (pool.length > 0) {
                const scored = pool
                    .map((play) => {
                        const card = getCard(play.cardId);
                        const strength = card.kind === "number" ? (card.rank ?? 0) : 20;
                        return { play, strength };
                    })
                    .sort((a, b) => a.strength - b.strength || a.play.cardId.localeCompare(b.play.cardId));
                return scored[0].play;
            }
        }
    }
    return pickOne(actions, rng);
}
