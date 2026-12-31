/**
 * Skull King — bots purs facultatifs (Mousse aléatoire légale + mise heuristique,
 * Capitaine qui vise sa mise). Aucune I/O ; le hasard passe uniquement par le RNG
 * injecté. Utiles pour l'UI solo, les simulations et le remplacement des absents.
 */

import {
    buildDeck,
    getCard,
    STANDARD_SUITS,
    type CardDef,
    type CardId,
    type Suit,
} from "./catalog";
import {
    filterFollowSuit,
    getLegalActions,
    getPlayerById,
    getPlayableOptionsForSeat,
    optionMatchesAction,
} from "./legal-moves";
import { resolveTrick } from "./resolve-trick";
import { normalizeRng, pickOne, type Rng, type RngInput } from "./rng";
import type { CardPlayOption, GameState, SkullKingAction, TrickPlay } from "./types";
import { viewFor, type PlayerView, type SelfView, type TrickPlayView } from "./view";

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

/** Nombre maximal de rollouts Monte-Carlo par décision Amiral (budget borné). */
export const SKULL_KING_ADMIRAL_MAX_ROLLOUTS = 120;

export interface AdmiralOptions {
    /** Budget total de rollouts simulés (défaut 120 ; 0 = repli immédiat Capitaine). */
    maxRollouts?: number;
    /** Compteur injecté appelé après chaque rollout (tests de budget, télémétrie). */
    onRollout?: () => void;
}

type SubmitBidAction = Extract<SkullKingAction, { type: "SUBMIT_BID" }>;
type AbilityExchangeAction = Extract<SkullKingAction, { type: "ABILITY_EXCHANGE" }>;

function combinationsFromView<T>(items: readonly T[], k: number): T[][] {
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
        const rest = combinationsFromView(items.slice(i + 1), k - 1);
        for (const tail of rest) out.push([items[i], ...tail]);
    }
    return out;
}

