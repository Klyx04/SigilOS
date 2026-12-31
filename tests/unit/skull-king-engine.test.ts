import { describe, expect, it } from "vitest";
import {
    chooseBid,
    chooseCaptainAction,
    chooseCard,
    chooseMousseAction,
    chooseSmallestLegalPlay,
    chooseTimeoutAbilityAction,
} from "@/lib/games/skull-king/bots";
import { buildDeck } from "@/lib/games/skull-king/catalog";
import { GHOST_SEAT } from "@/lib/games/skull-king/deck";
import { getLegalActions, getPlayableCardOptions } from "@/lib/games/skull-king/legal-moves";
import { applyAction, createGame } from "@/lib/games/skull-king/reducer";
import { createSeededRng, type Rng } from "@/lib/games/skull-king/rng";
import {
    SkullKingError,
    type GameState,
    type SkullKingAction,
    type SkullKingConfig,
    type Stance,
} from "@/lib/games/skull-king/types";
import { serializeViewFor, viewFor } from "@/lib/games/skull-king/view";

function players(count: number) {
    return Array.from({ length: count }, (_, index) => ({
        id: `p${index}`,
        name: `Joueur ${index}`,
    }));
}

function startRealGame(count: number, config?: Partial<SkullKingConfig>, seed = "start") {
    const rng = createSeededRng(seed);
    let state = createGame({ players: players(count), config, rng });
    state = applyAction(state, { type: "START_GAME", playerId: state.hostPlayerId }, rng);
    return { state, rng };
}

function customGame(opts: {
    hands: string[][];
    ghostHand?: string[];
    drawPile?: string[];
    discardPile?: string[];
    config?: Partial<SkullKingConfig>;
    round?: number;
    seed?: string;
    roundLeaderSeat?: number;
}): { state: GameState; rng: Rng } {
    const rng = createSeededRng(opts.seed ?? "custom");
    let state = createGame({
        players: players(opts.hands.length),
        config: opts.config,
        rng,
    });
    state = applyAction(state, { type: "START_GAME", playerId: state.hostPlayerId }, rng);
    state.round = opts.round ?? 1;
    state.cardsDealt = opts.hands[0].length;
    state.roundTricks = [];
    state.tricksCompleted = 0;
    state.trick = null;
    state.turnSeat = null;
    state.skipFinalTrickSeats = [];
    state.forcedCards = {};
    state.peeksBySeat = {};
    state.pendingAbility = null;
    state.pendingNextLeaderSeat = null;
    state.lastResolution = null;
    state.roundScore = null;
    state.roundLeaderSeat = opts.roundLeaderSeat ?? 0;
    state.players.forEach((player, index) => {
        player.hand = [...(opts.hands[index] ?? [])];
        player.bid = null;
        player.bidSubmitted = false;
        player.tricksWon = 0;
        player.rascalBet = null;
        player.stance = null;
        player.stanceChosen = false;
        player.harryAdjusted = false;
    });
    if (state.ghost) {
        state.ghost.hand = [...(opts.ghostHand ?? [])];
        state.ghost.tricksWon = 0;
    }
    state.drawPile = [...(opts.drawPile ?? [])];
    state.discardPile = [...(opts.discardPile ?? [])];
    state.bidsRevealed = false;
    state.phase = "BIDDING";
    return { state, rng };
}

function submitBids(state: GameState, rng: Rng, bids: number[]): GameState {
    let current = state;
    bids.forEach((bid, index) => {
        current = applyAction(
            current,
            { type: "SUBMIT_BID", playerId: `p${index}`, bid },
            rng,
        );
    });
    return current;
}

function startTricks(
    state: GameState,
    rng: Rng,
    stances?: Stance[],
): GameState {
    let current = state;
    if (current.config.scoringMode === "rascal" && current.config.cannonball) {
        current.players.forEach((player, index) => {
            current = applyAction(
                current,
                {
                    type: "CHOOSE_STANCE",
                    playerId: player.id,
                    stance: stances?.[index] ?? "grapeshot",
                },
                rng,
            );
        });
        return current;
    }
    return applyAction(current, { type: "BEGIN_TRICKS", playerId: current.hostPlayerId }, rng);
}

function playCard(
    state: GameState,
    rng: Rng,
    playerId: string,
    cardId: string,
    extra: Partial<SkullKingAction & { type: "PLAY_CARD" }> = {},
): GameState {
    return applyAction(state, { type: "PLAY_CARD", playerId, cardId, ...extra }, rng);
}

function resolveTrick(state: GameState, rng: Rng): GameState {
    return applyAction(state, { type: "RESOLVE_TRICK", playerId: state.hostPlayerId }, rng);
}

function prepareRound(
    opts: Parameters<typeof customGame>[0] & { bids: number[] },
): { state: GameState; rng: Rng } {
    const { state, rng } = customGame(opts);
    const withBids = submitBids(state, rng, opts.bids);
    return { state: startTricks(withBids, rng), rng };
}

function errorCode(fn: () => unknown): string | null {
    try {
        fn();
        return null;
    } catch (error) {
        return error instanceof SkullKingError ? error.code : "OTHER";
    }
}

describe("Skull King — création de partie, config et versions", () => {
    it("crée une partie en LOBBY avec la config par défaut (base 70, classique, sans pouvoirs)", () => {
        const state = createGame({ players: players(3), rng: createSeededRng(1) });
        expect(state.phase).toBe("LOBBY");
        expect(state.version).toBe(1);
        expect(state.ruleVersion).toBe("2024.1");
        expect(state.config).toEqual({
            includeAdvanced: false,
            includeExtension: false,
            scoringMode: "classic",
            cannonball: false,
            piratePowers: false,
        });
        expect(state.players.map((p) => p.seat)).toEqual([0, 1, 2]);
        expect(state.hostPlayerId).toBe("p0");
        expect(state.ghost).toBeNull();
        expect(getLegalActions(state, "p0").map((a) => a.type)).toEqual(["START_GAME"]);
        expect(getLegalActions(state, "p1")).toEqual([]);
        expect(errorCode(() => applyAction(state, { type: "START_GAME", playerId: "p1" }, createSeededRng(1)))).toBe("NOT_HOST");
    });

    it("valide joueurs, config et rng fail-closed", () => {
        const rng = createSeededRng(1);
        expect(errorCode(() => createGame({ players: players(1), rng }))).toBe("INVALID_PLAYERS");
        expect(errorCode(() => createGame({ players: players(10), config: { includeAdvanced: true, includeExtension: true }, rng }))).toBe("INVALID_PLAYERS");
        expect(errorCode(() => createGame({ players: [{ id: "a", name: "A" }, { id: "a", name: "B" }], rng }))).toBe("INVALID_PLAYERS");
        expect(errorCode(() => createGame({ players: [{ id: " a", name: "A" }, { id: "b", name: "B" }], rng }))).toBe("INVALID_PLAYERS");
        expect(errorCode(() => createGame({ players: [{ id: "a", name: "  " }, { id: "b", name: "B" }], rng }))).toBe("INVALID_PLAYERS");
        const extensionOnly = createGame({
            players: players(3),
            config: { includeExtension: true },
            rng,
        });
        expect(extensionOnly.config.includeExtension).toBe(true);
        expect(extensionOnly.config.includeAdvanced).toBe(false);
        expect(errorCode(() => createGame({ players: players(3), config: { includeExtension: "yes" as unknown as boolean }, rng }))).toBe("INVALID_CONFIG");
        expect(errorCode(() => createGame({ players: players(3), config: { cannonball: true }, rng }))).toBe("INVALID_CONFIG");
        expect(errorCode(() => createGame({ players: players(3), config: { unknown: true } as unknown as Partial<SkullKingConfig>, rng }))).toBe("INVALID_CONFIG");
        expect(errorCode(() => createGame({ players: players(9), rng }))).toBe("INVALID_PLAYERS");
        expect(errorCode(() => createGame({ players: players(9), config: { includeExtension: true }, rng }))).toBe("INVALID_PLAYERS");
        expect(() => createGame({ players: players(3), rng: undefined as unknown as Rng })).toThrow();
        const nine = createGame({
            players: players(9),
            config: { includeAdvanced: true, includeExtension: true },
            rng,
        });
        expect(nine.players).toHaveLength(9);
        const two = createGame({ players: players(2), rng });
        expect(two.ghost).toEqual({ seat: GHOST_SEAT, hand: [], tricksWon: 0 });
    });

    it("démarre la manche 1 en BIDDING, distribue, et incrémente la version", () => {
        const { state } = startRealGame(3);
        expect(state.phase).toBe("BIDDING");
        expect(state.round).toBe(1);
        expect(state.cardsDealt).toBe(1);
        expect(state.players.every((p) => p.hand.length === 1)).toBe(true);
        expect(state.drawPile).toHaveLength(67);
        expect(state.version).toBe(2);
    });

    it("idempotence par actionId, no-op sans incrément, expectedVersion strict", () => {
        const rng = createSeededRng("idem");
        let state = createGame({ players: players(3), rng });
        state = applyAction(
            state,
            { type: "START_GAME", playerId: "p0", actionId: "start-1", expectedVersion: 1 },
            rng,
        );
        expect(state.version).toBe(2);
        expect(state.appliedActionIds).toContain("start-1");
        const snapshot = state;
        const replay = applyAction(
            snapshot,
            { type: "START_GAME", playerId: "p0", actionId: "start-1", expectedVersion: 1 },
            rng,
        );
        expect(replay).toBe(snapshot);
        expect(replay.version).toBe(2);
        expect(errorCode(() => applyAction(
            snapshot,
            { type: "SUBMIT_BID", playerId: "p0", bid: 0, actionId: "bid-1", expectedVersion: 1 },
            rng,
        ))).toBe("STALE_VERSION");
        state = applyAction(
            snapshot,
            { type: "SUBMIT_BID", playerId: "p0", bid: 0, actionId: "bid-1", expectedVersion: 2 },
            rng,
        );
        expect(state.version).toBe(3);
        expect(state.players[0].bid).toBe(0);
    });
});

