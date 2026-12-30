/**
 * Skull King — bots purs facultatifs (Mousse aléatoire légale + mise heuristique,
 * Capitaine qui vise sa mise). Aucune I/O ; le hasard passe uniquement par le RNG
 * injecté. Utiles pour l'UI solo, les simulations et le remplacement des absents.
 */

import { getCard, type CardDef, type CardId } from "./catalog";
import {
    getLegalActions,
    getPlayerById,
    getPlayableOptionsForSeat,
    optionMatchesAction,
} from "./legal-moves";
import { resolveTrick } from "./resolve-trick";
import { pickOne, type RngInput } from "./rng";
import type { CardPlayOption, GameState, SkullKingAction, TrickPlay } from "./types";

type PlayCardAction = Extract<SkullKingAction, { type: "PLAY_CARD" }>;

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
 * Force relative d'une carte jouée (sert à ordonner « la plus petite carte »
 * et à piloter le Capitaine). Les Fuites/Butins/cartes qui ne gagnent jamais
 * sont les plus faibles ; les personnages forts sont au-dessus.
 */
export function playStrength(
    card: CardDef,
    option?: { tigress?: "pirate" | "escape"; zeroFourteen?: 0 | 14 },
): number {
    if (card.kind === "number") {
        if (card.isZeroFourteen) return option?.zeroFourteen === 14 ? 14 : 0;
        return card.rank ?? 0;
    }
    if (card.isWild15) return 15;
    if (card.isTigress) return option?.tigress === "pirate" ? 16 : 0.5;
    if (card.isSkullKing) return 20;
    if (card.isMermaid) return 18;
    if (card.isSecond) return 17;
    if (card.isPirate) return 16;
    if (card.isEscape || card.isLoot || card.isNeverWinner || card.isCreature) return 0.5;
    return 1;
}

function declarationKey(action: PlayCardAction): string {
    return `${action.tigress ?? ""}:${action.zeroFourteen ?? ""}:${action.wildSuit ?? ""}`;
}

function comparePlayActions(a: PlayCardAction, b: PlayCardAction): number {
    const sa = playStrength(getCard(a.cardId), {
        tigress: a.tigress,
        zeroFourteen: a.zeroFourteen,
    });
    const sb = playStrength(getCard(b.cardId), {
        tigress: b.tigress,
        zeroFourteen: b.zeroFourteen,
    });
    if (sa !== sb) return sa - sb;
    const byCard = a.cardId.localeCompare(b.cardId);
    if (byCard !== 0) return byCard;
    return declarationKey(a).localeCompare(declarationKey(b));
}

/**
 * Plus petite action de pose légale, déterministe (déclarations par défaut
 * valides : Tigresse en Fuite, 0/14 en 0). Utilisée aux expirations de chrono.
 */
export function chooseSmallestLegalPlay(state: GameState, playerId: string): SkullKingAction | null {
    const plays = getLegalActions(state, playerId).filter(
        (action): action is PlayCardAction => action.type === "PLAY_CARD",
    );
    if (plays.length === 0) return null;
    return [...plays].sort(comparePlayActions)[0];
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

function isEscapeLike(card: CardDef, tigress: "pirate" | "escape" | undefined): boolean {
    if (card.isEscape || card.isLoot || card.isNeverWinner || card.isCreature) return true;
    return card.isTigress && tigress !== "pirate";
}

/** Le candidat remporterait-il le pli tel qu'il est actuellement posé ? */
function wouldWinTrick(
    state: GameState,
    seat: number,
    action: PlayCardAction,
    option: CardPlayOption | undefined,
): boolean {
    const trick = state.trick;
    if (!trick) return false;
    const card = getCard(action.cardId);
    if (isEscapeLike(card, action.tigress)) return false;
    const candidate: TrickPlay = {
        seat,
        cardId: action.cardId,
        isExtraVolley: option?.isExtraVolley ?? false,
    };
    if (action.tigress !== undefined) candidate.tigress = action.tigress;
    if (action.zeroFourteen !== undefined) candidate.zeroFourteen = action.zeroFourteen;
    if (action.wildSuit !== undefined) candidate.wildSuit = action.wildSuit;
    try {
        const result = resolveTrick({
            plays: [...trick.plays, candidate],
            demandedSuit: trick.demandedSuit,
            plankTargetCardId: trick.plankTargetCardId,
        });
        return result.winnerSeat === seat;
    } catch {
        return false;
    }
}

/**
 * Action Capitaine : même cadre légal que Mousse, mais pilote ses poses selon
 * sa mise annoncée. S'il lui manque des plis, il tente de remporter le pli
 * courant avec la carte gagnante la moins chère ; une fois sa mise atteinte,
 * il se couche (joue la carte non gagnante la plus faible, sinon la plus faible).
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
        (action): action is PlayCardAction => action.type === "PLAY_CARD",
    );
    const player = getPlayerById(state, playerId);
    if (player && plays.length > 0 && state.phase === "TRICK_PLAY" && state.trick) {
        const options = getPlayableOptionsForSeat(state, player.seat);
        const bid = player.bid ?? 0;
        const needsTrick = player.tricksWon < bid;
        const evaluated = plays
            .map((play) => {
                const option = options.find((entry) => optionMatchesAction(entry, play));
                return {
                    play,
                    wins: wouldWinTrick(state, player.seat, play, option),
                };
            })
            .sort((a, b) => comparePlayActions(a.play, b.play));
        if (needsTrick) {
            const winning = evaluated.find((entry) => entry.wins);
            if (winning) return winning.play;
            return evaluated[0].play;
        }
        const duck = evaluated.find((entry) => !entry.wins);
        if (duck) return duck.play;
        return evaluated[0].play;
    }
    return pickOne(actions, rng);
}

/**
 * Choix automatique à l'expiration d'un prompt de pouvoir : passe le pouvoir
 * si `ABILITY_SKIP` est légal, sinon joue une action légale de bot (jamais
 * d'action illégale).
 */
export function chooseTimeoutAbilityAction(
    state: GameState,
    playerId: string,
    rng: RngInput,
): SkullKingAction | null {
    const actions = getLegalActions(state, playerId);
    if (actions.length === 0) return null;
    const skip = actions.find((action) => action.type === "ABILITY_SKIP");
    if (skip) return skip;
    const chosen = chooseCaptainAction(state, playerId, rng);
    if (chosen) return chosen;
    return actions[0];
}
