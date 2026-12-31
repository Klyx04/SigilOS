/**
 * Skull King — machine à états pure et déterministe.
 * Aucune horloge, aucun réseau, aucune I/O, aucun tirage global : le RNG est
 * injecté dans `createGame` et `applyAction`. `state.version` est strictement
 * croissant ; rejouer une action déjà appliquée (même `actionId`) est un no-op.
 */

import { buildDeck, getCard, type CardId, type PiratePower, type Suit } from "./catalog";
import {
    GHOST_SEAT,
    MAX_PLAYERS_WITH_EXTENSION,
    MAX_TIEBREAK_ROUNDS,
    MIN_PLAYERS,
    TOTAL_ROUNDS,
    dealRound,
} from "./deck";
import {
    getActorSeats,
    getHandForSeat,
    getPlayableOptionsForSeat,
    getPlayerById,
    getPlayerBySeat,
    getTrickOrder,
    isGhostSeat,
    optionMatchesAction,
} from "./legal-moves";
import { normalizeRng, type Rng, type RngInput } from "./rng";
import { resolveTrick } from "./resolve-trick";
import { computeRoundScores } from "./scoring";
import {
    DEFAULT_SKULL_KING_CONFIG,
    RULE_VERSION,
    SkullKingError,
    type AbilityPrompt,
    type CardPlayOption,
    type CopiedPower,
    type CreateGameInput,
    type FirstMateContext,
    type GameState,
    type PlayerState,
    type RoundScoreBreakdown,
    type SkullKingAction,
    type SkullKingConfig,
    type Stance,
    type TrickPlay,
    type TrickRecord,
    type TrickState,
} from "./types";

const CONFIG_KEYS = new Set([
    "includeAdvanced",
    "includeExtension",
    "scoringMode",
    "cannonball",
    "piratePowers",
]);

function resolveConfig(partial?: Partial<SkullKingConfig>): SkullKingConfig {
    if (partial === undefined) return { ...DEFAULT_SKULL_KING_CONFIG };
    if (partial === null || typeof partial !== "object" || Array.isArray(partial)) {
        throw new SkullKingError("INVALID_CONFIG", "Configuration invalide.");
    }
    for (const key of Object.keys(partial)) {
        if (!CONFIG_KEYS.has(key)) {
            throw new SkullKingError("INVALID_CONFIG", `Clé de configuration inconnue : ${key}.`);
        }
    }
    const includeAdvanced = partial.includeAdvanced ?? DEFAULT_SKULL_KING_CONFIG.includeAdvanced;
    const includeExtension = partial.includeExtension ?? DEFAULT_SKULL_KING_CONFIG.includeExtension;
    const scoringMode = partial.scoringMode ?? DEFAULT_SKULL_KING_CONFIG.scoringMode;
    const cannonball = partial.cannonball ?? DEFAULT_SKULL_KING_CONFIG.cannonball;
    const piratePowers = partial.piratePowers ?? DEFAULT_SKULL_KING_CONFIG.piratePowers;
    if (typeof includeAdvanced !== "boolean" || typeof includeExtension !== "boolean") {
        throw new SkullKingError("INVALID_CONFIG", "Drapeaux de pioche invalides.");
    }
    if (typeof cannonball !== "boolean" || typeof piratePowers !== "boolean") {
        throw new SkullKingError("INVALID_CONFIG", "Drapeaux de règles invalides.");
    }
    if (scoringMode !== "classic" && scoringMode !== "rascal") {
        throw new SkullKingError("INVALID_CONFIG", "Mode de score invalide (classic ou rascal).");
    }
    if (cannonball && scoringMode !== "rascal") {
        throw new SkullKingError("INVALID_CONFIG", "Cannonball/Grapeshot n'existe qu'avec le score Rascal.");
    }
    return { includeAdvanced, includeExtension, scoringMode, cannonball, piratePowers };
}

/** Crée une partie en phase LOBBY (version 1). */
export function createGame(input: CreateGameInput): GameState {
    if (!input || typeof input !== "object") {
        throw new SkullKingError("INVALID_PLAYERS", "Entrée createGame invalide.");
    }
    const config = resolveConfig(input.config);
    normalizeRng(input.rng);
    if (!Array.isArray(input.players)) {
        throw new SkullKingError("INVALID_PLAYERS", "Liste de joueurs invalide.");
    }
    if (input.players.length < MIN_PLAYERS || input.players.length > MAX_PLAYERS_WITH_EXTENSION) {
        throw new SkullKingError(
            "INVALID_PLAYERS",
            `Nombre de joueurs invalide (${MIN_PLAYERS}..${MAX_PLAYERS_WITH_EXTENSION}).`,
        );
    }
    if (input.players.length === 9 && !(config.includeAdvanced && config.includeExtension)) {
        throw new SkullKingError(
            "INVALID_PLAYERS",
            "9 joueurs exigent les cartes avancées et légendaires (93 cartes).",
        );
    }
    const ids = new Set<string>();
    const players: PlayerState[] = input.players.map((raw, index) => {
        if (!raw || typeof raw !== "object") {
            throw new SkullKingError("INVALID_PLAYERS", "Joueur invalide.");
        }
        if (typeof raw.id !== "string" || raw.id.trim().length === 0 || raw.id.length > 64) {
            throw new SkullKingError("INVALID_PLAYERS", "Identifiant de joueur invalide.");
        }
        if (raw.id !== raw.id.trim()) {
            throw new SkullKingError("INVALID_PLAYERS", "Identifiant de joueur avec espaces parasites.");
        }
        if (ids.has(raw.id)) {
            throw new SkullKingError("INVALID_PLAYERS", "Identifiant de joueur en double.");
        }
        ids.add(raw.id);
        if (typeof raw.name !== "string" || raw.name.trim().length === 0 || raw.name.length > 40) {
            throw new SkullKingError("INVALID_PLAYERS", "Nom de joueur invalide.");
        }
        if (raw.isBot !== undefined && typeof raw.isBot !== "boolean") {
            throw new SkullKingError("INVALID_PLAYERS", "Drapeau bot invalide.");
        }
        return {
            id: raw.id,
            name: raw.name,
            seat: index,
            isBot: raw.isBot ?? false,
            hand: [],
            bid: null,
            bidSubmitted: false,
            tricksWon: 0,
            score: 0,
            rascalBet: null,
            stance: null,
            stanceChosen: false,
            harryAdjusted: false,
        };
    });

    return {
        ruleVersion: RULE_VERSION,
        version: 1,
        phase: "LOBBY",
        config,
        hostPlayerId: players[0].id,
        players,
        ghost: players.length === 2 ? { seat: GHOST_SEAT, hand: [], tricksWon: 0 } : null,
        round: 0,
        totalRounds: TOTAL_ROUNDS,
        cardsDealt: 0,
        roundLeaderSeat: 0,
        drawPile: [],
        discardPile: [],
        turnSeat: null,
        trick: null,
        roundTricks: [],
        tricksCompleted: 0,
        skipFinalTrickSeats: [],
        forcedCards: {},
        peeksBySeat: {},
        bidsRevealed: false,
        pendingAbility: null,
        pendingNextLeaderSeat: null,
        lastResolution: null,
        roundScore: null,
        roundHistory: [],
        winnerSeats: null,
        winnerIds: null,
        events: [],
        appliedActionIds: [],
    };
}

