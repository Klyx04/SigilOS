import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
    EMPTY_TIMELINE,
    SCENE_AMBIENT_COUNT,
    SCENE_AMBIENT_MAX_PARTICLES,
    SCENE_BID_REVEAL_MS,
    SCENE_COLLECT_HIGHLIGHT_MS,
    SCENE_COLLECT_MOVE_MS,
    SCENE_COLLECT_MS,
    SCENE_DEAL_CARD_MS,
    SCENE_DEAL_FLIP_MS,
    SCENE_DEAL_MAX_MS,
    SCENE_DEAL_STAGGER_NOMINAL_MS,
    SCENE_EFFECT_DURATION_MS,
    SCENE_LEADER_MARKER_MS,
    SCENE_PLAY_LIFT_MS,
    SCENE_PLAY_MS,
    SCENE_PLAY_SETTLE_MS,
    SCENE_PODIUM_MS,
    SCENE_ROUND_CLEAR_MS,
    SCENE_SCORE_POP_MS,
    SCENE_TRANSITION_BUDGET_MS,
    activeTurnSeat,
    advanceTimeline,
    ambientParticlePosition,
    ambientParticles,
    ambientSpec,
    buildSceneSnapshot,
    clampDeltaMs,
    cueProgress,
    deriveSceneCues,
    isPersistentCue,
    probeWebgl2,
    pushCues,
    remainingDurationMs,
    sceneDealDurationMs,
    sceneDealStaggerMs,
    shouldEnableScene,
    skipTimeline,
    timelineIsIdle,
    totalDurationMs,
    type DealCue,
    type SceneCue,
    type SceneResolution,
    type SceneSnapshot,
    type SceneTimelineState,
} from "@/components/games/skull-king/scene/choreography";
import { SkullKingTable } from "@/components/games/skull-king/SkullKingTable";
import type { PlayerView } from "@/lib/games/skull-king/view";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

function snap(overrides: Partial<SceneSnapshot> = {}): SceneSnapshot {
    return {
        round: 1,
        phase: "TRICK_PLAY",
        cardsDealt: 2,
        drawPileCount: 60,
        selfSeat: 0,
        selfHand: [],
        seats: [0, 1],
        turnSeat: 0,
        leaderSeat: 0,
        bidsRevealed: true,
        bids: [],
        trickIndex: 0,
        plays: [],
        resolution: null,
        resolutionKey: null,
        scores: [],
        roundScoreKey: null,
        roundScore: [],
        winnerSeats: null,
        ...overrides,
    };
}

function play(seat: number, cardId: string, isExtraVolley = false) {
    return { seat, cardId, isExtraVolley };
}

function resolution(overrides: Partial<SceneResolution> = {}): SceneResolution {
    const plays = overrides.plays ?? [play(0, "G01"), play(1, "G02")];
    return {
        key: "1:0:2:0:0:0:none",
        trickIndex: 0,
        winnerSeat: 0,
        winningPlayIndex: 0,
        destroyed: false,
        discarded: false,
        activeCreature: null,
        plays,
        ...overrides,
    };
}

function withResolution(next: Partial<SceneSnapshot>, res: SceneResolution): SceneSnapshot {
    return snap({ ...next, resolution: res, resolutionKey: res.key });
}

function view(overrides: Partial<PlayerView> = {}): PlayerView {
    return {
        ruleVersion: "2024.1",
        version: 7,
        phase: "TRICK_PLAY",
        config: {
            includeAdvanced: false,
            includeExtension: false,
            scoringMode: "classic",
            cannonball: false,
            piratePowers: false,
        },
        hostPlayerId: "p1",
        round: 2,
        totalRounds: 10,
        cardsDealt: 2,
        roundLeaderSeat: 0,
        turnSeat: 1,
        bidsRevealed: true,
        drawPileCount: 58,
        discardPileCount: 0,
        self: {
            id: "p1",
            name: "Alice",
            seat: 0,
            isBot: false,
            handCount: 2,
            hand: ["G01", "Y02"],
            bid: 1,
            bidSubmitted: true,
            tricksWon: 0,
            score: 20,
            hasForcedCard: false,
            forcedCard: null,
            rascalBet: null,
            stance: null,
            stanceChosen: false,
            peekedCards: null,
        },
        players: [
            {
                id: "p1",
                name: "Alice",
                seat: 0,
                isBot: false,
                handCount: 2,
                bid: 1,
                bidSubmitted: true,
                tricksWon: 0,
                score: 20,
                hasForcedCard: false,
                rascalBet: null,
                stance: null,
            },
            {
                id: "bot-1",
                name: "Mousse",
                seat: 1,
                isBot: true,
                handCount: 2,
                bid: 2,
                bidSubmitted: true,
                tricksWon: 0,
                score: 0,
                hasForcedCard: false,
                rascalBet: null,
                stance: null,
            },
        ],
        ghost: { seat: 2, handCount: 2, tricksWon: 0, hasForcedCard: false },
        trick: {
            index: 1,
            leaderSeat: 0,
            plays: [play(1, "G02")],
            demandedSuit: null,
            suitOpen: false,
            suitLockedFree: false,
            extraVolleySeat: null,
            extraVolleyDone: false,
            skippedSeats: [],
        },
        roundTricks: [],
        lastResolution: null,
        pendingAbility: null,
        roundScore: null,
        roundHistory: [],
        winnerSeats: null,
        winnerIds: null,
        ...overrides,
    };
}

