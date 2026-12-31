import { describe, expect, it } from "vitest";
import { buildDeck, DECK_SIZES, type CardId } from "@/lib/games/skull-king/catalog";
import {
    MAX_TIEBREAK_ROUNDS,
    TOTAL_ROUNDS,
    cardsForRound,
    dealRound,
} from "@/lib/games/skull-king/deck";
import {
    describeSkullKingConfig,
    skullKingDeckSize,
} from "@/lib/games/skull-king/lobby-copy";
import { applyAction, createGame } from "@/lib/games/skull-king/reducer";
import { SKULL_KING_REFERENCE } from "@/lib/games/skull-king/reference-copy";
import { resolveTrick } from "@/lib/games/skull-king/resolve-trick";
import { createSeededRng } from "@/lib/games/skull-king/rng";
import { buildScoreboard } from "@/lib/games/skull-king/scoreboard";
import type {
    GameState,
    SkullKingConfig,
    TrickPlay,
} from "@/lib/games/skull-king/types";
import { viewFor } from "@/lib/games/skull-king/view";

function play(seat: number, cardId: string, extra: Partial<TrickPlay> = {}): TrickPlay {
    return { seat, cardId, isExtraVolley: false, ...extra };
}

function resolve(plays: TrickPlay[], demandedSuit: "G" | "Y" | "B" | "K" | null = null) {
    return resolveTrick({ plays, demandedSuit });
}

function makeStartedState(
    playerCount = 3,
    config?: Partial<SkullKingConfig>,
): { state: GameState; rng: ReturnType<typeof createSeededRng> } {
    const rng = createSeededRng("regles-officielles");
    const players = Array.from({ length: playerCount }, (_, index) => ({
        id: `p${index}`,
        name: `Joueur ${index}`,
    }));
    let state = createGame({ players, config, rng });
    state = applyAction(state, { type: "START_GAME", playerId: state.hostPlayerId }, rng);
    return { state, rng };
}

function scoringState(
    state: GameState,
    scores: number[],
    round: number,
    totalRounds = round,
): GameState {
    return {
        ...state,
        phase: "ROUND_SCORING",
        round,
        totalRounds,
        roundScore: [],
        players: state.players.map((player, index) => ({
            ...player,
            score: scores[index] ?? 0,
            bid: 0,
            bidSubmitted: true,
            tricksWon: 0,
        })),
    };
}

function referenceText(): string {
    const chunks: string[] = [
        SKULL_KING_REFERENCE.kicker,
        SKULL_KING_REFERENCE.title,
        SKULL_KING_REFERENCE.lead,
    ];
    for (const section of SKULL_KING_REFERENCE.sections) {
        chunks.push(section.title, section.lead);
        for (const block of section.blocks) {
            if (block.kind === "paragraph" || block.kind === "note") chunks.push(block.text);
            else if (block.kind === "list") chunks.push(...block.items);
            else for (const row of block.rows) chunks.push(row.label, row.text);
        }
    }
    return chunks.join("\n");
}