function cloneResume(resume?: FirstMateContext): FirstMateContext | undefined {
    if (!resume) return undefined;
    return {
        playerId: resume.playerId,
        firstMateCardId: resume.firstMateCardId,
        remaining: resume.remaining.map((entry) => ({ ...entry })),
    };
}

function clonePrompt(prompt: AbilityPrompt): AbilityPrompt {
    switch (prompt.kind) {
        case "offer":
            return { ...prompt, resume: cloneResume(prompt.resume) };
        case "rosieLeader":
            return { ...prompt, options: [...prompt.options], resume: cloneResume(prompt.resume) };
        case "bendtDiscard":
            return {
                ...prompt,
                drawn: [...prompt.drawn],
                resume: cloneResume(prompt.resume),
            };
        case "rascalBet":
            return { ...prompt, resume: cloneResume(prompt.resume) };
        case "juanitaPeek":
            return { ...prompt, resume: cloneResume(prompt.resume) };
        case "harryBid":
            return { ...prompt, resume: cloneResume(prompt.resume) };
        case "maryTarget":
            return { ...prompt, options: [...prompt.options], resume: cloneResume(prompt.resume) };
        case "walkPlankTarget":
            return { ...prompt, options: [...prompt.options] };
        case "firstMate":
            return {
                ...prompt,
                available: prompt.available.map((entry) => ({ ...entry })),
            };
    }
}

function cloneState(state: GameState): GameState {
    const peeks: Record<number, CardId[]> = {};
    for (const key of Object.keys(state.peeksBySeat)) {
        const seat = Number(key);
        peeks[seat] = [...state.peeksBySeat[seat]];
    }
    return {
        ...state,
        config: { ...state.config },
        players: state.players.map((player) => ({ ...player, hand: [...player.hand] })),
        ghost: state.ghost ? { ...state.ghost, hand: [...state.ghost.hand] } : null,
        drawPile: [...state.drawPile],
        discardPile: [...state.discardPile],
        turnSeat: state.turnSeat,
        trick: state.trick
            ? {
                  ...state.trick,
                  plays: state.trick.plays.map((play) => ({ ...play })),
                  skippedSeats: [...state.trick.skippedSeats],
              }
            : null,
        roundTricks: [...state.roundTricks],
        skipFinalTrickSeats: [...state.skipFinalTrickSeats],
        forcedCards: { ...state.forcedCards },
        peeksBySeat: peeks,
        pendingAbility: state.pendingAbility ? clonePrompt(state.pendingAbility) : null,
        pendingNextLeaderSeat: state.pendingNextLeaderSeat,
        lastResolution: state.lastResolution,
        roundScore: state.roundScore ? [...state.roundScore] : null,
        roundHistory: [...state.roundHistory],
        winnerSeats: state.winnerSeats ? [...state.winnerSeats] : null,
        winnerIds: state.winnerIds ? [...state.winnerIds] : null,
        events: [...state.events],
        appliedActionIds: [...state.appliedActionIds],
    };
}

function startRound(state: GameState, rng: Rng): void {
    const deck = buildDeck({
        includeAdvanced: state.config.includeAdvanced,
        includeExtension: state.config.includeExtension,
        playerCount: state.players.length,
    });
    const actorSeats = getActorSeats(state);
    const handCount = actorSeats.length;
    const deal = dealRound(deck, handCount, state.round, rng);
    state.cardsDealt = deal.cardsPerPlayer;

    for (const player of state.players) {
        player.hand = [...deal.hands[player.seat]];
        player.bid = null;
        player.bidSubmitted = false;
        player.tricksWon = 0;
        player.rascalBet = null;
        player.stance = null;
        player.stanceChosen = false;
        player.harryAdjusted = false;
    }
    if (state.ghost) {
        state.ghost.hand = [...deal.hands[state.ghost.seat]];
        state.ghost.tricksWon = 0;
    }

    state.drawPile = deal.drawPile;
    state.discardPile = [];
    state.roundTricks = [];
    state.tricksCompleted = 0;
    state.trick = null;
    state.turnSeat = null;
    state.skipFinalTrickSeats = [];
    state.forcedCards = {};
    state.peeksBySeat = {};
    state.bidsRevealed = false;
    state.pendingAbility = null;
    state.pendingNextLeaderSeat = null;
    state.lastResolution = null;
    state.roundScore = null;
    state.roundLeaderSeat = (state.round - 1) % state.players.length;
    state.phase = "BIDDING";
    state.events.push({
        type: "ROUND_STARTED",
        round: state.round,
        cardsDealt: state.cardsDealt,
        roundLeaderSeat: state.roundLeaderSeat,
    });
}

function beginTricks(state: GameState): void {
    startTrick(state, state.roundLeaderSeat);
}

function buildGhostOption(state: GameState, cardId: CardId, isExtra: boolean): CardPlayOption {
    const card = getCard(cardId);
    const trick = state.trick;
    if (!trick) throw new SkullKingError("INVALID_PHASE", "Aucun pli en cours pour le fantôme.");
    const option: CardPlayOption = { cardId, isExtraVolley: isExtra };
    if (card.isTigress) {
        // Règle 2 joueurs : la Tigresse du fantôme est toujours une Fuite.
        option.tigress = "escape";
    } else if (card.isZeroFourteen) {
        // Retiré à 2 joueurs ; repli déterministe si jamais présent.
        option.zeroFourteen = 0;
    } else if (card.isWild15) {
        if (trick.demandedSuit === null) option.wildSuit = "Y";
    }
    return option;
}

function autoPlayGhost(state: GameState, isExtra: boolean): void {
    if (!state.ghost || !state.trick) {
        throw new SkullKingError("INVALID_PHASE", "Fantôme absent ou pli manquant.");
    }
    const hand = state.ghost.hand;
    if (hand.length === 0) {
        throw new SkullKingError("INVALID_PHASE", "Main du fantôme vide.");
    }
    let cardId: CardId;
    const forced = state.forcedCards[GHOST_SEAT] ?? null;
    if (!isExtra && forced && hand.includes(forced)) {
        cardId = forced;
    } else {
        cardId = hand[hand.length - 1];
    }
    const option = buildGhostOption(state, cardId, isExtra);
    performPlay(state, GHOST_SEAT, option);
}