describe("Skull King — mise, révélation et déroulement d'un pli", () => {
    it("mise 0..cartes, révélation simultanée, mises masquées dans les vues avant révélation", () => {
        const { state, rng } = customGame({
            hands: [["G05", "X_ESCAPE_1"], ["G07", "X_ESCAPE_2"], ["G09", "X_ESCAPE_3"]],
        });
        expect(errorCode(() => applyAction(state, { type: "SUBMIT_BID", playerId: "p0", bid: 3 }, rng))).toBe("INVALID_BID");
        let current = submitBids(state, rng, [1, 0]) as GameState;
        // p0 et p1 ont misé, p2 pas encore : les mises restent secrètes.
        expect(current.phase).toBe("BIDDING");
        expect(current.players[0].bid).toBe(1);
        const viewP2 = viewFor(current, "p2");
        expect(viewP2.players[0].bid).toBeNull();
        expect(viewP2.players[1].bid).toBeNull();
        expect(viewFor(current, "p0").self?.bid).toBe(1);
        expect(viewFor(current, "p0").players[1].bid).toBeNull();
        expect(errorCode(() => applyAction(current, { type: "SUBMIT_BID", playerId: "p0", bid: 0 }, rng))).toBe("ALREADY_BID");
        current = applyAction(current, { type: "SUBMIT_BID", playerId: "p2", bid: 1 }, rng);
        expect(current.phase).toBe("BID_REVEAL");
        expect(current.bidsRevealed).toBe(true);
        const revealed = viewFor(current, "p0");
        expect(revealed.players.map((p) => p.bid)).toEqual([1, 0, 1]);
        expect(revealed.self?.bid).toBe(1);
    });

    it("déroule un pli complet, résout, score la manche et passe à la manche suivante", () => {
        let { state, rng } = prepareRound({
            hands: [["G05"], ["G09"], ["Y14"]],
            bids: [0, 1, 0],
        });
        expect(state.phase).toBe("TRICK_PLAY");
        expect(state.turnSeat).toBe(0);
        expect(state.trick?.leaderSeat).toBe(0);
        expect(errorCode(() => playCard(state, rng, "p1", "G09"))).toBe("NOT_YOUR_TURN");
        expect(errorCode(() => playCard(state, rng, "p0", "G09"))).toBe("CARD_NOT_IN_HAND");
        state = playCard(state, rng, "p0", "G05");
        expect(state.turnSeat).toBe(1);
        expect(state.trick?.demandedSuit).toBe("G");
        state = playCard(state, rng, "p1", "G09");
        state = playCard(state, rng, "p2", "Y14");
        expect(state.phase).toBe("TRICK_RESOLVE");
        expect(state.turnSeat).toBeNull();
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("ROUND_SCORING");
        expect(state.tricksCompleted).toBe(1);
        expect(state.roundScore).not.toBeNull();
        const scores = state.roundScore!;
        expect(scores.find((s) => s.seat === 0)?.total).toBe(10); // mise 0, 0 pli sur 1 carte
        expect(scores.find((s) => s.seat === 1)?.total).toBe(30); // mise 1 exacte + 14 Y capturé (+10)
        expect(scores.find((s) => s.seat === 1)?.tricksWon).toBe(1);
        expect(scores.find((s) => s.seat === 2)?.total).toBe(10); // mise 0, 0 pli
        expect(state.players[1].score).toBe(30);
        expect(state.roundHistory).toHaveLength(1);
        const round1 = state;
        state = applyAction(state, { type: "CONTINUE_ROUND", playerId: "p0" }, rng);
        expect(state.round).toBe(2);
        expect(state.phase).toBe("BIDDING");
        expect(state.cardsDealt).toBe(2);
        expect(state.roundLeaderSeat).toBe(1);
        expect(state.players.every((p) => p.hand.length === 2)).toBe(true);
        expect(state.players.every((p) => p.bid === null && !p.bidSubmitted)).toBe(true);
        expect(state.players[1].score).toBe(30); // score cumulé conservé
        expect(round1.round).toBe(1); // état précédent non muté
    });

    it("impose la couleur demandée, autorise les spéciales et défère la couleur après une Fuite", () => {
        let { state, rng } = prepareRound({
            hands: [
                ["X_ESCAPE_1", "G05"],
                ["G07", "G02", "Y10"],
                ["G03", "Y11"],
            ],
            bids: [0, 0, 0],
        });
        // p0 est entamé par p1 (roundLeaderSeat 0) : p0 entame Fuite => couleur déférée à p1.
        state = playCard(state, rng, "p0", "X_ESCAPE_1");
        expect(state.trick?.suitOpen).toBe(true);
        expect(state.trick?.demandedSuit).toBeNull();
        expect(state.turnSeat).toBe(1);
        // p1 joue G07 : fixe la couleur G.
        state = playCard(state, rng, "p1", "G07");
        expect(state.trick?.demandedSuit).toBe("G");
        expect(state.turnSeat).toBe(2);
        // p2 a G03 (couleur demandée) : Y11 interdit, G03 et spéciales autorisées.
        const p2Options = getPlayableCardOptions(state, "p2");
        expect(p2Options.map((o) => o.cardId)).toEqual(["G03"]);
        expect(errorCode(() => playCard(state, rng, "p2", "Y11"))).toBe("ILLEGAL_CARD");
        state = playCard(state, rng, "p2", "G03");
        expect(state.phase).toBe("TRICK_RESOLVE");
        state = resolveTrick(state, rng);
        expect(state.roundTricks[0].winnerSeat).toBe(1);
    });

    it("autorise une spéciale même avec la couleur demandée en main et verrouille 'aucune couleur' sur un personnage", () => {
        let { state, rng } = prepareRound({
            hands: [["Y05"], ["Y07", "X_ESCAPE_1"], ["G03", "G04"]],
            bids: [0, 0, 0],
        });
        state = playCard(state, rng, "p0", "Y05");
        const p1Options = getPlayableCardOptions(state, "p1");
        expect(p1Options.map((o) => o.cardId).sort()).toEqual(["X_ESCAPE_1", "Y07"].sort());
        state = playCard(state, rng, "p1", "X_ESCAPE_1");
        // p1 a joué une spéciale alors qu'il possédait la couleur demandée.
        state = playCard(state, rng, "p2", "G03");
        expect(state.phase).toBe("TRICK_RESOLVE");
        expect(resolveTrick(state, rng).roundTricks[0].winnerSeat).toBe(0);

        // Personnage en tête : aucune couleur à suivre pour tout le pli.
        const char = prepareRound({
            hands: [["P_ROSIE", "X_ESCAPE_4"], ["Y10", "G05"], ["G04", "Y11"]],
            bids: [0, 0, 0],
        });
        char.state = playCard(char.state, char.rng, "p0", "P_ROSIE");
        expect(char.state.trick?.suitLockedFree).toBe(true);
        expect(char.state.trick?.demandedSuit).toBeNull();
        const options = getPlayableCardOptions(char.state, "p1");
        expect(options.map((o) => o.cardId).sort()).toEqual(["G05", "Y10"].sort());
        char.state = playCard(char.state, char.rng, "p1", "Y10");
        char.state = playCard(char.state, char.rng, "p2", "G04");
        char.state = resolveTrick(char.state, char.rng);
        expect(char.state.roundTricks[0].winnerSeat).toBe(0);
    });

    it("Kraken ou Baleine joués en cours de pli : la couleur établie reste à suivre", () => {
        let { state, rng } = prepareRound({
            hands: [["G05"], ["X_WHALE"], ["G02", "Y10"]],
            bids: [0, 0, 0],
        });
        state = playCard(state, rng, "p0", "G05");
        state = playCard(state, rng, "p1", "X_WHALE");
        expect(state.trick?.demandedSuit).toBe("G");
        expect(getPlayableCardOptions(state, "p2").map((o) => o.cardId)).toEqual(["G02"]);
        expect(errorCode(() => playCard(state, rng, "p2", "Y10"))).toBe("ILLEGAL_CARD");
        state = playCard(state, rng, "p2", "G02");
        state = resolveTrick(state, rng);
        expect(state.roundTricks[0].winnerSeat).toBe(0); // Baleine : plus haute valeur numérique (5 > 2)
    });

    it("Kraken en cours de pli : la couleur établie reste à suivre ; entamé, aucune couleur", () => {
        let { state, rng } = prepareRound({
            hands: [["G05"], ["X_KRAKEN"], ["G02", "Y10"]],
            bids: [0, 0, 0],
        });
        state = playCard(state, rng, "p0", "G05");
        state = playCard(state, rng, "p1", "X_KRAKEN");
        expect(state.trick?.demandedSuit).toBe("G");
        expect(getPlayableCardOptions(state, "p2").map((o) => o.cardId)).toEqual(["G02"]);
        expect(errorCode(() => playCard(state, rng, "p2", "Y10"))).toBe("ILLEGAL_CARD");

        const lead = prepareRound({
            hands: [["X_KRAKEN", "G01"], ["G05", "Y10"], ["G02", "X_ESCAPE_1"]],
            bids: [0, 0, 0],
        });
        lead.state = playCard(lead.state, lead.rng, "p0", "X_KRAKEN");
        expect(lead.state.trick?.demandedSuit).toBeNull();
        expect(lead.state.trick?.suitLockedFree).toBe(true);
        expect(getPlayableCardOptions(lead.state, "p1").map((o) => o.cardId).sort()).toEqual(
            ["G05", "Y10"].sort(),
        );
    });

    it("déclarations obligatoires : Tigresse, 0/14, 15 joker et options légales", () => {
        const wild = prepareRound({
            hands: [["X_WILD15"], ["G14"], ["K01"]],
            bids: [0, 0, 0],
        });
        expect(getLegalActions(wild.state, "p0").map((a) => a.type)).toEqual([
            "PLAY_CARD",
            "PLAY_CARD",
            "PLAY_CARD",
        ]);
        expect(
            getPlayableCardOptions(wild.state, "p0").map((o) => o.wildSuit).sort(),
        ).toEqual(["B", "G", "Y"]);
        expect(errorCode(() => playCard(wild.state, wild.rng, "p0", "X_WILD15"))).toBe(
            "MISSING_DECLARATION",
        );
        const declared = playCard(wild.state, wild.rng, "p0", "X_WILD15", { wildSuit: "B" });
        expect(declared.trick?.demandedSuit).toBe("B");
        expect(getPlayableCardOptions(declared, "p1").map((o) => o.cardId)).toEqual(["G14"]);

        const zero = prepareRound({
            hands: [["G00_14"], ["G01"], ["X_ESCAPE_1"]],
            bids: [0, 0, 0],
        });
        expect(errorCode(() => playCard(zero.state, zero.rng, "p0", "G00_14"))).toBe(
            "MISSING_DECLARATION",
        );
        const z14 = playCard(zero.state, zero.rng, "p0", "G00_14", { zeroFourteen: 14 });
        expect(z14.trick?.demandedSuit).toBe("G");

        const tiger = prepareRound({
            hands: [["X_TIGER"], ["G05"], ["G08"]],
            bids: [0, 0, 0],
        });
        expect(errorCode(() => playCard(tiger.state, tiger.rng, "p0", "X_TIGER"))).toBe(
            "MISSING_DECLARATION",
        );
        const tPirate = playCard(tiger.state, tiger.rng, "p0", "X_TIGER", { tigress: "pirate" });
        expect(tPirate.trick?.plays[0].tigress).toBe("pirate");
        const tEscape = playCard(tiger.state, tiger.rng, "p0", "X_TIGER", { tigress: "escape" });
        expect(tEscape.trick?.suitOpen).toBe(true);
    });

    it("15 joker : adopte la couleur demandée sans déclaration et bat le 14 de cette couleur", () => {
        let { state, rng } = prepareRound({
            hands: [["G14"], ["X_WILD15"], ["X_ESCAPE_1"]],
            bids: [1, 1, 0],
        });
        state = playCard(state, rng, "p0", "G14");
        const opts = getPlayableCardOptions(state, "p1");
        expect(opts).toHaveLength(1);
        expect(opts[0].cardId).toBe("X_WILD15");
        expect(opts[0].wildSuit).toBeUndefined();
        expect(errorCode(() => playCard(state, rng, "p1", "X_WILD15", { wildSuit: "Y" }))).toBe(
            "INVALID_DECLARATION",
        );
        state = playCard(state, rng, "p1", "X_WILD15");
        state = playCard(state, rng, "p2", "X_ESCAPE_1");
        state = resolveTrick(state, rng);
        expect(state.lastResolution?.winnerSeat).toBe(1);
    });
});

