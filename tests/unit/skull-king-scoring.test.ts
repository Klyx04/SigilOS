import { describe, expect, it } from "vitest";
import { createSeededRng } from "@/lib/games/skull-king/rng";
import { createGame } from "@/lib/games/skull-king/reducer";
import {
    computePlayerScore,
    computeRoundScores,
    getCapturedCardIds,
} from "@/lib/games/skull-king/scoring";
import type { CardId } from "@/lib/games/skull-king/catalog";
import type {
    LootAlliance,
    ResolvedPlay,
    RoundScoreBreakdown,
    ScoringMode,
    SkullKingConfig,
    Stance,
    TrickRecord,
} from "@/lib/games/skull-king/types";

function rp(seat: number, cardId: CardId, extra: Partial<ResolvedPlay> = {}): ResolvedPlay {
    return { seat, cardId, isExtraVolley: false, removed: null, ...extra };
}

function trick(partial: Partial<TrickRecord> & { plays: ResolvedPlay[] }): TrickRecord {
    return {
        trickIndex: 0,
        leaderSeat: 0,
        winnerSeat: null,
        winningPlayIndex: null,
        destroyed: false,
        discarded: false,
        nextLeaderSeat: 0,
        davySeat: null,
        davyDestroyedCardIds: [],
        removedPirateCardIds: [],
        activeCreature: null,
        lootAlliances: [] as LootAlliance[],
        volleyOwnerSeat: null,
        ...partial,
    };
}

interface PlayerSpec {
    bid: number;
    tricksWon: number;
    rascalBet?: 0 | 10 | 20 | null;
    stance?: Stance | null;
}

function makeState(opts: {
    players: PlayerSpec[];
    roundTricks: TrickRecord[];
    cardsDealt?: number;
    config?: Partial<SkullKingConfig>;
}) {
    const state = createGame({
        players: opts.players.map((_, index) => ({ id: `p${index}`, name: `Joueur ${index}` })),
        config: opts.config,
        rng: createSeededRng(7),
    });
    state.round = 3;
    state.cardsDealt = opts.cardsDealt ?? 5;
    opts.players.forEach((spec, index) => {
        const player = state.players[index];
        player.bid = spec.bid;
        player.bidSubmitted = true;
        player.tricksWon = spec.tricksWon;
        player.rascalBet = spec.rascalBet ?? null;
        player.stance = spec.stance ?? null;
        player.stanceChosen = true;
    });
    state.roundTricks = opts.roundTricks;
    return state;
}

function bySeat(scores: RoundScoreBreakdown[], seat: number): RoundScoreBreakdown {
    const found = scores.find((score) => score.seat === seat);
    if (!found) throw new Error(`Score manquant pour le siège ${seat}`);
    return found;
}

describe("Skull King — barème classique", () => {
    it("mise ≥ 1 réussie : +20 × mise ; ratée : −10 × écart sans points de plis", () => {
        expect(computePlayerScore({
            bid: 3, tricksWon: 3, cardsDealt: 5, scoringMode: "classic", stance: "grapeshot",
            bonusLines: [], sideBetAmount: null,
        })).toMatchObject({ outcome: "exact", base: 60, bonusTotal: 0, total: 60 });
        expect(computePlayerScore({
            bid: 3, tricksWon: 2, cardsDealt: 5, scoringMode: "classic", stance: "grapeshot",
            bonusLines: [], sideBetAmount: null,
        })).toMatchObject({ outcome: "miss", base: -10, total: -10 });
        expect(computePlayerScore({
            bid: 2, tricksWon: 0, cardsDealt: 5, scoringMode: "classic", stance: "grapeshot",
            bonusLines: [], sideBetAmount: null,
        }).base).toBe(-20);
        expect(computePlayerScore({
            bid: 1, tricksWon: 4, cardsDealt: 5, scoringMode: "classic", stance: "grapeshot",
            bonusLines: [], sideBetAmount: null,
        }).base).toBe(-30);
    });

    it("mise 0 : +10 × cartes si 0 pli, −10 × cartes sinon", () => {
        expect(computePlayerScore({
            bid: 0, tricksWon: 0, cardsDealt: 4, scoringMode: "classic", stance: "grapeshot",
            bonusLines: [], sideBetAmount: null,
        })).toMatchObject({ outcome: "exact", base: 40, total: 40 });
        expect(computePlayerScore({
            bid: 0, tricksWon: 1, cardsDealt: 4, scoringMode: "classic", stance: "grapeshot",
            bonusLines: [], sideBetAmount: null,
        })).toMatchObject({ outcome: "miss", base: -40, total: -40 });
    });

    it("bonus uniquement si la mise est exactement réussie", () => {
        const lines = [
            { kind: "fourteenStandard" as const, points: 10 },
            { kind: "sevenCaptured" as const, points: -5 },
        ];
        const exact = computePlayerScore({
            bid: 1, tricksWon: 1, cardsDealt: 5, scoringMode: "classic", stance: "grapeshot",
            bonusLines: lines, sideBetAmount: null,
        });
        expect(exact.bonusTotal).toBe(5);
        expect(exact.total).toBe(25);
        const miss = computePlayerScore({
            bid: 2, tricksWon: 1, cardsDealt: 5, scoringMode: "classic", stance: "grapeshot",
            bonusLines: lines, sideBetAmount: null,
        });
        expect(miss.bonusTotal).toBe(0);
        expect(miss.total).toBe(-10);
    });
});