function updateTrickSuitState(trick: TrickState, card: ReturnType<typeof getCard>, option: CardPlayOption): void {
    const hadPlays = trick.plays.length > 0;
    const isWild15 = card.isWild15;
    const isNumberLike = card.kind === "number" || isWild15;
    const isDefer = card.deferSuit || (card.isTigress && option.tigress === "escape");

    let effectiveSuit: Suit | null = null;
    if (card.kind === "number") {
        effectiveSuit = card.suit;
    } else if (isWild15) {
        if (trick.demandedSuit === null) effectiveSuit = option.wildSuit ?? null;
        else if (trick.demandedSuit === "K") effectiveSuit = null;
        else effectiveSuit = trick.demandedSuit;
    }

    if (!hadPlays) {
        if (isNumberLike && effectiveSuit !== null) {
            trick.demandedSuit = effectiveSuit;
            trick.suitOpen = false;
            trick.suitLockedFree = false;
        } else if (isNumberLike) {
            trick.demandedSuit = null;
            trick.suitOpen = false;
            trick.suitLockedFree = true;
        } else if (isDefer) {
            trick.demandedSuit = null;
            trick.suitOpen = true;
            trick.suitLockedFree = false;
        } else {
            trick.demandedSuit = null;
            trick.suitOpen = false;
            trick.suitLockedFree = true;
        }
        return;
    }

    if (trick.suitOpen) {
        if (isNumberLike && effectiveSuit !== null) {
            trick.demandedSuit = effectiveSuit;
            trick.suitOpen = false;
        } else if (isNumberLike) {
            trick.demandedSuit = null;
            trick.suitOpen = false;
            trick.suitLockedFree = true;
        } else if (isDefer) {
            // La couleur reste déférée au joueur suivant.
        } else {
            // Décision §1.10 : un personnage/créature après ouverture verrouille « aucune couleur ».
            trick.demandedSuit = null;
            trick.suitOpen = false;
            trick.suitLockedFree = true;
        }
    }
    // Sinon (couleur établie ou pli libre), Kraken/Baleine/Raie et spéciales ne changent rien.
}

function performPlay(state: GameState, seat: number, option: CardPlayOption): void {
    const trick = state.trick;
    if (!trick) throw new SkullKingError("INVALID_PHASE", "Aucun pli en cours.");
    const card = getCard(option.cardId);

    if (isGhostSeat(state, seat)) {
        const hand = state.ghost!.hand;
        const idx = hand.indexOf(option.cardId);
        if (idx < 0) throw new SkullKingError("CARD_NOT_IN_HAND", "Carte absente de la main du fantôme.");
        hand.splice(idx, 1);
    } else {
        const player = getPlayerBySeat(state, seat);
        if (!player) throw new SkullKingError("INVALID_TARGET", "Siège inconnu.");
        const idx = player.hand.indexOf(option.cardId);
        if (idx < 0) throw new SkullKingError("CARD_NOT_IN_HAND", "Carte absente de la main.");
        player.hand.splice(idx, 1);
    }

    if (state.forcedCards[seat] === option.cardId) {
        delete state.forcedCards[seat];
    }

    const play: TrickPlay = {
        seat,
        cardId: option.cardId,
        isExtraVolley: option.isExtraVolley,
    };
    if (option.tigress !== undefined) play.tigress = option.tigress;
    if (option.zeroFourteen !== undefined) play.zeroFourteen = option.zeroFourteen;
    if (option.wildSuit !== undefined) play.wildSuit = option.wildSuit;

    updateTrickSuitState(trick, card, option);

    if (card.id === "X_LAST_VOLLEY" && !option.isExtraVolley) {
        trick.volleyOwnerSeat = seat;
        if (trick.index < state.cardsDealt - 1 && !state.skipFinalTrickSeats.includes(seat)) {
            state.skipFinalTrickSeats.push(seat);
        }
    }
    if (option.isExtraVolley) {
        trick.extraVolleyDone = true;
        trick.extraVolleySeat = null;
    }

    trick.plays.push(play);
    state.events.push({
        type: "CARD_PLAYED",
        seat,
        cardId: play.cardId,
        tigress: play.tigress,
        zeroFourteen: play.zeroFourteen,
        wildSuit: play.wildSuit,
        isExtraVolley: play.isExtraVolley,
    });

    advanceTrick(state);
}

function advanceTrick(state: GameState): void {
    const trick = state.trick;
    if (!trick) throw new SkullKingError("INVALID_PHASE", "Aucun pli en cours.");
    const order = getTrickOrder(state, trick.leaderSeat, trick.index);
    const normalSeats = new Set(
        trick.plays.filter((play) => !play.isExtraVolley).map((play) => play.seat),
    );
    const nextSeat = order.find((seat) => !normalSeats.has(seat));
    if (nextSeat !== undefined) {
        if (isGhostSeat(state, nextSeat)) {
            autoPlayGhost(state, false);
        } else {
            state.turnSeat = nextSeat;
            state.phase = "TRICK_PLAY";
        }
        return;
    }

    // Tous les acteurs requis ont joué : carte supplémentaire éventuelle de Dernière Salve.
    if (trick.volleyOwnerSeat !== null && !trick.extraVolleyDone) {
        const volleySeat = trick.volleyOwnerSeat;
        const hand = getHandForSeat(state, volleySeat);
        if (hand && hand.length > 0) {
            if (isGhostSeat(state, volleySeat)) {
                autoPlayGhost(state, true);
                return;
            }
            trick.extraVolleySeat = volleySeat;
            state.turnSeat = volleySeat;
            state.phase = "TRICK_PLAY";
            return;
        }
        // Dernière carte en main au dernier pli : pas de carte supplémentaire.
        trick.extraVolleyDone = true;
        trick.extraVolleySeat = null;
    }

    state.phase = "TRICK_RESOLVE";
    state.turnSeat = null;
}