describe("Skull King — pouvoirs des Pirates (ABILITÉ_PENDING)", () => {
    it("Rosie choisit l'entameur du pli suivant, interdit au dernier pli", () => {
        let { state, rng } = prepareRound({
            hands: [["P_ROSIE", "G02"], ["G03", "X_ESCAPE_2"], ["G04", "X_ESCAPE_3"]],
            bids: [1, 0, 0],
            config: { piratePowers: true },
        });
        state = playCard(state, rng, "p0", "P_ROSIE");
        state = playCard(state, rng, "p1", "G03");
        state = playCard(state, rng, "p2", "G04");
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("ABILITY_PENDING");
        expect(state.pendingAbility?.kind).toBe("offer");
        expect(getLegalActions(state, "p1")).toEqual([]);
        expect(getLegalActions(state, "p0").map((a) => a.type).sort()).toEqual([
            "ABILITY_SKIP",
            "ABILITY_USE",
        ]);
        state = applyAction(state, { type: "ABILITY_USE", playerId: "p0" }, rng);
        expect(state.pendingAbility?.kind).toBe("rosieLeader");
        const leaderPrompt = state.pendingAbility;
        if (leaderPrompt?.kind !== "rosieLeader") throw new Error("prompt Rosie attendu");
        expect(leaderPrompt.options).toEqual([0, 1, 2]);
        state = applyAction(
            state,
            { type: "ABILITY_CHOOSE_LEADER", playerId: "p0", targetSeat: 2 },
            rng,
        );
        expect(state.phase).toBe("TRICK_PLAY");
        expect(state.trick?.leaderSeat).toBe(2);
        expect(state.turnSeat).toBe(2);

        // Dernier pli : pas de pouvoir proposé.
        const last = prepareRound({
            hands: [["P_ROSIE"], ["G03"], ["G04"]],
            bids: [1, 0, 0],
            config: { piratePowers: true },
        });
        last.state = playCard(last.state, last.rng, "p0", "P_ROSIE");
        last.state = playCard(last.state, last.rng, "p1", "G03");
        last.state = playCard(last.state, last.rng, "p2", "G04");
        last.state = resolveTrick(last.state, last.rng);
        expect(last.state.phase).toBe("ROUND_SCORING");
        expect(last.state.pendingAbility).toBeNull();
    });

    it("Bendt pioche 2 cartes non distribuées et en défausse 2 face cachée, interdit au dernier pli", () => {
        let { state, rng } = prepareRound({
            hands: [["P_BENDT", "G02"], ["G03", "X_ESCAPE_2"], ["G04", "X_ESCAPE_3"]],
            drawPile: ["Y10", "Y11", "Y12"],
            bids: [1, 0, 0],
            config: { piratePowers: true },
        });
        state = playCard(state, rng, "p0", "P_BENDT");
        state = playCard(state, rng, "p1", "G03");
        state = playCard(state, rng, "p2", "G04");
        state = resolveTrick(state, rng);
        state = applyAction(state, { type: "ABILITY_USE", playerId: "p0" }, rng);
        expect(state.pendingAbility?.kind).toBe("bendtDiscard");
        const prompt = state.pendingAbility;
        if (prompt?.kind !== "bendtDiscard") throw new Error("prompt Bendt attendu");
        expect(prompt.mustDiscard).toBe(2);
        expect(prompt.drawn).toHaveLength(2);
        expect(state.drawPile).toHaveLength(1);
        expect(state.players[0].hand).toHaveLength(3);
        const exchangeActions = getLegalActions(state, "p0");
        expect(exchangeActions.every((a) => a.type === "ABILITY_EXCHANGE")).toBe(true);
        expect(exchangeActions).toHaveLength(3);
        const toDiscard = [state.players[0].hand[0], state.players[0].hand[1]];
        expect(errorCode(() => applyAction(
            state,
            { type: "ABILITY_EXCHANGE", playerId: "p0", discardCardIds: [toDiscard[0], toDiscard[0]] },
            rng,
        ))).toBe("INVALID_DISCARD");
        state = applyAction(
            state,
            { type: "ABILITY_EXCHANGE", playerId: "p0", discardCardIds: toDiscard },
            rng,
        );
        expect(state.phase).toBe("TRICK_PLAY");
        expect(state.players[0].hand).toHaveLength(1);
        expect(state.discardPile).toEqual(toDiscard);
        expect(state.drawPile).toHaveLength(1);

        const last = prepareRound({
            hands: [["P_BENDT"], ["G03"], ["G04"]],
            drawPile: ["Y10", "Y11"],
            bids: [1, 0, 0],
            config: { piratePowers: true },
        });
        last.state = playCard(last.state, last.rng, "p0", "P_BENDT");
        last.state = playCard(last.state, last.rng, "p1", "G03");
        last.state = playCard(last.state, last.rng, "p2", "G04");
        last.state = resolveTrick(last.state, last.rng);
        expect(last.state.phase).toBe("ROUND_SCORING");
    });

    it("Rascal parie 0/10/20 et Harry ajuste sa mise ±1 (utilisable au dernier pli)", () => {
        let { state, rng } = prepareRound({
            hands: [["P_RASCAL", "G02"], ["G03", "X_ESCAPE_2"], ["G04", "X_ESCAPE_3"]],
            bids: [1, 0, 0],
            config: { piratePowers: true },
        });
        state = playCard(state, rng, "p0", "P_RASCAL");
        state = playCard(state, rng, "p1", "G03");
        state = playCard(state, rng, "p2", "G04");
        state = resolveTrick(state, rng);
        state = applyAction(state, { type: "ABILITY_USE", playerId: "p0" }, rng);
        expect(state.pendingAbility?.kind).toBe("rascalBet");
        expect(getLegalActions(state, "p0").map((a) => (a.type === "ABILITY_SIDE_BET" ? a.amount : -1))).toEqual([0, 10, 20]);
        expect(errorCode(() => applyAction(
            state,
            { type: "ABILITY_SIDE_BET", playerId: "p0", amount: 15 as unknown as 10 },
            rng,
        ))).toBe("INVALID_BET");
        state = applyAction(state, { type: "ABILITY_SIDE_BET", playerId: "p0", amount: 20 }, rng);
        expect(state.players[0].rascalBet).toBe(20);
        expect(state.phase).toBe("TRICK_PLAY");

        // Harry au dernier pli : la mise 1 peut être ajustée à 0.
        const last = prepareRound({
            hands: [["P_HARRY"], ["G03"], ["G04"]],
            bids: [1, 0, 0],
            config: { piratePowers: true },
        });
        last.state = playCard(last.state, last.rng, "p0", "P_HARRY");
        last.state = playCard(last.state, last.rng, "p1", "G03");
        last.state = playCard(last.state, last.rng, "p2", "G04");
        last.state = resolveTrick(last.state, last.rng);
        expect(last.state.phase).toBe("ABILITY_PENDING");
        last.state = applyAction(last.state, { type: "ABILITY_USE", playerId: "p0" }, last.rng);
        expect(last.state.pendingAbility?.kind).toBe("harryBid");
        const harryActions = getLegalActions(last.state, "p0");
        const deltas = harryActions
            .filter((a): a is Extract<SkullKingAction, { type: "ABILITY_ADJUST_BID" }> => a.type === "ABILITY_ADJUST_BID")
            .map((a) => a.delta);
        expect(deltas).toEqual([-1, 0]);
        expect(errorCode(() => applyAction(
            last.state,
            { type: "ABILITY_ADJUST_BID", playerId: "p0", delta: 1 },
            last.rng,
        ))).toBe("INVALID_BID_ADJUST");
        last.state = applyAction(
            last.state,
            { type: "ABILITY_ADJUST_BID", playerId: "p0", delta: -1 },
            last.rng,
        );
        expect(last.state.players[0].bid).toBe(0);
        expect(last.state.phase).toBe("ROUND_SCORING");
        // Mise ajustée à 0 alors que Harry gagne 1 pli sur 1 carte : -10.
        expect(last.state.roundScore?.[0].total).toBe(-10);
    });

    it("Juanita regarde en privé la pioche non distribuée (jamais exposée aux autres)", () => {
        let { state, rng } = prepareRound({
            hands: [["P_JUANITA", "G02"], ["G03", "X_ESCAPE_2"], ["G04", "X_ESCAPE_3"]],
            drawPile: ["Y10", "Y11", "Y12"],
            bids: [1, 0, 0],
            config: { piratePowers: true },
        });
        state = playCard(state, rng, "p0", "P_JUANITA");
        state = playCard(state, rng, "p1", "G03");
        state = playCard(state, rng, "p2", "G04");
        state = resolveTrick(state, rng);
        state = applyAction(state, { type: "ABILITY_USE", playerId: "p0" }, rng);
        expect(state.pendingAbility?.kind).toBe("juanitaPeek");
        // Avant le peek, aucun id de la pioche n'apparaît dans la vue.
        expect(serializeViewFor(state, "p0")).not.toContain('"Y10"');
        state = applyAction(state, { type: "ABILITY_PEEK", playerId: "p0" }, rng);
        expect(state.phase).toBe("TRICK_PLAY");
        const ownView = viewFor(state, "p0");
        expect(ownView.self?.peekedCards).toEqual(["Y10", "Y11", "Y12"]);
        const otherView = viewFor(state, "p1");
        expect(otherView.self?.peekedCards).toBeNull();
        const otherSerialized = serializeViewFor(state, "p1");
        expect(otherSerialized).not.toContain('"Y10"');
        expect(otherSerialized).not.toContain('"Y11"');
        expect(otherSerialized).not.toContain('"Y12"');
    });

    it("Mary Thorne force une carte cachée révélée seulement à sa cible, prioritaire au pli suivant", () => {
        let { state, rng } = prepareRound({
            hands: [
                ["P_MARY", "Y05", "X_ESCAPE_1"],
                ["G05", "Y10", "G06"],
                ["G04", "Y11", "G07"],
            ],
            bids: [1, 0, 0],
            config: { includeAdvanced: true, includeExtension: true },
            seed: "mary",
        });
        state = playCard(state, rng, "p0", "P_MARY");
        state = playCard(state, rng, "p1", "G05");
        state = playCard(state, rng, "p2", "G04");
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("ABILITY_PENDING");
        state = applyAction(state, { type: "ABILITY_USE", playerId: "p0" }, rng);
        expect(state.pendingAbility?.kind).toBe("maryTarget");
        const prompt = state.pendingAbility;
        if (prompt?.kind !== "maryTarget") throw new Error("prompt Mary attendu");
        expect(prompt.options.sort()).toEqual([0, 1, 2]);
        state = applyAction(
            state,
            { type: "ABILITY_FORCE_CARD", playerId: "p0", targetSeat: 1 },
            rng,
        );
        const forced = state.forcedCards[1];
        expect(forced).toBeTruthy();
        expect(["Y10", "G06"]).toContain(forced);
        expect(state.phase).toBe("TRICK_PLAY");
        // La cible voit sa carte forcée, les autres non.
        expect(viewFor(state, "p1").self?.forcedCard).toBe(forced);
        expect(viewFor(state, "p1").self?.hasForcedCard).toBe(true);
        expect(viewFor(state, "p0").self?.forcedCard).toBeNull();
        expect(viewFor(state, "p0").players[1].hasForcedCard).toBe(true);
        expect(serializeViewFor(state, "p0")).not.toContain(`"${forced}"`);
        // Pli suivant : p0 entame Y05, p1 doit jouer la carte forcée même si Y10 est en main.
        state = playCard(state, rng, "p0", "Y05");
        expect(state.turnSeat).toBe(1);
        const forcedOptions = getPlayableCardOptions(state, "p1");
        expect(forcedOptions).toHaveLength(1);
        expect(forcedOptions[0].cardId).toBe(forced);
        expect(errorCode(() => playCard(
            state,
            rng,
            "p1",
            state.players[1].hand.find((card) => card !== forced)!,
        ))).toBe("ILLEGAL_CARD");
        state = playCard(state, rng, "p1", forced!);
        expect(state.forcedCards[1]).toBeUndefined();
        state = playCard(state, rng, "p2", "Y11");
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("TRICK_PLAY");
        expect(state.roundTricks).toHaveLength(2);

        // Dernier pli : le pouvoir de Mary est sans effet, aucune capacité proposée.
        const last = prepareRound({
            hands: [["P_MARY"], ["G05"], ["G04"]],
            bids: [1, 0, 0],
            config: { includeAdvanced: true, includeExtension: true },
        });
        last.state = playCard(last.state, last.rng, "p0", "P_MARY");
        last.state = playCard(last.state, last.rng, "p1", "G05");
        last.state = playCard(last.state, last.rng, "p2", "G04");
        last.state = resolveTrick(last.state, last.rng);
        expect(last.state.phase).toBe("ROUND_SCORING");
    });

    it("Second copie les pouvoirs des Pirates capturés dans l'ordre choisi (dont Mary)", () => {
        let { state, rng } = prepareRound({
            hands: [["X_FIRST_MATE", "G02"], ["P_ROSIE", "X_ESCAPE_2"], ["P_BENDT", "X_ESCAPE_3"]],
            drawPile: ["Y10", "Y11", "Y12"],
            bids: [1, 0, 0],
            config: { includeAdvanced: true, includeExtension: true, piratePowers: true },
        });
        state = playCard(state, rng, "p0", "X_FIRST_MATE");
        state = playCard(state, rng, "p1", "P_ROSIE");
        state = playCard(state, rng, "p2", "P_BENDT");
        state = resolveTrick(state, rng);
        expect(state.pendingAbility?.kind).toBe("firstMate");
        const firstMate = state.pendingAbility;
        if (firstMate?.kind !== "firstMate") throw new Error("prompt Second attendu");
        expect(firstMate.available.map((entry) => entry.power)).toEqual(["rosie", "bendt"]);
        state = applyAction(state, { type: "ABILITY_USE", playerId: "p0", power: "rosie" }, rng);
        expect(state.pendingAbility?.kind).toBe("rosieLeader");
        state = applyAction(
            state,
            { type: "ABILITY_CHOOSE_LEADER", playerId: "p0", targetSeat: 2 },
            rng,
        );
        // Retour au prompt du Second avec le pouvoir restant.
        expect(state.pendingAbility?.kind).toBe("firstMate");
        const remaining = state.pendingAbility;
        if (remaining?.kind !== "firstMate") throw new Error("retour Second attendu");
        expect(remaining.available.map((entry) => entry.power)).toEqual(["bendt"]);
        state = applyAction(state, { type: "ABILITY_USE", playerId: "p0", power: "bendt" }, rng);
        expect(state.pendingAbility?.kind).toBe("bendtDiscard");
        state = applyAction(
            state,
            {
                type: "ABILITY_EXCHANGE",
                playerId: "p0",
                discardCardIds: [state.players[0].hand[0], state.players[0].hand[1]],
            },
            rng,
        );
        expect(state.phase).toBe("TRICK_PLAY");
        expect(state.trick?.leaderSeat).toBe(2);
        expect(state.players[0].hand).toHaveLength(1);

        // Copie de Mary Thorne.
        const copyMary = prepareRound({
            hands: [["X_FIRST_MATE", "G02"], ["P_MARY", "X_ESCAPE_2"], ["G04", "X_ESCAPE_3"]],
            bids: [1, 0, 0],
            config: { includeAdvanced: true, includeExtension: true, piratePowers: false },
        });
        copyMary.state = playCard(copyMary.state, copyMary.rng, "p0", "X_FIRST_MATE");
        copyMary.state = playCard(copyMary.state, copyMary.rng, "p1", "P_MARY");
        copyMary.state = playCard(copyMary.state, copyMary.rng, "p2", "G04");
        copyMary.state = resolveTrick(copyMary.state, copyMary.rng);
        expect(copyMary.state.pendingAbility?.kind).toBe("firstMate");
        const cm = copyMary.state.pendingAbility;
        if (cm?.kind !== "firstMate") throw new Error("prompt Second attendu");
        expect(cm.available.map((entry) => entry.power)).toEqual(["mary"]);
        copyMary.state = applyAction(
            copyMary.state,
            { type: "ABILITY_USE", playerId: "p0", power: "mary" },
            copyMary.rng,
        );
        expect(copyMary.state.pendingAbility?.kind).toBe("maryTarget");
    });

    it("sans piratePowers, les 5 Pirates de base n'offrent aucun pouvoir", () => {
        let { state, rng } = prepareRound({
            hands: [["P_ROSIE", "G02"], ["G03", "X_ESCAPE_2"], ["G04", "X_ESCAPE_3"]],
            bids: [1, 0, 0],
            config: { piratePowers: false },
        });
        state = playCard(state, rng, "p0", "P_ROSIE");
        state = playCard(state, rng, "p1", "G03");
        state = playCard(state, rng, "p2", "G04");
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("TRICK_PLAY");
        expect(state.pendingAbility).toBeNull();
    });
});

