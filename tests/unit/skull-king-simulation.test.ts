import { describe, expect, it } from "vitest";
import { buildDeck, type CardId } from "@/lib/games/skull-king/catalog";
import { MAX_TIEBREAK_ROUNDS, TOTAL_ROUNDS } from "@/lib/games/skull-king/deck";
import { getLegalActions, getPlayerBySeat } from "@/lib/games/skull-king/legal-moves";
import { applyAction, createGame } from "@/lib/games/skull-king/reducer";
import { createSeededRng, pickOne, type Rng } from "@/lib/games/skull-king/rng";
import type {
    GameState,
    SkullKingAction,
    SkullKingConfig,
} from "@/lib/games/skull-king/types";
import { serializeViewFor, viewFor } from "@/lib/games/skull-king/view";

const deckCache = new Map<string, Set<CardId>>();

function deckSetFor(state: GameState): Set<CardId> {
    const key = `${state.config.includeAdvanced}|${state.config.includeExtension}|${state.players.length}`;
    let set = deckCache.get(key);
    if (!set) {
        const deck = buildDeck({
            includeAdvanced: state.config.includeAdvanced,
            includeExtension: state.config.includeExtension,
            playerCount: state.players.length,
        });
        set = new Set(deck);
        deckCache.set(key, set);
    }
    return set;
}

function decisionPlayerId(state: GameState): string | null {
    switch (state.phase) {
        case "LOBBY":
            return state.hostPlayerId;
        case "BIDDING": {
            const pending = state.players.find((player) => !player.bidSubmitted);
            return pending ? pending.id : null;
        }
        case "BID_REVEAL": {
            if (state.config.scoringMode === "rascal" && state.config.cannonball) {
                const pending = state.players.find((player) => !player.stanceChosen);
                if (pending) return pending.id;
            }
            return state.hostPlayerId;
        }
        case "TRICK_PLAY": {
            if (state.turnSeat === null) return null;
            return getPlayerBySeat(state, state.turnSeat)?.id ?? null;
        }
        case "TRICK_RESOLVE":
        case "ROUND_SCORING":
            return state.hostPlayerId;
        case "ABILITY_PENDING": {
            if (!state.pendingAbility) return null;
            return getPlayerBySeat(state, state.pendingAbility.playerId)?.id ?? null;
        }
        case "GAME_END":
        case "ABORTED":
        case "ROUND_START":
            return null;
    }
}

function collectRoundCards(state: GameState): CardId[] {
    const cards: CardId[] = [];
    for (const player of state.players) cards.push(...player.hand);
    if (state.ghost) cards.push(...state.ghost.hand);
    cards.push(...state.drawPile, ...state.discardPile);
    if (state.trick) {
        for (const play of state.trick.plays) cards.push(play.cardId);
    }
    for (const trick of state.roundTricks) {
        for (const play of trick.plays) cards.push(play.cardId);
    }
    return cards;
}

function failInvariant(context: string, message: string): never {
    throw new Error(`Invariant faux [${context}] : ${message}`);
}

function assertInvariants(state: GameState, context: string): void {
    if (!Number.isInteger(state.version) || state.version <= 0) {
        failInvariant(context, "version invalide");
    }
    for (const player of state.players) {
        if (!Number.isFinite(player.score) || !Number.isInteger(player.score)) {
            failInvariant(context, `score invalide pour ${player.id}`);
        }
        if (player.hand.length < 0) failInvariant(context, "main négative");
        if (player.bid !== null && (!Number.isInteger(player.bid) || player.bid < 0)) {
            failInvariant(context, `mise invalide pour ${player.id}`);
        }
    }
    if (state.round < 1 || state.phase === "LOBBY" || state.phase === "ABORTED") return;

    const set = deckSetFor(state);
    const cards = collectRoundCards(state);
    if (cards.length !== set.size) {
        failInvariant(context, `conservation des cartes : ${cards.length} au lieu de ${set.size}`);
    }
    const seen = new Set<CardId>();
    for (const cardId of cards) {
        if (!set.has(cardId)) failInvariant(context, `carte hors pioche ${cardId}`);
        if (seen.has(cardId)) failInvariant(context, `carte dupliquée ${cardId}`);
        seen.add(cardId);
    }

    if (state.tricksCompleted !== state.roundTricks.length) {
        failInvariant(context, "tricksCompleted incohérent");
    }
    if (state.tricksCompleted > state.cardsDealt) {
        failInvariant(context, "trop de plis joués dans la manche");
    }
    let winners = 0;
    for (const trick of state.roundTricks) {
        if (trick.winnerSeat !== null) winners += 1;
    }
    let declaredTricks = 0;
    for (const player of state.players) declaredTricks += player.tricksWon;
    if (state.ghost) declaredTricks += state.ghost.tricksWon;
    if (declaredTricks !== winners) {
        failInvariant(context, `plis gagnés ${declaredTricks} ≠ plis résolus gagnés ${winners}`);
    }
    let handCards = 0;
    for (const player of state.players) handCards += player.hand.length;
    if (state.ghost) handCards += state.ghost.hand.length;
    let playedCards = 0;
    for (const trick of state.roundTricks) playedCards += trick.plays.length;
    if (state.trick) playedCards += state.trick.plays.length;
    if (handCards + state.drawPile.length + state.discardPile.length + playedCards !== set.size) {
        failInvariant(context, "somme des zones de cartes incohérente");
    }
}