function startTrick(state: GameState, leaderSeat: number): void {
    state.phase = "TRICK_PLAY";
    const trickIndex = state.tricksCompleted;
    const isFinalTrick = trickIndex === state.cardsDealt - 1;
    const skippedSeats = isFinalTrick ? [...state.skipFinalTrickSeats] : [];
    const trick: TrickState = {
        index: trickIndex,
        leaderSeat,
        plays: [],
        demandedSuit: null,
        suitOpen: false,
        suitLockedFree: false,
        volleyOwnerSeat: null,
        extraVolleySeat: null,
        extraVolleyDone: false,
        skippedSeats,
        plankPrompted: false,
        plankTargetCardId: null,
    };
    state.trick = trick;
    const order = getTrickOrder(state, leaderSeat, trickIndex);
    if (order.length === 0) {
        throw new SkullKingError("INVALID_PHASE", "Aucun acteur requis pour ce pli.");
    }
    const first = order[0];
    state.turnSeat = first;
    if (isGhostSeat(state, first)) {
        autoPlayGhost(state, false);
    }
}

function rosieLeaderOptions(state: GameState): number[] {
    const seats = getActorSeats(state);
    const nextTrickIndex = state.tricksCompleted;
    if (nextTrickIndex === state.cardsDealt - 1) {
        return seats.filter((seat) => !state.skipFinalTrickSeats.includes(seat));
    }
    return seats;
}

function maryTargetOptions(state: GameState): number[] {
    const seats = getActorSeats(state).filter((seat) => {
        const hand = getHandForSeat(state, seat);
        return hand !== null && hand.length > 0;
    });
    const nextTrickIndex = state.tricksCompleted;
    if (nextTrickIndex === state.cardsDealt - 1) {
        return seats.filter((seat) => !state.skipFinalTrickSeats.includes(seat));
    }
    return seats;
}

function canUsePower(state: GameState, player: PlayerState, power: PiratePower): boolean {
    const isLastTrick = state.tricksCompleted >= state.cardsDealt;
    if (isLastTrick && power !== "harry") return false;
    switch (power) {
        case "rosie":
            return rosieLeaderOptions(state).length > 0;
        case "bendt":
            // Décision SigilOS : Bendt exige 2 cartes réellement disponibles dans la
            // pioche non distribuée pour garantir « 2 pour 2 » (main nette inchangée)
            // et ne jamais laisser un joueur sans carte pour le dernier pli.
            return state.drawPile.length >= 2;
        case "rascal":
        case "juanita":
        case "harry":
            return true;
        case "mary":
            return maryTargetOptions(state).length > 0;
        default:
            return false;
    }
}

function buildAbilityPrompt(state: GameState, record: TrickRecord): AbilityPrompt | null {
    const winnerSeat = record.winnerSeat;
    if (winnerSeat === null || isGhostSeat(state, winnerSeat)) return null;
    if (record.winningPlayIndex === null) return null;
    const winnerPlay = record.plays[record.winningPlayIndex];
    if (!winnerPlay) return null;
    const player = getPlayerBySeat(state, winnerSeat);
    if (!player) return null;
    const card = getCard(winnerPlay.cardId);

    if (card.copiesPiratePowers) {
        // Second / First Mate : copie les pouvoirs des Pirates capturés (hors Tigresse).
        const available: CopiedPower[] = [];
        for (const play of record.plays) {
            if (play.removed !== null) continue;
            const capturedCard = getCard(play.cardId);
            if (!capturedCard.isPirate || !capturedCard.power) continue;
            if (capturedCard.baseDeck === "base" && !state.config.piratePowers) continue;
            if (capturedCard.baseDeck === "extension" && !state.config.includeExtension) continue;
            if (!canUsePower(state, player, capturedCard.power)) continue;
            available.push({ cardId: play.cardId, power: capturedCard.power });
        }
        if (available.length === 0) return null;
        return {
            kind: "firstMate",
            playerId: winnerSeat,
            sourceCardId: card.id,
            available,
        };
    }

    if (!card.power) return null;
    if (card.baseDeck === "base" && !state.config.piratePowers) return null;
    if (card.baseDeck === "extension" && card.power === "mary" && !state.config.includeExtension) {
        return null;
    }
    if (!canUsePower(state, player, card.power)) return null;
    return { kind: "offer", playerId: winnerSeat, sourceCardId: card.id, power: card.power };
}

function openPowerPrompt(
    state: GameState,
    seat: number,
    power: PiratePower,
    sourceCardId: CardId,
    resume?: FirstMateContext,
): void {
    const player = getPlayerBySeat(state, seat);
    if (!player) throw new SkullKingError("INVALID_TARGET", "Joueur inconnu pour le pouvoir.");
    state.phase = "ABILITY_PENDING";
    state.events.push({ type: "POWER_USED", seat, power });

    switch (power) {
        case "rosie": {
            const options = rosieLeaderOptions(state);
            if (options.length === 0) throw new SkullKingError("INVALID_ABILITY", "Aucun joueur à désigner.");
            state.pendingAbility = {
                kind: "rosieLeader",
                playerId: seat,
                sourceCardId,
                options,
                resume,
            };
            return;
        }
        case "bendt": {
            const drawn: CardId[] = [];
            for (let i = 0; i < 2 && state.drawPile.length > 0; i++) {
                const cardId = state.drawPile.pop();
                if (cardId !== undefined) {
                    drawn.push(cardId);
                    player.hand.push(cardId);
                }
            }
            if (player.hand.length < 2) {
                throw new SkullKingError("INVALID_ABILITY", "Bendt ne peut pas défausser 2 cartes.");
            }
            state.pendingAbility = {
                kind: "bendtDiscard",
                playerId: seat,
                sourceCardId,
                drawn,
                mustDiscard: 2,
                resume,
            };
            return;
        }
        case "rascal":
            state.pendingAbility = {
                kind: "rascalBet",
                playerId: seat,
                sourceCardId,
                resume,
            };
            return;
        case "juanita":
            state.pendingAbility = {
                kind: "juanitaPeek",
                playerId: seat,
                sourceCardId,
                resume,
            };
            return;
        case "harry":
            if (player.bid === null) throw new SkullKingError("INVALID_BID", "Mise manquante pour Harry.");
            state.pendingAbility = {
                kind: "harryBid",
                playerId: seat,
                sourceCardId,
                resume,
            };
            return;
        case "mary": {
            const options = maryTargetOptions(state);
            if (options.length === 0) throw new SkullKingError("INVALID_ABILITY", "Aucune cible pour Mary.");
            state.pendingAbility = {
                kind: "maryTarget",
                playerId: seat,
                sourceCardId,
                options,
                resume,
            };
            return;
        }
    }
}

function completeAbility(state: GameState, resume: FirstMateContext | undefined): void {
    state.pendingAbility = null;
    if (resume && resume.remaining.length > 0) {
        const source = getPlayerBySeat(state, resume.playerId);
        if (!source) throw new SkullKingError("INVALID_TARGET", "Joueur inconnu pour le Second.");
        state.pendingAbility = {
            kind: "firstMate",
            playerId: resume.playerId,
            sourceCardId: resume.firstMateCardId,
            available: resume.remaining.map((entry) => ({ ...entry })),
        };
        state.phase = "ABILITY_PENDING";
        return;
    }
    finishTrickAndAdvance(state);
}

