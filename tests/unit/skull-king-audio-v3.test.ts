// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    SKULL_KING_AUDIO_CUE_TYPES,
    SKULL_KING_CUE_LOOKAHEAD_MS,
    SKULL_KING_MAX_CONCURRENT_CUES,
    SKULL_KING_MAX_CONCURRENT_CUES_LOW,
    cuePriorityFor,
    isRejectedSkullKingSoundName,
    normalizeAudioCue,
    resolveCueStartTime,
    resolveSkullKingLatencyMs,
    shouldDuckAmbience,
    type SkullKingAudioCue,
} from "@/lib/games/skull-king/audio-cues";
import {
    getSkullKingAudioDirector,
    type SkullKingAudioDirector,
} from "@/lib/games/skull-king/audio-director";
import type { SkullKingSampleKey } from "@/lib/games/skull-king/sound-samples";
import {
    useSkullKingSound,
    type UseSkullKingSoundOptions,
} from "@/components/games/skull-king/useSkullKingSound";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

/* -------------------------------------------------------------------------- */
/* Faux AudioContext compact                                                   */
/* -------------------------------------------------------------------------- */

interface FakeParam {
    value: number;
    events: Array<{ type: string; value: number; time?: number }>;
    setValueAtTime: (value: number, time: number) => void;
    linearRampToValueAtTime: (value: number, time: number) => void;
    exponentialRampToValueAtTime: (value: number, time: number) => void;
    cancelScheduledValues: (time: number) => void;
}

function makeParam(initial = 0): FakeParam {
    const param: FakeParam = {
        value: initial,
        events: [],
        setValueAtTime(value, time) {
            param.value = value;
            param.events.push({ type: "set", value, time });
        },
        linearRampToValueAtTime(value, time) {
            param.value = value;
            param.events.push({ type: "linear", value, time });
        },
        exponentialRampToValueAtTime(value, time) {
            param.value = value;
            param.events.push({ type: "exp", value, time });
        },
        cancelScheduledValues(time) {
            param.events.push({ type: "cancel", value: param.value, time });
        },
    };
    return param;
}

interface FakeNodeBase {
    connections: unknown[];
    disconnected: boolean;
    connect: (destination: unknown) => unknown;
    disconnect: () => void;
}

function makeBase(): FakeNodeBase {
    const node: FakeNodeBase = {
        connections: [],
        disconnected: false,
        connect(destination) {
            node.connections.push(destination);
            return destination;
        },
        disconnect() {
            node.disconnected = true;
            node.connections.length = 0;
        },
    };
    return node;
}

interface FakeSource extends FakeNodeBase {
    type: OscillatorType;
    frequency: FakeParam;
    detune: FakeParam;
    gain?: FakeParam;
    buffer: FakeBuffer | null;
    loop: boolean;
    playbackRate: FakeParam;
    startedAt: number[];
    stoppedAt: number[];
    start: (when?: number, offset?: number) => void;
    stop: (when?: number) => void;
}

class FakeBuffer {
    readonly numberOfChannels: number;
    readonly length: number;
    readonly sampleRate: number;
    readonly duration: number;
    readonly marker: string;
    private readonly channels: Float32Array[];

    constructor(channels: number, length: number, sampleRate: number, marker = "noise") {
        this.numberOfChannels = channels;
        this.length = length;
        this.sampleRate = sampleRate;
        this.duration = length / sampleRate;
        this.marker = marker;
        this.channels = Array.from(
            { length: Math.max(1, channels) },
            () => new Float32Array(length),
        );
    }

    getChannelData(channel: number): Float32Array {
        return this.channels[channel] ?? this.channels[0] ?? new Float32Array(0);
    }
}

class FakeAudioContext {
    currentTime = 2;
    sampleRate = 8_000;
    state: "running" | "suspended" | "closed" = "running";
    destination = { kind: "destination" };
    outputLatency = 0;
    baseLatency = 0;
    oscillators: FakeSource[] = [];
    gains: Array<FakeNodeBase & { gain: FakeParam }> = [];
    filters: Array<FakeNodeBase & { type: BiquadFilterType; frequency: FakeParam; Q: FakeParam }> = [];
    panners: Array<FakeNodeBase & { pan: FakeParam }> = [];
    bufferSources: FakeSource[] = [];
    compressors: Array<FakeNodeBase & { threshold: FakeParam; ratio: FakeParam }> = [];
    buffers: FakeBuffer[] = [];