describe("Skull King — score Rascal et Cannonball/Grapeshot", () => {
    it("Grapeshot : 10/carte exact, moitié à 1 d'écart, rien au-delà, jamais de base négative", () => {
        const exact = computePlayerScore({
            bid: 2, tricksWon: 2, cardsDealt: 5, scoringMode: "rascal", stance: "grapeshot",
            bonusLines: [], sideBetAmount: null,
        });
        expect(exact).toMatchObject({ outcome: "exact", base: 50, total: 50 });
        const glancing = computePlayerScore({
            bid: 2, tricksWon: 1, cardsDealt: 5, scoringMode: "rascal", stance: "grapeshot",
            bonusLines: [], sideBetAmount: null,
        });
        expect(glancing).toMatchObject({ outcome: "glancing", base: 25, total: 25 });
        const miss = computePlayerScore({
            bid: 3, tricksWon: 0, cardsDealt: 5, scoringMode: "rascal", stance: "grapeshot",
            bonusLines: [{ kind: "fourteenStandard", points: 10 }], sideBetAmount: null,
        });
        expect(miss).toMatchObject({ outcome: "miss", base: 0, bonusTotal: 0, total: 0 });
    });

    it("moitié des bonus avec Math.round sur les valeurs impaires (ex. -5/2 -> -2)", () => {
        const result = computePlayerScore({
            bid: 2, tricksWon: 1, cardsDealt: 5, scoringMode: "rascal", stance: "grapeshot",
            bonusLines: [
                { kind: "fourteenStandard", points: 10 },
                { kind: "eightCaptured", points: 5 },
                { kind: "sevenCaptured", points: -5 },
            ],
            sideBetAmount: null,
        });
        // 5 + Math.round(2.5)=3 + Math.round(-2.5)=-2 => 6
        expect(result.bonusTotal).toBe(6);
        expect(result.total).toBe(25 + 6);
    });

    it("Cannonball : 15/carte uniquement si mise exacte, 0 sinon (bonus compris)", () => {
        expect(computePlayerScore({
            bid: 2, tricksWon: 2, cardsDealt: 5, scoringMode: "rascal", stance: "cannonball",
            bonusLines: [{ kind: "fourteenTrump", points: 20 }], sideBetAmount: null,
        })).toMatchObject({ outcome: "exact", base: 75, bonusTotal: 20, total: 95 });
        expect(computePlayerScore({
            bid: 2, tricksWon: 1, cardsDealt: 5, scoringMode: "rascal", stance: "cannonball",
            bonusLines: [{ kind: "fourteenTrump", points: 20 }], sideBetAmount: null,
        })).toMatchObject({ outcome: "miss", base: 0, bonusTotal: 0, total: 0 });
    });

    it("pari annexe de Rascal : gagné sur mise exacte, perdu sinon (même à 1 près)", () => {
        const exact = computePlayerScore({
            bid: 1, tricksWon: 1, cardsDealt: 5, scoringMode: "rascal", stance: "grapeshot",
            bonusLines: [], sideBetAmount: 20,
        });
        expect(exact.sideBet).toBe(20);
        expect(exact.total).toBe(50 + 20);
        const glancing = computePlayerScore({
            bid: 2, tricksWon: 1, cardsDealt: 5, scoringMode: "rascal", stance: "grapeshot",
            bonusLines: [], sideBetAmount: 20,
        });
        expect(glancing.sideBet).toBe(-20);
        expect(glancing.total).toBe(25 - 20);
        const classicMiss = computePlayerScore({
            bid: 1, tricksWon: 0, cardsDealt: 5, scoringMode: "classic", stance: "grapeshot",
            bonusLines: [], sideBetAmount: 10,
        });
        expect(classicMiss.total).toBe(-10 - 10);
    });
});

