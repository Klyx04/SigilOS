// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    SKULL_KING_ALL_SOUND_IDS,
    SKULL_KING_EXTENDED_SOUND_IDS,
    SKULL_KING_MASTER_GAIN,
    SKULL_KING_SOUNDS,
    SKULL_KING_SOUND_IDS,
    SKULL_KING_SOUND_STORAGE_KEY,
    createSkullKingAudioContext,
    playSkullKingSound,
    playSkullKingTones,
    readSkullKingSoundMuted,
    resolveSkullKingAudioContextCtor,
    resumeSkullKingAudioContext,
    shouldPlaySkullKingTick,
    writeSkullKingSoundMuted,
    type SkullKingSoundId,
    type SkullKingSoundTone,
} from "@/lib/games/skull-king/sound";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

function fakeAudioContext(currentTime = 2) {
    const oscillators: Array<{
        type: OscillatorType;
        freqValues: Array<[number, number]>;
        freqRamps: Array<[number, number]>;
        connected: unknown[];
        startedAt: number[];
        stoppedAt: number[];
        frequency: {
            setValueAtTime: (value: number, time: number) => void;
            exponentialRampToValueAtTime: (value: number, time: number) => void;
        };
        connect: (dest: unknown) => unknown;
        start: (when: number) => void;
        stop: (when: number) => void;
    }> = [];
    const gains: Array<{
        values: Array<[number, number]>;
        ramps: Array<[number, number]>;
        connected: unknown[];
        gain: {
            setValueAtTime: (value: number, time: number) => void;
            exponentialRampToValueAtTime: (value: number, time: number) => void;
        };
        connect: (dest: unknown) => unknown;
    }> = [];
    const destination = { kind: "destination" };
    const ctx = {
        currentTime,
        state: "running",
        destination,
        resume: vi.fn(() => Promise.resolve()),
        createOscillator: () => {
            const osc = {
                type: "sine" as OscillatorType,
                freqValues: [] as Array<[number, number]>,
                freqRamps: [] as Array<[number, number]>,
                connected: [] as unknown[],
                startedAt: [] as number[],
                stoppedAt: [] as number[],
                frequency: {
                    setValueAtTime: (value: number, time: number) => {
                        osc.freqValues.push([value, time]);
                    },
                    exponentialRampToValueAtTime: (value: number, time: number) => {
                        osc.freqRamps.push([value, time]);
                    },
                },
                connect: (dest: unknown) => {
                    osc.connected.push(dest);
                    return dest;
                },
                start: (when: number) => {
                    osc.startedAt.push(when);
                },
                stop: (when: number) => {
                    osc.stoppedAt.push(when);
                },
            };
            oscillators.push(osc);
            return osc;
        },
        createGain: () => {
            const gainNode = {
                values: [] as Array<[number, number]>,
                ramps: [] as Array<[number, number]>,
                connected: [] as unknown[],
                gain: {
                    setValueAtTime: (value: number, time: number) => {
                        gainNode.values.push([value, time]);
                    },
                    exponentialRampToValueAtTime: (value: number, time: number) => {
                        gainNode.ramps.push([value, time]);
                    },
                },
                connect: (dest: unknown) => {
                    gainNode.connected.push(dest);
                    return dest;
                },
            };
            gains.push(gainNode);
            return gainNode;
        },
    };
    return { ctx, oscillators, gains, destination };
}