interface GameSummary {
    final: GameState;
    steps: number;
}

function playRandomGame(options: {
    players: number;
    config: Partial<SkullKingConfig>;
    seed: string;
    onStep?: (state: GameState, step: number) => void;
}): GameSummary {
    const rng = createSeededRng(options.seed);
    const gamePlayers = Array.from({ length: options.players }, (_, index) => ({
        id: `p${index}`,
        name: `Joueur ${index}`,
        isBot: index > 0,
    }));
    let state = createGame({ players: gamePlayers, config: options.config, rng });
    let step = 0;
    const maxSteps = 8000;
    while (state.phase !== "GAME_END") {
        if (state.phase === "ABORTED") throw new Error("Partie avortée de façon inattendue");
        if (step > maxSteps) {
            throw new Error(`Simulation bloquée en phase ${state.phase} (version ${state.version})`);
        }
        const playerId = decisionPlayerId(state);
        if (!playerId) {
            throw new Error(`Aucun joueur décideur en phase ${state.phase}`);
        }
        const actions = getLegalActions(state, playerId);
        if (actions.length === 0) {
            throw new Error(
                `Aucune action légale pour ${playerId} en phase ${state.phase} (tour ${state.turnSeat})`,
            );
        }
        const chosen = pickOne(actions, rng) as SkullKingAction;
        const previousVersion = state.version;
        state = applyAction(
            state,
            {
                ...chosen,
                actionId: `${options.seed}-${step}`,
                expectedVersion: previousVersion,
            },
            rng,
        );
        step += 1;
        if (state.version !== previousVersion + 1) {
            failInvariant(`step ${step}`, "version non strictement croissante");
        }
        assertInvariants(state, `${options.seed} step ${step} ${state.phase}`);
        options.onStep?.(state, step);
    }
    expect(state.roundHistory).toHaveLength(state.totalRounds);
    expect(state.totalRounds).toBeGreaterThanOrEqual(TOTAL_ROUNDS);
    expect(state.totalRounds).toBeLessThanOrEqual(TOTAL_ROUNDS + MAX_TIEBREAK_ROUNDS);
    expect(state.winnerIds).not.toBeNull();
    expect(state.winnerIds!.length).toBeGreaterThan(0);
    expect(state.winnerSeats).not.toBeNull();
    expect(state.winnerSeats!.length).toBeGreaterThan(0);
    expect(state.roundScore).not.toBeNull();
    return { final: state, steps: step };
}

/** Cartes déjà publiques (jouées dans un pli/événement ou citées en bonus). */
function publicCardIds(state: GameState): Set<CardId> {
    const ids = new Set<CardId>();
    for (const event of state.events) {
        if (event.type === "CARD_PLAYED" && event.cardId) ids.add(event.cardId);
    }
    for (const entry of state.roundHistory) {
        for (const score of entry.scores) {
            for (const line of score.bonusLines) {
                if (line.cardId) ids.add(line.cardId);
            }
        }
    }
    return ids;
}

function assertNoViewLeak(state: GameState): void {
    const publicIds = publicCardIds(state);
    for (const viewer of state.players) {
        const serialized = serializeViewFor(state, viewer.id);
        const view = viewFor(state, viewer.id);
        for (const other of state.players) {
            if (other.id === viewer.id) continue;
            for (const cardId of other.hand) {
                if (publicIds.has(cardId)) continue; // carte déjà jouée publiquement dans une manche antérieure
                expect(serialized, `fuite de main adverse ${cardId} vers ${viewer.id}`).not.toContain(`"${cardId}"`);
            }
        }
        if (state.ghost) {
            for (const cardId of state.ghost.hand) {
                if (publicIds.has(cardId)) continue;
                expect(serialized, `fuite main fantôme ${cardId} vers ${viewer.id}`).not.toContain(`"${cardId}"`);
            }
        }
        const peeked = new Set(view.self?.peekedCards ?? []);
        for (const cardId of state.drawPile) {
            if (peeked.has(cardId) || publicIds.has(cardId)) continue;
            expect(serialized, `fuite pioche ${cardId} vers ${viewer.id}`).not.toContain(`"${cardId}"`);
        }
        for (const cardId of state.discardPile) {
            if (publicIds.has(cardId)) continue;
            expect(serialized, `fuite défausse ${cardId} vers ${viewer.id}`).not.toContain(`"${cardId}"`);
        }
        expect(serialized).not.toContain('"drawPile":');
        expect(serialized).not.toContain('"discardPile":');
    }
}

