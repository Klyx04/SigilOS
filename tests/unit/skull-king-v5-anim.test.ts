import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    EMPTY_TIMELINE,
    SCENE_COLLECT_HIGHLIGHT_MS,
    SCENE_COLLECT_MS,
    SCENE_DEAL_CARD_MS,
    SCENE_DEAL_FLIP_MS,
    SCENE_DEAL_MAX_MS,
    SCENE_DEAL_STAGGER_NOMINAL_MS,
    SCENE_PLAY_LIFT_MS,
    SCENE_PLAY_MS,
    SCENE_PLAY_MOVE_MS,
    advanceTimeline,
    deriveSceneCues,
    pushCues,
    sceneDealStaggerMs,
    skipTimeline,
    totalDurationMs,
    type SceneCue,
    type ScenePlay,
    type SceneResolution,
    type SceneSnapshot,
} from "@/components/games/skull-king/scene/choreography";
import {
    EMPTY_V5_PLAN,
    V5_BID_ANTICIPATION_MS,
    V5_BID_STAGGER_MS,
    V5_CAPTURE_FREEZE_MS,
    V5_EFFECT_DURATION_MS,
    V5_MAX_DEAL_CARDS,
    V5_SHAKE_MAX_PX,
    V5_TURN_TRANSITION_MS,
    buildV5Timeline,
    v5AllFinite,
    v5BidRevealFrame,
    v5BidStaggerMs,
    v5CollectFrame,
    v5DealFrame,
    v5DealLandingAtMs,
    v5EffectFrame,
    v5PlayFrame,
    v5PlayLandingAtMs,
    v5ScoreFrame,
    v5ShakeAt,
    v5SpecialsForPlays,
    v5TurnFrame,
    type V5EffectKind,
} from "@/components/games/skull-king/scene/v5-choreography";
import {
    FX_BET_FLIP_MS,
    arcCardPath,
    betFlipFrame,
    collectHaloFrame,
    pirateCaptureFreeze,
    screenShakeFrame,
    seatVictoryFrame,
} from "@/components/games/skull-king/scene/v4-fx";
import {
    SKULL_KING_AUDIO_CUE_TYPES,
    isRejectedSkullKingSoundName,
} from "@/lib/games/skull-king/audio-cues";
import {
    SKULL_KING_ALL_SAMPLE_KEYS,
    SKULL_KING_AMBIENCE_SAMPLE_PLANS,
} from "@/lib/games/skull-king/sound-samples";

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