function timelineWith(cues: readonly SceneCue[]): SceneTimelineState {
    return pushCues(EMPTY_TIMELINE, cues);
}

describe("Roi des Crânes — scène PixiJS : capacité et repli", () => {
    it("n'active la scène qu'en qualité haute, sans reduced-motion et avec WebGL2", () => {
        expect(
            shouldEnableScene({ quality: "high", reducedMotion: false, webgl2: true }),
        ).toBe(true);
        expect(
            shouldEnableScene({ quality: "low", reducedMotion: false, webgl2: true }),
        ).toBe(false);
        expect(
            shouldEnableScene({ quality: "high", reducedMotion: true, webgl2: true }),
        ).toBe(false);
        expect(
            shouldEnableScene({ quality: "high", reducedMotion: false, webgl2: false }),
        ).toBe(false);
        expect(
            shouldEnableScene({ quality: null, reducedMotion: false, webgl2: true }),
        ).toBe(false);
    });

    it("sonde WebGL2 sans lever et retombe sur false si le contexte est absent", () => {
        expect(probeWebgl2(() => null)).toBe(false);
        expect(probeWebgl2(() => ({ getContext: () => null }))).toBe(false);
        expect(probeWebgl2(() => ({ getContext: () => ({}) }))).toBe(true);
        expect(
            probeWebgl2(() => {
                throw new Error("contexte bloqué");
            }),
        ).toBe(false);
        expect(
            probeWebgl2(() => ({
                getContext: () => {
                    throw new Error("perte");
                },
            })),
        ).toBe(false);
    });

    it("garde un repli CSS intégral en reduced-motion et qualité basse", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("LE ROI DES CRÂNES — Skull King");
        const end = css.indexOf("Mini-jeux — Sigil-Guesser", start);
        const block = css.slice(start, end > start ? end : undefined);
        expect(block).toContain(".da-sk-scene");
        expect(block).toMatch(
            /\.da-sk-scene\s*\{[^}]*pointer-events:\s*none/,
        );
        expect(block).toMatch(
            /\.da-sk-root\[data-reduced="true"\]\s+\.da-sk-scene/,
        );
        expect(block).toMatch(
            /\.da-sk-root\[data-quality="low"\]\s+\.da-sk-scene/,
        );
    });
});

describe("Roi des Crânes — instantané de scène sans fuite", () => {
    it("ne lit que la main du joueur et les cartes déjà publiques", () => {
        const snapshot = buildSceneSnapshot(view());
        expect(snapshot.seats).toEqual([0, 1, 2]);
        expect(snapshot.selfHand).toEqual(["G01", "Y02"]);
        expect(snapshot.plays).toEqual([play(1, "G02")]);
        expect(snapshot.bids).toEqual([
            { seat: 0, value: 1 },
            { seat: 1, value: 2 },
        ]);
        // La main adverse n'existe nulle part : ni dans la vue filtrée, ni dans l'instantané.
        expect(JSON.stringify(snapshot)).not.toContain("handCount");
        expect(JSON.stringify(snapshot)).not.toContain('"hand"');
        expect(snapshot.seats).toContain(2);
    });

    it("masque les mises tant qu'elles ne sont pas révélées et retire les valeurs nulles", () => {
        const hidden = buildSceneSnapshot(
            view({ bidsRevealed: false, players: view().players.map((p) => ({ ...p, bid: null })) }),
        );
        expect(hidden.bids).toEqual([]);
        const revealed = buildSceneSnapshot(
            view({
                players: view().players.map((p) => (p.seat === 1 ? { ...p, bid: null } : p)),
            }),
        );
        expect(revealed.bids).toEqual([{ seat: 0, value: 1 }]);
    });

    it("construit la clé de résolution avec l'effet de Créature", () => {
        const res: SceneResolution = resolution({
            plays: [play(0, "X_KRAKEN")],
            activeCreature: "kraken",
            destroyed: true,
            winnerSeat: null,
            winningPlayIndex: null,
            key: "2:3:1:none:1:0:kraken",
        });
        const base = view();
        const snapshot = buildSceneSnapshot({
            ...base,
            lastResolution: {
                trickIndex: 3,
                leaderSeat: 0,
                plays: res.plays.map((entry) => ({ ...entry, removed: null })),
                winnerSeat: null,
                winningPlayIndex: null,
                destroyed: true,
                discarded: false,
                nextLeaderSeat: 0,
                davySeat: null,
                davyDestroyedCardIds: [],
                removedPirateCardIds: [],
                activeCreature: "kraken",
                lootAlliances: [],
                volleyOwnerSeat: null,
            },
        });
        expect(snapshot.resolution?.key).toBe("2:3:1:none:1:0:kraken");
        expect(snapshot.resolutionKey).toBe("2:3:1:none:1:0:kraken");
    });

    it("traduit les scores de manche et le bonus en entrées de scène", () => {
        const snapshot = buildSceneSnapshot({
            ...view(),
            phase: "ROUND_SCORING",
            roundScore: [
                {
                    round: 2,
                    seat: 0,
                    bid: 1,
                    tricksWon: 1,
                    cardsDealt: 2,
                    scoringMode: "classic",
                    stance: "grapeshot",
                    outcome: "exact",
                    base: 20,
                    bonusLines: [{ kind: "fourteenStandard", points: 20 }],
                    bonusTotal: 20,
                    sideBet: 0,
                    total: 40,
                },
            ],
        });
        expect(snapshot.roundScore).toEqual([
            { seat: 0, total: 40, delta: 40, bonusCount: 1 },
        ]);
        expect(snapshot.roundScoreKey).toBe("2:0:40:1");
    });
});