describe("Skull King — Extension Pack 2025 dans le moteur", () => {
    it("Supplice de la planche ouvre un choix de cible puis retire le Pirate avant le gagnant", () => {
        let { state, rng } = prepareRound({
            hands: [["P_ROSIE", "X_ESCAPE_1"], ["X_WALK_PLANK", "X_ESCAPE_2"], ["G14", "X_ESCAPE_3"]],
            bids: [0, 0, 1],
            config: { includeAdvanced: true, includeExtension: true },
        });
        state = playCard(state, rng, "p0", "P_ROSIE");
        state = playCard(state, rng, "p1", "X_WALK_PLANK");
        state = playCard(state, rng, "p2", "G14");
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("ABILITY_PENDING");
        expect(state.pendingAbility?.kind).toBe("walkPlankTarget");
        const prompt = state.pendingAbility;
        if (prompt?.kind !== "walkPlankTarget") throw new Error("prompt Planche attendu");
        expect(prompt.playerId).toBe(1);
        expect(prompt.options).toEqual(["P_ROSIE"]);
        expect(getLegalActions(state, "p0")).toEqual([]);
        expect(getLegalActions(state, "p1").map((a) => a.type)).toEqual(["CHOOSE_WALK_PLANK_TARGET"]);
        expect(errorCode(() => applyAction(
            state,
            { type: "CHOOSE_WALK_PLANK_TARGET", playerId: "p1", cardId: "G14" },
            rng,
        ))).toBe("INVALID_TARGET");
        state = applyAction(
            state,
            { type: "CHOOSE_WALK_PLANK_TARGET", playerId: "p1", cardId: "P_ROSIE" },
            rng,
        );
        expect(state.phase).toBe("TRICK_PLAY");
        const record = state.roundTricks[0];
        expect(record.winnerSeat).toBe(2);
        expect(record.removedPirateCardIds).toEqual(["P_ROSIE"]);
        expect(record.plays[0].removed).toBe("plank");
    });

    it("Casier de Davy Jones neutralise Kraken/Baleine/Raie et crédite +20 par Créature", () => {
        let { state, rng } = prepareRound({
            hands: [["X_DAVY_JONES"], ["X_KRAKEN"], ["G10"]],
            bids: [0, 0, 1],
            config: { includeAdvanced: true, includeExtension: true },
        });
        state = playCard(state, rng, "p0", "X_DAVY_JONES");
        state = playCard(state, rng, "p1", "X_KRAKEN");
        state = playCard(state, rng, "p2", "G10");
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("ROUND_SCORING");
        const record = state.roundTricks[0];
        expect(record.winnerSeat).toBe(2);
        expect(record.davySeat).toBe(0);
        expect(record.davyDestroyedCardIds).toEqual(["X_KRAKEN"]);
        const score0 = state.roundScore?.find((s) => s.seat === 0);
        expect(score0?.base).toBe(10); // mise 0 réussie sur 1 carte
        expect(score0?.bonusTotal).toBe(20);
        expect(score0?.total).toBe(30);
    });

    it("Dernière salve : carte supplémentaire puis pli final sauté, conservation des cartes", () => {
        let { state, rng } = prepareRound({
            hands: [
                ["X_LAST_VOLLEY", "G14"],
                ["X_ESCAPE_1", "X_ESCAPE_2"],
                ["X_ESCAPE_3", "X_ESCAPE_4"],
            ],
            bids: [1, 0, 0],
            config: { includeAdvanced: true, includeExtension: true },
        });
        state = playCard(state, rng, "p0", "X_LAST_VOLLEY");
        state = playCard(state, rng, "p1", "X_ESCAPE_1");
        state = playCard(state, rng, "p2", "X_ESCAPE_3");
        expect(state.phase).toBe("TRICK_PLAY");
        expect(state.turnSeat).toBe(0);
        expect(state.trick?.extraVolleySeat).toBe(0);
        expect(state.trick?.plays).toHaveLength(3);
        expect(state.skipFinalTrickSeats).toEqual([0]);
        state = playCard(state, rng, "p0", "G14");
        expect(state.phase).toBe("TRICK_RESOLVE");
        expect(state.trick?.plays).toHaveLength(4);
        expect(state.trick?.plays[3].isExtraVolley).toBe(true);
        state = resolveTrick(state, rng);
        expect(state.roundTricks[0].winnerSeat).toBe(0);
        expect(state.phase).toBe("TRICK_PLAY");
        expect(state.turnSeat).toBe(1); // p0 saute le pli final
        expect(state.players[0].hand).toHaveLength(0);
        state = playCard(state, rng, "p1", "X_ESCAPE_2");
        state = playCard(state, rng, "p2", "X_ESCAPE_4");
        expect(state.phase).toBe("TRICK_RESOLVE");
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("ROUND_SCORING");
        expect(state.roundTricks).toHaveLength(2);
        expect(state.roundTricks[1].plays).toHaveLength(2);
        expect(state.roundTricks[1].winnerSeat).toBe(1);
        const score0 = state.roundScore?.find((s) => s.seat === 0);
        expect(score0?.tricksWon).toBe(1);
        expect(score0?.total).toBe(20 + 10); // mise 1 exacte + 14 Plume capturé
    });

    it("Dernière salve jouée seule au dernier pli : pas de carte supplémentaire, elle ne gagne pas", () => {
        let { state, rng } = prepareRound({
            hands: [["X_LAST_VOLLEY"], ["X_ESCAPE_1"], ["X_ESCAPE_2"]],
            bids: [0, 0, 0],
            config: { includeAdvanced: true, includeExtension: true },
        });
        state = playCard(state, rng, "p0", "X_LAST_VOLLEY");
        state = playCard(state, rng, "p1", "X_ESCAPE_1");
        state = playCard(state, rng, "p2", "X_ESCAPE_2");
        expect(state.phase).toBe("TRICK_RESOLVE");
        expect(state.trick?.plays).toHaveLength(3);
        expect(state.trick?.plays.every((p) => !p.isExtraVolley)).toBe(true);
        state = resolveTrick(state, rng);
        expect(state.roundTricks[0].winnerSeat).toBe(1);
    });

    it("0/14 déclaré 14 gagne, déclaré 0 perd contre 1 ; 7/8 supplémentaires comptent au score", () => {
        let { state, rng } = prepareRound({
            hands: [["G08X"], ["G07X"], ["G00_14"]],
            bids: [1, 1, 0],
            config: { includeAdvanced: true, includeExtension: true },
        });
        state = playCard(state, rng, "p0", "G08X");
        state = playCard(state, rng, "p1", "G07X");
        state = playCard(state, rng, "p2", "G00_14", { zeroFourteen: 14 });
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("ROUND_SCORING");
        expect(state.roundTricks[0].winnerSeat).toBe(2);
        const s0 = state.roundScore?.find((s) => s.seat === 0);
        const s1 = state.roundScore?.find((s) => s.seat === 1);
        const s2 = state.roundScore?.find((s) => s.seat === 2);
        // 0/14 déclaré 14 : aucun bonus de 14 ; p2 gagne et capture 8X/7X (lignes brutes).
        expect(s2?.bonusLines.map((l) => l.kind)).toEqual(["eightCaptured", "sevenCaptured"]);
        expect(s2?.bonusLines.some((l) => l.kind.includes("fourteen"))).toBe(false);
        expect(s2?.bonusTotal).toBe(0); // mise 0 avec 1 pli : bonus perdus
        expect(s0?.bonusTotal).toBe(0); // mise ratée
        expect(s1?.bonusTotal).toBe(0);
        // Même pli mais mises exactes : +5 pour le 8, -5 pour le 7 => bonus net nul.
        const draw = prepareRound({
            hands: [["G08X"], ["G07X"], ["G00_14"]],
            bids: [1, 0, 0],
            config: { includeAdvanced: true, includeExtension: true },
        });
        draw.state = playCard(draw.state, draw.rng, "p0", "G08X");
        draw.state = playCard(draw.state, draw.rng, "p1", "G07X");
        draw.state = playCard(draw.state, draw.rng, "p2", "G00_14", { zeroFourteen: 0 });
        // p0 G08X bat p1 G07X et p2 0/14 déclaré 0 => p0 gagne.
        draw.state = resolveTrick(draw.state, draw.rng);
        expect(draw.state.roundTricks[0].winnerSeat).toBe(0);
        const ds0 = draw.state.roundScore?.find((s) => s.seat === 0);
        expect(ds0?.bonusLines.map((l) => l.kind)).toEqual(["eightCaptured", "sevenCaptured"]);
        expect(ds0?.bonusTotal).toBe(0); // +5 -5 = 0
        expect(ds0?.total).toBe(20);
    });

    it("Kraken détruit le pli et l'entameur suivant est le gagnant hypothétique", () => {
        let { state, rng } = prepareRound({
            hands: [["G12", "X_ESCAPE_1"], ["K03", "X_ESCAPE_2"], ["X_KRAKEN", "X_ESCAPE_3"]],
            bids: [1, 1, 0],
            config: { includeAdvanced: true, includeExtension: false },
        });
        state = playCard(state, rng, "p0", "G12");
        state = playCard(state, rng, "p1", "K03");
        state = playCard(state, rng, "p2", "X_KRAKEN");
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("TRICK_PLAY");
        expect(state.roundTricks[0].destroyed).toBe(true);
        expect(state.roundTricks[0].winnerSeat).toBeNull();
        expect(state.trick?.leaderSeat).toBe(1);
        expect(state.turnSeat).toBe(1);
        expect(state.players.every((p) => p.tricksWon === 0)).toBe(true);
    });
});