    resume = vi.fn(() => {
        if (this.state === "suspended") this.state = "running";
        return Promise.resolve();
    });
    suspend = vi.fn(() => {
        if (this.state === "running") this.state = "suspended";
        return Promise.resolve();
    });
    close = vi.fn(() => {
        this.state = "closed";
        return Promise.resolve();
    });
    decodeAudioData = vi.fn(
        (_data: ArrayBuffer, success?: (buffer: FakeBuffer) => void) => {
            const buffer = new FakeBuffer(1, 4_000, 8_000, "decoded");
            if (success) success(buffer);
            return Promise.resolve(buffer);
        },
    );

    createOscillator(): FakeSource {
        const base = makeBase();
        const node: FakeSource = {
            ...base,
            type: "sine",
            frequency: makeParam(440),
            detune: makeParam(0),
            buffer: null,
            loop: false,
            playbackRate: makeParam(1),
            startedAt: [],
            stoppedAt: [],
            start(when) {
                node.startedAt.push(when ?? 0);
            },
            stop(when) {
                node.stoppedAt.push(when ?? 0);
            },
        };
        this.oscillators.push(node);
        return node;
    }

    createGain() {
        const node = { ...makeBase(), gain: makeParam(1) };
        this.gains.push(node);
        return node;
    }

    createBiquadFilter() {
        const node = {
            ...makeBase(),
            type: "lowpass" as BiquadFilterType,
            frequency: makeParam(350),
            Q: makeParam(1),
        };
        this.filters.push(node);
        return node;
    }

    createStereoPanner() {
        const node = { ...makeBase(), pan: makeParam(0) };
        this.panners.push(node);
        return node;
    }

    createConvolver() {
        return { ...makeBase(), buffer: null as FakeBuffer | null, normalize: true };
    }

    createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
        const buffer = new FakeBuffer(channels, length, sampleRate);
        this.buffers.push(buffer);
        return buffer;
    }

    createBufferSource(): FakeSource {
        const base = makeBase();
        const node: FakeSource = {
            ...base,
            type: "sine",
            frequency: makeParam(0),
            detune: makeParam(0),
            buffer: null,
            loop: false,
            playbackRate: makeParam(1),
            startedAt: [],
            stoppedAt: [],
            start(when, offset) {
                void offset;
                node.startedAt.push(when ?? 0);
            },
            stop(when) {
                node.stoppedAt.push(when ?? 0);
            },
        };
        this.bufferSources.push(node);
        return node;
    }

    createDynamicsCompressor() {
        const node = {
            ...makeBase(),
            threshold: makeParam(-24),
            knee: makeParam(30),
            ratio: makeParam(12),
            attack: makeParam(0.003),
            release: makeParam(0.25),
        };
        this.compressors.push(node);
        return node;
    }
}

function asAudioContext(fake: FakeAudioContext): AudioContext {
    return fake as unknown as AudioContext;
}

function createDirector(
    fake: FakeAudioContext,
    options: Parameters<typeof getSkullKingAudioDirector>[1] = {},
): SkullKingAudioDirector {
    const director = getSkullKingAudioDirector(asAudioContext(fake), options);
    if (!director) throw new Error("Directeur audio attendu");
    return director;
}

function startTimes(fake: FakeAudioContext): number[] {
    return [
        ...fake.oscillators.flatMap((node) => node.startedAt),
        ...fake.bufferSources.flatMap((node) => node.startedAt),
    ].filter((time) => Number.isFinite(time));
}

function uniqueSorted(values: readonly number[]): number[] {
    return [...new Set(values.map((value) => Math.round(value * 1_000_000) / 1_000_000))].sort(
        (a, b) => a - b,
    );
}