describe("Roi des Crânes — chorégraphie complète", () => {
    it("distribue carte par carte : ~55 ms d'écart, 220 ms de vol, flip 180 ms, dos anonymes", () => {
        const prev = snap({ round: 1, phase: "ROUND_SCORING", plays: [play(0, "G01")] });
        const next = snap({
            round: 2,
            phase: "BIDDING",
            cardsDealt: 3,
            selfHand: ["G01", "G02", "G03"],
            seats: [0, 1, 2],
            leaderSeat: 1,
            turnSeat: null,
        });
        const cues = deriveSceneCues(prev, next);
        expect(cues[0]).toMatchObject({
            type: "roundClear",
            delayMs: 0,
            durationMs: SCENE_ROUND_CLEAR_MS,
        });
        const deals = cues.filter((cue): cue is DealCue => cue.type === "deal");
        expect(deals).toHaveLength(9);
        expect(deals[0].delayMs).toBe(SCENE_ROUND_CLEAR_MS);
        for (let index = 1; index < deals.length; index += 1) {
            expect(deals[index].delayMs - deals[index - 1].delayMs).toBe(
                SCENE_DEAL_STAGGER_NOMINAL_MS,
            );
        }
        expect(SCENE_DEAL_STAGGER_NOMINAL_MS).toBeGreaterThanOrEqual(45);
        expect(SCENE_DEAL_STAGGER_NOMINAL_MS).toBeLessThanOrEqual(70);
        for (const deal of deals) {
            expect(deal.durationMs).toBe(SCENE_DEAL_CARD_MS);
            expect(deal.flipMs).toBe(SCENE_DEAL_FLIP_MS);
            if (deal.seat === 0) {
                expect(deal.faceUp).toBe(true);
                expect(deal.cardId).toBe(next.selfHand[deal.cardIndex]);
            } else {
                expect(deal.faceUp).toBe(false);
                expect(deal.cardId).toBeNull();
            }
        }
        const leader = cues.find((cue) => cue.type === "leaderMarker");
        expect(leader).toMatchObject({
            type: "leaderMarker",
            seat: 1,
            durationMs: SCENE_LEADER_MARKER_MS,
        });
        if (leader) {
            expect(leader.delayMs).toBe(
                SCENE_ROUND_CLEAR_MS + sceneDealDurationMs(9),
            );
        }
    });

    it("borne la distribution à 1,5 s même à 9 joueurs et 10 cartes", () => {
        const seats = Array.from({ length: 9 }, (_, index) => index);
        const selfHand = Array.from({ length: 10 }, (_, index) => `G${String(index + 1).padStart(2, "0")}`);
        const prev = snap({ round: 2, phase: "BIDDING", seats, selfHand: [] });
        const next = snap({
            round: 3,
            phase: "BIDDING",
            cardsDealt: 10,
            seats,
            selfHand,
            leaderSeat: null,
            turnSeat: null,
        });
        const deals = deriveSceneCues(prev, next).filter(
            (cue): cue is DealCue => cue.type === "deal",
        );
        expect(deals).toHaveLength(90);
        expect(totalDurationMs(deals)).toBeLessThanOrEqual(SCENE_DEAL_MAX_MS);
        expect(totalDurationMs(deals)).toBe(sceneDealDurationMs(90));
        expect(sceneDealStaggerMs(90)).toBeLessThan(SCENE_DEAL_STAGGER_NOMINAL_MS);
        expect(deals[deals.length - 1].seat).toBe(8);
        // Seule la main du joueur porte des identités visibles.
        const opponentIdentities = deals
            .filter((deal) => deal.seat !== 0)
            .filter((deal) => deal.cardId !== null || deal.faceUp);
        expect(opponentIdentities).toEqual([]);
    });

    it("gère une partie à 2 joueurs avec fantôme : trois sièges, fantôme en dos", () => {
        const prev = snap({
            round: 1,
            phase: "ROUND_SCORING",
            seats: [0, 1, 2],
            plays: [play(0, "G01")],
        });
        const next = snap({
            round: 2,
            phase: "BIDDING",
            cardsDealt: 1,
            seats: [0, 1, 2],
            selfHand: ["G01"],
            leaderSeat: null,
            turnSeat: null,
        });
        const deals = deriveSceneCues(prev, next).filter(
            (cue): cue is DealCue => cue.type === "deal",
        );
        expect(deals.map((deal) => deal.seat)).toEqual([0, 1, 2]);
        expect(deals.map((deal) => deal.cardId)).toEqual(["G01", null, null]);
        expect(deals.map((deal) => deal.faceUp)).toEqual([true, false, false]);
    });

    it("révèle les mises simultanément en retournant les badges", () => {
        const prev = snap({
            phase: "BIDDING",
            bidsRevealed: false,
            bids: [
                { seat: 0, value: null },
                { seat: 1, value: null },
            ],
        });
        const next = snap({
            phase: "BID_REVEAL",
            bidsRevealed: true,
            bids: [
                { seat: 0, value: 1 },
                { seat: 1, value: 3 },
            ],
        });
        const cues = deriveSceneCues(prev, next);
        const reveal = cues.find((cue) => cue.type === "bidReveal");
        expect(reveal).toMatchObject({
            type: "bidReveal",
            delayMs: 0,
            durationMs: SCENE_BID_REVEAL_MS,
        });
        if (reveal?.type === "bidReveal") {
            expect(reveal.entries).toEqual([
                { seat: 0, value: 1 },
                { seat: 1, value: 3 },
            ]);
        }
        expect(deriveSceneCues(next, { ...next, phase: "TRICK_PLAY" }).some((c) => c.type === "bidReveal")).toBe(
            false,
        );
    });

    it("déclenche un vol de carte par nouvelle pose, avec lever et inclinaison", () => {
        const prev = snap({ plays: [play(1, "G02")] });
        const next = snap({ plays: [play(1, "G02"), play(0, "P_ROSIE")] });
        const cues = deriveSceneCues(prev, next);
        const plays = cues.filter((cue) => cue.type === "play");
        expect(plays).toHaveLength(1);
        expect(plays[0]).toMatchObject({
            type: "play",
            seat: 0,
            cardId: "P_ROSIE",
            delayMs: 0,
            durationMs: SCENE_PLAY_MS,
            liftMs: SCENE_PLAY_LIFT_MS,
        });
        expect(SCENE_PLAY_LIFT_MS).toBe(90);
        expect(SCENE_PLAY_SETTLE_MS).toBe(90);
        expect(SCENE_PLAY_MS).toBeLessThanOrEqual(SCENE_TRANSITION_BUDGET_MS);
        expect(deriveSceneCues(next, next)).toEqual([]);
    });

    it("espace deux poses simultanées sans dépasser ~450 ms", () => {
        const prev = snap({ plays: [] });
        const next = snap({
            plays: [play(0, "G01", true), play(1, "G02")],
        });
        const plays = deriveSceneCues(prev, next).filter((cue) => cue.type === "play");
        expect(plays).toHaveLength(2);
        expect(plays[0].delayMs).toBe(0);
        expect(plays[1].delayMs).toBe(60);
        expect(totalDurationMs(plays)).toBeLessThanOrEqual(SCENE_TRANSITION_BUDGET_MS);
        if (plays[0].type === "play") expect(plays[0].isExtraVolley).toBe(true);
    });

    it("ramasse le pli vers le gagnant avec surbrillance puis déplacement de 320 ms", () => {
        expect(SCENE_COLLECT_HIGHLIGHT_MS + SCENE_COLLECT_MOVE_MS).toBe(SCENE_COLLECT_MS);
        expect(SCENE_COLLECT_MS).toBeLessThanOrEqual(SCENE_TRANSITION_BUDGET_MS);
        const res = resolution({
            key: "1:0:2:0:0:0:none",
            winnerSeat: 0,
            winningPlayIndex: 0,
        });
        const prev = snap({ plays: res.plays });
        const next = withResolution({ plays: [] }, res);
        const cues = deriveSceneCues(prev, next);
        const collect = cues.find((cue) => cue.type === "collect");
        expect(collect).toMatchObject({
            type: "collect",
            winnerSeat: 0,
            winnerPlayIndex: 0,
            destination: "self",
            highlightMs: SCENE_COLLECT_HIGHLIGHT_MS,
            durationMs: SCENE_COLLECT_MS,
        });
        if (collect?.type === "collect") {
            expect(collect.plays).toHaveLength(2);
        }
        expect(cues.some((cue) => cue.type === "effect")).toBe(false);
        // Même résolution : aucun doublon.
        expect(deriveSceneCues(next, next)).toEqual([]);

        const enemyWin = resolution({
            key: "1:1:2:1:0:0:none",
            trickIndex: 1,
            winnerSeat: 1,
        });
        const enemyCues = deriveSceneCues(
            snap({ trickIndex: 1, plays: enemyWin.plays }),
            withResolution({ trickIndex: 1, plays: [] }, enemyWin),
        );
        expect(enemyCues.find((cue) => cue.type === "collect")).toMatchObject({
            destination: "seat",
            winnerSeat: 1,
        });
    });

    it("déclenche les effets Kraken, Baleine et Roi des Crânes avec leurs durées", () => {
        const kraken = resolution({
            key: "1:0:1:none:1:0:kraken",
            plays: [play(0, "X_KRAKEN")],
            activeCreature: "kraken",
            destroyed: true,
            winnerSeat: null,
            winningPlayIndex: null,
        });
        const whale = resolution({
            key: "1:1:1:0:0:1:whale",
            trickIndex: 1,
            plays: [play(1, "X_WHALE")],
            activeCreature: "whale",
            discarded: true,
            winnerSeat: null,
            winningPlayIndex: null,
        });
        const skull = resolution({
            key: "1:2:1:0:0:0:skull",
            trickIndex: 2,
            plays: [play(0, "X_SKULL_KING")],
        });
        expect(SCENE_EFFECT_DURATION_MS).toEqual({ kraken: 650, whale: 650, skull: 550 });

        const krakenCues = deriveSceneCues(
            snap({ plays: kraken.plays }),
            withResolution({ plays: [] }, kraken),
        );
        expect(krakenCues.find((cue) => cue.type === "collect")).toMatchObject({
            destination: "destroyed",
        });
        expect(krakenCues.find((cue) => cue.type === "effect")).toMatchObject({
            kind: "kraken",
            durationMs: 650,
        });

        const whaleCues = deriveSceneCues(
            snap({ trickIndex: 1, plays: whale.plays }),
            withResolution({ trickIndex: 1, plays: [] }, whale),
        );
        expect(whaleCues.find((cue) => cue.type === "collect")).toMatchObject({
            destination: "discarded",
        });
        expect(whaleCues.find((cue) => cue.type === "effect")).toMatchObject({
            kind: "whale",
            durationMs: 650,
        });

        const skullCues = deriveSceneCues(
            snap({ trickIndex: 2, plays: skull.plays }),
            withResolution({ trickIndex: 2, plays: [] }, skull),
        );
        expect(skullCues.find((cue) => cue.type === "effect")).toMatchObject({
            kind: "skull",
            durationMs: 550,
        });
    });

    it("nettoie le tapis, redistribute et pose l'entame au changement de manche", () => {
        const prev = snap({
            round: 3,
            phase: "ROUND_SCORING",
            plays: [play(0, "G01")],
            resolution: resolution(),
            resolutionKey: "3:0:2:0:0:0:none",
            scores: [
                { seat: 0, score: 20 },
                { seat: 1, score: 0 },
            ],
            roundScoreKey: "3:0:20:2:1:0:0",
            roundScore: [
                { seat: 0, total: 20, delta: 20, bonusCount: 2 },
                { seat: 1, total: 0, delta: 0, bonusCount: 0 },
            ],
        });
        const next = snap({
            round: 4,
            phase: "BIDDING",
            cardsDealt: 2,
            selfHand: ["G01", "Y02"],
            seats: [0, 1],
            leaderSeat: 1,
            turnSeat: null,
            scores: [
                { seat: 0, score: 40 },
                { seat: 1, score: 0 },
            ],
        });
        const cues = deriveSceneCues(prev, next);
        const types = cues.map((cue) => cue.type);
        expect(types).toContain("roundClear");
        expect(types).toContain("deal");
        expect(types).toContain("leaderMarker");
        const deals = cues.filter((cue): cue is DealCue => cue.type === "deal");
        expect(deals).toHaveLength(4);
        expect(cues.find((cue) => cue.type === "leaderMarker")).toMatchObject({
            seat: 1,
            delayMs: SCENE_ROUND_CLEAR_MS + sceneDealDurationMs(4),
            durationMs: SCENE_LEADER_MARKER_MS,
        });
        for (let index = 1; index < cues.length; index += 1) {
            if (isPersistentCue(cues[index]) || isPersistentCue(cues[index - 1])) continue;
            expect(cues[index].delayMs).toBeGreaterThanOrEqual(cues[index - 1].delayMs);
        }
    });

    it("pope les scores et bonus puis couronne la fin de partie", () => {
        const prev = snap({
            phase: "ROUND_SCORING",
            round: 4,
            scores: [
                { seat: 0, score: 20 },
                { seat: 1, score: 10 },
            ],
        });
        const next = snap({
            phase: "ROUND_SCORING",
            round: 4,
            scores: [
                { seat: 0, score: 50 },
                { seat: 1, score: 0 },
            ],
            roundScoreKey: "4:0:30:2:1:-10:0",
            roundScore: [
                { seat: 0, total: 30, delta: 30, bonusCount: 2 },
                { seat: 1, total: -10, delta: -10, bonusCount: 0 },
            ],
        });
        const scoreCues = deriveSceneCues(prev, next).filter((cue) => cue.type === "score");
        expect(scoreCues).toHaveLength(1);
        expect(scoreCues[0]).toMatchObject({
            type: "score",
            delayMs: 0,
            durationMs: SCENE_SCORE_POP_MS,
        });
        if (scoreCues[0].type === "score") {
            expect(scoreCues[0].entries).toEqual([
                { seat: 0, total: 30, delta: 30, bonusCount: 2 },
                { seat: 1, total: -10, delta: -10, bonusCount: 0 },
            ]);
        }

        const endPrev = snap({ phase: "ROUND_SCORING", round: 10 });
        const endNext = snap({ phase: "GAME_END", round: 10, winnerSeats: [0, 1] });
        const endCues = deriveSceneCues(endPrev, endNext);
        expect(endCues.find((cue) => cue.type === "podium")).toMatchObject({
            type: "podium",
            winnerSeats: [0, 1],
            durationMs: SCENE_PODIUM_MS,
        });
        // Fin de partie : aucune nouvelle donne.
        expect(endCues.some((cue) => cue.type === "deal")).toBe(false);
    });

    it("gère aussi une manche résolue et une revanche depuis GAME_END", () => {
        const resolvedPrev = snap({ round: 5, phase: "TRICK_PLAY", plays: [play(0, "G01")] });
        const resolvedNext = withResolution(
            { round: 5, phase: "ROUND_SCORING", plays: [] },
            resolution({ key: "5:0:1:0:0:0:none" }),
        );
        const resolvedCues = deriveSceneCues(resolvedPrev, resolvedNext);
        expect(resolvedCues.map((cue) => cue.type)).toContain("collect");

        const rematchPrev = snap({ round: 10, phase: "GAME_END", winnerSeats: [0] });
        const rematchNext = snap({
            round: 1,
            phase: "BIDDING",
            cardsDealt: 1,
            selfHand: ["G01"],
            seats: [0, 1],
            scores: [
                { seat: 0, score: 0 },
                { seat: 1, score: 0 },
            ],
        });
        const rematchCues = deriveSceneCues(rematchPrev, rematchNext);
        expect(rematchCues.some((cue) => cue.type === "roundClear")).toBe(true);
        expect(rematchCues.filter((cue) => cue.type === "deal")).toHaveLength(2);
        expect(rematchCues.some((cue) => cue.type === "podium")).toBe(false);
    });

    it("signale le tour actif par un cue persistant sans durée bloquante", () => {
        const prev = snap({ turnSeat: 0 });
        const next = snap({ turnSeat: 1 });
        const cues = deriveSceneCues(prev, next);
        const turn = cues.find((cue) => cue.type === "turn");
        expect(turn).toMatchObject({
            type: "turn",
            seat: 1,
            delayMs: 0,
            durationMs: 0,
            persistent: true,
        });
        if (turn) expect(isPersistentCue(turn)).toBe(true);
        const state = timelineWith(cues);
        expect(activeTurnSeat(state)).toBe(1);
        expect(totalDurationMs(cues)).toBe(0);
        expect(deriveSceneCues(next, next).some((cue) => cue.type === "turn")).toBe(false);
    });

    it("est déterministe et ne mute jamais les instantanés d'entrée", () => {
        const prev = snap({ round: 1, phase: "ROUND_SCORING", plays: [play(0, "G01")] });
        const next = snap({
            round: 2,
            phase: "BIDDING",
            cardsDealt: 2,
            seats: [0, 1, 2],
            selfHand: ["G01", "Y02"],
            leaderSeat: 2,
        });
        const prevJson = JSON.stringify(prev);
        const nextJson = JSON.stringify(next);
        const first = deriveSceneCues(prev, next);
        const second = deriveSceneCues(prev, next);
        expect(first).toEqual(second);
        expect(JSON.stringify(prev)).toBe(prevJson);
        expect(JSON.stringify(next)).toBe(nextJson);
        expect(deriveSceneCues(null, next)).toEqual([]);
        // Reprise en pleine partie : l'état initial ne rejoue aucune animation.
        const resumed = withResolution(
            {
                ...next,
                phase: "ROUND_SCORING",
                plays: [play(0, "G01")],
                roundScoreKey: "2:0:20:1",
                roundScore: [{ seat: 0, total: 20, delta: 20, bonusCount: 1 }],
            },
            resolution({ key: "2:0:1:0:0:0:none" }),
        );
        expect(deriveSceneCues(null, resumed)).toEqual([]);
        expect(timelineIsIdle(EMPTY_TIMELINE)).toBe(true);
    });
});