describe("Skull King — bonus de cartes et captures via les plis enregistrés", () => {
    it("14 couleur +10, 14 noir +20, 8X +5, 7X −5, 0/14 déclaré 14 aucun bonus", () => {
        const tricks = [
            trick({
                plays: [
                    rp(0, "G14"),
                    rp(1, "K14"),
                    rp(2, "G08X"),
                    rp(3, "G07X"),
                    rp(4, "Y00_14", { zeroFourteen: 14 }),
                ],
                winnerSeat: 0,
                winningPlayIndex: 0,
            }),
        ];
        const state = makeState({
            players: [
                { bid: 1, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: tricks,
            config: { includeAdvanced: true, includeExtension: true },
        });
        const score = bySeat(computeRoundScores(state), 0);
        expect(score.bonusLines.map((line) => line.kind)).toEqual([
            "fourteenStandard",
            "fourteenTrump",
            "eightCaptured",
            "sevenCaptured",
        ]);
        expect(score.bonusLines.reduce((sum, line) => sum + line.points, 0)).toBe(30);
        expect(score.bonusTotal).toBe(30);
        expect(score.base).toBe(20);
        expect(score.total).toBe(50);

        // Même pli mais mise ratée : aucun bonus crédité.
        const missed = makeState({
            players: [
                { bid: 2, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: tricks,
            config: { includeAdvanced: true, includeExtension: true },
        });
        const missedScore = bySeat(computeRoundScores(missed), 0);
        expect(missedScore.bonusTotal).toBe(0);
        expect(missedScore.total).toBe(-10);

        // En Rascal à 1 d'écart : chaque ligne est arrondie à moitié.
        const rascal = makeState({
            players: [
                { bid: 2, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: tricks,
            config: {
                includeAdvanced: true,
                includeExtension: true,
                scoringMode: "rascal",
            },
        });
        const rascalScore = bySeat(computeRoundScores(rascal), 0);
        // 5 + 10 + Math.round(2.5)=3 + Math.round(-2.5)=-2 => 16
        expect(rascalScore.bonusTotal).toBe(16);
        expect(rascalScore.base).toBe(25);
        expect(rascalScore.total).toBe(41);
    });

    it("Pirate capture 2 Sirènes : +20 chacune", () => {
        const state = makeState({
            players: [
                { bid: 1, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: [
                trick({
                    plays: [rp(0, "P_ROSIE"), rp(1, "X_MERMAID_1"), rp(2, "X_MERMAID_2")],
                    winnerSeat: 0,
                    winningPlayIndex: 0,
                }),
            ],
            config: { includeAdvanced: false, includeExtension: false },
        });
        const score = bySeat(computeRoundScores(state), 0);
        expect(score.bonusLines).toEqual([
            { kind: "mermaidByPirate", points: 20, cardId: "X_MERMAID_1" },
            { kind: "mermaidByPirate", points: 20, cardId: "X_MERMAID_2" },
        ]);
        expect(score.bonusTotal).toBe(40);
        expect(score.total).toBe(60);
    });

    it("Skull King capture Pirates (dont Mary et Tigresse-Pirate) + Second : +30 chacun", () => {
        const state = makeState({
            players: [
                { bid: 1, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: [
                trick({
                    plays: [
                        rp(0, "X_SKULL_KING"),
                        rp(1, "P_ROSIE"),
                        rp(2, "P_MARY"),
                        rp(3, "X_TIGER", { tigress: "pirate" }),
                        rp(4, "X_FIRST_MATE"),
                    ],
                    winnerSeat: 0,
                    winningPlayIndex: 0,
                }),
            ],
            config: { includeAdvanced: true, includeExtension: true },
        });
        const score = bySeat(computeRoundScores(state), 0);
        expect(score.bonusLines).toEqual([
            { kind: "pirateBySkullKing", points: 30, cardId: "P_ROSIE" },
            { kind: "pirateBySkullKing", points: 30, cardId: "P_MARY" },
            { kind: "pirateBySkullKing", points: 30, cardId: "X_TIGER" },
            { kind: "secondCaptured", points: 30, cardId: "X_FIRST_MATE" },
        ]);
        expect(score.bonusTotal).toBe(120);
    });

    it("Tigresse-Fuite et Pirate retiré par la Planche ne comptent pas comme captures", () => {
        const state = makeState({
            players: [
                { bid: 1, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: [
                trick({
                    plays: [
                        rp(0, "X_SKULL_KING"),
                        rp(1, "X_TIGER", { tigress: "escape" }),
                        rp(2, "P_BENDT", { removed: "plank" }),
                        rp(3, "G05"),
                    ],
                    winnerSeat: 0,
                    winningPlayIndex: 0,
                }),
            ],
            config: { includeAdvanced: true, includeExtension: true },
        });
        const score = bySeat(computeRoundScores(state), 0);
        expect(score.bonusLines.filter((line) => line.kind === "pirateBySkullKing")).toHaveLength(0);
        expect(getCapturedCardIds(state.roundTricks[0])).toEqual(["X_SKULL_KING", "X_TIGER", "G05"]);
    });

    it("Sirène capture Skull King +40 et Second +30", () => {
        const state = makeState({
            players: [
                { bid: 1, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: [
                trick({
                    plays: [rp(0, "X_MERMAID_1"), rp(1, "X_SKULL_KING"), rp(2, "X_FIRST_MATE")],
                    winnerSeat: 0,
                    winningPlayIndex: 0,
                }),
            ],
            config: { includeAdvanced: true, includeExtension: true },
        });
        const score = bySeat(computeRoundScores(state), 0);
        expect(score.bonusLines).toEqual([
            { kind: "skullKingByMermaid", points: 40, cardId: "X_SKULL_KING" },
            { kind: "secondCaptured", points: 30, cardId: "X_FIRST_MATE" },
        ]);
        expect(score.bonusTotal).toBe(70);
    });

    it("Second qui capture des Pirates ne gagne aucun bonus de capture", () => {
        const state = makeState({
            players: [
                { bid: 1, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: [
                trick({
                    plays: [rp(0, "X_FIRST_MATE"), rp(1, "P_ROSIE"), rp(2, "P_BENDT")],
                    winnerSeat: 0,
                    winningPlayIndex: 0,
                }),
            ],
            config: { includeAdvanced: true, includeExtension: true },
        });
        const score = bySeat(computeRoundScores(state), 0);
        expect(score.bonusLines).toEqual([]);
        expect(score.total).toBe(20);
    });

    it("Davy Jones : +20 par Créature détruite même si le pli est écarté, puis perdu si mise ratée", () => {
        const destroyed = [trick({
            plays: [
                rp(0, "X_DAVY_JONES", { removed: "davy" }),
                rp(1, "X_KRAKEN", { removed: "davy" }),
                rp(2, "X_WHALE", { removed: "davy" }),
            ],
            winnerSeat: null,
            discarded: true,
            davySeat: 0,
            davyDestroyedCardIds: ["X_KRAKEN", "X_WHALE"],
        })];
        const exact = makeState({
            players: [
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: destroyed,
            config: { includeAdvanced: true, includeExtension: true },
        });
        const score = bySeat(computeRoundScores(exact), 0);
        expect(score.bonusLines).toEqual([
            { kind: "davyCreatures", points: 20, cardId: "X_KRAKEN" },
            { kind: "davyCreatures", points: 20, cardId: "X_WHALE" },
        ]);
        expect(score.base).toBe(50); // mise 0 réussie sur 5 cartes
        expect(score.total).toBe(90);

        const missed = makeState({
            players: [
                { bid: 1, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: destroyed,
            config: { includeAdvanced: true, includeExtension: true },
        });
        const missedScore = bySeat(computeRoundScores(missed), 0);
        expect(missedScore.bonusTotal).toBe(0);
        expect(missedScore.total).toBe(-10);
    });
});

describe("Skull King — alliances Butin, paris et mode de score intégré", () => {
    it("Butin : +20 pour le joueur du Butin ET le gagnant si les deux mises sont exactes", () => {
        const tricks = [
            trick({
                plays: [rp(0, "G05"), rp(1, "X_LOOT_1")],
                winnerSeat: 0,
                winningPlayIndex: 0,
                lootAlliances: [{ lootSeat: 1, winnerSeat: 0 }],
            }),
        ];
        const state = makeState({
            players: [
                { bid: 1, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: tricks,
            cardsDealt: 5,
            config: { includeAdvanced: true, includeExtension: false },
        });
        const scores = computeRoundScores(state);
        expect(bySeat(scores, 0).bonusLines).toEqual([{ kind: "lootAlliance", points: 20 }]);
        expect(bySeat(scores, 1).bonusLines).toEqual([{ kind: "lootAlliance", points: 20 }]);
        expect(bySeat(scores, 0).total).toBe(20 + 20);
        expect(bySeat(scores, 1).total).toBe(50 + 20);
    });

    it("Butin : aucun bonus si une seule mise est ratée, ou en Glancing Blow Rascal", () => {
        const tricks = [
            trick({
                plays: [rp(0, "G05"), rp(1, "X_LOOT_1")],
                winnerSeat: 0,
                winningPlayIndex: 0,
                lootAlliances: [{ lootSeat: 1, winnerSeat: 0 }],
            }),
        ];
        const oneMissed = makeState({
            players: [
                { bid: 1, tricksWon: 1 },
                { bid: 0, tricksWon: 1 },
            ],
            roundTricks: tricks,
            config: { includeAdvanced: true, includeExtension: false },
        });
        const missedScores = computeRoundScores(oneMissed);
        expect(bySeat(missedScores, 0).bonusLines).toEqual([]);
        expect(bySeat(missedScores, 1).bonusLines).toEqual([]);
        expect(bySeat(missedScores, 0).total).toBe(20);

        const glancing = makeState({
            players: [
                { bid: 2, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: tricks,
            cardsDealt: 5,
            config: {
                includeAdvanced: true,
                includeExtension: false,
                scoringMode: "rascal",
            },
        });
        const glancingScores = computeRoundScores(glancing);
        expect(bySeat(glancingScores, 0).outcome).toBe("glancing");
        expect(bySeat(glancingScores, 0).bonusLines).toEqual([]);
        expect(bySeat(glancingScores, 1).bonusLines).toEqual([]);
        expect(bySeat(glancingScores, 0).total).toBe(25);
    });

    it("deux Butin capturés par le même joueur : deux alliances distinctes (+20 par Butin)", () => {
        const state = makeState({
            players: [
                { bid: 1, tricksWon: 1 },
                { bid: 0, tricksWon: 0 },
                { bid: 0, tricksWon: 0 },
            ],
            roundTricks: [
                trick({
                    plays: [rp(0, "G05"), rp(1, "X_LOOT_1"), rp(2, "X_LOOT_2")],
                    winnerSeat: 0,
                    winningPlayIndex: 0,
                    lootAlliances: [
                        { lootSeat: 1, winnerSeat: 0 },
                        { lootSeat: 2, winnerSeat: 0 },
                    ],
                }),
            ],
            config: { includeAdvanced: true, includeExtension: false },
        });
        const scores = computeRoundScores(state);
        expect(bySeat(scores, 0).bonusLines).toHaveLength(2);
        expect(bySeat(scores, 0).total).toBe(20 + 40);
        expect(bySeat(scores, 1).total).toBe(50 + 20);
        expect(bySeat(scores, 2).total).toBe(50 + 20);
    });

    it("score Rascal + Cannonball intégré par joueur, avec pari de Rascal", () => {
        const state = makeState({
            players: [
                { bid: 1, tricksWon: 1, stance: "cannonball", rascalBet: 20 },
                { bid: 2, tricksWon: 1, stance: "grapeshot", rascalBet: 10 },
                { bid: 3, tricksWon: 1, stance: "grapeshot", rascalBet: 10 },
            ],
            roundTricks: [
                trick({
                    plays: [rp(0, "G14"), rp(1, "G05"), rp(2, "G00_14", { zeroFourteen: 14 })],
                    winnerSeat: 0,
                    winningPlayIndex: 0,
                }),
            ],
            cardsDealt: 5,
            config: {
                includeAdvanced: true,
                includeExtension: true,
                scoringMode: "rascal",
                cannonball: true,
            },
        });
        const scores = computeRoundScores(state);
        const s0 = bySeat(scores, 0);
        expect(s0.stance).toBe("cannonball");
        expect(s0.outcome).toBe("exact");
        expect(s0.base).toBe(75);
        expect(s0.bonusTotal).toBe(10);
        expect(s0.sideBet).toBe(20);
        expect(s0.total).toBe(105);

        const s1 = bySeat(scores, 1);
        expect(s1.stance).toBe("grapeshot");
        expect(s1.outcome).toBe("glancing");
        expect(s1.base).toBe(25);
        expect(s1.sideBet).toBe(-10);
        expect(s1.total).toBe(15);

        const s2 = bySeat(scores, 2);
        expect(s2.outcome).toBe("miss");
        expect(s2.base).toBe(0);
        expect(s2.sideBet).toBe(-10);
        expect(s2.total).toBe(-10);
    });

    it("reste cohérent avec un mode de score inconnu refusé à la création", () => {
        expect(() =>
            createGame({
                players: [{ id: "a", name: "A" }, { id: "b", name: "B" }],
                config: { scoringMode: "other" as unknown as ScoringMode },
                rng: createSeededRng(1),
            }),
        ).toThrow();
        const state = makeState({
            players: [{ bid: 0, tricksWon: 0 }, { bid: 0, tricksWon: 0 }],
            roundTricks: [],
        });
        const scores = computeRoundScores(state);
        expect(scores).toHaveLength(2);
    });
});