function nodeCount(fake: FakeAudioContext): number {
    return (
        fake.oscillators.length +
        fake.bufferSources.length +
        fake.gains.length +
        fake.filters.length +
        fake.panners.length
    );
}

async function flush(times = 8): Promise<void> {
    for (let index = 0; index < times; index += 1) {
        await Promise.resolve();
    }
}

/* -------------------------------------------------------------------------- */
/* Cues purs                                                                   */
/* -------------------------------------------------------------------------- */

describe("Chouque audio v3 — cues purs, latence et priorités", () => {
    it("borne et normalise les cues invalides sans NaN ni infini", () => {
        expect(normalizeAudioCue(null)).toBeNull();
        expect(normalizeAudioCue(undefined)).toBeNull();
        expect(normalizeAudioCue({ id: "", type: "deal-land" })).toBeNull();
        expect(normalizeAudioCue({ id: "x", type: "inconnu" as never })).toBeNull();
        const normalized = normalizeAudioCue({
            id: "  cue-1  ",
            type: "deal-land",
            atMs: Number.NaN,
            volume: Number.POSITIVE_INFINITY,
            intensity: -5,
            points: Number.NaN,
            seconds: Number.NaN,
            seat: Number.NaN,
            selfSeat: 99,
            playerCount: -4,
        });
        expect(normalized).not.toBeNull();
        if (!normalized) return;
        expect(normalized.id).toBe("cue-1");
        expect(normalized.atMs).toBe(0);
        expect(normalized.volume).toBe(1);
        expect(normalized.intensity).toBe(0);
        expect(normalized.points).toBeUndefined();
        expect(normalized.seconds).toBeUndefined();
        expect(normalized.seat).toBeNull();
        expect(normalized.selfSeat).toBe(16);
        expect(normalized.playerCount).toBe(0);
        expect(normalized.priority).toBe("low");
        const clamped = normalizeAudioCue({
            id: "long",
            type: "score",
            atMs: 999_999,
            volume: 99,
            points: 999_999,
            seconds: 999_999,
            priority: "critical",
        });
        expect(clamped?.atMs).toBe(SKULL_KING_CUE_LOOKAHEAD_MS);
        expect(clamped?.volume).toBe(2);
        expect(clamped?.points).toBe(999);
        expect(clamped?.seconds).toBe(999);
        expect(clamped?.priority).toBe("critical");
        expect(Object.values(clamped ?? {}).every((v) => typeof v !== "number" || Number.isFinite(v))).toBe(
            true,
        );
    });

    it("compense la latence de sortie et calcule l'instant exact du cue", () => {
        expect(resolveSkullKingLatencyMs({ outputLatency: 0.045 })).toBe(45);
        expect(resolveSkullKingLatencyMs({ baseLatency: 0.02 })).toBe(20);
        expect(resolveSkullKingLatencyMs({ outputLatency: 5 })).toBe(250);
        expect(resolveSkullKingLatencyMs({ outputLatency: -1, baseLatency: 0.01 })).toBe(10);
        expect(resolveSkullKingLatencyMs({ outputLatency: 0.04 }, 15)).toBe(15);
        expect(resolveSkullKingLatencyMs(null)).toBe(0);
        expect(resolveSkullKingLatencyMs({ outputLatency: 0.04 }, Number.NaN)).toBe(40);
        expect(resolveSkullKingLatencyMs({ outputLatency: 0.04 }, 9999)).toBe(500);

        expect(resolveCueStartTime(2, 0, 0)).toBe(2);
        expect(resolveCueStartTime(2, 220, 0)).toBeCloseTo(2.22, 9);
        expect(resolveCueStartTime(2, 220, 40)).toBeCloseTo(2.26, 9);
        expect(resolveCueStartTime(2, 220, 0, -20)).toBeCloseTo(2.2, 9);
        expect(resolveCueStartTime(2, 999_999, 0)).toBeCloseTo(6.5, 9);
        for (const value of [
            resolveCueStartTime(Number.NaN, Number.NaN, Number.NaN, Number.NaN),
            resolveCueStartTime(-5, Number.POSITIVE_INFINITY, Number.NaN, Number.POSITIVE_INFINITY),
        ]) {
            expect(Number.isFinite(value)).toBe(true);
            expect(value).toBeGreaterThanOrEqual(0);
        }
    });

    it("classe priorités, ducking et sons écartés", () => {
        expect(cuePriorityFor("turn-self")).toBe("critical");
        expect(cuePriorityFor("turn")).toBe("high");
        expect(cuePriorityFor("deal-land")).toBe("low");
        expect(cuePriorityFor("effect-kraken")).toBe("critical");
        expect(shouldDuckAmbience("effect-cannon")).toBe(true);
        expect(shouldDuckAmbience("turn-self")).toBe(true);
        expect(shouldDuckAmbience("deal-land")).toBe(false);
        expect(isRejectedSkullKingSoundName("ocean-waves")).toBe(true);
        expect(isRejectedSkullKingSoundName("tavern-ambience")).toBe(true);
        expect(isRejectedSkullKingSoundName("wind-gust")).toBe(true);
        expect(isRejectedSkullKingSoundName("ship-creak-2")).toBe(true);
        expect(isRejectedSkullKingSoundName("card-place")).toBe(false);
        expect(isRejectedSkullKingSoundName("effect-kraken")).toBe(false);
        for (const type of SKULL_KING_AUDIO_CUE_TYPES) {
            expect(isRejectedSkullKingSoundName(type), type).toBe(false);
        }
    });
});