describe("Le Roi des Crânes — design sonore enrichi", () => {
    it("résout toutes les clés demandées et garde des sons courts et maîtrisés", () => {
        const required: SkullKingSoundId[] = [
            "card",
            "deal",
            "land",
            "flip",
            "collect",
            "win",
            "bid-win",
            "bid-lose",
            "kraken",
            "whale",
            "skull",
            "turn",
            "tick",
        ];
        for (const id of required) {
            expect(SKULL_KING_ALL_SOUND_IDS).toContain(id);
            expect(SKULL_KING_SOUNDS[id]?.length).toBeGreaterThan(0);
        }
        expect(SKULL_KING_SOUND_IDS).toHaveLength(8);
        expect([...SKULL_KING_SOUND_IDS, ...SKULL_KING_EXTENDED_SOUND_IDS]).toEqual(
            [...SKULL_KING_ALL_SOUND_IDS],
        );
        expect(new Set(SKULL_KING_ALL_SOUND_IDS).size).toBe(SKULL_KING_ALL_SOUND_IDS.length);
        expect(Object.keys(SKULL_KING_SOUNDS).sort()).toEqual([...SKULL_KING_ALL_SOUND_IDS].sort());

        for (const id of SKULL_KING_ALL_SOUND_IDS) {
            const tones = SKULL_KING_SOUNDS[id];
            expect(tones.length, id).toBeGreaterThan(0);
            for (const tone of tones) {
                expect(tone.durationMs, id).toBeGreaterThan(0);
                expect(tone.delayMs + tone.durationMs, id).toBeLessThanOrEqual(700);
                expect(tone.gain, id).toBeGreaterThan(0);
                expect(tone.gain, id).toBeLessThanOrEqual(0.2);
                expect(tone.freq, id).toBeGreaterThan(0);
            }
        }
        expect(SKULL_KING_MASTER_GAIN).toBeGreaterThan(0);
        expect(SKULL_KING_MASTER_GAIN).toBeLessThanOrEqual(1);
    });

    it("construit oscillateurs et gains avec un faux AudioContext borné sous 700 ms", () => {
        const { ctx, oscillators, gains, destination } = fakeAudioContext(2);
        expect(
            playSkullKingSound(ctx as unknown as AudioContext, "win", { delayMs: 100, volume: 1 }),
        ).toBe(true);
        expect(oscillators).toHaveLength(SKULL_KING_SOUNDS.win.length);
        expect(gains).toHaveLength(SKULL_KING_SOUNDS.win.length);

        const firstTone = SKULL_KING_SOUNDS.win[0];
        const firstOsc = oscillators[0];
        const firstGain = gains[0];
        expect(firstOsc.type).toBe(firstTone.type);
        expect(firstOsc.freqValues[0]).toEqual([firstTone.freq, 2.1]);
        expect(firstOsc.freqRamps).toHaveLength(0);
        expect(firstOsc.startedAt[0]).toBeCloseTo(2.1, 5);
        expect(firstOsc.stoppedAt[0]).toBeGreaterThan(2.1 + firstTone.durationMs / 1000);
        expect(firstOsc.connected).toContain(firstGain);
        expect(firstGain.connected).toContain(destination);
        const peak = firstGain.values[0][0];
        expect(peak).toBeGreaterThan(0);
        expect(peak).toBeLessThanOrEqual(SKULL_KING_MASTER_GAIN);
        expect(firstGain.ramps[0][0]).toBe(0.0001);
        expect(firstGain.ramps[0][1]).toBeCloseTo(
            2.1 + firstTone.durationMs / 1000,
            5,
        );

        const secondDelay = SKULL_KING_SOUNDS.win[1];
        expect(oscillators[1].startedAt[0]).toBeCloseTo(
            2.1 + secondDelay.delayMs / 1000,
            5,
        );

        const kraken = fakeAudioContext(0.5);
        expect(
            playSkullKingTones(
                kraken.ctx as unknown as AudioContext,
                SKULL_KING_SOUNDS.kraken as readonly SkullKingSoundTone[],
            ),
        ).toBe(SKULL_KING_SOUNDS.kraken.length);
        for (const osc of kraken.oscillators) {
            expect(osc.freqRamps).toHaveLength(1);
        }
    });

    it("reste silencieux si le contexte audio est absent ou en échec", () => {
        expect(playSkullKingSound(null, "win")).toBe(false);
        expect(playSkullKingSound(undefined, "deal")).toBe(false);
        expect(resolveSkullKingAudioContextCtor(null)).toBeNull();
        expect(createSkullKingAudioContext({})).toBeNull();

        const throwingCtor = class {
            constructor() {
                throw new Error("AudioContext bloqué");
            }
        };
        expect(
            createSkullKingAudioContext({
                AudioContext: throwingCtor as unknown as typeof AudioContext,
            }),
        ).toBeNull();

        const resume = vi.fn(() => Promise.resolve());
        expect(
            resumeSkullKingAudioContext({
                state: "suspended",
                resume,
            } as unknown as Pick<AudioContext, "state" | "resume">),
        ).toBe(true);
        expect(resume).toHaveBeenCalledTimes(1);
        expect(
            resumeSkullKingAudioContext({
                state: "closed",
                resume,
            } as unknown as Pick<AudioContext, "state" | "resume">),
        ).toBe(false);
        expect(resumeSkullKingAudioContext(null)).toBe(false);
        expect(
            resumeSkullKingAudioContext({
                state: "suspended",
                resume: () => {
                    throw new Error("refusé");
                },
            } as unknown as Pick<AudioContext, "state" | "resume">),
        ).toBe(false);

        const brokenCtx = {
            currentTime: 0,
            destination: {},
            createOscillator: () => {
                throw new Error("nœud indisponible");
            },
            createGain: () => {
                throw new Error("nœud indisponible");
            },
        };
        expect(
            playSkullKingSound(brokenCtx as unknown as AudioContext, "collect"),
        ).toBe(false);
        expect(
            playSkullKingTones(
                brokenCtx as unknown as AudioContext,
                SKULL_KING_SOUNDS.tick,
            ),
        ).toBe(0);
    });

    it("crée le contexte seulement via le constructeur disponible", () => {
        let constructed = 0;
        class FakeAudioContext {
            state = "running";
            constructor() {
                constructed += 1;
            }
        }
        const ctx = createSkullKingAudioContext({
            AudioContext: FakeAudioContext as unknown as typeof AudioContext,
        });
        expect(ctx).toBeInstanceOf(FakeAudioContext);
        expect(constructed).toBe(1);
    });

    it("persiste la coupure dans localStorage et la relit", () => {
        window.localStorage.clear();
        expect(readSkullKingSoundMuted()).toBe(false);
        writeSkullKingSoundMuted(true);
        expect(window.localStorage.getItem(SKULL_KING_SOUND_STORAGE_KEY)).toBe("1");
        expect(readSkullKingSoundMuted()).toBe(true);
        writeSkullKingSoundMuted(false);
        expect(window.localStorage.getItem(SKULL_KING_SOUND_STORAGE_KEY)).toBe("0");
        expect(readSkullKingSoundMuted()).toBe(false);
    });

    it("coupe le ticking en animations réduites et ne répète jamais la même seconde", () => {
        expect(shouldPlaySkullKingTick({ seconds: 5, lastTickSecond: null })).toBe(true);
        expect(shouldPlaySkullKingTick({ seconds: 5, lastTickSecond: 5 })).toBe(false);
        expect(shouldPlaySkullKingTick({ seconds: 4, lastTickSecond: 5 })).toBe(true);
        expect(shouldPlaySkullKingTick({ seconds: 6, lastTickSecond: null })).toBe(false);
        expect(shouldPlaySkullKingTick({ seconds: 0, lastTickSecond: null })).toBe(false);
        expect(shouldPlaySkullKingTick({ seconds: Number.NaN, lastTickSecond: null })).toBe(false);
        expect(
            shouldPlaySkullKingTick({ seconds: 3, lastTickSecond: null, muted: true }),
        ).toBe(false);
        expect(
            shouldPlaySkullKingTick({ seconds: 3, lastTickSecond: null, hidden: true }),
        ).toBe(false);
        for (const seconds of [5, 4, 3, 2, 1]) {
            expect(
                shouldPlaySkullKingTick({
                    seconds,
                    lastTickSecond: null,
                    reducedMotion: true,
                }),
            ).toBe(false);
        }
    });

    it("branche distribution, pose, ramassage, score et ticking sur les événements réels", () => {
        const game = read("src/components/games/skull-king/SkullKingGame.tsx");
        for (const needle of [
            'playSound("deal")',
            'playSound("land")',
            'playSound("collect"',
            'playSound("win"',
            'playSound("bid-win")',
            'playSound("bid-lose")',
            "shouldPlaySkullKingTick(",
            "reducedMotion",
            "dealSoundReadyRef",
            "resolutionSoundReadyRef",
            "scoreSoundReadyRef",
        ]) {
            expect(game, needle).toContain(needle);
        }
        expect(game).not.toContain("console.log");
        expect(game).not.toContain("localStorage");

        const hook = read("src/components/games/skull-king/useSkullKingSound.ts");
        expect(hook).toContain("SKULL_KING_SOUNDS");
        expect(hook).toContain("AudioContext");
        expect(hook).toContain("playSkullKingSound");
        expect(hook).toContain("unlockedRef");
        expect(hook).toContain('addEventListener("pointerdown"');
        expect(hook).toContain('addEventListener("keydown"');
        expect(hook).not.toContain("console.log");
        expect(hook).not.toContain("localStorage");
    });
});

beforeEach(() => {
    window.localStorage.clear();
});