describe("Skull King — règles officielles : égalité finale et manches de départage", () => {
    it("joue une manche de départage après la manche 10 en cas d'égalité au sommet", () => {
        const { state, rng } = makeStartedState(3);
        const tied = scoringState(state, [100, 100, 50], TOTAL_ROUNDS);
        const next = applyAction(
            tied,
            { type: "CONTINUE_ROUND", playerId: "p0" },
            rng,
        );

        expect(next.phase).toBe("BIDDING");
        expect(next.round).toBe(TOTAL_ROUNDS + 1);
        expect(next.totalRounds).toBe(TOTAL_ROUNDS + 1);
        // La manche de départage reprend la distribution de la manche 10 (3 joueurs, base 70).
        expect(next.cardsDealt).toBe(cardsForRound(TOTAL_ROUNDS, 70, 3));
        expect(next.cardsDealt).toBe(10);
        expect(next.players.every((player) => player.hand.length === 10)).toBe(true);
        // Le donneur/entameur continue de tourner : (11 - 1) % 3 = 1.
        expect(next.roundLeaderSeat).toBe(1);
        expect(next.events.some((event) => event.type === "ROUND_STARTED" && event.round === 11)).toBe(
            true,
        );
        const view = viewFor(next, "p0");
        expect(view.round).toBe(11);
        expect(view.totalRounds).toBe(11);
        const board = buildScoreboard(view);
        expect(board.rounds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
        expect(board.activeRound).toBe(11);
    });

    it("enchaîne les départages tant que l'égalité persiste puis couronne le vainqueur unique", () => {
        const { state, rng } = makeStartedState(3);
        const round10 = scoringState(state, [100, 100, 50], 10);
        const round11 = applyAction(round10, { type: "CONTINUE_ROUND", playerId: "p0" }, rng);
        expect(round11.round).toBe(11);

        const stillTied = scoringState(round11, [150, 150, 80], 11, 11);
        const round12 = applyAction(stillTied, { type: "CONTINUE_ROUND", playerId: "p0" }, rng);
        expect(round12.round).toBe(12);
        expect(round12.totalRounds).toBe(12);
        expect(round12.phase).toBe("BIDDING");

        const decided = scoringState(round12, [220, 150, 80], 12, 12);
        const end = applyAction(decided, { type: "CONTINUE_ROUND", playerId: "p0" }, rng);
        expect(end.phase).toBe("GAME_END");
        expect(end.round).toBe(12);
        expect(end.winnerSeats).toEqual([0]);
        expect(end.winnerIds).toEqual(["p0"]);
    });

    it("termine directement sans départage si le leader est unique après la manche 10", () => {
        const { state, rng } = makeStartedState(3);
        const decided = scoringState(state, [130, 100, 70], 10);
        const end = applyAction(decided, { type: "CONTINUE_ROUND", playerId: "p0" }, rng);
        expect(end.phase).toBe("GAME_END");
        expect(end.round).toBe(10);
        expect(end.totalRounds).toBe(10);
        expect(end.winnerSeats).toEqual([0]);
    });

    it("plafonne les manches de départage et retombe sur une victoire partagée si l'égalité persiste", () => {
        const { state, rng } = makeStartedState(3);
        const capRound = TOTAL_ROUNDS + MAX_TIEBREAK_ROUNDS;
        const capped = scoringState(state, [200, 200, 100], capRound, capRound);
        const end = applyAction(capped, { type: "CONTINUE_ROUND", playerId: "p0" }, rng);
        expect(end.phase).toBe("GAME_END");
        expect(end.round).toBe(capRound);
        expect(end.totalRounds).toBe(capRound);
        expect(end.winnerSeats).toEqual([0, 1]);
        expect(
            end.events.some((event) => event.type === "ROUND_STARTED" && event.round === capRound + 1),
        ).toBe(false);
        expect(end.events.at(-1)?.type).toBe("GAME_ENDED");
    });

    it("réinitialise totalRounds à 10 lors d'une revanche", () => {
        const { state, rng } = makeStartedState(3);
        const ended: GameState = {
            ...scoringState(state, [200, 100, 50], 12, 12),
            phase: "GAME_END",
            winnerSeats: [0],
            winnerIds: ["p0"],
        };
        const rematch = applyAction(ended, { type: "REMATCH", playerId: "p0" }, rng);
        expect(rematch.phase).toBe("LOBBY");
        expect(rematch.round).toBe(0);
        expect(rematch.totalRounds).toBe(10);
    });
});

describe("Skull King — règles officielles : Casier de Davy Jones, Baleine et Raie sans carte gagnante", () => {
    it("Casier de Davy Jones sans carte gagnante : l'entameur initial du pli relance", () => {
        const result = resolve([
            play(0, "X_KRAKEN"),
            play(1, "X_DAVY_JONES"),
            play(2, "X_WHALE"),
        ]);
        expect(result.davySeat).toBe(1);
        expect(result.winnerSeat).toBeNull();
        expect(result.discarded).toBe(true);
        expect(result.nextLeaderSeat).toBe(0);
        expect(result.davyDestroyedCardIds).toEqual(["X_KRAKEN", "X_WHALE"]);
    });

    it("Baleine blanche sans numérotée : le gagnant hypothétique sans la Baleine entame", () => {
        const pirate = resolve([
            play(0, "P_ROSIE"),
            play(1, "X_ESCAPE_1"),
            play(2, "X_WHALE"),
        ]);
        expect(pirate.winnerSeat).toBeNull();
        expect(pirate.discarded).toBe(true);
        expect(pirate.nextLeaderSeat).toBe(0);

        const escapes = resolve([
            play(0, "X_ESCAPE_1"),
            play(1, "X_ESCAPE_2"),
            play(2, "X_WHALE"),
        ]);
        expect(escapes.nextLeaderSeat).toBe(0);

        const cycle = resolve([
            play(0, "X_SKULL_KING"),
            play(1, "X_MERMAID_1"),
            play(2, "X_WHALE"),
        ]);
        expect(cycle.nextLeaderSeat).toBe(1); // sans la Baleine, la Sirène bat le Roi des Crânes
    });

    it("Raie tachetée sans numérotée : même règle que la Baleine", () => {
        const result = resolve([play(0, "P_MARY"), play(1, "X_STINGRAY")]);
        expect(result.winnerSeat).toBeNull();
        expect(result.discarded).toBe(true);
        expect(result.nextLeaderSeat).toBe(0);
    });
});

describe("Skull King — règles officielles : combinaisons de cartes et distribution", () => {
    it("autorise les 4 combinaisons avancées × légendaires (70 / 74 / 89 / 93)", () => {
        const base = buildDeck({ includeAdvanced: false, includeExtension: false });
        const advanced = buildDeck({ includeAdvanced: true, includeExtension: false });
        const extensionOnly = buildDeck({ includeAdvanced: false, includeExtension: true });
        const both = buildDeck({ includeAdvanced: true, includeExtension: true });
        expect(base).toHaveLength(DECK_SIZES.base);
        expect(advanced).toHaveLength(DECK_SIZES.advanced);
        expect(extensionOnly).toHaveLength(DECK_SIZES.extensionOnly);
        expect(both).toHaveLength(DECK_SIZES.extension);
        expect(extensionOnly).not.toContain("X_KRAKEN");
        expect(extensionOnly).toContain("P_MARY");
        expect(both).toContain("X_KRAKEN");
        expect(both).toContain("P_MARY");

        const configs: Array<[boolean, boolean, number]> = [
            [false, false, 70],
            [true, false, 74],
            [false, true, 89],
            [true, true, 93],
        ];
        for (const [includeAdvanced, includeExtension, expected] of configs) {
            const config = { includeAdvanced, includeExtension, scoringMode: "classic" as const, cannonball: false, piratePowers: false };
            expect(skullKingDeckSize(config)).toBe(expected);
            expect(describeSkullKingConfig(config)[0].value).toContain(`${expected} cartes`);
        }
        const reference = referenceText();
        expect(reference).toContain("89 (base + légendaires)");
        expect(reference).toContain("93 (les deux)");
    });

    it("démarre une partie en légendaires seules sans les cartes avancées", () => {
        const { state } = makeStartedState(3, { includeExtension: true, piratePowers: true });
        expect(state.config.includeExtension).toBe(true);
        expect(state.config.includeAdvanced).toBe(false);
        const all: CardId[] = [
            ...state.players.flatMap((player) => player.hand),
            ...state.drawPile,
        ];
        expect(all).toHaveLength(89);
        expect(all).toContain("P_MARY");
        expect(all).not.toContain("X_KRAKEN");
    });

    it("exige les 93 cartes pour 9 joueurs", () => {
        const rng = createSeededRng("neuf");
        const players = Array.from({ length: 9 }, (_, index) => ({
            id: `p${index}`,
            name: `Joueur ${index}`,
        }));
        expect(() =>
            createGame({ players, config: { includeExtension: true }, rng }),
        ).toThrow(/9 joueurs/);
        const nine = createGame({
            players,
            config: { includeAdvanced: true, includeExtension: true },
            rng,
        });
        expect(nine.players).toHaveLength(9);
    });

    it("distribue au maximum 8 cartes aux manches 9-10 à 8 joueurs (74/89/93 cartes)", () => {
        for (const deckSize of [70, 74, 89, 93]) {
            expect(cardsForRound(9, deckSize, 8)).toBe(8);
            expect(cardsForRound(10, deckSize, 8)).toBe(8);
        }
        expect(cardsForRound(10, 93, 9)).toBe(10);
        expect(cardsForRound(11, 74, 8)).toBe(8);

        const deck = buildDeck({ includeAdvanced: true, includeExtension: false });
        const deal = dealRound(deck, 8, 10, createSeededRng("8p-74"));
        expect(deal.cardsPerPlayer).toBe(8);
        expect(deal.hands).toHaveLength(8);
        expect(deal.hands.every((hand) => hand.length === 8)).toBe(true);
        expect(deal.drawPile).toHaveLength(74 - 64);
    });
});