/* -------------------------------------------------------------------------- */
/* Planification Web Audio                                                     */
/* -------------------------------------------------------------------------- */

describe("Chouque audio v3 — planification exacte, file, priorité et anti-doublon", () => {
    it("planifie every cue au timestamp exact : 3 ticks espacés + whoosh, sans dérive", () => {
        const fake = new FakeAudioContext();
        fake.currentTime = 2;
        const director = createDirector(fake, { samples: "off", latencyCompensationMs: 0 });
        const cues: SkullKingAudioCue[] = [
            { id: "whoosh", type: "deal-whoosh", atMs: 0, priority: "normal" },
            { id: "tick-1", type: "deal-land", atMs: 220, priority: "low" },
            { id: "tick-2", type: "deal-land", atMs: 275, priority: "low" },
            { id: "tick-3", type: "deal-land", atMs: 330, priority: "low" },
        ];
        expect(director.scheduleCues(cues)).toBe(4);
        const times = uniqueSorted(startTimes(fake));
        for (const expected of [2, 2.22, 2.275, 2.33]) {
            expect(times).toContain(expected);
        }
        // Aucune source n'est partie en avance ni avec un NaN.
        expect(times.every((time) => time >= 2 && Number.isFinite(time))).toBe(true);
        expect(director.getCueStats()).toMatchObject({
            accepted: 4,
            dropped: 0,
            duplicates: 0,
        });
        // Rejouer le même lot : anti-doublon total.
        const before = nodeCount(fake);
        expect(director.scheduleCues(cues)).toBe(0);
        expect(nodeCount(fake)).toBe(before);
        expect(director.getCueStats().duplicates).toBe(4);
        director.dispose();
    });

    it("applique la latence compensée (options ou contexte) sans décalage cumulé", () => {
        const fake = new FakeAudioContext();
        fake.currentTime = 1;
        const director = createDirector(fake, { samples: "off", latencyCompensationMs: 30 });
        expect(
            director.scheduleCues([
                { id: "lat-1", type: "deal-land", atMs: 100 },
                { id: "lat-2", type: "deal-land", atMs: 155 },
            ]),
        ).toBe(2);
        const times = uniqueSorted(startTimes(fake));
        expect(times).toContain(1.13);
        expect(times).toContain(1.185);
        director.dispose();

        const fake2 = new FakeAudioContext();
        fake2.currentTime = 1;
        const director2 = createDirector(fake2, { samples: "off" });
        expect(
            director2.scheduleCues([{ id: "lat-3", type: "deal-land", atMs: 220 }], {
                latencyMs: 40,
            }),
        ).toBe(1);
        expect(uniqueSorted(startTimes(fake2))).toContain(1.26);
        director2.dispose();

        // Auto-détection via outputLatency du contexte.
        const fake3 = new FakeAudioContext();
        fake3.currentTime = 2;
        fake3.outputLatency = 0.04;
        const director3 = createDirector(fake3, { samples: "off" });
        expect(director3.playCue({ id: "lat-4", type: "deal-land", atMs: 10 })).toBe(true);
        expect(uniqueSorted(startTimes(fake3))).toContain(2.05);
        director3.dispose();
    });

    it("borne la polyphonie, réserve les cues critiques et réduit la qualité basse", () => {
        const fake = new FakeAudioContext();
        const director = createDirector(fake, { samples: "off", latencyCompensationMs: 0 });
        const burst: SkullKingAudioCue[] = Array.from({ length: 40 }, (_, index) => ({
            id: `burst-${index}`,
            type: "deal-land",
            atMs: 0,
        }));
        expect(director.scheduleCues(burst)).toBe(SKULL_KING_MAX_CONCURRENT_CUES);
        expect(director.getCueStats().dropped).toBe(40 - SKULL_KING_MAX_CONCURRENT_CUES);
        // Un cue critique passe malgré la saturation.
        expect(
            director.playCue({ id: "turn-self-crit", type: "turn-self", atMs: 0 }),
        ).toBe(true);
        // Un cue normal supplémentaire est bien refusé.
        const before = director.getCueStats().dropped;
        expect(director.playCue({ id: "extra-low", type: "deal-land", atMs: 0 })).toBe(false);
        expect(director.getCueStats().dropped).toBe(before + 1);
        director.dispose();

        const lowFake = new FakeAudioContext();
        const low = createDirector(lowFake, {
            samples: "off",
            quality: "low",
            latencyCompensationMs: 0,
        });
        expect(low.scheduleCues(burst)).toBe(SKULL_KING_MAX_CONCURRENT_CUES_LOW);
        low.setQuality("high");
        expect(low.playCue({ id: "think-low", type: "think", atMs: 0 })).toBe(true);
        low.dispose();

        const lowOnly = new FakeAudioContext();
        const lowDirector = createDirector(lowOnly, { samples: "off", quality: "low" });
        expect(lowDirector.playCue({ id: "think-low-2", type: "think" })).toBe(false);
        expect(lowDirector.playCue({ id: "think-low-3", type: "round-end" })).toBe(false);
        expect(lowDirector.playCue({ id: "leader-low", type: "leader-marker" })).toBe(false);
        lowDirector.dispose();
    });

    it("respecte mute, reduced-motion et les bornes du tick", () => {
        const mutedFake = new FakeAudioContext();
        const muted = createDirector(mutedFake, { samples: "off", muted: true });
        expect(muted.playCue({ id: "muted-1", type: "turn-self" })).toBe(false);
        expect(muted.scheduleCues([{ id: "muted-2", type: "deal-land" }])).toBe(0);
        expect(mutedFake.oscillators).toHaveLength(0);
        expect(mutedFake.bufferSources).toHaveLength(0);
        muted.dispose();

        const reducedFake = new FakeAudioContext();
        const reduced = createDirector(reducedFake, {
            samples: "off",
            reducedMotion: true,
            latencyCompensationMs: 0,
        });
        expect(reduced.playCue({ id: "r-tick", type: "tick", seconds: 4 })).toBe(false);
        expect(reduced.playCue({ id: "r-think", type: "think" })).toBe(false);
        expect(reduced.playCue({ id: "r-land", type: "play-land" })).toBe(true);
        const reducedPeaks = reducedFake.gains.flatMap((node) =>
            node.gain.events.map((event) => event.value),
        );
        expect(reducedPeaks.length).toBeGreaterThan(0);
        expect(Math.max(...reducedPeaks.filter((v) => v > 0 && v < 0.5))).toBeLessThan(0.4);
        reduced.dispose();

        const normalFake = new FakeAudioContext();
        const normal = createDirector(normalFake, { samples: "off" });
        expect(normal.playCue({ id: "tick-slow", type: "tick", seconds: 6 })).toBe(false);
        expect(normal.playCue({ id: "tick-ok", type: "tick", seconds: 5 })).toBe(true);
        expect(normal.playCue({ id: "tick-ok-2", type: "tick", seconds: 2 })).toBe(true);
        normal.dispose();
    });

    it("joue tous les types de cues sans NaN, avec au moins une voix finie", () => {
        for (const type of SKULL_KING_AUDIO_CUE_TYPES) {
            const fake = new FakeAudioContext();
            const director = createDirector(fake, { samples: "off", latencyCompensationMs: 0 });
            const cue: SkullKingAudioCue = {
                id: `all-${type}`,
                type,
                atMs: 0,
                seat: 1,
                selfSeat: 0,
                playerCount: 4,
                seconds: 3,
                points: 12,
            };
            expect(director.playCue(cue), type).toBe(true);
            expect(nodeCount(fake), type).toBeGreaterThan(0);
            const times = startTimes(fake);
            expect(times.length, type).toBeGreaterThan(0);
            expect(times.every((time) => Number.isFinite(time) && time >= 2), type).toBe(true);
            director.dispose();
        }
    });

    it("retombe sur la synthèse si l'échantillon manque, et utilise l'échantillon s'il est chargé", async () => {
        const fakeMissing = new FakeAudioContext();
        const loader = vi.fn(async (_key: SkullKingSampleKey) => null);
        const directorMissing = createDirector(fakeMissing, {
            samples: "all",
            sampleLoader: loader,
            latencyCompensationMs: 0,
        });
        directorMissing.preloadSamples();
        await flush();
        const before = nodeCount(fakeMissing);
        expect(
            directorMissing.playCue({ id: "fallback-cannon", type: "effect-cannon", atMs: 0 }),
        ).toBe(true);
        expect(nodeCount(fakeMissing)).toBeGreaterThan(before);
        expect(startTimes(fakeMissing).some((time) => time === 2)).toBe(true);
        directorMissing.dispose();

        const fakeLoaded = new FakeAudioContext();
        const loaderOk = vi.fn(async (key: SkullKingSampleKey) => {
            const buffer = new FakeBuffer(1, 4_000, 8_000, `sample-${key}`);
            return buffer as unknown as AudioBuffer;
        });
        const directorLoaded = createDirector(fakeLoaded, {
            samples: "all",
            sampleLoader: loaderOk,
            latencyCompensationMs: 0,
        });
        directorLoaded.preloadSamples();
        await flush();
        expect(
            directorLoaded.playCue({ id: "sample-cannon", type: "effect-cannon", atMs: 50 }),
        ).toBe(true);
        const sampleSource = fakeLoaded.bufferSources.find(
            (source) => source.buffer?.marker === "sample-cannon",
        );
        expect(sampleSource).toBeDefined();
        expect(sampleSource?.startedAt[0]).toBeCloseTo(2.05, 6);
        directorLoaded.dispose();
    });

    it("ducke l'ambiance sur les cues importants et ne fuit pas au dispose", () => {
        vi.useFakeTimers();
        try {
            const fake = new FakeAudioContext();
            const director = createDirector(fake, { samples: "off", latencyCompensationMs: 0 });
            director.startAmbience("game");
            expect(director.isAmbienceRunning()).toBe(true);
            expect(
                director.playCue({ id: "duck-cannon", type: "effect-cannon", atMs: 0 }),
            ).toBe(true);
            // Le bus d'ambiance reçoit une rampe de ducking vers ~0.218 (0.52 * 0.42).
            const duckRamp = fake.gains.some((node) =>
                node.gain.events.some(
                    (event) =>
                        event.type === "linear" &&
                        event.value > 0.18 &&
                        event.value < 0.25,
                ),
            );
            expect(duckRamp).toBe(true);
            director.stopAmbience();
            director.dispose();
            const frozen = nodeCount(fake);
            vi.advanceTimersByTime(60_000);
            expect(nodeCount(fake)).toBe(frozen);
        } finally {
            vi.useRealTimers();
        }
    });

    it("nettoie les cues non finis et ne laisse pas de fenêtre infinie", () => {
        const fake = new FakeAudioContext();
        const director = createDirector(fake, { samples: "off", latencyCompensationMs: 0 });
        expect(
            director.scheduleCues([
                { id: "bad-nan", type: "deal-land", atMs: Number.NaN },
                { id: "bad-inf", type: "deal-land", atMs: Number.POSITIVE_INFINITY },
                { id: "bad-type", type: "nope" as never, atMs: 0 },
                { id: "ok", type: "deal-land", atMs: 0 },
            ]),
        ).toBe(3);
        const times = startTimes(fake);
        expect(times.every((time) => Number.isFinite(time))).toBe(true);
        expect(times.every((time) => time >= 2 && time <= 2 + SKULL_KING_CUE_LOOKAHEAD_MS / 1000)).toBe(
            true,
        );
        director.dispose();
        expect(director.getCueStats().active).toBe(0);
    });
});

