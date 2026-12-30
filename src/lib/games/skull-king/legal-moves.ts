/**
 * Skull King — coups légaux et options de jeu (couleur demandée, atout,
 * déclarations, carte forcée, Dernière Salve). Fonctions pures, réutilisées
 * par le reducer (revalidation serveur) et par les bots/UI.
 */

import { getCard, STANDARD_SUITS, type CardId, type Suit } from "./catalog";
import { GHOST_SEAT } from "./deck";
import {
    SkullKingError,
    type CardPlayOption,
    type GameState,
    type PlayerState,
    type SkullKingAction,
} from "./types";

export function isGhostSeat(state: GameState, seat: number): boolean {
    return state.ghost !== null && state.ghost.seat === seat;
}

export function getActorSeats(state: GameState): number[] {
    const seats = state.players.map((player) => player.seat).sort((a, b) => a - b);
    if (state.ghost) seats.push(state.ghost.seat);
    return seats;
}

export function getPlayerBySeat(state: GameState, seat: number): PlayerState | null {
    return state.players.find((player) => player.seat === seat) ?? null;
}

export function getPlayerById(state: GameState, playerId: string): PlayerState | null {
    return state.players.find((player) => player.id === playerId) ?? null;
}

export function getHandForSeat(state: GameState, seat: number): CardId[] | null {
    if (state.ghost && seat === state.ghost.seat) return state.ghost.hand;
    return getPlayerBySeat(state, seat)?.hand ?? null;
}

/**
 * Ordre de jeu d'un pli.
 * - 3+ joueurs : sens horaire à partir de l'entameur.
 * - 2 joueurs : le fantôme joue toujours en second quand un humain entame ; s'il
 *   entame (il a gagné le pli précédent), le joueur qui a entamé la manche joue
 *   en second, puis l'autre humain.
 */
export function getTrickOrder(state: GameState, leaderSeat: number, trickIndex: number): number[] {
    let order: number[];
    if (state.ghost) {
        if (leaderSeat === state.ghost.seat) {
            const roundLeader = state.roundLeaderSeat;
            const other = state.players.find((p) => p.seat !== roundLeader)!.seat;
            order = [GHOST_SEAT, roundLeader, other];
        } else {
            const other = state.players.find((p) => p.seat !== leaderSeat)!.seat;
            order = [leaderSeat, GHOST_SEAT, other];
        }
    } else {
        const count = state.players.length;
        order = [];
        for (let i = 0; i < count; i++) {
            order.push((leaderSeat + i) % count);
        }
    }
    const isFinalTrick = trickIndex === state.cardsDealt - 1;
    if (isFinalTrick && state.skipFinalTrickSeats.length > 0) {
        order = order.filter((seat) => !state.skipFinalTrickSeats.includes(seat));
    }
    return order;
}

/** Filtre la contrainte de couleur demandée (les spéciales restent toujours jouables). */
export function filterFollowSuit(hand: readonly CardId[], demandedSuit: Suit | null): CardId[] {
    if (demandedSuit === null) return [...hand];
    const hasSuit = hand.some((id) => {
        const card = getCard(id);
        return card.kind === "number" && card.suit === demandedSuit;
    });
    if (!hasSuit) return [...hand];
    return hand.filter((id) => {
        const card = getCard(id);
        if (card.kind === "number") return card.suit === demandedSuit;
        // Les cartes spéciales (dont le 15 joker) peuvent toujours être jouées.
        return true;
    });
}

/**
 * Options jouables pour un siège à qui c'est le tour (ou pour la carte
 * supplémentaire de Dernière Salve). Retourne [] hors tour / hors phase.
 */