function finishTrickAndAdvance(state: GameState): void {
    state.pendingAbility = null;
    if (state.tricksCompleted >= state.cardsDealt) {
        const breakdowns: RoundScoreBreakdown[] = computeRoundScores(state);
        for (const breakdown of breakdowns) {
            const player = getPlayerBySeat(state, breakdown.seat);
            if (player) player.score += breakdown.total;
        }
        state.roundScore = breakdowns;
        state.roundHistory.push({
            round: state.round,
            cardsDealt: state.cardsDealt,
            scores: breakdowns,
        });
        state.events.push({ type: "ROUND_SCORED", round: state.round });
        state.phase = "ROUND_SCORING";
        state.turnSeat = null;
        state.pendingNextLeaderSeat = null;
        return;
    }
    const leader = state.pendingNextLeaderSeat;
    if (leader === null) {
        throw new SkullKingError("INVALID_PHASE", "Entameur suivant manquant.");
    }
    state.pendingNextLeaderSeat = null;
    startTrick(state, leader);
}

function finalizeTrickResolution(state: GameState): void {
    const trick = state.trick;
    if (!trick) throw new SkullKingError("TRICK_NOT_READY", "Aucun pli à résoudre.");
    const result = resolveTrick({
        plays: trick.plays,
        demandedSuit: trick.demandedSuit,
        plankTargetCardId: trick.plankTargetCardId,
    });
    const record: TrickRecord = {
        trickIndex: trick.index,
        leaderSeat: trick.leaderSeat,
        plays: result.plays,
        winnerSeat: result.winnerSeat,
        winningPlayIndex: result.winningPlayIndex,
        destroyed: result.destroyed,
        discarded: result.discarded,
        nextLeaderSeat: result.nextLeaderSeat,
        davySeat: result.davySeat,
        davyDestroyedCardIds: result.davyDestroyedCardIds,
        removedPirateCardIds: result.removedPirateCardIds,
        activeCreature: result.activeCreature,
        lootAlliances: result.lootAlliances,
        volleyOwnerSeat: trick.volleyOwnerSeat,
    };

    if (result.winnerSeat !== null) {
        if (isGhostSeat(state, result.winnerSeat)) {
            state.ghost!.tricksWon += 1;
        } else {
            const winner = getPlayerBySeat(state, result.winnerSeat);
            if (!winner) throw new SkullKingError("INVALID_TARGET", "Gagnant du pli inconnu.");
            winner.tricksWon += 1;
        }
    }

    state.roundTricks.push(record);
    state.tricksCompleted = state.roundTricks.length;
    state.lastResolution = record;
    state.pendingNextLeaderSeat = result.nextLeaderSeat;
    state.trick = null;
    state.turnSeat = null;
    state.forcedCards = {};
    state.events.push({
        type: "TRICK_RESOLVED",
        trickIndex: record.trickIndex,
        winnerSeat: record.winnerSeat,
        destroyed: record.destroyed,
        discarded: record.discarded,
    });

    const prompt = buildAbilityPrompt(state, record);
    if (prompt) {
        state.pendingAbility = prompt;
        state.phase = "ABILITY_PENDING";
        return;
    }
    state.pendingAbility = null;
    finishTrickAndAdvance(state);
}

function beginResolveTrick(state: GameState): void {
    const trick = state.trick;
    if (!trick) throw new SkullKingError("TRICK_NOT_READY", "Aucun pli à résoudre.");
    const walkPlankPlay = trick.plays.find((play) => play.cardId === "X_WALK_PLANK") ?? null;
    if (walkPlankPlay && !trick.plankPrompted) {
        const options = trick.plays
            .filter((play) => getCard(play.cardId).isStandardPirate)
            .map((play) => play.cardId);
        trick.plankPrompted = true;
        if (options.length > 0) {
            state.phase = "ABILITY_PENDING";
            state.pendingAbility = {
                kind: "walkPlankTarget",
                playerId: walkPlankPlay.seat,
                sourceCardId: "X_WALK_PLANK",
                options,
            };
            state.turnSeat = null;
            return;
        }
    }
    finalizeTrickResolution(state);
}

function assertKnownCard(cardId: unknown): CardId {
    if (typeof cardId !== "string" || cardId.length === 0) {
        throw new SkullKingError("INVALID_CARD", "Identifiant de carte invalide.");
    }
    try {
        getCard(cardId);
    } catch {
        throw new SkullKingError("INVALID_CARD", `Carte inconnue : ${cardId}.`);
    }
    return cardId;
}

function isStance(value: unknown): value is Stance {
    return value === "grapeshot" || value === "cannonball";
}