function play(seat: number, cardId: string, isExtraVolley = false): ScenePlay {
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

function dealPlan(cards: number, seats: readonly number[], selfHand: readonly string[]) {
    const prev = snap({ round: 1, phase: "ROUND_SCORING", plays: [play(0, "G01")], seats });
    const next = snap({
        round: 2,
        phase: "BIDDING",
        cardsDealt: cards,
        seats,
        selfHand,
        leaderSeat: 1,
        turnSeat: null,
    });
    const cues = deriveSceneCues(prev, next);
    return buildV5Timeline({ cues, snapshot: next, prev });
}

function collectPlan(
    plays: readonly ScenePlay[],
    overrides: Partial<SceneResolution> = {},
    selfSeat = 0,
) {
    const res = resolution({ plays, ...overrides });
    const prev = snap({
        seats: [0, 1, 2, 3],
        selfSeat,
        trickIndex: res.trickIndex,
        plays,
    });
    const next = snap({
        seats: [0, 1, 2, 3],
        selfSeat,
        trickIndex: res.trickIndex,
        plays: [],
        resolution: res,
        resolutionKey: res.key,
    });
    const cues = deriveSceneCues(prev, next);
    return buildV5Timeline({ cues, snapshot: next, prev });
}

describe("Chouque v5 — timeline ordonnée et cues audio", () => {
    it("ne rejoue rien au premier montage / à la reconnexion", () => {
        const next = snap({
            round: 2,
            phase: "BIDDING",
            cardsDealt: 3,
            selfHand: ["G01", "G02", "G03"],
            seats: [0, 1, 2],
        });
        expect(buildV5Timeline({ cues: [], snapshot: next, prev: null })).toEqual(EMPTY_V5_PLAN);
        expect(buildV5Timeline({ cues: [], snapshot: next })).toEqual(EMPTY_V5_PLAN);
        const resumedCues = deriveSceneCues(null, next);
        expect(resumedCues).toEqual([]);
        expect(
            buildV5Timeline({ cues: resumedCues, snapshot: next, prev: null }).audio,
        ).toEqual([]);
        // Même instantané : aucun nouveau cue (pas de double distribution).
        const plan = dealPlan(2, [0, 1], ["G01", "G02"]);
        expect(plan.audio.length).toBeGreaterThan(0);
        expect(deriveSceneCues(next, next)).toEqual([]);
    });

    it("distribue 3 cartes avec 1 whoosh et 3 ticks espacés exactement comme les cues visuels", () => {
        const plan = dealPlan(1, [0, 1, 2], ["G01"]);
        const deals = plan.cues.filter((cue) => cue.kind === "deal");
        expect(deals).toHaveLength(3);
        const whooshes = plan.audio.filter((cue) => cue.type === "deal-whoosh");
        const lands = plan.audio.filter((cue) => cue.type === "deal-land");
        expect(whooshes).toHaveLength(1);
        expect(lands).toHaveLength(3);
        expect(whooshes[0].atMs).toBe(deals[0].atMs);
        expect(whooshes[0].atMs).toBeLessThanOrEqual(SCENE_DEAL_CARD_MS + 3 * sceneDealStaggerMs(3));
        expect(sceneDealStaggerMs(3)).toBe(SCENE_DEAL_STAGGER_NOMINAL_MS);
        const ticks = lands.map((cue) => cue.atMs ?? -1);
        expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
        for (let index = 1; index < ticks.length; index += 1) {
            expect(ticks[index] - ticks[index - 1]).toBe(SCENE_DEAL_STAGGER_NOMINAL_MS);
        }
        for (let index = 0; index < deals.length; index += 1) {
            if (deals[index].kind !== "deal") continue;
            expect(ticks[index]).toBe(
                v5DealLandingAtMs({
                    delayMs: deals[index].atMs,
                    durationMs: deals[index].durationMs,
                }),
            );
            // Seule la main du joueur porte une carte visible.
            expect(deals[index].faceUp).toBe(deals[index].seat === 0);
            if (deals[index].seat !== 0) expect(deals[index].cardId).toBeNull();
        }
        // Les cues audio sont triés, uniques et finis.
        for (let index = 1; index < plan.audio.length; index += 1) {
            expect(plan.audio[index].atMs ?? 0).toBeGreaterThanOrEqual(
                plan.audio[index - 1].atMs ?? 0,
            );
        }
        expect(new Set(plan.audio.map((cue) => cue.id)).size).toBe(plan.audio.length);
        expect(plan.audio.every((cue) => v5AllFinite(cue as unknown as Record<string, unknown>))).toBe(
            true,
        );
        // Déterminisme strict.
        expect(dealPlan(1, [0, 1, 2], ["G01"])).toEqual(plan);
    });

    it("borne la distribution de 2 à 9 joueurs et 1 à 10 cartes", () => {
        for (let players = 2; players <= 9; players += 1) {
            for (let cards = 1; cards <= 10; cards += 1) {
                const seats = Array.from({ length: players }, (_, index) => index);
                const hand = Array.from(
                    { length: cards },
                    (_, index) => `G${String((index % 14) + 1).padStart(2, "0")}`,
                );
                const plan = dealPlan(cards, seats, hand);
                const deals = plan.cues.filter((cue) => cue.kind === "deal");
                expect(deals, `${players}j/${cards}c`).toHaveLength(players * cards);
                expect(deals.length, `${players}j/${cards}c`).toBeLessThanOrEqual(
                    V5_MAX_DEAL_CARDS,
                );
                const lands = plan.audio.filter((cue) => cue.type === "deal-land");
                expect(lands, `${players}j/${cards}c`).toHaveLength(players * cards);
                expect(plan.audio.filter((cue) => cue.type === "deal-whoosh")).toHaveLength(1);
                const firstDealAt = deals[0].atMs;
                const duration = Math.max(
                    ...deals.map((cue) => cue.atMs + cue.durationMs),
                ) - firstDealAt;
                expect(duration, `${players}j/${cards}c`).toBeLessThanOrEqual(SCENE_DEAL_MAX_MS);
                expect(v5AllFinite(plan as unknown as Record<string, unknown>)).toBe(true);
                expect(plan.durationMs).toBeGreaterThan(0);
                expect(plan.durationMs).toBeLessThanOrEqual(2_500);
            }
        }
    });

    it("séquencé les mises : flip par siège, flourish de révélation, tous révélés à la fin", () => {
        const prev = snap({ phase: "BIDDING", bidsRevealed: false });
        const next = snap({
            phase: "BID_REVEAL",
            bidsRevealed: true,
            seats: [0, 1, 2, 3],
            bids: [
                { seat: 0, value: 1 },
                { seat: 1, value: 0 },
                { seat: 2, value: 3 },
                { seat: 3, value: 2 },
            ],
        });
        const cues = deriveSceneCues(prev, next);
        const plan = buildV5Timeline({ cues, snapshot: next, prev });
        const reveal = plan.cues.find((cue) => cue.kind === "bidReveal");
        expect(reveal).toBeDefined();
        if (reveal?.kind !== "bidReveal") return;
        expect(reveal.entries).toHaveLength(4);
        expect(reveal.durationMs).toBe(250);
        expect(reveal.staggerMs).toBeGreaterThanOrEqual(0);
        expect(reveal.staggerMs).toBeLessThanOrEqual(V5_BID_STAGGER_MS);
        const flips = plan.audio.filter((cue) => cue.type === "bet-flip");
        const flourish = plan.audio.filter((cue) => cue.type === "bet-reveal");
        expect(flips).toHaveLength(4);
        expect(flourish).toHaveLength(1);
        for (let index = 1; index < flips.length; index += 1) {
            expect(flips[index].atMs ?? 0).toBeGreaterThanOrEqual(flips[index - 1].atMs ?? 0);
        }
        // Dernier siège : la mise est révélée avant la fin du cue.
        const last = v5BidRevealFrame({
            index: 3,
            elapsedMs: reveal.durationMs - 1,
            durationMs: reveal.durationMs,
            staggerMs: reveal.staggerMs,
        });
        expect(last.revealed).toBe(true);
        expect(last.visible).toBe(true);
        const early = v5BidRevealFrame({
            index: 0,
            elapsedMs: 0,
            durationMs: reveal.durationMs,
            staggerMs: reveal.staggerMs,
        });
        expect(early.phase).toBe("anticipation");
        const mid = v5BidRevealFrame({
            index: 0,
            elapsedMs: V5_BID_ANTICIPATION_MS + FX_BET_FLIP_MS / 2,
            durationMs: 400,
            staggerMs: 0,
        });
        expect(mid.phase).toBe("flip");
        expect(mid.scaleX).toBeLessThan(0.5);
        const reduced = v5BidRevealFrame({
            index: 0,
            elapsedMs: 0,
            durationMs: 250,
            reducedMotion: true,
        });
        expect(reduced.revealed).toBe(true);
        expect(reduced.scaleX).toBe(1);
        expect(v5BidStaggerMs(9, 250)).toBeLessThanOrEqual(V5_BID_STAGGER_MS);
    });

    it("câble la pose : whoosh au départ, impact au contact, valeurs bornées", () => {
        const prev = snap({ plays: [play(1, "G02")] });
        const next = snap({ plays: [play(1, "G02"), play(0, "P_ROSIE")] });
        const cues = deriveSceneCues(prev, next);
        const plan = buildV5Timeline({ cues, snapshot: next, prev });
        const playCue = plan.cues.find((cue) => cue.kind === "play");
        expect(playCue).toBeDefined();
        if (playCue?.kind !== "play") return;
        expect(playCue.landingAtMs).toBe(
            v5PlayLandingAtMs({
                delayMs: playCue.atMs,
                liftMs: playCue.liftMs,
                durationMs: playCue.durationMs,
            }),
        );
        expect(playCue.landingAtMs).toBe(SCENE_PLAY_LIFT_MS + SCENE_PLAY_MOVE_MS);
        const whoosh = plan.audio.find((cue) => cue.type === "play-whoosh");
        const land = plan.audio.find((cue) => cue.type === "play-land");
        expect(whoosh?.atMs).toBe(0);
        expect(whoosh?.seat).toBe(0);
        expect(land?.atMs).toBe(SCENE_PLAY_LIFT_MS + SCENE_PLAY_MOVE_MS);
        expect(land?.seat).toBe(0);
        expect(land?.cardId).toBe("P_ROSIE");
        expect(plan.durationMs).toBeLessThanOrEqual(450);
    });

    it("révèle le tour : cue immédiat, plus marquant pour le joueur humain", () => {
        const prev = snap({ turnSeat: 1 });
        const nextSelf = snap({ turnSeat: 0 });
        const selfPlan = buildV5Timeline({
            cues: deriveSceneCues(prev, nextSelf),
            snapshot: nextSelf,
            prev,
        });
        const selfTurn = selfPlan.cues.find((cue) => cue.kind === "turn");
        expect(selfTurn).toMatchObject({
            kind: "turn",
            seat: 0,
            atMs: 0,
            durationMs: V5_TURN_TRANSITION_MS,
            focusSelf: true,
        });
        const selfAudio = selfPlan.audio.find((cue) => cue.type === "turn-self");
        expect(selfAudio?.priority).toBe("critical");
        expect(selfAudio?.atMs).toBe(0);
        expect(selfPlan.audio.find((cue) => cue.type === "turn")).toBeUndefined();
        const nextOther = snap({ turnSeat: 2, seats: [0, 1, 2] });
        const otherPlan = buildV5Timeline({
            cues: deriveSceneCues(prev, nextOther),
            snapshot: nextOther,
            prev,
        });
        expect(otherPlan.audio.find((cue) => cue.type === "turn")).toBeDefined();
        expect(otherPlan.audio.find((cue) => cue.type === "turn-self")).toBeUndefined();
    });

    it("couvre tous les effets spéciaux, destroyed, discarded et le freeze capture", () => {
        const cases: Array<{
            cardIds: string[];
            expected: V5EffectKind;
            extra?: Partial<SceneResolution>;
        }> = [
            { cardIds: ["X_KRAKEN"], expected: "kraken", extra: { destroyed: true, winnerSeat: null, winningPlayIndex: null, activeCreature: "kraken" } },
            { cardIds: ["X_WHALE"], expected: "whale", extra: { discarded: true, winnerSeat: null, winningPlayIndex: null, activeCreature: "whale" } },
            { cardIds: ["X_SKULL_KING"], expected: "skull" },
            { cardIds: ["X_LAST_VOLLEY"], expected: "cannon" },
            { cardIds: ["P_ROSIE", "X_MERMAID_1"], expected: "capture" },
            { cardIds: ["X_MERMAID_2"], expected: "mermaid" },
            { cardIds: ["X_TIGER"], expected: "tigress" },
            { cardIds: ["X_LOOT_1"], expected: "loot" },
            { cardIds: ["X_WILD15"], expected: "wild15" },
        ];
        for (const testCase of cases) {
            const plays = testCase.cardIds.map((cardId, seat) => play(seat, cardId));
            const plan = collectPlan(plays, testCase.extra);
            const collect = plan.cues.find((cue) => cue.kind === "collect");
            expect(collect, testCase.expected).toBeDefined();
            if (collect?.kind !== "collect") continue;
            expect(collect.effects, testCase.expected).toContain(testCase.expected);
            expect(plan.audio.some((cue) => cue.type === `effect-${testCase.expected}`)).toBe(true);
            const effectCue = plan.cues.find(
                (cue) => cue.kind === "effect" && cue.effect === testCase.expected,
            );
            expect(effectCue, testCase.expected).toBeDefined();
            if (effectCue?.kind === "effect") {
                expect(effectCue.durationMs).toBe(V5_EFFECT_DURATION_MS[testCase.expected]);
            }
            if (testCase.expected === "capture") {
                expect(collect.captureFreezeMs).toBe(V5_CAPTURE_FREEZE_MS);
                expect(collect.captureFreezeMs).toBe(300);
                const freeze = pirateCaptureFreeze(0);
                expect(freeze.active).toBe(true);
                const frame = v5CollectFrame({
                    index: 0,
                    count: 2,
                    start: { x: 100, y: 100 },
                    end: { x: 200, y: 200 },
                    winnerSeat: 0,
                    seat: 0,
                    elapsedMs: 0,
                    highlightMs: SCENE_COLLECT_HIGHLIGHT_MS,
                    durationMs: SCENE_COLLECT_MS,
                    destination: "self",
                    effect: "capture",
                });
                expect(frame.freezeActive).toBe(true);
                expect(frame.freezeFlash).toBeGreaterThan(0);
            }
            if (testCase.expected === "kraken") {
                expect(plan.audio.some((cue) => cue.type === "collect-destroyed")).toBe(true);
            }
            if (testCase.expected === "whale") {
                expect(plan.audio.some((cue) => cue.type === "collect-discarded")).toBe(true);
            }
        }
    });

    it("couvre le score, le flourish de manche et la victoire/défaite", () => {
        const prev = snap({ phase: "TRICK_PLAY", round: 4 });
        const next = snap({
            phase: "ROUND_SCORING",
            round: 4,
            seats: [0, 1],
            roundScoreKey: "4:0:40:2:1:-10:0",
            roundScore: [
                { seat: 0, total: 40, delta: 40, bonusCount: 1 },
                { seat: 1, total: -10, delta: -10, bonusCount: 0 },
            ],
        });
        const plan = buildV5Timeline({
            cues: deriveSceneCues(prev, next),
            snapshot: next,
            prev,
        });
        expect(plan.cues.some((cue) => cue.kind === "score")).toBe(true);
        expect(plan.audio.some((cue) => cue.type === "score-big" && cue.seat === 0)).toBe(true);
        expect(plan.audio.some((cue) => cue.type === "score" && cue.seat === 1)).toBe(true);
        expect(plan.audio.some((cue) => cue.type === "round-end")).toBe(true);
        // Podium : self gagne / perd.
        for (const [winners, expected] of [
            [[0], "game-win"],
            [[1], "game-lose"],
        ] as const) {
            const endPrev = snap({ phase: "ROUND_SCORING", round: 10 });
            const endNext = snap({
                phase: "GAME_END",
                round: 10,
                winnerSeats: [...winners],
            });
            const endPlan = buildV5Timeline({
                cues: deriveSceneCues(endPrev, endNext),
                snapshot: endNext,
                prev: endPrev,
            });
            expect(endPlan.audio.some((cue) => cue.type === expected)).toBe(true);
            expect(endPlan.cues.some((cue) => cue.kind === "podium")).toBe(true);
        }
    });

    it("produit des ids de cues stables et déduplique les doublons d'événements", () => {
        const planA = collectPlan([play(0, "G01"), play(1, "G02")]);
        const planB = collectPlan([play(0, "G01"), play(1, "G02")]);
        expect(planA).toEqual(planB);
        const ids = planA.audio.map((cue) => cue.id);
        expect(new Set(ids).size).toBe(ids.length);
    });
});

describe("Chouque v5 — frames pures, bornes et reduced motion", () => {
    it("distribue une carte en arc puis à l'atterrissage, sans mouvement en reduced-motion", () => {
        const input = {
            start: { x: 10, y: 300 },
            end: { x: 300, y: 120 },
            durationMs: SCENE_DEAL_CARD_MS,
            flipMs: SCENE_DEAL_FLIP_MS,
            faceUp: true,
            seat: 1,
        };
        const start = v5DealFrame({ ...input, elapsedMs: 0 });
        expect(start.x).toBeCloseTo(10, 4);
        expect(start.y).toBeCloseTo(300, 4);
        expect(start.faceUp).toBe(false);
        const mid = v5DealFrame({ ...input, elapsedMs: 110 });
        const linearY = 300 + (120 - 300) * 0.5;
        expect(mid.y).toBeLessThan(linearY);
        expect(mid.rotation).not.toBe(0);
        expect(mid.shadowOpacity).toBeGreaterThan(0);
        const end = v5DealFrame({ ...input, elapsedMs: SCENE_DEAL_CARD_MS });
        expect(end.x).toBeCloseTo(300, 4);
        expect(end.y).toBeCloseTo(120, 4);
        expect(end.faceUp).toBe(true);
        expect(end.landed).toBe(true);
        const reduced = v5DealFrame({ ...input, elapsedMs: 20, reducedMotion: true });
        expect(reduced.x).toBe(300);
        expect(reduced.rotation).toBe(0);
        expect(reduced.faceUp).toBe(true);
        expect(reduced.shadowOpacity).toBe(0);
        for (const elapsed of [-50, 0, 50, 120, 400, Number.NaN, Number.POSITIVE_INFINITY]) {
            const frame = v5DealFrame({ ...input, elapsedMs: elapsed });
            expect(v5AllFinite(frame as unknown as Record<string, unknown>)).toBe(true);
        }
        const invalid = v5DealFrame({
            ...input,
            start: { x: Number.NaN, y: Number.POSITIVE_INFINITY },
            end: { x: Number.NaN, y: Number.NaN },
            elapsedMs: Number.NaN,
            durationMs: Number.NaN,
            flipMs: Number.NaN,
            seat: Number.NaN,
        });
        expect(v5AllFinite(invalid as unknown as Record<string, unknown>)).toBe(true);
    });

    it("pose une carte en arc, squash à l'atterrissage et coupe le mouvement en reduced-motion", () => {
        const input = {
            start: { x: 40, y: 500 },
            end: { x: 320, y: 180 },
            durationMs: SCENE_PLAY_MS,
            liftMs: SCENE_PLAY_LIFT_MS,
            tiltDeg: 6,
        };
        const start = v5PlayFrame({ ...input, elapsedMs: 0 });
        expect(start.x).toBeCloseTo(40, 4);
        const move = v5PlayFrame({ ...input, elapsedMs: 180 });
        expect(move.progress).toBeGreaterThan(0);
        expect(move.shadowOpacity).toBeGreaterThan(0);
        const landed = v5PlayFrame({ ...input, elapsedMs: SCENE_PLAY_MS });
        expect(landed.x).toBeCloseTo(320, 4);
        expect(landed.y).toBeCloseTo(180, 4);
        expect(landed.landed).toBe(true);
        const reduced = v5PlayFrame({ ...input, elapsedMs: 10, reducedMotion: true });
        expect(reduced.x).toBe(320);
        expect(reduced.rotation).toBeCloseTo((6 * Math.PI) / 180, 6);
        expect(reduced.scale).toBe(1);
        for (const elapsed of [0, 45, 120, 270, 360, 900, Number.NaN]) {
            expect(
                v5AllFinite(v5PlayFrame({ ...input, elapsedMs: elapsed }) as unknown as Record<string, unknown>),
            ).toBe(true);
        }
    });

    it("ramasse en éventail avec halo, seatVictory, destruction et dispersion", () => {
        const base = {
            index: 0,
            count: 3,
            start: { x: 100, y: 100 },
            end: { x: 220, y: 220 },
            winnerSeat: 0,
            seat: 0,
            highlightMs: SCENE_COLLECT_HIGHLIGHT_MS,
            durationMs: SCENE_COLLECT_MS,
            destination: "self" as const,
        };
        const mid = v5CollectFrame({ ...base, elapsedMs: 220 });
        expect(mid.haloOpacity).toBeGreaterThan(0);
        expect(mid.winnerElevation).toBeLessThan(0);
        expect(mid.winnerGlow).toBeGreaterThan(0);
        expect(mid.seatGlow).toBeGreaterThan(0);
        expect(mid.scale).toBeGreaterThan(0);
        for (let ms = 0; ms <= SCENE_COLLECT_MS; ms += 20) {
            const frame = v5CollectFrame({ ...base, elapsedMs: ms });
            expect(v5AllFinite(frame as unknown as Record<string, unknown>)).toBe(true);
            expect(frame.alpha).toBeGreaterThanOrEqual(0);
            expect(frame.alpha).toBeLessThanOrEqual(1);
            expect(frame.haloOpacity).toBeGreaterThanOrEqual(0);
            expect(frame.haloOpacity).toBeLessThanOrEqual(1);
            const shake = screenShakeFrame("kraken", ms);
            expect(Math.hypot(shake.x, shake.y)).toBeLessThanOrEqual(V5_SHAKE_MAX_PX + 1e-9);
        }
        const destroyed = v5CollectFrame({
            ...base,
            elapsedMs: 300,
            destination: "destroyed",
        });
        expect(destroyed.y).toBeGreaterThan(base.start.y);
        expect(destroyed.alpha).toBeLessThan(1);
        const discarded = v5CollectFrame({
            ...base,
            elapsedMs: 300,
            destination: "discarded",
            index: 0,
        });
        expect(Math.abs(discarded.x - base.start.x)).toBeGreaterThan(1);
        const reduced = v5CollectFrame({
            ...base,
            elapsedMs: 220,
            effect: "capture",
            reducedMotion: true,
        });
        expect(reduced.haloOpacity).toBe(0);
        expect(reduced.shakeActive).toBe(false);
        expect(reduced.winnerGlow).toBe(0);
        expect(reduced.freezeActive).toBe(false);
        // Helpers v4 sous-jacents restent bornés.
        expect(collectHaloFrame(0.5).opacity).toBeCloseTo(1, 5);
        expect(seatVictoryFrame(0, 0, 0.25).active).toBe(true);
        expect(betFlipFrame(0.5).flipping).toBe(true);
        expect(arcCardPath(base.start, base.end, 0.5).progress).toBe(0.5);
    });

    it("anime la transition de tour 300 ms et le focus de la main du joueur", () => {
        const active = v5TurnFrame(0, { seat: 0, selfSeat: 0 });
        expect(active.active).toBe(true);
        expect(active.isSelf).toBe(true);
        expect(active.focusAlpha).toBeGreaterThan(0);
        const mid = v5TurnFrame(V5_TURN_TRANSITION_MS / 2, { seat: 0, selfSeat: 0 });
        expect(mid.ringOpacity).toBeLessThan(active.ringOpacity);
        const end = v5TurnFrame(V5_TURN_TRANSITION_MS, { seat: 0, selfSeat: 0 });
        expect(end.active).toBe(false);
        const other = v5TurnFrame(50, { seat: 1, selfSeat: 0 });
        expect(other.focusAlpha).toBe(0);
        const reduced = v5TurnFrame(50, { seat: 0, selfSeat: 0, reducedMotion: true });
        expect(reduced.active).toBe(false);
        expect(v5AllFinite(v5TurnFrame(Number.NaN) as unknown as Record<string, unknown>)).toBe(true);
    });

    it("borne tous les effets spéciaux et les secousses agrégées à 6 px", () => {
        const kinds: V5EffectKind[] = [
            "kraken",
            "whale",
            "skull",
            "cannon",
            "mermaid",
            "tigress",
            "capture",
            "loot",
            "wild15",
        ];
        for (const kind of kinds) {
            const duration = V5_EFFECT_DURATION_MS[kind];
            for (let ms = 0; ms <= duration + 50; ms += 25) {
                const frame = v5EffectFrame(kind, ms, { durationMs: duration });
                expect(v5AllFinite(frame as unknown as Record<string, unknown>), kind).toBe(true);
                expect(Math.abs(frame.shakeX), kind).toBeLessThanOrEqual(V5_SHAKE_MAX_PX + 1e-9);
                expect(Math.abs(frame.shakeY), kind).toBeLessThanOrEqual(V5_SHAKE_MAX_PX + 1e-9);
                expect(Math.hypot(frame.shakeX, frame.shakeY), kind).toBeLessThanOrEqual(
                    V5_SHAKE_MAX_PX + 1e-9,
                );
            }
            const reduced = v5EffectFrame(kind, 100, { reducedMotion: true });
            expect(reduced.shakeActive, kind).toBe(false);
            expect(reduced.shakeX, kind).toBe(0);
        }
        // Plusieurs cues simultanés : la somme reste bornée à 6 px.
        const cues: SceneCue[] = [
            {
                type: "effect",
                kind: "kraken",
                delayMs: 0,
                durationMs: 650,
            },
            {
                type: "collect",
                winnerSeat: 0,
                winnerPlayIndex: 0,
                destination: "seat",
                highlightMs: 120,
                plays: [play(0, "X_LAST_VOLLEY")],
                activeCreature: null,
                delayMs: 0,
                durationMs: 440,
            },
        ];
        for (let ms = 0; ms < 400; ms += 20) {
            const shake = v5ShakeAt(cues, ms);
            expect(Math.hypot(shake.x, shake.y)).toBeLessThanOrEqual(V5_SHAKE_MAX_PX + 1e-9);
            expect(v5AllFinite(shake as unknown as Record<string, unknown>)).toBe(true);
        }
        expect(v5ShakeAt(cues, 100, { reducedMotion: true })).toEqual({
            x: 0,
            y: 0,
            active: false,
        });
        expect(v5ShakeAt(cues, Number.NaN)).toEqual({ x: 0, y: 0, active: false });
    });

    it("anime le score en count-up borné et le coupe en reduced-motion", () => {
        const start = v5ScoreFrame(0, 40, { durationMs: 200 });
        expect(start.displayedValue).toBe(0);
        const mid = v5ScoreFrame(100, 40, { durationMs: 200 });
        expect(mid.displayedValue).toBeGreaterThan(0);
        expect(mid.displayedValue).toBeLessThan(40);
        const end = v5ScoreFrame(200, 40, { durationMs: 200 });
        expect(end.displayedValue).toBe(40);
        expect(end.alpha).toBe(0);
        const reduced = v5ScoreFrame(10, -10, { durationMs: 200, reducedMotion: true });
        expect(reduced.displayedValue).toBe(-10);
        expect(reduced.pop).toBe(1);
        for (const elapsed of [-10, 0, 50, 200, 999, Number.NaN]) {
            expect(
                v5AllFinite(
                    v5ScoreFrame(elapsed, Number.NaN, { durationMs: Number.NaN }) as unknown as Record<
                        string,
                        unknown
                    >,
                ),
            ).toBe(true);
        }
    });

    it("liste les effets spéciaux de façon déterministe et fail-safe", () => {
        expect(v5SpecialsForPlays(null)).toEqual([]);
        expect(v5SpecialsForPlays([])).toEqual([]);
        expect(v5SpecialsForPlays([{ cardId: "INCONNU" }])).toEqual([]);
        expect(v5SpecialsForPlays([{ cardId: "P_BENDT" }, { cardId: "X_MERMAID_1" }])).toEqual([
            "capture",
        ]);
        expect(v5SpecialsForPlays([{ cardId: "X_MERMAID_2" }])).toEqual(["mermaid"]);
        expect(
            v5SpecialsForPlays([{ cardId: "X_KRAKEN" }, { cardId: "X_WHALE" }], "kraken"),
        ).toEqual(["kraken", "whale"]);
        expect(V5_SHAKE_MAX_PX).toBe(6);
    });

    it("garde les modules purs sans Pixi, sans aléatoire et sans horloge murale", () => {
        const v5 = read("src/components/games/skull-king/scene/v5-choreography.ts");
        expect(v5).not.toMatch(/from\s+["']pixi\.js["']/);
        expect(v5).not.toMatch(/import\(["']pixi\.js["']\)/);
        expect(v5).not.toMatch(/\bMath\.random\b/);
        expect(v5).not.toMatch(/\bDate\.now\b/);
        expect(v5).not.toMatch(/\bconsole\./);
        expect(v5).not.toMatch(/reducer|resolveTrick|legalMoves/);
        // La scène câble v4-fx + v5 et expose onCue.
        const scene = read("src/components/games/skull-king/SkullKingScene.tsx");
        for (const needle of [
            "onCue",
            "buildV5Timeline",
            "v5DealFrame",
            "v5PlayFrame",
            "v5CollectFrame",
            "v5EffectFrame",
            "v5ScoreFrame",
            "v5TurnFrame",
            "v5ShakeAt",
            "clampFxDelta",
            "advanceFxElapsed",
            "pirateCaptureFreeze",
            "seatVictoryFrame",
        ]) {
            expect(scene, needle).toContain(needle);
        }
        expect(scene).not.toMatch(/\bconsole\./);
        expect(scene).not.toContain("ambientParticles(");
    });

    it("vérifie que les cues audio n'utilisent aucun son écarté", () => {
        for (const type of SKULL_KING_AUDIO_CUE_TYPES) {
            expect(isRejectedSkullKingSoundName(type), type).toBe(false);
        }
        for (const key of SKULL_KING_ALL_SAMPLE_KEYS) {
            expect(isRejectedSkullKingSoundName(key), key).toBe(false);
        }
        expect(JSON.stringify(SKULL_KING_AMBIENCE_SAMPLE_PLANS)).not.toMatch(
            /wind|vent|wave|vague|tavern|taverne|shanty|mug|chope|cutlass|sabre|ship-creak-2/i,
        );
        expect(
            SKULL_KING_AMBIENCE_SAMPLE_PLANS.game.bed,
        ).toHaveLength(0);
        expect(
            SKULL_KING_AMBIENCE_SAMPLE_PLANS.lobby.bed,
        ).toHaveLength(0);
        const director = read("src/lib/games/skull-king/audio-director.ts");
        expect(director).not.toContain("playShantyPhrase");
        expect(director).not.toContain("Tintement de chope");
        expect(director).not.toContain("Rumeur basse du quai");
    });

    it("skip et interruption soldent la timeline sans doublon", () => {
        const plan = dealPlan(2, [0, 1], ["G01", "G02"]);
        const timelineCues: SceneCue[] = deriveSceneCues(
            snap({ round: 1, phase: "ROUND_SCORING", plays: [play(0, "G01")] }),
            snap({
                round: 2,
                phase: "BIDDING",
                cardsDealt: 2,
                selfHand: ["G01", "G02"],
                seats: [0, 1],
                turnSeat: null,
            }),
        );
        let state = pushCues(EMPTY_TIMELINE, timelineCues);
        state = advanceTimeline(state, 100);
        expect(state.elapsedMs).toBe(50);
        const skipped = skipTimeline(state);
        expect(skipped.cues.every((cue) => cue.type === "turn")).toBe(true);
        expect(totalDurationMs(skipped.cues)).toBe(0);
        expect(plan.audio.length).toBeGreaterThan(0);
        expect(skipped.skippedCount).toBeGreaterThan(0);
    });
});