export function getPlayableOptionsForSeat(state: GameState, seat: number): CardPlayOption[] {
    if (state.phase !== "TRICK_PLAY" || !state.trick || state.turnSeat !== seat) return [];
    const player = getPlayerBySeat(state, seat);
    if (!player) return [];
    const trick = state.trick;
    const isExtra = trick.extraVolleySeat === seat && !trick.extraVolleyDone;

    let candidates: CardId[] = [...player.hand];
    if (!isExtra) {
        const forced = state.forcedCards[seat] ?? null;
        if (forced && candidates.includes(forced)) {
            candidates = [forced];
        } else {
            candidates = filterFollowSuit(candidates, trick.demandedSuit);
        }
    } else {
        candidates = filterFollowSuit(candidates, trick.demandedSuit);
    }

    const options: CardPlayOption[] = [];
    for (const cardId of candidates) {
        const card = getCard(cardId);
        if (card.isTigress) {
            options.push({ cardId, tigress: "pirate", isExtraVolley: isExtra });
            options.push({ cardId, tigress: "escape", isExtraVolley: isExtra });
        } else if (card.isZeroFourteen) {
            options.push({ cardId, zeroFourteen: 0, isExtraVolley: isExtra });
            options.push({ cardId, zeroFourteen: 14, isExtraVolley: isExtra });
        } else if (card.isWild15) {
            if (trick.demandedSuit === null) {
                for (const suit of STANDARD_SUITS) {
                    options.push({ cardId, wildSuit: suit, isExtraVolley: isExtra });
                }
            } else {
                options.push({ cardId, isExtraVolley: isExtra });
            }
        } else {
            options.push({ cardId, isExtraVolley: isExtra });
        }
    }
    return options;
}

export function getPlayableCardOptions(state: GameState, playerId: string): CardPlayOption[] {
    const player = getPlayerById(state, playerId);
    if (!player) return [];
    return getPlayableOptionsForSeat(state, player.seat);
}

function combinations<T>(items: readonly T[], k: number): T[][] {
    if (k <= 0) return [[]];
    if (k > items.length) return [];
    if (k === 1) return items.map((item) => [item]);
    if (k === 2) {
        const out: T[][] = [];
        for (let i = 0; i < items.length - 1; i++) {
            for (let j = i + 1; j < items.length; j++) {
                out.push([items[i], items[j]]);
            }
        }
        return out;
    }
    const out: T[][] = [];
    for (let i = 0; i <= items.length - k; i++) {
        const rest = combinations(items.slice(i + 1), k - 1);
        for (const tail of rest) out.push([items[i], ...tail]);
    }
    return out;
}