describe("Roi des Crânes — timeline : interruption, skip, delta borné", () => {
    const dealCue: DealCue = {
        type: "deal",
        seat: 0,
        cardIndex: 0,
        index: 0,
        cardId: "G01",
        faceUp: true,
        flipMs: 180,
        delayMs: 0,
        durationMs: 220,
    };

    it("borne le delta à 50 ms et ignore les valeurs invalides", () => {
        expect(clampDeltaMs(500)).toBe(50);
        expect(clampDeltaMs(16)).toBe(16);
        expect(clampDeltaMs(-5)).toBe(0);
        expect(clampDeltaMs(Number.NaN)).toBe(0);
        expect(clampDeltaMs(500, 100)).toBe(100);
    });

    it("avance puis retire les cues terminés", () => {
        let state = timelineWith([dealCue]);
        state = advanceTimeline(state, 100);
        expect(state.elapsedMs).toBe(50);
        expect(state.completedCount).toBe(0);
        expect(cueProgress(dealCue, state.elapsedMs)).toBeCloseTo(50 / 220);
        state = advanceTimeline(state, 50);
        expect(state.elapsedMs).toBe(100);
        expect(cueProgress(dealCue, state.elapsedMs)).toBeCloseTo(100 / 220);
        state = advanceTimeline(state, 200);
        expect(state.elapsedMs).toBe(150);
        expect(state.completedCount).toBe(0);
        state = advanceTimeline(state, 200);
        expect(state.elapsedMs).toBe(200);
        expect(state.completedCount).toBe(0);
        state = advanceTimeline(state, 200);
        expect(state.elapsedMs).toBe(250);
        expect(state.completedCount).toBe(1);
        expect(state.cues).toEqual([]);
        expect(timelineIsIdle(state)).toBe(true);
        expect(remainingDurationMs([dealCue], 0)).toBe(220);
        expect(remainingDurationMs([dealCue], 999)).toBe(0);
    });

    it("solde l'animation en cours quand un nouvel événement arrive (skipToEnd)", () => {
        const initial = timelineWith([dealCue]);
        const advanced = advanceTimeline(initial, 100);
        const playCue: SceneCue = {
            type: "play",
            seat: 1,
            cardId: "G02",
            isExtraVolley: false,
            liftMs: 90,
            tiltDeg: 0,
            delayMs: 0,
            durationMs: SCENE_PLAY_MS,
        };
        const next = pushCues(advanced, [playCue]);
        expect(next.skippedCount).toBe(1);
        expect(next.elapsedMs).toBe(0);
        expect(next.cues).toEqual([playCue]);
        expect(next.completedCount).toBe(0);
    });

    it("un simple changement de tour ne coupe pas l'animation en cours", () => {
        const initial = advanceTimeline(timelineWith([dealCue]), 50);
        const turn: SceneCue = {
            type: "turn",
            seat: 1,
            delayMs: 0,
            durationMs: 0,
            persistent: true,
        };
        const next = pushCues(initial, [turn]);
        expect(next.skippedCount).toBe(0);
        expect(next.elapsedMs).toBe(50);
        expect(next.cues).toContain(dealCue);
        expect(activeTurnSeat(next)).toBe(1);
        const replaced: SceneCue[] = [
            {
                type: "turn",
                seat: 0,
                delayMs: 0,
                durationMs: 0,
                persistent: true,
            },
        ];
        const afterTurn = pushCues(next, replaced);
        expect(afterTurn.cues.filter((cue) => cue.type === "turn")).toHaveLength(1);
        expect(activeTurnSeat(afterTurn)).toBe(0);
        expect(afterTurn.cues).toContain(dealCue);
    });

    it("skip manuel (clic) solde les animations et garde le halo de tour", () => {
        const turn: SceneCue = {
            type: "turn",
            seat: 0,
            delayMs: 0,
            durationMs: 0,
            persistent: true,
        };
        let state = timelineWith([dealCue, turn]);
        state = advanceTimeline(state, 70);
        const skipped = skipTimeline(state);
        expect(skipped.skippedCount).toBe(1);
        expect(skipped.completedCount).toBe(0);
        expect(skipped.cues).toEqual([turn]);
        expect(timelineIsIdle(skipped)).toBe(true);
        expect(skipTimeline(skipped)).toBe(skipped);
    });

    it("pousse les cues dans EMPTY_TIMELINE sans aliaser l'objet partagé", () => {
        const state = timelineWith([dealCue]);
        expect(state.cues).toHaveLength(1);
        expect(pushCues(state, [])).toBe(state);
        expect(EMPTY_TIMELINE.cues).toEqual([]);
    });
});