describe("Skull King — score Rascal/Cannonball et mode 2 joueurs fantôme", () => {
    it("Cannonball : choix simultané caché après révélation, puis scoring par stance", () => {
        let { state, rng } = customGame({
            hands: [["G05"], ["G09"], ["Y02"]],
            config: { scoringMode: "rascal", cannonball: true },
        });
        state = submitBids(state, rng, [1, 0, 0]);
        expect(state.phase).toBe("BID_REVEAL");
        expect(errorCode(() => applyAction(state, { type: "BEGIN_TRICKS", playerId: "p0" }, rng))).toBe("INVALID_PHASE");
        state = applyAction(state, { type: "CHOOSE_STANCE", playerId: "p0", stance: "cannonball" }, rng);
        expect(viewFor(state, "p1").players[0].stance).toBeNull();
        expect(viewFor(state, "p0").self?.stance).toBe("cannonball");
        state = applyAction(state, { type: "CHOOSE_STANCE", playerId: "p1", stance: "grapeshot" }, rng);
        state = applyAction(state, { type: "CHOOSE_STANCE", playerId: "p2", stance: "grapeshot" }, rng);
        expect(state.phase).toBe("TRICK_PLAY");
        expect(viewFor(state, "p2").players[0].stance).toBe("cannonball");
        state = playCard(state, rng, "p0", "G05");
        state = playCard(state, rng, "p1", "G09");
        state = playCard(state, rng, "p2", "Y02");
        state = resolveTrick(state, rng);
        const scores = state.roundScore!;
        const s0 = scores.find((s) => s.seat === 0)!;
        const s1 = scores.find((s) => s.seat === 1)!;
        const s2 = scores.find((s) => s.seat === 2)!;
        expect(s0.outcome).toBe("miss"); // Cannonball : p0 mise 1, 0 pli => 0
        expect(s0.base).toBe(0);
        expect(s1.outcome).toBe("glancing"); // Grapeshot : p1 mise 0, 1 pli => moitié
        expect(s1.base).toBe(5);
        expect(s2.outcome).toBe("exact"); // Grapeshot : p2 mise 0, 0 pli
        expect(s2.base).toBe(10);
    });

    it("2 joueurs : 3 mains distribuées, fantôme muet, joue toujours en second et ne score pas", () => {
        const { state: started, rng } = startRealGame(
            2,
            { includeAdvanced: true, includeExtension: true },
            "2p-deal",
        );
        expect(started.ghost).not.toBeNull();
        expect(started.ghost?.seat).toBe(GHOST_SEAT);
        expect(started.cardsDealt).toBe(1);
        expect(started.players.every((p) => p.hand.length === 1)).toBe(true);
        expect(started.ghost?.hand).toHaveLength(1);
        const deck2p = buildDeck({
            includeAdvanced: true,
            includeExtension: true,
            playerCount: 2,
        });
        const all = [
            ...started.players.flatMap((p) => p.hand),
            ...started.ghost!.hand,
            ...started.drawPile,
        ];
        expect(all).toHaveLength(deck2p.length);
        expect(new Set(all).size).toBe(deck2p.length);
        for (const removed of ["X_LOOT_1", "X_LOOT_2", "X_WILD15", "X_WALK_PLANK", "G00_14"]) {
            expect(all).not.toContain(removed);
        }
        // Le fantôme ne mise pas : seuls p0 et p1 votent.
        let state = applyAction(started, { type: "SUBMIT_BID", playerId: "p0", bid: 1 }, rng);
        state = applyAction(state, { type: "SUBMIT_BID", playerId: "p1", bid: 0 }, rng);
        expect(state.phase).toBe("BID_REVEAL");
        state = applyAction(state, { type: "BEGIN_TRICKS", playerId: "p0" }, rng);
        expect(state.turnSeat).toBe(0);
        const p0Card = state.players[0].hand[0];
        state = playCard(state, rng, "p0", p0Card);
        expect(state.trick?.plays).toHaveLength(2);
        expect(state.trick?.plays[1].seat).toBe(GHOST_SEAT);
        expect(state.turnSeat).toBe(1);
        const p1Card = state.players[1].hand[0];
        state = playCard(state, rng, "p1", p1Card);
        expect(state.phase).toBe("TRICK_RESOLVE");
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("ROUND_SCORING");
        expect(state.roundScore).toHaveLength(2);
        expect(state.roundScore?.some((s) => s.seat === GHOST_SEAT)).toBe(false);
    });

    it("2 joueurs : Tigresse du fantôme = Fuite, et s'il gagne il entame avec le meneur de manche en second", () => {
        let { state, rng } = customGame({
            hands: [
                ["X_ESCAPE_1", "X_ESCAPE_2"],
                ["G05", "G06"],
            ],
            ghostHand: ["K14", "X_TIGER"],
            config: { includeAdvanced: false, includeExtension: false },
            round: 1,
        });
        // p0 entame (roundLeaderSeat 0) ; le fantôme joue en second (carte du dessus = dernière).
        state = submitBids(state, rng, [0, 0]);
        state = applyAction(state, { type: "BEGIN_TRICKS", playerId: "p0" }, rng);
        state = playCard(state, rng, "p0", "X_ESCAPE_1");
        expect(state.trick?.plays[1].seat).toBe(GHOST_SEAT);
        expect(state.trick?.plays[1].cardId).toBe("X_TIGER");
        expect(state.trick?.plays[1].tigress).toBe("escape"); // Tigresse du fantôme = Fuite
        expect(state.turnSeat).toBe(1);
        // p1 gagne avec G05 face à Fuite + Tigresse-Fuite.
        state = playCard(state, rng, "p1", "G05");
        state = resolveTrick(state, rng);
        expect(state.roundTricks[0].winnerSeat).toBe(1);

        // Trick 1 : le fantôme gagne avec K14, puis entame le trick 2 ; le meneur de manche (p0) joue en second.
        const ghostWin = customGame({
            hands: [
                ["X_ESCAPE_1", "G02"],
                ["G05", "G06"],
            ],
            ghostHand: ["X_ESCAPE_2", "K14"],
            config: { includeAdvanced: false, includeExtension: false },
            round: 1,
        });
        ghostWin.state = submitBids(ghostWin.state, ghostWin.rng, [0, 0]);
        ghostWin.state = applyAction(
            ghostWin.state,
            { type: "BEGIN_TRICKS", playerId: "p0" },
            ghostWin.rng,
        );
        ghostWin.state = playCard(ghostWin.state, ghostWin.rng, "p0", "X_ESCAPE_1");
        ghostWin.state = playCard(ghostWin.state, ghostWin.rng, "p1", "G05");
        ghostWin.state = resolveTrick(ghostWin.state, ghostWin.rng);
        expect(ghostWin.state.roundTricks[0].winnerSeat).toBe(GHOST_SEAT);
        expect(ghostWin.state.ghost?.tricksWon).toBe(1);
        expect(ghostWin.state.trick?.leaderSeat).toBe(GHOST_SEAT);
        // Le fantôme a entamé (K14 retiré de sa main), p0 joue en second.
        expect(ghostWin.state.trick?.plays).toHaveLength(1);
        expect(ghostWin.state.trick?.plays[0].seat).toBe(GHOST_SEAT);
        expect(ghostWin.state.turnSeat).toBe(0);
    });

    it("deux joueurs : les rôles meneurs alternent à chaque manche", () => {
        let { state, rng } = startRealGame(2, { includeAdvanced: false, includeExtension: false }, "2p-alt");
        // Manche 1 : 2 joueurs, 1 carte, terminer la manche.
        state = applyAction(state, { type: "SUBMIT_BID", playerId: "p0", bid: 0 }, rng);
        state = applyAction(state, { type: "SUBMIT_BID", playerId: "p1", bid: 0 }, rng);
        state = applyAction(state, { type: "BEGIN_TRICKS", playerId: "p0" }, rng);
        expect(state.roundLeaderSeat).toBe(0);
        state = playCard(state, rng, "p0", state.players[0].hand[0]);
        state = playCard(state, rng, "p1", state.players[1].hand[0]);
        state = resolveTrick(state, rng);
        expect(state.phase).toBe("ROUND_SCORING");
        state = applyAction(state, { type: "CONTINUE_ROUND", playerId: "p0" }, rng);
        expect(state.round).toBe(2);
        expect(state.roundLeaderSeat).toBe(1);
        expect(state.phase).toBe("BIDDING");
    });
});