function playableOptionsFromView(view: PlayerView, self: SelfView): CardPlayOption[] {
    if (view.phase !== "TRICK_PLAY" || !view.trick || view.turnSeat !== self.seat) return [];
    const trick = view.trick;
    const isExtra = trick.extraVolleySeat === self.seat && !trick.extraVolleyDone;
    let candidates: CardId[] = [...self.hand];
    if (!isExtra) {
        const forced = self.forcedCard;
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

/**
 * Actions légales reconstruites uniquement depuis la vue filtrée du joueur.
 * Miroir de `getLegalActions` pour le joueur propriétaire de la vue.
 */
function getLegalActionsFromView(view: PlayerView): SkullKingAction[] {
    const self = view.self;
    if (!self) return [];
    const pid = self.id;
    switch (view.phase) {
        case "LOBBY":
            return pid === view.hostPlayerId ? [{ type: "START_GAME", playerId: pid }] : [];
        case "BIDDING": {
            if (self.bidSubmitted) return [];
            const actions: SkullKingAction[] = [];
            for (let bid = 0; bid <= view.cardsDealt; bid++) {
                actions.push({ type: "SUBMIT_BID", playerId: pid, bid });
            }
            return actions;
        }
        case "BID_REVEAL": {
            if (view.config.scoringMode === "rascal" && view.config.cannonball) {
                if (self.stanceChosen) return [];
                return [
                    { type: "CHOOSE_STANCE", playerId: pid, stance: "grapeshot" },
                    { type: "CHOOSE_STANCE", playerId: pid, stance: "cannonball" },
                ];
            }
            return [{ type: "BEGIN_TRICKS", playerId: pid }];
        }
        case "TRICK_PLAY": {
            if (view.turnSeat !== self.seat) return [];
            return playableOptionsFromView(view, self).map((option) => {
                const action: PlayCardAction = {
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
        case "TRICK_RESOLVE":
            return [{ type: "RESOLVE_TRICK", playerId: pid }];
        case "ABILITY_PENDING": {
            const pending = view.pendingAbility;
            if (!pending || pending.playerId !== self.seat || !pending.prompt) return [];
            const prompt = pending.prompt;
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
                    return combinationsFromView(self.hand, prompt.mustDiscard).map<SkullKingAction>(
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
                    if (self.bid === null) return [];
                    const actions: SkullKingAction[] = [];
                    for (const delta of [-1, 0, 1] as const) {
                        const nextBid = self.bid + delta;
                        if (nextBid >= 0 && nextBid <= view.cardsDealt) {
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
            }
        }
        case "ROUND_SCORING":
            return [{ type: "CONTINUE_ROUND", playerId: pid }];
        case "GAME_END":
            return pid === view.hostPlayerId ? [{ type: "REMATCH", playerId: pid }] : [];
        default:
            return [];
    }
}

function actionSignature(action: SkullKingAction): string {
    const record = action as unknown as Record<string, unknown>;
    const keys = Object.keys(record)
        .filter((key) => key !== "actionId" && key !== "expectedVersion")
        .sort();
    return JSON.stringify(keys.map((key) => [key, record[key]]));
}

function toTrickPlay(play: TrickPlayView): TrickPlay {
    const out: TrickPlay = {
        seat: play.seat,
        cardId: play.cardId,
        isExtraVolley: play.isExtraVolley,
    };
    if (play.tigress !== undefined) out.tigress = play.tigress;
    if (play.zeroFourteen !== undefined) out.zeroFourteen = play.zeroFourteen;
    if (play.wildSuit !== undefined) out.wildSuit = play.wildSuit;
    return out;
}

interface LocalSuitState {
    demandedSuit: Suit | null;
    suitOpen: boolean;
    suitLockedFree: boolean;
}

function applyPlayToLocalSuit(
    suitState: LocalSuitState,
    play: { cardId: CardId; tigress?: "pirate" | "escape"; wildSuit?: "G" | "Y" | "B" },
    hadPlays: boolean,
): void {
    const card = getCard(play.cardId);
    const isWild15 = card.isWild15;
    const isNumberLike = card.kind === "number" || isWild15;
    const isDefer = card.deferSuit || (card.isTigress && play.tigress !== "pirate");
    let effectiveSuit: Suit | null = null;
    if (card.kind === "number") {
        effectiveSuit = card.suit;
    } else if (isWild15) {
        if (suitState.demandedSuit === null) effectiveSuit = play.wildSuit ?? null;
        else if (suitState.demandedSuit === "K") effectiveSuit = null;
        else effectiveSuit = suitState.demandedSuit;
    }
    if (!hadPlays) {
        if (isNumberLike && effectiveSuit !== null) {
            suitState.demandedSuit = effectiveSuit;
            suitState.suitOpen = false;
            suitState.suitLockedFree = false;
        } else if (isNumberLike) {
            suitState.demandedSuit = null;
            suitState.suitOpen = false;
            suitState.suitLockedFree = true;
        } else if (isDefer) {
            suitState.demandedSuit = null;
            suitState.suitOpen = true;
            suitState.suitLockedFree = false;
        } else {
            suitState.demandedSuit = null;
            suitState.suitOpen = false;
            suitState.suitLockedFree = true;
        }
        return;
    }
    if (suitState.suitOpen) {
        if (isNumberLike && effectiveSuit !== null) {
            suitState.demandedSuit = effectiveSuit;
            suitState.suitOpen = false;
        } else if (isNumberLike) {
            suitState.demandedSuit = null;
            suitState.suitOpen = false;
            suitState.suitLockedFree = true;
        } else if (isDefer) {
            // La couleur reste différée.
        } else {
            suitState.demandedSuit = null;
            suitState.suitOpen = false;
            suitState.suitLockedFree = true;
        }
    }
}

function trickOrderSeatsFromView(view: PlayerView): number[] {
    const trick = view.trick;
    if (!trick) return [];
    const leader = trick.leaderSeat;
    let order: number[];
    if (view.ghost) {
        const ghostSeat = view.ghost.seat;
        if (leader === ghostSeat) {
            const other = view.players.find((player) => player.seat !== view.roundLeaderSeat)?.seat;
            order = other !== undefined ? [ghostSeat, view.roundLeaderSeat, other] : [ghostSeat];
        } else {
            const other = view.players.find((player) => player.seat !== leader)?.seat;
            order = other !== undefined ? [leader, ghostSeat, other] : [leader, ghostSeat];
        }
    } else {
        const seats = view.players.map((player) => player.seat).sort((a, b) => a - b);
        const index = seats.indexOf(leader);
        order = index < 0 ? seats : seats.map((_, offset) => seats[(index + offset) % seats.length]);
    }
    return order.filter((seat) => !trick.skippedSeats.includes(seat));
}

function pendingTrickSeatsFromView(view: PlayerView, self: SelfView): number[] {
    const trick = view.trick;
    if (!trick) return [];
    const base = trickOrderSeatsFromView(view);
    const sequence = [...base];
    if (trick.extraVolleySeat !== null && !trick.extraVolleyDone) {
        sequence.push(trick.extraVolleySeat);
    }
    const existing = trick.plays.length;
    if (sequence[existing] === self.seat) return sequence.slice(existing + 1);
    const normalPlayed = new Set(
        trick.plays.filter((play) => !play.isExtraVolley).map((play) => play.seat),
    );
    const pending = base.filter((seat) => seat !== self.seat && !normalPlayed.has(seat));
    if (
        trick.extraVolleySeat !== null &&
        !trick.extraVolleyDone &&
        trick.extraVolleySeat !== self.seat &&
        !pending.includes(trick.extraVolleySeat)
    ) {
        pending.push(trick.extraVolleySeat);
    }
    return pending;
}

interface RolloutContext {
    view: PlayerView;
    self: SelfView;
    hiddenHands: { seat: number; handCount: number }[];
    pool: CardId[];
    trickPlays: TrickPlay[];
    pendingSeats: number[];
    trick: NonNullable<PlayerView["trick"]>;
}

function buildRolloutContext(view: PlayerView, self: SelfView): RolloutContext | null {
    if (!view.trick) return null;
    let deck: CardId[];
    try {
        deck = buildDeck({
            includeAdvanced: view.config.includeAdvanced,
            includeExtension: view.config.includeExtension,
            playerCount: view.players.length,
        });
    } catch {
        return null;
    }
    const seen = new Set<CardId>();
    for (const cardId of self.hand) seen.add(cardId);
    for (const cardId of self.peekedCards ?? []) seen.add(cardId);
    for (const play of view.trick.plays) seen.add(play.cardId);
    for (const record of view.roundTricks) {
        for (const play of record.plays) seen.add(play.cardId);
    }
    if (view.lastResolution) {
        for (const play of view.lastResolution.plays) seen.add(play.cardId);
    }
    const pool = deck.filter((cardId) => !seen.has(cardId));
    const hiddenHands = view.players
        .filter((player) => player.seat !== self.seat)
        .map((player) => ({ seat: player.seat, handCount: player.handCount }))
        .sort((a, b) => a.seat - b.seat);
    if (view.ghost) {
        hiddenHands.push({ seat: view.ghost.seat, handCount: view.ghost.handCount });
        hiddenHands.sort((a, b) => a.seat - b.seat);
    }
    const needed = hiddenHands.reduce((sum, entry) => sum + entry.handCount, 0);
    if (pool.length < needed) return null;
    return {
        view,
        self,
        hiddenHands,
        pool,
        trickPlays: view.trick.plays.map(toTrickPlay),
        pendingSeats: pendingTrickSeatsFromView(view, self),
        trick: view.trick,
    };
}

function chooseRolloutTrickPlay(
    seat: number,
    hand: CardId[],
    suitState: LocalSuitState,
    isExtra: boolean,
    rng: Rng,
): TrickPlay | null {
    if (hand.length === 0) return null;
    const candidates =
        suitState.demandedSuit !== null ? filterFollowSuit(hand, suitState.demandedSuit) : [...hand];
    if (candidates.length === 0) return null;
    const cardId = candidates[rng.nextInt(candidates.length)];
    const handIndex = hand.indexOf(cardId);
    if (handIndex >= 0) hand.splice(handIndex, 1);
    const card = getCard(cardId);
    const play: TrickPlay = { seat, cardId, isExtraVolley: isExtra };
    if (card.isTigress) play.tigress = rng.nextInt(2) === 0 ? "escape" : "pirate";
    else if (card.isZeroFourteen) play.zeroFourteen = rng.nextInt(2) === 0 ? 0 : 14;
    else if (card.isWild15 && suitState.demandedSuit === null) {
        play.wildSuit = STANDARD_SUITS[rng.nextInt(STANDARD_SUITS.length)];
    }
    return play;
}

/** Simule la fin du pli courant (mains adverses échantillonnées depuis la vue). */
function simulateCurrentTrick(
    context: RolloutContext,
    candidate: PlayCardAction,
    candidateOption: CardPlayOption,
    rng: Rng,
): number | null {
    const shuffled = [...context.pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = rng.nextInt(i + 1);
        const tmp = shuffled[i];
        shuffled[i] = shuffled[j];
        shuffled[j] = tmp;
    }
    const hands = new Map<number, CardId[]>();
    let cursor = 0;
    for (const hidden of context.hiddenHands) {
        hands.set(hidden.seat, shuffled.slice(cursor, cursor + hidden.handCount));
        cursor += hidden.handCount;
    }
    const selfHand = [...context.self.hand];
    const selfCardIndex = selfHand.indexOf(candidate.cardId);
    if (selfCardIndex >= 0) selfHand.splice(selfCardIndex, 1);
    hands.set(context.self.seat, selfHand);

    const plays: TrickPlay[] = context.trickPlays.map((play) => ({ ...play }));
    const candidatePlay: TrickPlay = {
        seat: context.self.seat,
        cardId: candidate.cardId,
        isExtraVolley: candidateOption.isExtraVolley,
    };
    if (candidate.tigress !== undefined) candidatePlay.tigress = candidate.tigress;
    if (candidate.zeroFourteen !== undefined) candidatePlay.zeroFourteen = candidate.zeroFourteen;
    if (candidate.wildSuit !== undefined) candidatePlay.wildSuit = candidate.wildSuit;
    const suitState: LocalSuitState = {
        demandedSuit: context.trick.demandedSuit,
        suitOpen: context.trick.suitOpen,
        suitLockedFree: context.trick.suitLockedFree,
    };
    applyPlayToLocalSuit(suitState, candidatePlay, context.trickPlays.length > 0);
    plays.push(candidatePlay);
    const normalPlayed = new Set<number>();
    for (const play of plays) {
        if (!play.isExtraVolley) normalPlayed.add(play.seat);
    }
    for (const seat of context.pendingSeats) {
        const hand = hands.get(seat);
        if (!hand || hand.length === 0) return null;
        const isExtra =
            context.trick.extraVolleySeat === seat &&
            !context.trick.extraVolleyDone &&
            normalPlayed.has(seat);
        const play = chooseRolloutTrickPlay(seat, hand, suitState, isExtra, rng);
        if (!play) return null;
        applyPlayToLocalSuit(suitState, play, plays.length > 0);
        plays.push(play);
        if (!isExtra) normalPlayed.add(seat);
    }
    const hasPlank = plays.some((play) => play.cardId === "X_WALK_PLANK");
    const standardPirate = plays.find((play) => getCard(play.cardId).isStandardPirate);
    try {
        const result = resolveTrick({
            plays,
            demandedSuit: suitState.demandedSuit,
            plankTargetCardId: hasPlank && standardPirate ? standardPirate.cardId : null,
        });
        return result.winnerSeat;
    } catch {
        return null;
    }
}

function rolloutUtility(bid: number, tricksWonBefore: number, selfWon: boolean): number {
    if (bid === 0) return selfWon ? -1 : 0.5;
    const need = bid - tricksWonBefore;
    if (need > 0) {
        if (selfWon) return 1 + Math.min(need, 3) * 0.05;
        return -0.2;
    }
    if (selfWon) return -0.8 - (tricksWonBefore + 1 - bid) * 0.2;
    return 0.4;
}

function wouldWinCandidateFromView(
    view: PlayerView,
    self: SelfView,
    action: PlayCardAction,
    option: CardPlayOption,
): boolean {
    const trick = view.trick;
    if (!trick) return false;
    const card = getCard(action.cardId);
    if (isEscapeLike(card, action.tigress)) return false;
    const candidatePlay: TrickPlay = {
        seat: self.seat,
        cardId: action.cardId,
        isExtraVolley: option.isExtraVolley,
    };
    if (action.tigress !== undefined) candidatePlay.tigress = action.tigress;
    if (action.zeroFourteen !== undefined) candidatePlay.zeroFourteen = action.zeroFourteen;
    if (action.wildSuit !== undefined) candidatePlay.wildSuit = action.wildSuit;
    const plays: TrickPlay[] = [...trick.plays.map(toTrickPlay), candidatePlay];
    const suitState: LocalSuitState = {
        demandedSuit: trick.demandedSuit,
        suitOpen: trick.suitOpen,
        suitLockedFree: trick.suitLockedFree,
    };
    applyPlayToLocalSuit(suitState, candidatePlay, trick.plays.length > 0);
    const hasPlank = plays.some((play) => play.cardId === "X_WALK_PLANK");
    const standardPirate = plays.find((play) => getCard(play.cardId).isStandardPirate);
    try {
        const result = resolveTrick({
            plays,
            demandedSuit: suitState.demandedSuit,
            plankTargetCardId: hasPlank && standardPirate ? standardPirate.cardId : null,
        });
        return result.winnerSeat === self.seat;
    } catch {
        return false;
    }
}

/** Repli Capitaine calculé uniquement depuis la vue filtrée. */
function chooseCaptainStylePlayFromView(
    view: PlayerView,
    self: SelfView,
    actions: readonly PlayCardAction[],
): PlayCardAction {
    const options = playableOptionsFromView(view, self);
    const evaluated = actions
        .map((action) => {
            const option = options.find((entry) => optionMatchesAction(entry, action));
            return {
                action,
                wins:
                    option !== undefined &&
                    wouldWinCandidateFromView(view, self, action, option),
            };
        })
        .sort((a, b) => comparePlayActions(a.action, b.action));
    const bid = self.bid ?? 0;
    if (self.tricksWon < bid) {
        const winning = evaluated.find((entry) => entry.wins);
        if (winning) return winning.action;
        return evaluated[0].action;
    }
    const duck = evaluated.find((entry) => !entry.wins);
    if (duck) return duck.action;
    return evaluated[0].action;
}

function chooseAdmiralBidFromView(view: PlayerView, self: SelfView): SubmitBidAction | null {
    const actions = getLegalActionsFromView(view).filter(
        (action): action is SubmitBidAction => action.type === "SUBMIT_BID",
    );
    if (actions.length === 0) return null;
    const bid = clampBid(Math.round(estimateTricks(self.hand)), view.cardsDealt);
    return actions.find((action) => action.bid === bid) ?? actions[0];
}

function chooseAdmiralAbilityFromView(
    view: PlayerView,
    self: SelfView,
    actions: readonly SkullKingAction[],
): SkullKingAction {
    const prompt = view.pendingAbility?.prompt;
    if (!prompt) return actions[0];
    switch (prompt.kind) {
        case "offer":
        case "firstMate": {
            const skip = actions.find((action) => action.type === "ABILITY_SKIP");
            return skip ?? actions[0];
        }
        case "rosieLeader": {
            const own = actions.find(
                (action) =>
                    action.type === "ABILITY_CHOOSE_LEADER" && action.targetSeat === self.seat,
            );
            return own ?? actions[0];
        }
        case "bendtDiscard": {
            const weakest = [...self.hand]
                .sort((a, b) => {
                    const diff = playStrength(getCard(a)) - playStrength(getCard(b));
                    return diff !== 0 ? diff : a.localeCompare(b);
                })
                .slice(0, prompt.mustDiscard)
                .sort();
            const matching = actions.find((action): action is AbilityExchangeAction => {
                if (action.type !== "ABILITY_EXCHANGE") return false;
                const cards = [...action.discardCardIds].sort();
                return (
                    cards.length === weakest.length &&
                    cards.every((cardId, index) => cardId === weakest[index])
                );
            });
            return matching ?? actions[0];
        }
        case "rascalBet": {
            const safe = actions.find(
                (action) => action.type === "ABILITY_SIDE_BET" && action.amount === 0,
            );
            return safe ?? actions[0];
        }
        case "juanitaPeek":
            return actions[0];
        case "harryBid": {
            const keep = actions.find(
                (action) => action.type === "ABILITY_ADJUST_BID" && action.delta === 0,
            );
            return keep ?? actions[0];
        }
        case "maryTarget": {
            const target = view.players
                .filter((player) => player.seat !== self.seat && player.bid !== null)
                .sort((a, b) => (b.bid ?? 0) - (a.bid ?? 0) || a.seat - b.seat)[0];
            if (target) {
                const action = actions.find(
                    (entry) =>
                        entry.type === "ABILITY_FORCE_CARD" && entry.targetSeat === target.seat,
                );
                if (action) return action;
            }
            return actions[0];
        }
        case "walkPlankTarget": {
            const target = [...prompt.options].sort((a, b) => {
                const diff = playStrength(getCard(b)) - playStrength(getCard(a));
                return diff !== 0 ? diff : a.localeCompare(b);
            })[0];
            if (target) {
                const action = actions.find(
                    (entry) =>
                        entry.type === "CHOOSE_WALK_PLANK_TARGET" && entry.cardId === target,
                );
                if (action) return action;
            }
            return actions[0];
        }
    }
}

/**
 * Action Amiral calculée exclusivement depuis une vue filtrée (jamais les mains
 * adverses ni la pioche). Rollouts Monte-Carlo bornés sur le pli courant ;
 * retombe sur la logique Capitaine (vue) si le budget est nul/insuffisant ou
 * si la simulation échoue.
 */
export function chooseAdmiralActionFromView(
    view: PlayerView,
    rngInput: RngInput,
    options: AdmiralOptions = {},
): SkullKingAction | null {
    const actions = getLegalActionsFromView(view);
    if (actions.length === 0) return null;
    const self = view.self;
    if (!self) return null;

    if (actions.every((action) => action.type === "SUBMIT_BID")) {
        return chooseAdmiralBidFromView(view, self) ?? actions[0];
    }

    const plays = actions.filter((action): action is PlayCardAction => action.type === "PLAY_CARD");
    if (plays.length === 0) {
        if (view.phase === "ABILITY_PENDING") {
            return chooseAdmiralAbilityFromView(view, self, actions);
        }
        const preferredStance = actions.find(
            (action) => action.type === "CHOOSE_STANCE" && action.stance === "grapeshot",
        );
        return preferredStance ?? actions[0];
    }
    if (plays.length === 1) return plays[0];

    const requestedBudget = options.maxRollouts ?? SKULL_KING_ADMIRAL_MAX_ROLLOUTS;
    const budget = Number.isFinite(requestedBudget) ? Math.max(0, Math.trunc(requestedBudget)) : 0;
    if (budget < plays.length) {
        return chooseCaptainStylePlayFromView(view, self, plays);
    }

    try {
        const context = buildRolloutContext(view, self);
        if (!context) return chooseCaptainStylePlayFromView(view, self, plays);
        const optionsForPlays = playableOptionsFromView(view, self);
        const rng = normalizeRng(rngInput);
        const sorted = [...plays].sort(comparePlayActions);
        const perCandidate = Math.max(1, Math.floor(budget / sorted.length));
        let used = 0;
        let best: PlayCardAction | null = null;
        let bestScore = Number.NEGATIVE_INFINITY;
        for (const candidate of sorted) {
            const option = optionsForPlays.find((entry) => optionMatchesAction(entry, candidate));
            if (!option) return chooseCaptainStylePlayFromView(view, self, plays);
            let total = 0;
            let simulated = 0;
            for (let i = 0; i < perCandidate && used < budget; i++) {
                const winnerSeat = simulateCurrentTrick(context, candidate, option, rng);
                used += 1;
                options.onRollout?.();
                if (winnerSeat === null) continue;
                const selfWon = winnerSeat === self.seat;
                total += rolloutUtility(self.bid ?? 0, self.tricksWon, selfWon);
                simulated += 1;
            }
            if (simulated === 0) {
                return chooseCaptainStylePlayFromView(view, self, plays);
            }
            const score = total / simulated;
            if (score > bestScore) {
                bestScore = score;
                best = candidate;
            }
        }
        return best ?? chooseCaptainStylePlayFromView(view, self, plays);
    } catch {
        return chooseCaptainStylePlayFromView(view, self, plays);
    }
}

/**
 * Action Amiral : convertit l'état en vue filtrée du joueur puis délègue à
 * `chooseAdmiralActionFromView`. L'action rendue est toujours vérifiée contre
 * les actions légales du moteur, avec repli Capitaine/Mousse en cas d'écart.
 */
export function chooseAdmiralAction(
    state: GameState,
    playerId: string,
    rng: RngInput,
    options: AdmiralOptions = {},
): SkullKingAction | null {
    const legal = getLegalActions(state, playerId);
    if (legal.length === 0) return null;
    const view = viewFor(state, playerId);
    const chosen = chooseAdmiralActionFromView(view, rng, options);
    if (chosen) {
        const signature = actionSignature(chosen);
        const matching = legal.find((action) => actionSignature(action) === signature);
        if (matching) return matching;
    }
    const fallback = chooseCaptainAction(state, playerId, rng);
    if (fallback) {
        const signature = actionSignature(fallback);
        const matching = legal.find((action) => actionSignature(action) === signature);
        if (matching) return matching;
    }
    return legal[0];
}