function applyActionInternal(state: GameState, action: SkullKingAction, rng: Rng): void {
    switch (action.type) {
        case "START_GAME": {
            if (state.phase !== "LOBBY") {
                throw new SkullKingError("INVALID_PHASE", "La partie a déjà démarré.");
            }
            if (action.playerId !== state.hostPlayerId) {
                throw new SkullKingError("NOT_HOST", "Seul l'hôte démarre la partie.");
            }
            state.round = 1;
            state.events.push({ type: "GAME_STARTED", round: 1 });
            startRound(state, rng);
            return;
        }

        case "SUBMIT_BID": {
            if (state.phase !== "BIDDING") {
                throw new SkullKingError("INVALID_PHASE", "Les mises ne sont pas ouvertes.");
            }
            const player = getPlayerById(state, action.playerId)!;
            if (!Number.isInteger(action.bid) || action.bid < 0 || action.bid > state.cardsDealt) {
                throw new SkullKingError(
                    "INVALID_BID",
                    `Mise invalide : entier 0..${state.cardsDealt} attendu.`,
                );
            }
            if (player.bidSubmitted) {
                throw new SkullKingError("ALREADY_BID", "Ce joueur a déjà misé.");
            }
            player.bid = action.bid;
            player.bidSubmitted = true;
            state.events.push({ type: "BID_SUBMITTED", seat: player.seat });
            if (state.players.every((p) => p.bidSubmitted)) {
                state.bidsRevealed = true;
                state.phase = "BID_REVEAL";
                state.events.push({
                    type: "BIDS_REVEALED",
                    bids: state.players
                        .map((p) => ({ seat: p.seat, bid: p.bid ?? 0 }))
                        .sort((a, b) => a.seat - b.seat),
                });
            }
            return;
        }

        case "CHOOSE_STANCE": {
            if (state.phase !== "BID_REVEAL") {
                throw new SkullKingError("INVALID_PHASE", "Choix Grapeshot/Cannonball hors révélation des mises.");
            }
            if (state.config.scoringMode !== "rascal" || !state.config.cannonball) {
                throw new SkullKingError("INVALID_PHASE", "Variante Cannonball désactivée.");
            }
            const player = getPlayerById(state, action.playerId)!;
            if (!isStance(action.stance)) {
                throw new SkullKingError("INVALID_STANCE", "Stance invalide.");
            }
            if (player.stanceChosen) {
                throw new SkullKingError("INVALID_STANCE", "Stance déjà choisie.");
            }
            player.stance = action.stance;
            player.stanceChosen = true;
            state.events.push({ type: "STANCE_CHOSEN", seat: player.seat, stance: action.stance });
            if (state.players.every((p) => p.stanceChosen)) {
                beginTricks(state);
            }
            return;
        }

        case "BEGIN_TRICKS": {
            if (state.phase !== "BID_REVEAL") {
                throw new SkullKingError("INVALID_PHASE", "Les plis ne peuvent pas encore commencer.");
            }
            if (state.config.scoringMode === "rascal" && state.config.cannonball) {
                throw new SkullKingError("INVALID_PHASE", "Chaque joueur doit d'abord choisir sa stance.");
            }
            beginTricks(state);
            return;
        }

        case "PLAY_CARD": {
            if (state.phase !== "TRICK_PLAY") {
                throw new SkullKingError("INVALID_PHASE", "Aucun pli jouable dans cette phase.");
            }
            const player = getPlayerById(state, action.playerId)!;
            if (state.turnSeat !== player.seat) {
                throw new SkullKingError("NOT_YOUR_TURN", "Ce n'est pas le tour de ce joueur.");
            }
            const cardId = assertKnownCard(action.cardId);
            if (!player.hand.includes(cardId)) {
                throw new SkullKingError("CARD_NOT_IN_HAND", "Cette carte n'est pas dans la main.");
            }
            if (action.tigress !== undefined && action.tigress !== "pirate" && action.tigress !== "escape") {
                throw new SkullKingError("INVALID_DECLARATION", "Déclaration de Tigresse invalide.");
            }
            if (action.zeroFourteen !== undefined && action.zeroFourteen !== 0 && action.zeroFourteen !== 14) {
                throw new SkullKingError("INVALID_DECLARATION", "Déclaration 0/14 invalide.");
            }
            if (
                action.wildSuit !== undefined &&
                action.wildSuit !== "G" &&
                action.wildSuit !== "Y" &&
                action.wildSuit !== "B"
            ) {
                throw new SkullKingError("INVALID_DECLARATION", "Couleur du 15 joker invalide (jamais noir).");
            }

            const options = getPlayableOptionsForSeat(state, player.seat);
            const matched = options.find((option) => optionMatchesAction(option, action));
            if (!matched) {
                const cardOption = options.find((option) => option.cardId === cardId);
                if (!cardOption) {
                    throw new SkullKingError(
                        "ILLEGAL_CARD",
                        "Carte illégale (couleur demandée, carte forcée ou tour invalide).",
                    );
                }
                const missing =
                    (cardOption.tigress !== undefined && action.tigress === undefined) ||
                    (cardOption.zeroFourteen !== undefined && action.zeroFourteen === undefined) ||
                    (cardOption.wildSuit !== undefined && action.wildSuit === undefined);
                throw new SkullKingError(
                    missing ? "MISSING_DECLARATION" : "INVALID_DECLARATION",
                    "Déclaration manquante ou incompatible avec la carte.",
                );
            }
            performPlay(state, player.seat, matched);
            return;
        }

        case "RESOLVE_TRICK": {
            if (state.phase !== "TRICK_RESOLVE") {
                throw new SkullKingError("INVALID_PHASE", "Aucun pli en attente de résolution.");
            }
            beginResolveTrick(state);
            return;
        }

        case "CHOOSE_WALK_PLANK_TARGET": {
            if (state.phase !== "ABILITY_PENDING" || !state.pendingAbility) {
                throw new SkullKingError("INVALID_PHASE", "Aucune capacité en attente.");
            }
            const prompt = state.pendingAbility;
            const player = getPlayerById(state, action.playerId)!;
            if (prompt.kind !== "walkPlankTarget") {
                throw new SkullKingError("INVALID_ABILITY", "Ce n'est pas un choix de cible de Planche.");
            }
            if (prompt.playerId !== player.seat) {
                throw new SkullKingError("PENDING_ABILITY_MISMATCH", "Ce n'est pas votre capacité.");
            }
            if (!prompt.options.includes(action.cardId)) {
                throw new SkullKingError("INVALID_TARGET", "Cible de Planche invalide.");
            }
            const trick = state.trick;
            if (!trick) throw new SkullKingError("TRICK_NOT_READY", "Pli manquant pour la Planche.");
            trick.plankTargetCardId = action.cardId;
            state.pendingAbility = null;
            finalizeTrickResolution(state);
            return;
        }

        case "ABILITY_USE": {
            if (state.phase !== "ABILITY_PENDING" || !state.pendingAbility) {
                throw new SkullKingError("INVALID_PHASE", "Aucune capacité en attente.");
            }
            const player = getPlayerById(state, action.playerId)!;
            const prompt = state.pendingAbility;
            if (prompt.playerId !== player.seat) {
                throw new SkullKingError("PENDING_ABILITY_MISMATCH", "Ce n'est pas votre capacité.");
            }
            if (prompt.kind === "offer") {
                if (action.power !== undefined && action.power !== prompt.power) {
                    throw new SkullKingError("INVALID_ABILITY", "Pouvoir incompatible avec l'offre.");
                }
                openPowerPrompt(state, player.seat, prompt.power, prompt.sourceCardId, prompt.resume);
                return;
            }
            if (prompt.kind === "firstMate") {
                if (action.power === undefined) {
                    throw new SkullKingError("INVALID_ABILITY", "Pouvoir copié à choisir pour le Second.");
                }
                const idx = prompt.available.findIndex((entry) => entry.power === action.power);
                if (idx < 0) {
                    throw new SkullKingError("INVALID_ABILITY", "Pouvoir copié indisponible.");
                }
                const entry = prompt.available[idx];
                const remaining = [
                    ...prompt.available.slice(0, idx),
                    ...prompt.available.slice(idx + 1),
                ];
                const resume: FirstMateContext = {
                    playerId: prompt.playerId,
                    firstMateCardId: prompt.sourceCardId,
                    remaining,
                };
                openPowerPrompt(state, player.seat, entry.power, entry.cardId, resume);
                return;
            }
            throw new SkullKingError("INVALID_ABILITY", "Cette capacité n'accepte pas ABILITY_USE.");
        }

        case "ABILITY_SKIP": {
            if (state.phase !== "ABILITY_PENDING" || !state.pendingAbility) {
                throw new SkullKingError("INVALID_PHASE", "Aucune capacité en attente.");
            }
            const player = getPlayerById(state, action.playerId)!;
            const prompt = state.pendingAbility;
            if (prompt.playerId !== player.seat) {
                throw new SkullKingError("PENDING_ABILITY_MISMATCH", "Ce n'est pas votre capacité.");
            }
            if (prompt.kind !== "offer" && prompt.kind !== "firstMate") {
                throw new SkullKingError("INVALID_ABILITY", "Cette étape de capacité ne peut pas être ignorée.");
            }
            state.events.push({ type: "POWER_DECLINED", seat: player.seat });
            state.pendingAbility = null;
            finishTrickAndAdvance(state);
            return;
        }

        case "ABILITY_CHOOSE_LEADER": {
            if (state.phase !== "ABILITY_PENDING" || !state.pendingAbility) {
                throw new SkullKingError("INVALID_PHASE", "Aucune capacité en attente.");
            }
            const player = getPlayerById(state, action.playerId)!;
            const prompt = state.pendingAbility;
            if (prompt.kind !== "rosieLeader") {
                throw new SkullKingError("INVALID_ABILITY", "Capacité Rosie attendue.");
            }
            if (prompt.playerId !== player.seat) {
                throw new SkullKingError("PENDING_ABILITY_MISMATCH", "Ce n'est pas votre capacité.");
            }
            if (!Number.isInteger(action.targetSeat) || !prompt.options.includes(action.targetSeat)) {
                throw new SkullKingError("INVALID_TARGET", "Entameur désigné invalide.");
            }
            state.pendingNextLeaderSeat = action.targetSeat;
            completeAbility(state, prompt.resume);
            return;
        }

        case "ABILITY_EXCHANGE": {
            if (state.phase !== "ABILITY_PENDING" || !state.pendingAbility) {
                throw new SkullKingError("INVALID_PHASE", "Aucune capacité en attente.");
            }
            const player = getPlayerById(state, action.playerId)!;
            const prompt = state.pendingAbility;
            if (prompt.kind !== "bendtDiscard") {
                throw new SkullKingError("INVALID_ABILITY", "Défausse Bendt attendue.");
            }
            if (prompt.playerId !== player.seat) {
                throw new SkullKingError("PENDING_ABILITY_MISMATCH", "Ce n'est pas votre capacité.");
            }
            if (
                !Array.isArray(action.discardCardIds) ||
                action.discardCardIds.length !== prompt.mustDiscard
            ) {
                throw new SkullKingError(
                    "INVALID_DISCARD",
                    `${prompt.mustDiscard} cartes distinctes à défausser.`,
                );
            }
            const unique = new Set(action.discardCardIds);
            if (unique.size !== action.discardCardIds.length) {
                throw new SkullKingError("INVALID_DISCARD", "Cartes de défausse en double.");
            }
            for (const cardId of action.discardCardIds) {
                if (!player.hand.includes(cardId)) {
                    throw new SkullKingError("INVALID_DISCARD", "Carte à défausser absente de la main.");
                }
            }
            for (const cardId of action.discardCardIds) {
                const idx = player.hand.indexOf(cardId);
                player.hand.splice(idx, 1);
                state.discardPile.push(cardId);
            }
            completeAbility(state, prompt.resume);
            return;
        }

        case "ABILITY_SIDE_BET": {
            if (state.phase !== "ABILITY_PENDING" || !state.pendingAbility) {
                throw new SkullKingError("INVALID_PHASE", "Aucune capacité en attente.");
            }
            const player = getPlayerById(state, action.playerId)!;
            const prompt = state.pendingAbility;
            if (prompt.kind !== "rascalBet") {
                throw new SkullKingError("INVALID_ABILITY", "Pari de Rascal attendu.");
            }
            if (prompt.playerId !== player.seat) {
                throw new SkullKingError("PENDING_ABILITY_MISMATCH", "Ce n'est pas votre capacité.");
            }
            if (action.amount !== 0 && action.amount !== 10 && action.amount !== 20) {
                throw new SkullKingError("INVALID_BET", "Pari Rascal invalide (0, 10 ou 20).");
            }
            player.rascalBet = action.amount;
            completeAbility(state, prompt.resume);
            return;
        }

        case "ABILITY_PEEK": {
            if (state.phase !== "ABILITY_PENDING" || !state.pendingAbility) {
                throw new SkullKingError("INVALID_PHASE", "Aucune capacité en attente.");
            }
            const player = getPlayerById(state, action.playerId)!;
            const prompt = state.pendingAbility;
            if (prompt.kind !== "juanitaPeek") {
                throw new SkullKingError("INVALID_ABILITY", "Regard de Juanita attendu.");
            }
            if (prompt.playerId !== player.seat) {
                throw new SkullKingError("PENDING_ABILITY_MISMATCH", "Ce n'est pas votre capacité.");
            }
            state.peeksBySeat[player.seat] = [...state.drawPile];
            state.events.push({ type: "PEEKED", seat: player.seat });
            completeAbility(state, prompt.resume);
            return;
        }

        case "ABILITY_ADJUST_BID": {
            if (state.phase !== "ABILITY_PENDING" || !state.pendingAbility) {
                throw new SkullKingError("INVALID_PHASE", "Aucune capacité en attente.");
            }
            const player = getPlayerById(state, action.playerId)!;
            const prompt = state.pendingAbility;
            if (prompt.kind !== "harryBid") {
                throw new SkullKingError("INVALID_ABILITY", "Ajustement de mise de Harry attendu.");
            }
            if (prompt.playerId !== player.seat) {
                throw new SkullKingError("PENDING_ABILITY_MISMATCH", "Ce n'est pas votre capacité.");
            }
            if (action.delta !== -1 && action.delta !== 0 && action.delta !== 1) {
                throw new SkullKingError("INVALID_BID_ADJUST", "Ajustement Harry invalide (-1, 0 ou +1).");
            }
            if (player.bid === null) {
                throw new SkullKingError("INVALID_BID", "Mise manquante pour Harry.");
            }
            const newBid = player.bid + action.delta;
            if (newBid < 0 || newBid > state.cardsDealt) {
                throw new SkullKingError("INVALID_BID_ADJUST", "Mise ajustée hors 0..cartes distribuées.");
            }
            player.bid = newBid;
            if (action.delta !== 0) player.harryAdjusted = true;
            completeAbility(state, prompt.resume);
            return;
        }

        case "ABILITY_FORCE_CARD": {
            if (state.phase !== "ABILITY_PENDING" || !state.pendingAbility) {
                throw new SkullKingError("INVALID_PHASE", "Aucune capacité en attente.");
            }
            const player = getPlayerById(state, action.playerId)!;
            const prompt = state.pendingAbility;
            if (prompt.kind !== "maryTarget") {
                throw new SkullKingError("INVALID_ABILITY", "Choix de cible Mary Thorne attendu.");
            }
            if (prompt.playerId !== player.seat) {
                throw new SkullKingError("PENDING_ABILITY_MISMATCH", "Ce n'est pas votre capacité.");
            }
            if (!Number.isInteger(action.targetSeat) || !prompt.options.includes(action.targetSeat)) {
                throw new SkullKingError("INVALID_TARGET", "Cible de Mary Thorne invalide.");
            }
            const hand = getHandForSeat(state, action.targetSeat);
            if (!hand || hand.length === 0) {
                throw new SkullKingError("INVALID_TARGET", "Cible sans carte en main.");
            }
            const index = rng.nextInt(hand.length);
            state.forcedCards[action.targetSeat] = hand[index];
            state.events.push({ type: "FORCED_CARD_SET", targetSeat: action.targetSeat });
            completeAbility(state, prompt.resume);
            return;
        }

        case "CONTINUE_ROUND": {
            if (state.phase !== "ROUND_SCORING") {
                throw new SkullKingError("INVALID_PHASE", "La manche n'est pas en scoring.");
            }
            if (state.round >= state.totalRounds) {
                const maxScore = Math.max(...state.players.map((p) => p.score));
                const leaders = state.players.filter((p) => p.score === maxScore);
                const extraRoundsPlayed = state.round - TOTAL_ROUNDS;
                const tiebreakAllowed =
                    leaders.length > 1 && extraRoundsPlayed < MAX_TIEBREAK_ROUNDS;
                if (tiebreakAllowed) {
                    // Livret FR : en cas d'égalité au sommet, jouer une manche de
                    // départage (même distribution que la manche 10) jusqu'à
                    // départager, plafonnée à MAX_TIEBREAK_ROUNDS pour éviter
                    // une boucle infinie (puis victoire partagée).
                    state.round += 1;
                    state.totalRounds = state.round;
                    startRound(state, rng);
                    return;
                }
                state.winnerSeats = leaders.map((p) => p.seat);
                state.winnerIds = leaders.map((p) => p.id);
                state.phase = "GAME_END";
                state.events.push({ type: "GAME_ENDED", winnerSeats: [...state.winnerSeats] });
                return;
            }
            state.round += 1;
            startRound(state, rng);
            return;
        }

        case "REMATCH": {
            if (state.phase !== "GAME_END") {
                throw new SkullKingError("INVALID_PHASE", "Rejouer n'est possible qu'en fin de partie.");
            }
            if (action.playerId !== state.hostPlayerId) {
                throw new SkullKingError("NOT_HOST", "Seul l'hôte relance une partie.");
            }
            for (const player of state.players) {
                player.hand = [];
                player.bid = null;
                player.bidSubmitted = false;
                player.tricksWon = 0;
                player.score = 0;
                player.rascalBet = null;
                player.stance = null;
                player.stanceChosen = false;
                player.harryAdjusted = false;
            }
            if (state.ghost) {
                state.ghost.hand = [];
                state.ghost.tricksWon = 0;
            }
            state.round = 0;
            state.totalRounds = TOTAL_ROUNDS;
            state.cardsDealt = 0;
            state.roundLeaderSeat = 0;
            state.drawPile = [];
            state.discardPile = [];
            state.turnSeat = null;
            state.trick = null;
            state.roundTricks = [];
            state.tricksCompleted = 0;
            state.skipFinalTrickSeats = [];
            state.forcedCards = {};
            state.peeksBySeat = {};
            state.bidsRevealed = false;
            state.pendingAbility = null;
            state.pendingNextLeaderSeat = null;
            state.lastResolution = null;
            state.roundScore = null;
            state.roundHistory = [];
            state.winnerSeats = null;
            state.winnerIds = null;
            state.phase = "LOBBY";
            state.events.push({ type: "REMATCH_STARTED" });
            return;
        }

        case "ABORT": {
            if (state.phase === "GAME_END" || state.phase === "ABORTED") {
                throw new SkullKingError("GAME_OVER", "La partie est déjà terminée.");
            }
            state.phase = "ABORTED";
            state.turnSeat = null;
            state.pendingAbility = null;
            state.events.push({ type: "GAME_ABORTED" });
            return;
        }

        default: {
            throw new SkullKingError("INVALID_ACTION", "Action inconnue.");
        }
    }
}