describe("Skull King — vue filtrée sans fuite", () => {
    it("ne révèle jamais mains adverses, pioche, défausse ni cartes forcées d'autrui", () => {
        let { state, rng } = prepareRound({
            hands: [
                ["P_JUANITA", "G02", "Y03"],
                ["G05", "G06", "B04"],
                ["K07", "K08", "X_ESCAPE_1"],
            ],
            drawPile: ["Y10", "Y11", "B12"],
            discardPile: ["K13", "G14"],
            bids: [0, 0, 0],
            config: { piratePowers: true },
        });
        const checkLeaks = (current: GameState) => {
            for (const viewer of current.players) {
                const serialized = serializeViewFor(current, viewer.id);
                const view = viewFor(current, viewer.id);
                expect(view.self?.hand).toEqual(viewer.hand);
                for (const other of current.players) {
                    if (other.id === viewer.id) continue;
                    for (const cardId of other.hand) {
                        expect(serialized).not.toContain(`"${cardId}"`);
                    }
                }
                for (const cardId of current.drawPile) {
                    if (view.self?.peekedCards?.includes(cardId)) continue;
                    expect(serialized).not.toContain(`"${cardId}"`);
                }
                for (const cardId of current.discardPile) {
                    expect(serialized).not.toContain(`"${cardId}"`);
                }
                expect(serialized).not.toContain('"drawPile":');
                expect(serialized).not.toContain('"discardPile":');
                expect(serialized).not.toContain('"forcedCards":');
                expect(serialized).not.toContain('"peeksBySeat":');
            }
        };
        checkLeaks(state);
        state = playCard(state, rng, "p0", "P_JUANITA");
        checkLeaks(state);
        state = playCard(state, rng, "p1", "G05");
        checkLeaks(state);
        state = playCard(state, rng, "p2", "K07");
        state = resolveTrick(state, rng);
        checkLeaks(state);
        state = applyAction(state, { type: "ABILITY_USE", playerId: "p0" }, rng);
        checkLeaks(state);
        state = applyAction(state, { type: "ABILITY_PEEK", playerId: "p0" }, rng);
        checkLeaks(state);
        const ownSerialized = serializeViewFor(state, "p0");
        expect(ownSerialized).toContain('"Y10"'); // peek privé uniquement pour Juanita
        expect(serializeViewFor(state, "p1")).not.toContain('"Y10"');
    });

    it("n'embarque plus l'historique des événements et sa taille n'en dépend pas", () => {
        const { state } = customGame({
            hands: [["G05", "G06"], ["G07", "G08"], ["G09", "G10"]],
            drawPile: ["K14", "Y14"],
        });
        const view = viewFor(state, "p0");
        expect(view).not.toHaveProperty("events");
        const baseline = serializeViewFor(state, "p0");
        expect(baseline).not.toContain('"events"');
        const manyEvents: GameState = {
            ...state,
            events: Array.from({ length: 600 }, (_, index) => ({
                type: "CARD_PLAYED" as const,
                seat: index % 3,
                cardId: "G05",
            })),
        };
        const withEvents = serializeViewFor(manyEvents, "p0");
        expect(withEvents).toBe(baseline);
        expect(withEvents.length).toBeLessThan(8_000);
    });

    it("la vue est une copie détachée (mutations internes sans effet sur la vue)", () => {
        const { state } = customGame({
            hands: [["G05", "G06"], ["G07", "G08"], ["G09", "G10"]],
        });
        const view = viewFor(state, "p0");
        const hand = view.self!.hand;
        state.players[0].hand.push("K14");
        expect(view.self!.hand).toEqual(hand);
        expect(view.self!.hand).not.toContain("K14");
    });

    it("la vue spectateur (viewer null) n'expose aucune main ni identité privée", () => {
        const { state } = customGame({
            hands: [["G05", "G06"], ["G07", "G08"], ["G09", "G10"]],
            drawPile: ["K14", "Y14"],
        });
        const spectator = viewFor(state, null);
        expect(spectator.self).toBeNull();
        expect(spectator.players.every((p) => !("hand" in p))).toBe(true);
        const serialized = serializeViewFor(state, null);
        for (const cardId of ["G05", "G07", "G09", "K14", "Y14"]) {
            expect(serialized).not.toContain(`"${cardId}"`);
        }
    });
});