describe("Roi des Crânes — ambiance discrète et plafonds", () => {
    it("désactive l'ambiance en qualité basse, reduced-motion ou scène off", () => {
        expect(
            ambientSpec({ sceneEnabled: false, hidden: false, quality: "high", reducedMotion: false }),
        ).toEqual({ enabled: false, paused: true, count: 0 });
        expect(
            ambientSpec({ sceneEnabled: true, hidden: false, quality: "low", reducedMotion: false }),
        ).toEqual({ enabled: false, paused: true, count: 0 });
        expect(
            ambientSpec({ sceneEnabled: true, hidden: false, quality: "high", reducedMotion: true }),
        ).toEqual({ enabled: false, paused: true, count: 0 });
        expect(
            ambientSpec({ sceneEnabled: true, hidden: true, quality: "high", reducedMotion: false }),
        ).toEqual({ enabled: true, paused: true, count: SCENE_AMBIENT_COUNT });
        expect(
            ambientSpec({ sceneEnabled: true, hidden: false, quality: "high", reducedMotion: false }),
        ).toEqual({ enabled: true, paused: false, count: SCENE_AMBIENT_COUNT });
        expect(SCENE_AMBIENT_COUNT).toBeLessThanOrEqual(SCENE_AMBIENT_MAX_PARTICLES);
        expect(SCENE_AMBIENT_MAX_PARTICLES).toBeLessThanOrEqual(60);
    });

    it("génère un pool déterministe plafonné à 60 particules", () => {
        const first = ambientParticles(42, 500);
        const second = ambientParticles(42, 500);
        expect(first).toEqual(second);
        expect(first).toHaveLength(60);
        expect(ambientParticles(42, 12)).toHaveLength(12);
        expect(ambientParticles(42, -5)).toEqual([]);
        expect(ambientParticles(42, Number.NaN)).toEqual([]);
        const particle = first[0];
        for (const time of [0, 1.5, 42, -3]) {
            const position = ambientParticlePosition(particle, time);
            expect(position.x).toBeGreaterThanOrEqual(0);
            expect(position.x).toBeLessThanOrEqual(1);
            expect(position.y).toBeGreaterThanOrEqual(0);
            expect(position.y).toBeLessThanOrEqual(1);
        }
    });
});