/** Toutes les actions légales pour un joueur humain dans la phase courante. */
export function getLegalActions(state: GameState, playerId: string): SkullKingAction[] {
    const player = getPlayerById(state, playerId);
    if (!player) return [];
    const pid = player.id;

    switch (state.phase) {
        case "LOBBY": {
            return pid === state.hostPlayerId ? [{ type: "START_GAME", playerId: pid }] : [];
        }
        case "BIDDING": {
            if (player.bidSubmitted) return [];
            const actions: SkullKingAction[] = [];
            for (let bid = 0; bid <= state.cardsDealt; bid++) {
                actions.push({ type: "SUBMIT_BID", playerId: pid, bid });
            }
            return actions;
        }
        case "BID_REVEAL": {
            if (state.config.scoringMode === "rascal" && state.config.cannonball) {
                if (player.stanceChosen) return [];
                return [
                    { type: "CHOOSE_STANCE", playerId: pid, stance: "grapeshot" },
                    { type: "CHOOSE_STANCE", playerId: pid, stance: "cannonball" },
                ];
            }
            return [{ type: "BEGIN_TRICKS", playerId: pid }];
        }
        case "TRICK_PLAY": {
            if (state.turnSeat !== player.seat) return [];
            return getPlayableOptionsForSeat(state, player.seat).map((option) => {
                const action: SkullKingAction & { type: "PLAY_CARD" } = {
                    type: "PLAY_CARD",
                    playerId: pid,
                    cardId: option.cardId,
                };
                if (option.tigress !== undefined) action.tigress = option.tigress;
                if (option.zeroFourteen !== undefined) action.zeroFourteen = option.zeroFourteen;
                if (option.wildSuit !== undefined) action.wildSuit = option.wildSuit;
                return action;
            });
        }
        case "TRICK_RESOLVE": {
            return [{ type: "RESOLVE_TRICK", playerId: pid }];
        }
        case "ABILITY_PENDING": {
            const prompt = state.pendingAbility;
            if (!prompt || prompt.playerId !== player.seat) return [];
            switch (prompt.kind) {
                case "offer":
                    return [
                        { type: "ABILITY_USE", playerId: pid },
                        { type: "ABILITY_SKIP", playerId: pid },
                    ];
                case "firstMate":
                    return [
                        ...prompt.available.map<SkullKingAction>((entry) => ({
                            type: "ABILITY_USE",
                            playerId: pid,
                            power: entry.power,
                        })),
                        { type: "ABILITY_SKIP", playerId: pid },
                    ];
                case "rosieLeader":
                    return prompt.options.map<SkullKingAction>((targetSeat) => ({
                        type: "ABILITY_CHOOSE_LEADER",
                        playerId: pid,
                        targetSeat,
                    }));
                case "bendtDiscard":
                    return combinations(player.hand, prompt.mustDiscard).map<SkullKingAction>(
                        (cards) => ({
                            type: "ABILITY_EXCHANGE",
                            playerId: pid,
                            discardCardIds: cards,
                        }),
                    );
                case "rascalBet":
                    return [
                        { type: "ABILITY_SIDE_BET", playerId: pid, amount: 0 },
                        { type: "ABILITY_SIDE_BET", playerId: pid, amount: 10 },
                        { type: "ABILITY_SIDE_BET", playerId: pid, amount: 20 },
                    ];
                case "juanitaPeek":
                    return [{ type: "ABILITY_PEEK", playerId: pid }];
                case "harryBid": {
                    if (player.bid === null) return [];
                    const actions: SkullKingAction[] = [];
                    for (const delta of [-1, 0, 1] as const) {
                        const nextBid = player.bid + delta;
                        if (nextBid >= 0 && nextBid <= state.cardsDealt) {
                            actions.push({ type: "ABILITY_ADJUST_BID", playerId: pid, delta });
                        }
                    }
                    return actions;
                }
                case "maryTarget":
                    return prompt.options.map<SkullKingAction>((targetSeat) => ({
                        type: "ABILITY_FORCE_CARD",
                        playerId: pid,
                        targetSeat,
                    }));
                case "walkPlankTarget":
                    return prompt.options.map<SkullKingAction>((cardId) => ({
                        type: "CHOOSE_WALK_PLANK_TARGET",
                        playerId: pid,
                        cardId,
                    }));
                default:
                    return [];
            }
        }
        case "ROUND_SCORING":
            return [{ type: "CONTINUE_ROUND", playerId: pid }];
        case "GAME_END":
            return pid === state.hostPlayerId ? [{ type: "REMATCH", playerId: pid }] : [];
        default:
            return [];
    }
}

/** Vérifie qu'une option correspond exactement à l'action jouée (déclarations incluses). */
export function optionMatchesAction(
    option: CardPlayOption,
    action: { cardId: CardId; tigress?: unknown; zeroFourteen?: unknown; wildSuit?: unknown },
): boolean {
    return (
        option.cardId === action.cardId &&
        option.tigress === action.tigress &&
        option.zeroFourteen === action.zeroFourteen &&
        option.wildSuit === action.wildSuit
    );
}

export function assertTurnBelongsTo(state: GameState, seat: number): void {
    if (state.phase !== "TRICK_PLAY" || state.turnSeat !== seat) {
        throw new SkullKingError("NOT_YOUR_TURN", "Ce n'est pas le tour de ce joueur.");
    }
}