describe("Skull King — bots purs (RNG injecté)", () => {
    it("chooseBid borne la mise et chooseCard/chooseMousseAction renvoient des actions légales", () => {
        const { state, rng } = prepareRound({
            hands: [["G14", "K13"], ["G05", "G06"], ["G07", "G08"]],
            bids: [1, 0, 0],
        });
        const bid = chooseBid(state, "p1");
        expect(Number.isInteger(bid)).toBe(true);
        expect(bid).toBeGreaterThanOrEqual(0);
        expect(bid).toBeLessThanOrEqual(state.cardsDealt);
        const card = chooseCard(state, "p0", createSeededRng("bot-card"));
        expect(card?.type).toBe("PLAY_CARD");
        if (card && card.type === "PLAY_CARD") {
            const next = applyAction(state, card, rng);
            expect(next.phase).toBe("TRICK_PLAY");
            expect(next.trick?.plays).toHaveLength(1);
        }
        expect(chooseCard(state, "p1", createSeededRng("bot-card-2"))).toBeNull();
        const mousse = chooseMousseAction(state, "p0", createSeededRng("mousse"));
        expect(mousse?.type).toBe("PLAY_CARD");
        const captain = chooseCaptainAction(state, "p0", createSeededRng("captain"));
        expect(captain?.type).toBe("PLAY_CARD");
        const bidding = customGame({
            hands: [["G14"], ["G05"], ["G07"]],
        });
        const mousseBid = chooseMousseAction(bidding.state, "p0", createSeededRng("mousse-bid"));
        expect(mousseBid?.type).toBe("SUBMIT_BID");
        if (mousseBid?.type === "SUBMIT_BID") {
            expect(mousseBid.bid).toBe(chooseBid(bidding.state, "p0"));
        }
    });

    it("Capitaine vise sa mise : prend un pli quand il en a besoin et se couche quand la mise est atteinte", () => {
        // p2 entame G10, p0 (Capitaine) a G14 (gagnant) et G02 (perdant) à fournir.
        const needs = prepareRound({
            hands: [["G14", "G02"], ["G11", "G04"], ["G10", "G03"]],
            bids: [1, 0, 0],
            roundLeaderSeat: 2,
        });
        let stateNeeds = applyAction(
            needs.state,
            { type: "PLAY_CARD", playerId: "p2", cardId: "G10" },
            needs.rng,
        );
        expect(stateNeeds.turnSeat).toBe(0);
        const winning = chooseCaptainAction(stateNeeds, "p0", createSeededRng("cap-needs"));
        expect(winning).toMatchObject({ type: "PLAY_CARD", playerId: "p0", cardId: "G14" });
        stateNeeds = applyAction(stateNeeds, winning!, needs.rng);

        const met = prepareRound({
            hands: [["G14", "G02"], ["G11", "G04"], ["G10", "G03"]],
            bids: [0, 0, 0],
            roundLeaderSeat: 2,
        });
        let stateMet = applyAction(
            met.state,
            { type: "PLAY_CARD", playerId: "p2", cardId: "G10" },
            met.rng,
        );
        expect(stateMet.turnSeat).toBe(0);
        const ducking = chooseCaptainAction(stateMet, "p0", createSeededRng("cap-met"));
        expect(ducking).toMatchObject({ type: "PLAY_CARD", playerId: "p0", cardId: "G02" });
        stateMet = applyAction(stateMet, ducking!, met.rng);
        expect(stateMet.trick?.plays.at(-1)?.cardId).toBe("G02");
    });

    it("chooseSmallestLegalPlay choisit la plus petite carte légale avec des déclarations valides", () => {
        const numbers = prepareRound({
            hands: [["G09", "G02"], ["G11", "G04"], ["G10", "G03"]],
            bids: [0, 0, 0],
            roundLeaderSeat: 2,
        });
        const afterLead = applyAction(
            numbers.state,
            { type: "PLAY_CARD", playerId: "p2", cardId: "G10" },
            numbers.rng,
        );
        const smallest = chooseSmallestLegalPlay(afterLead, "p0");
        expect(smallest).toMatchObject({ type: "PLAY_CARD", playerId: "p0", cardId: "G02" });
        expect(() => applyAction(afterLead, smallest!, numbers.rng)).not.toThrow();

        const tigress = prepareRound({
            hands: [["X_TIGER", "G05"], ["G11", "G04"], ["Y10", "G03"]],
            bids: [0, 0, 0],
            roundLeaderSeat: 2,
        });
        const afterTigressLead = applyAction(
            tigress.state,
            { type: "PLAY_CARD", playerId: "p2", cardId: "Y10" },
            tigress.rng,
        );
        const escape = chooseSmallestLegalPlay(afterTigressLead, "p0");
        expect(escape).toMatchObject({
            type: "PLAY_CARD",
            playerId: "p0",
            cardId: "X_TIGER",
            tigress: "escape",
        });
        expect(() => applyAction(afterTigressLead, escape!, tigress.rng)).not.toThrow();
    });

    it("chooseTimeoutAbilityAction passe un pouvoir optionnel et choisit une action légale pour un pouvoir obligatoire", () => {
        const offer = prepareRound({
            hands: [["P_ROSIE", "G07"], ["G01", "G08"], ["G02", "G09"]],
            bids: [1, 0, 0],
            config: { piratePowers: true },
        });
        let ability = applyAction(
            offer.state,
            { type: "PLAY_CARD", playerId: "p0", cardId: "P_ROSIE" },
            offer.rng,
        );
        ability = applyAction(ability, { type: "PLAY_CARD", playerId: "p1", cardId: "G01" }, offer.rng);
        ability = applyAction(ability, { type: "PLAY_CARD", playerId: "p2", cardId: "G02" }, offer.rng);
        expect(ability.phase).toBe("TRICK_RESOLVE");
        ability = applyAction(ability, { type: "RESOLVE_TRICK", playerId: "p0" }, offer.rng);
        expect(ability.phase).toBe("ABILITY_PENDING");
        expect(ability.pendingAbility?.kind).toBe("offer");
        const skip = chooseTimeoutAbilityAction(ability, "p0", createSeededRng("ability-skip"));
        expect(skip).toMatchObject({ type: "ABILITY_SKIP", playerId: "p0" });
        expect(() => applyAction(ability, skip!, offer.rng)).not.toThrow();

        const used = applyAction(
            ability,
            { type: "ABILITY_USE", playerId: "p0", power: "rosie" },
            offer.rng,
        );
        expect(used.pendingAbility?.kind).toBe("rosieLeader");
        const forced = chooseTimeoutAbilityAction(used, "p0", createSeededRng("ability-forced"));
        expect(forced?.type).toBe("ABILITY_CHOOSE_LEADER");
        if (forced?.type === "ABILITY_CHOOSE_LEADER") {
            expect([0, 1, 2]).toContain(forced.targetSeat);
        }
        expect(() => applyAction(used, forced!, offer.rng)).not.toThrow();
    });
});