/* -------------------------------------------------------------------------- */
/* Hook React : geste, onglet caché, mute, reduced, qualité, source           */
/* -------------------------------------------------------------------------- */

interface HookHarness {
    current: ReturnType<typeof useSkullKingSound>;
    rerender: (options: UseSkullKingSoundOptions) => void;
    unmount: () => void;
}

function renderSoundHook(options: UseSkullKingSoundOptions): HookHarness {
    let latest: ReturnType<typeof useSkullKingSound> | null = null;
    function Probe(props: UseSkullKingSoundOptions) {
        latest = useSkullKingSound({
            active: props.active,
            mode: props.mode,
            reducedMotion: props.reducedMotion,
            quality: props.quality,
        });
        return null;
    }
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const render = (next: UseSkullKingSoundOptions) => {
        act(() => {
            root.render(React.createElement(Probe, next));
        });
    };
    render(options);
    return {
        get current() {
            if (!latest) throw new Error("Hook non monté");
            return latest;
        },
        rerender: render,
        unmount() {
            act(() => root.unmount());
            container.remove();
        },
    };
}

describe("Chouque audio v3 — hook useSkullKingSound", () => {
    const created: FakeAudioContext[] = [];
    let originalAudioContext: PropertyDescriptor | undefined;
    let originalHidden: PropertyDescriptor | undefined;
    let hiddenValue = false;

    class TrackedFakeAudioContext extends FakeAudioContext {
        constructor() {
            super();
            created.push(this);
        }
    }

    beforeEach(() => {
        created.length = 0;
        window.localStorage.clear();
        originalAudioContext = Object.getOwnPropertyDescriptor(window, "AudioContext");
        originalHidden = Object.getOwnPropertyDescriptor(document, "hidden");
        hiddenValue = false;
        Object.defineProperty(document, "hidden", {
            configurable: true,
            get: () => hiddenValue,
        });
        Object.defineProperty(window, "AudioContext", {
            configurable: true,
            writable: true,
            value: TrackedFakeAudioContext,
        });
        Object.defineProperty(window, "webkitAudioContext", {
            configurable: true,
            writable: true,
            value: undefined,
        });
    });

    afterEach(() => {
        if (originalAudioContext) {
            Object.defineProperty(window, "AudioContext", originalAudioContext);
        } else {
            delete (window as unknown as Record<string, unknown>).AudioContext;
        }
        if (originalHidden) {
            Object.defineProperty(document, "hidden", originalHidden);
        }
        document.body.innerHTML = "";
        created.length = 0;
        vi.useRealTimers();
    });

    it("n'émet rien avant le geste, puis planifie, respecte onglet caché, mute, reduced et qualité", () => {
        const hook = renderSoundHook({ active: true, mode: "game", reducedMotion: false });
        expect(hook.current.playCue).toBeTypeOf("function");
        expect(hook.current.playCues).toBeTypeOf("function");
        expect(hook.current.playCue({ id: "pre-gesture", type: "turn-self" })).toBe(false);
        expect(created).toHaveLength(0);

        act(() => {
            window.dispatchEvent(new Event("pointerdown"));
        });
        expect(created).toHaveLength(1);
        const ctx = created[0];
        expect(hook.current.playCue({ id: "cue-1", type: "deal-land", atMs: 0 })).toBe(true);
        expect(nodeCount(ctx)).toBeGreaterThan(0);
        expect(
            hook.current.playCues([
                { id: "cue-2", type: "deal-whoosh", atMs: 0 },
                { id: "cue-3", type: "deal-land", atMs: 55 },
            ]),
        ).toBe(2);

        act(() => {
            hiddenValue = true;
            document.dispatchEvent(new Event("visibilitychange"));
        });
        expect(hook.current.playCue({ id: "hidden-cue", type: "turn" })).toBe(false);
        expect(hook.current.playCues([{ id: "hidden-batch", type: "turn" }])).toBe(0);

        act(() => {
            hiddenValue = false;
            document.dispatchEvent(new Event("visibilitychange"));
        });
        expect(hook.current.playCue({ id: "visible-cue", type: "turn" })).toBe(true);

        act(() => {
            hook.current.toggleMuted();
        });
        expect(hook.current.muted).toBe(true);
        expect(hook.current.playCue({ id: "muted-cue", type: "turn" })).toBe(false);
        expect(hook.current.playCues([{ id: "muted-batch", type: "turn" }])).toBe(0);
        act(() => {
            hook.current.toggleMuted();
        });

        act(() => {
            hook.rerender({ active: true, mode: "game", reducedMotion: true });
        });
        expect(hook.current.playCue({ id: "reduced-tick", type: "tick", seconds: 2 })).toBe(false);
        expect(hook.current.playCue({ id: "reduced-land", type: "play-land" })).toBe(true);

        act(() => {
            hook.rerender({
                active: true,
                mode: "game",
                reducedMotion: false,
                quality: "low",
            });
        });
        // Qualité basse : les couches secondaires sont coupées, les cues principaux passent.
        expect(hook.current.playCue({ id: "low-think", type: "think" })).toBe(false);
        expect(hook.current.playCue({ id: "low-land", type: "play-land" })).toBe(true);

        hook.unmount();
        expect(ctx.close).toHaveBeenCalled();
    });

    it("reste silencieux si AudioContext est absent", () => {
        Object.defineProperty(window, "AudioContext", {
            configurable: true,
            writable: true,
            value: undefined,
        });
        const hook = renderSoundHook({ active: true, mode: "game" });
        act(() => {
            window.dispatchEvent(new Event("pointerdown"));
        });
        expect(() => hook.current.playCue({ id: "absent", type: "turn" })).not.toThrow();
        expect(hook.current.playCue({ id: "absent-2", type: "turn" })).toBe(false);
        expect(() => hook.unmount()).not.toThrow();
    });

    it("garde le code source des cues synchronisé sur currentTime et sans minuteur approximatif", () => {
        const director = read("src/lib/games/skull-king/audio-director.ts");
        for (const needle of [
            "scheduleCues",
            "playCue",
            "resolveCueStartTime",
            "resolveSkullKingLatencyMs",
            "duckAmbience",
            "SKULL_KING_MAX_CONCURRENT_CUES",
            "cueSeen",
            "getCueStats",
        ]) {
            expect(director, needle).toContain(needle);
        }
        expect(director).not.toContain("playShantyPhrase");
        expect(director).not.toContain("Tintement de chope");
        expect(director).not.toContain("Rumeur basse du quai");
        // Le planificateur de cues n'utilise aucun setTimeout.
        const scheduleBlock = director.slice(
            director.lastIndexOf("scheduleCues(cues:"),
            director.indexOf("private playDealWhoosh"),
        );
        expect(scheduleBlock).not.toContain("setTimeout");
        expect(scheduleBlock).toContain("resolveCueStartTime");
        const hook = read("src/components/games/skull-king/useSkullKingSound.ts");
        expect(hook).toContain("playCue");
        expect(hook).toContain("playCues");
        expect(hook).not.toMatch(/\bconsole\./);
    });
});