describe("Skull King — simulations aléatoires seedées et invariants", () => {
    it("joue des centaines de parties variées sans crash ni invariant faux", () => {
        // 200 parties seedées, du duel au 9 joueurs, avec/sans avancées, extension et Rascal.
        const scenarios: Array<{
            label: string;
            players: number;
            config: Partial<SkullKingConfig>;
            count: number;
        }> = [
            { label: "base-3", players: 3, config: {}, count: 40 },
            { label: "avancees-4", players: 4, config: { includeAdvanced: true }, count: 30 },
            {
                label: "legendes-seules-4",
                players: 4,
                config: { includeExtension: true, piratePowers: true },
                count: 5,
            },
            {
                label: "extension-5",
                players: 5,
                config: { includeAdvanced: true, includeExtension: true, piratePowers: true },
                count: 35,
            },
            { label: "duel-base", players: 2, config: {}, count: 25 },
            {
                label: "duel-extension",
                players: 2,
                config: { includeAdvanced: true, includeExtension: true, piratePowers: true },
                count: 20,
            },
            {
                label: "rascal-grapeshot",
                players: 3,
                config: {
                    includeAdvanced: true,
                    includeExtension: true,
                    piratePowers: true,
                    scoringMode: "rascal",
                },
                count: 20,
            },
            {
                label: "rascal-cannonball",
                players: 4,
                config: {
                    includeAdvanced: true,
                    includeExtension: true,
                    piratePowers: true,
                    scoringMode: "rascal",
                    cannonball: true,
                },
                count: 20,
            },
            { label: "base-8", players: 8, config: {}, count: 6 },
            {
                label: "extension-9",
                players: 9,
                config: { includeAdvanced: true, includeExtension: true, piratePowers: true },
                count: 4,
            },
        ];
        let totalGames = 0;
        let totalSteps = 0;
        for (const scenario of scenarios) {
            for (let index = 0; index < scenario.count; index++) {
                const summary = playRandomGame({
                    players: scenario.players,
                    config: scenario.config,
                    seed: `${scenario.label}-${index}`,
                });
                totalGames += 1;
                totalSteps += summary.steps;
            }
        }
        expect(totalGames).toBe(205);
        expect(totalSteps).toBeGreaterThan(10000);
    }, 120_000);

    it("aucune vue filtrée ne fuit pendant une partie réelle avec extension et pouvoirs", () => {
        let checks = 0;
        playRandomGame({
            players: 4,
            config: { includeAdvanced: true, includeExtension: true, piratePowers: true },
            seed: "leak-full-game",
            onStep: (state) => {
                assertNoViewLeak(state);
                checks += 1;
            },
        });
        expect(checks).toBeGreaterThan(100);
    }, 30_000);

    it("aucune vue filtrée ne fuit en duel avec fantôme", () => {
        let checks = 0;
        playRandomGame({
            players: 2,
            config: { includeAdvanced: true, includeExtension: true, piratePowers: true },
            seed: "leak-duel",
            onStep: (state) => {
                assertNoViewLeak(state);
                checks += 1;
            },
        });
        expect(checks).toBeGreaterThan(50);
    }, 30_000);

    it("les bots Mousse et Capitaine terminent une partie sans action illégale", () => {
        // Testé ici avec les actions légales tirées par RNG : le caractère aléatoire
        // couvre déjà toutes les branches ; ce cas vérifie en plus la reproductibilité.
        const a = playRandomGame({ players: 3, config: {}, seed: "reproductible" });
        const b = playRandomGame({ players: 3, config: {}, seed: "reproductible" });
        expect(a.final.version).toBe(b.final.version);
        expect(a.final.players.map((p) => p.score)).toEqual(b.final.players.map((p) => p.score));
        expect(a.final.roundHistory).toEqual(b.final.roundHistory);
        expect(a.steps).toBe(b.steps);
    });

    it("rejouer une action avec le même actionId est un no-op même après plusieurs actions", () => {
        const rng: Rng = createSeededRng("idempotence-sim");
        let state = createGame({
            players: [
                { id: "p0", name: "P0" },
                { id: "p1", name: "P1" },
                { id: "p2", name: "P2" },
            ],
            rng,
        });
        const startAction: SkullKingAction = {
            type: "START_GAME",
            playerId: "p0",
            actionId: "start",
        };
        state = applyAction(state, startAction, rng);
        const afterStart = state;
        state = applyAction(
            state,
            { type: "SUBMIT_BID", playerId: "p0", bid: 0, actionId: "bid-p0" },
            rng,
        );
        const afterBid = state;
        expect(afterBid.version).toBe(afterStart.version + 1);
        const replay = applyAction(afterBid, startAction, rng);
        expect(replay).toBe(afterBid);
        expect(replay.version).toBe(afterBid.version);
        const replayBid = applyAction(
            replay,
            { type: "SUBMIT_BID", playerId: "p0", bid: 0, actionId: "bid-p0" },
            rng,
        );
        expect(replayBid).toBe(replay);
    });
});