describe("Roi des Crânes — garde-fous de la couche Pixi", () => {
    const sceneSource = read("src/components/games/skull-king/SkullKingScene.tsx");
    const choreoSource = read("src/components/games/skull-king/scene/choreography.ts");

    it("la chorégraphie reste pure, sans Pixi ni règle de jeu", () => {
        expect(choreoSource).not.toMatch(/from\s+["']pixi\.js["']/);
        expect(choreoSource).not.toMatch(/import\(["']pixi\.js["']\)/);
        expect(choreoSource).not.toMatch(/reducer|engine|legal-moves|resolve-trick/);
        // Seule la main du joueur est lue dans la vue filtrée.
        const handReads = choreoSource.match(/\.hand\b/g) ?? [];
        expect(handReads).toHaveLength(1);
        expect(choreoSource).toMatch(/view\.self\s*\?\s*\[\.\.\.view\.self\.hand\]/);
    });

    it("le composant Pixi importe PixiJS paresseusement et ne copie aucune règle", () => {
        expect(sceneSource).toMatch(/await import\("pixi\.js"\)/);
        expect(sceneSource).not.toMatch(/^\s*import\s+\{[^}]*\}\s+from\s+["']pixi\.js["']/m);
        expect(sceneSource).not.toMatch(/reducer|resolveTrick|legalMoves|engine/);
        expect(sceneSource).toContain("aria-hidden=\"true\"");
        expect(sceneSource).toContain("preference: \"webgl\"");
        expect(sceneSource).toContain("backgroundAlpha: 0");
        expect(sceneSource).toContain("Math.min(");
        expect(sceneSource).toContain("ResizeObserver");
        expect(sceneSource).toContain("playOriginPoint");
        expect(sceneSource).toContain(".da-sk-hand");
        expect(sceneSource).toContain("visibilitychange");
        expect(sceneSource).toContain("document.hidden");
        expect(sceneSource).toContain("ticker.stop()");
        expect(sceneSource).toContain("destroy(");
        expect(sceneSource).not.toMatch(/\bconsole\./);
        // v4 : plus aucune particule/bulle visible, seule une lueur statique demeure.
        expect(sceneSource).not.toContain("ambientParticles(");
        expect(sceneSource).not.toContain("ambientParticlePosition");
        expect(sceneSource).not.toContain("ambientDots");
        expect(sceneSource).toContain("drawAmbient");
    });

    it("la table ne monte la scène que si sceneEnabled, en surcouche décorative", () => {
        const table = read("src/components/games/skull-king/SkullKingTable.tsx");
        expect(table).toContain("sceneEnabled ? <SkullKingScene");
        const props = {
            view: view(),
            lobbyPlayers: [],
            activeSeat: 0,
            lastWinnerTick: 0,
        };
        const withoutScene = renderToStaticMarkup(React.createElement(SkullKingTable, props));
        expect(withoutScene).not.toContain("da-sk-scene");
        const withScene = renderToStaticMarkup(
            React.createElement(SkullKingTable, { ...props, sceneEnabled: true }),
        );
        expect(withScene).toContain('class="da-sk-scene"');
        expect(withScene).toContain('aria-hidden="true"');
        expect(withScene).toContain('data-scene="skull-king"');
        expect(withScene).toContain("<canvas");
        expect(withScene).toContain('data-seat="0"');
        expect(withScene).toContain('data-seat="1"');
        expect(withScene).toContain('data-seat="2"');
    });
});