/**
 * Applique une action et retourne un nouvel état immuable.
 * - `state.version` augmente de 1 à chaque action appliquée.
 * - Un `actionId` déjà appliqué est un no-op (retourne l'état tel quel, sans
 *   incrément de version, même si `expectedVersion` est périmé).
 * - Toute action illégale lève `SkullKingError` sans muter l'état d'entrée.
 */
export function applyAction(
    state: GameState,
    action: SkullKingAction,
    rngInput: RngInput,
): GameState {
    if (!action || typeof action !== "object" || typeof action.type !== "string") {
        throw new SkullKingError("INVALID_ACTION", "Action invalide.");
    }
    if (typeof action.playerId !== "string" || action.playerId.length === 0) {
        throw new SkullKingError("INVALID_ACTION", "Action sans joueur.");
    }
    if (action.actionId !== undefined) {
        if (typeof action.actionId !== "string" || action.actionId.length === 0 || action.actionId.length > 64) {
            throw new SkullKingError("INVALID_ACTION", "actionId invalide (1..64 caractères).");
        }
        if (state.appliedActionIds.includes(action.actionId)) {
            return state;
        }
    }
    if (action.expectedVersion !== undefined) {
        if (!Number.isInteger(action.expectedVersion)) {
            throw new SkullKingError("INVALID_ACTION", "expectedVersion invalide.");
        }
        if (action.expectedVersion !== state.version) {
            throw new SkullKingError(
                "STALE_VERSION",
                `Version attendue ${action.expectedVersion}, version réelle ${state.version}.`,
            );
        }
    }

    const rng = normalizeRng(rngInput);
    const actor = getPlayerById(state, action.playerId);
    if (!actor) {
        throw new SkullKingError("PLAYER_NOT_FOUND", "Joueur inconnu.");
    }

    const next = cloneState(state);
    applyActionInternal(next, action, rng);
    next.version = state.version + 1;
    if (action.actionId !== undefined) {
        next.appliedActionIds.push(action.actionId);
    }
    return next;
}
