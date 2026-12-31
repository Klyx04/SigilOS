// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SKULL_KING_CARDS } from "@/lib/games/skull-king/catalog";
import {
    SKULL_KING_AUDIO_EVENT_IDS,
    panForSeat,
    resolveCardSoundProfile,
    seatMixForCard,
} from "@/lib/games/skull-king/sound-profiles";
import {
    getSkullKingAudioDirector,
    releaseSkullKingAudioDirector,
    supportsRichSkullKingAudio,
    type SkullKingAudioDirector,
} from "@/lib/games/skull-king/audio-director";
import {
    SKULL_KING_SOUND_STORAGE_KEY,
    playSkullKingSound,
    readSkullKingSoundMuted,
} from "@/lib/games/skull-king/sound";
import {
    useSkullKingSound,
    type UseSkullKingSoundOptions,
} from "@/components/games/skull-king/useSkullKingSound";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/* -------------------------------------------------------------------------- */
/* Faux AudioContext complet                                                   */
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

interface FakeOscillator extends FakeNodeBase {
    type: OscillatorType;
    frequency: FakeParam;
    detune: FakeParam;
    startedAt: number[];
    stoppedAt: number[];
    start: (when?: number) => void;
    stop: (when?: number) => void;
}

interface FakeGain extends FakeNodeBase {
    gain: FakeParam;
}

interface FakeBiquad extends FakeNodeBase {
    type: BiquadFilterType;
    frequency: FakeParam;
    Q: FakeParam;
    gain: FakeParam;
}

interface FakePanner extends FakeNodeBase {
    pan: FakeParam;
}

interface FakeConvolver extends FakeNodeBase {
    buffer: FakeBuffer | null;
    normalize: boolean;
}

interface FakeBufferSource extends FakeNodeBase {
    buffer: FakeBuffer | null;
    loop: boolean;
    playbackRate: FakeParam;
    startedAt: number[];
    offsets: Array<number | undefined>;
    stoppedAt: number[];
    start: (when?: number, offset?: number) => void;
    stop: (when?: number) => void;
}

interface FakeCompressor extends FakeNodeBase {
    threshold: FakeParam;
    knee: FakeParam;
    ratio: FakeParam;
    attack: FakeParam;
    release: FakeParam;
}

class FakeBuffer {
    readonly numberOfChannels: number;
    readonly length: number;
    readonly sampleRate: number;
    readonly duration: number;
    private readonly channels: Float32Array[];

    constructor(channels: number, length: number, sampleRate: number) {
        this.numberOfChannels = channels;
        this.length = length;
        this.sampleRate = sampleRate;
        this.duration = length / sampleRate;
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
    state: "suspended" | "running" | "closed" = "running";
    destination = { kind: "destination" };
    oscillators: FakeOscillator[] = [];
    gains: FakeGain[] = [];
    filters: FakeBiquad[] = [];
    panners: FakePanner[] = [];
    convolvers: FakeConvolver[] = [];
    bufferSources: FakeBufferSource[] = [];
    compressors: FakeCompressor[] = [];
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

    createOscillator(): FakeOscillator {
        const base = makeBase();
        const node: FakeOscillator = {
            ...base,
            type: "sine",
            frequency: makeParam(440),
            detune: makeParam(0),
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

    createGain(): FakeGain {
        const base = makeBase();
        const node: FakeGain = { ...base, gain: makeParam(1) };
        this.gains.push(node);
        return node;
    }

    createBiquadFilter(): FakeBiquad {
        const base = makeBase();
        const node: FakeBiquad = {
            ...base,
            type: "lowpass",
            frequency: makeParam(350),
            Q: makeParam(1),
            gain: makeParam(0),
        };
        this.filters.push(node);
        return node;
    }

    createStereoPanner(): FakePanner {
        const base = makeBase();
        const node: FakePanner = { ...base, pan: makeParam(0) };
        this.panners.push(node);
        return node;
    }

    createConvolver(): FakeConvolver {
        const base = makeBase();
        const node: FakeConvolver = { ...base, buffer: null, normalize: true };
        this.convolvers.push(node);
        return node;
    }

    createBufferSource(): FakeBufferSource {
        const base = makeBase();
        const node: FakeBufferSource = {
            ...base,
            buffer: null,
            loop: false,
            playbackRate: makeParam(1),
            startedAt: [],
            offsets: [],
            stoppedAt: [],
            start(when, offset) {
                node.startedAt.push(when ?? 0);
                node.offsets.push(offset);
            },
            stop(when) {
                node.stoppedAt.push(when ?? 0);
            },
        };
        this.bufferSources.push(node);
        return node;
    }

    createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
        const buffer = new FakeBuffer(channels, length, sampleRate);
        this.buffers.push(buffer);
        return buffer;
    }

    createDynamicsCompressor(): FakeCompressor {
        const base = makeBase();
        const node: FakeCompressor = {
            ...base,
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

function createDirector(fake: FakeAudioContext, options = {}): SkullKingAudioDirector {
    const director = getSkullKingAudioDirector(asAudioContext(fake), options);
    if (!director) throw new Error("Directeur audio attendu");
    return director;
}

function loopingSources(fake: FakeAudioContext): FakeBufferSource[] {
    return fake.bufferSources.filter((source) => source.loop);
}

function activeLoopingSources(fake: FakeAudioContext): FakeBufferSource[] {
    return loopingSources(fake).filter(
        (source) => source.stoppedAt.length === 0 && !source.disconnected,
    );
}

/* -------------------------------------------------------------------------- */
/* Profils et spatialisation                                                   */
/* -------------------------------------------------------------------------- */

describe("Le Chouque — profils sonores de cartes", () => {
    it("résout les 93 cartes du catalogue sans jamais retomber sur le repli", () => {
        expect(SKULL_KING_CARDS).toHaveLength(93);
        for (const card of SKULL_KING_CARDS) {
            const profile = resolveCardSoundProfile(card.id);
            expect(profile.cardId, card.id).toBe(card.id);
            expect(profile.layer, card.id).not.toBe("fallback");
            expect(profile.gain, card.id).toBeGreaterThan(0);
            expect(profile.gain, card.id).toBeLessThanOrEqual(1);
            expect(profile.reverb, card.id).toBeGreaterThanOrEqual(0);
            expect(profile.reverb, card.id).toBeLessThanOrEqual(1);
            expect(profile.spatial, card.id).toBe(true);
            expect(profile.label.length, card.id).toBeGreaterThan(0);
        }
    });

    it("associe un timbre par couleur et des modificateurs aux rangs spéciaux", () => {
        const g = resolveCardSoundProfile("G01");
        expect(g.layer).toBe("numbered");
        expect(g.timbre).toBe("leaf");
        expect(g.suit).toBe("G");
        expect(g.rank).toBe(1);

        const y = resolveCardSoundProfile("Y05");
        expect(y.layer).toBe("numbered");
        expect(y.timbre).toBe("pulp");

        const b = resolveCardSoundProfile("B10");
        expect(b.layer).toBe("numbered");
        expect(b.timbre).toBe("moon");

        const k = resolveCardSoundProfile("K03");
        expect(k.layer).toBe("numbered");
        expect(k.timbre).toBe("flag");

        for (const id of ["G07X", "Y08X", "B07X", "K08X"]) {
            expect(resolveCardSoundProfile(id).layer, id).toBe("numbered-tide");
        }
        for (const id of ["G00_14", "Y00_14", "B00_14", "K00_14"]) {
            expect(resolveCardSoundProfile(id).layer, id).toBe("numbered-lunar");
        }
        for (const id of ["G14", "Y14", "B14", "K14"]) {
            expect(resolveCardSoundProfile(id).layer, id).toBe("numbered-pennant");
        }
    });

    it("mappe chaque figure, équipage et légendaire sur un profil distinct", () => {
        const expected: Record<string, string> = {
            X_SKULL_KING: "skull-king",
            X_MERMAID_1: "mermaid",
            X_MERMAID_2: "mermaid",
            X_TIGER: "tigress",
            P_ROSIE: "pirate-rosie",
            P_BENDT: "pirate-bendt",
            P_RASCAL: "pirate-rascal",
            P_JUANITA: "pirate-juanita",
            P_HARRY: "pirate-harry",
            P_MARY: "pirate-mary",
            X_FIRST_MATE: "first-mate",
            X_ESCAPE_1: "escape",
            X_ESCAPE_2: "escape",
            X_ESCAPE_3: "escape",
            X_ESCAPE_4: "escape",
            X_ESCAPE_5: "escape",
            X_LOOT_1: "loot",
            X_LOOT_2: "loot",
            X_KRAKEN: "kraken",
            X_WHALE: "whale",
            X_STINGRAY: "stingray",
            X_WILD15: "wild15",
            X_WALK_PLANK: "walk-plank",
            X_DAVY_JONES: "davy-jones",
            X_LAST_VOLLEY: "last-volley",
        };
        for (const [cardId, layer] of Object.entries(expected)) {
            expect(resolveCardSoundProfile(cardId).layer, cardId).toBe(layer);
        }
        const crewLayers = new Set(
            ["P_ROSIE", "P_BENDT", "P_RASCAL", "P_JUANITA", "P_HARRY", "P_MARY", "X_FIRST_MATE"].map(
                (id) => resolveCardSoundProfile(id).layer,
            ),
        );
        expect(crewLayers.size).toBe(7);
    });

    it("reste fail-safe sur une carte inconnue ou vide", () => {
        for (const value of [null, undefined, "", "INCONNU", "X_NOPE", "__proto__"]) {
            const profile = resolveCardSoundProfile(value);
            expect(profile.layer).toBe("fallback");
            expect(profile.gain).toBeGreaterThan(0);
            expect(profile.variant).toBeGreaterThanOrEqual(0);
            expect(profile.variant).toBeLessThanOrEqual(2);
        }
    });
});

describe("Le Chouque — spatialisation par siège", () => {
    it("centre le joueur et répartit les autres sièges gauche/droite", () => {
        expect(panForSeat(0, 0, 4)).toBe(0);
        expect(panForSeat(1, 0, 4)).toBeGreaterThan(0);
        expect(panForSeat(2, 0, 4)).toBe(0);
        expect(panForSeat(3, 0, 4)).toBeLessThan(0);
        expect(panForSeat(1, 0, 4)).toBeCloseTo(-panForSeat(3, 0, 4), 5);
        expect(Math.abs(panForSeat(1, 0, 4))).toBeLessThanOrEqual(0.85);
        expect(Math.abs(panForSeat(3, 0, 4))).toBeLessThanOrEqual(0.85);

        // Rotation cohérente autour de la table.
        expect(panForSeat(2, 1, 4)).toBe(panForSeat(1, 0, 4));
        expect(panForSeat(0, 1, 4)).toBe(panForSeat(3, 0, 4));
        // 3 joueurs : un de chaque côté, symétriques.
        expect(panForSeat(1, 0, 3)).toBeCloseTo(-panForSeat(2, 0, 3), 5);
        // 2 joueurs : l'adversaire est en face, au centre.
        expect(panForSeat(1, 0, 2)).toBe(0);
    });

    it("borne les entrées invalides sans jamais lever", () => {
        expect(panForSeat(Number.NaN, 0, 4)).toBe(0);
        expect(panForSeat(1, Number.NaN, 4)).toBe(0);
        expect(panForSeat(1, 0, Number.NaN)).toBe(0);
        expect(panForSeat(1, 0, 1)).toBe(0);
        expect(panForSeat(1, 0, 0)).toBe(0);
        expect(panForSeat(99, 0, 4)).toBe(panForSeat(3, 0, 4));
    });

    it("donne un mix plus discret, spatialisé et filtré aux adversaires et aux bots", () => {
        const self = seatMixForCard({ seat: 0, selfSeat: 0, playerCount: 4 });
        expect(self.isSelf).toBe(true);
        expect(self.isOther).toBe(false);
        expect(self.pan).toBe(0);
        expect(self.volume).toBe(1);
        expect(self.filterHz).toBeNull();

        const human = seatMixForCard({ seat: 1, selfSeat: 0, playerCount: 4 });
        expect(human.isSelf).toBe(false);
        expect(human.isOther).toBe(true);
        expect(human.pan).toBe(panForSeat(1, 0, 4));
        expect(human.volume).toBeLessThan(self.volume);
        expect(human.filterHz).toBeNull();

        const bot = seatMixForCard({
            seat: 1,
            selfSeat: 0,
            playerCount: 4,
            isBot: true,
        });
        expect(bot.pan).toBe(human.pan);
        expect(bot.volume).toBeLessThan(human.volume);
        expect(bot.filterHz).toBe(6000);

        const unknown = seatMixForCard({});
        expect(unknown.pan).toBe(0);
        expect(unknown.volume).toBeLessThan(1);
        expect(unknown.isSelf).toBe(false);
    });
});

/* -------------------------------------------------------------------------- */
/* Directeur audio                                                             */
/* -------------------------------------------------------------------------- */

describe("Le Chouque — directeur audio procédural", () => {
    it("construit le graphe : master → compresseur → destination, bus et réverbération", () => {
        const fake = new FakeAudioContext();
        expect(supportsRichSkullKingAudio(fake)).toBe(true);
        expect(supportsRichSkullKingAudio({})).toBe(false);
        expect(supportsRichSkullKingAudio(null)).toBe(false);

        const director = createDirector(fake);
        // Création unique et partagée pour un même contexte.
        expect(getSkullKingAudioDirector(asAudioContext(fake))).toBe(director);

        expect(fake.compressors.length).toBe(1);
        expect(fake.compressors[0].threshold.value).toBeLessThan(0);
        expect(fake.compressors[0].ratio.value).toBeGreaterThan(1);
        expect(fake.compressors[0].connections).toContain(fake.destination);
        expect(fake.gains.length).toBeGreaterThanOrEqual(4);
        expect(fake.convolvers.length).toBe(1);
        expect(fake.convolvers[0].buffer).not.toBeNull();
        expect(fake.convolvers[0].buffer?.numberOfChannels).toBe(2);
        expect(fake.convolvers[0].buffer?.duration).toBeGreaterThan(0.5);
        // Impulsion + buffers de bruit générés à la demande.
        expect(fake.buffers.length).toBeGreaterThanOrEqual(1);

        director.dispose();
        expect(director.playLegacy("win")).toBe(false);
        expect(() => director.dispose()).not.toThrow();
        releaseSkullKingAudioDirector(asAudioContext(fake));
        expect(getSkullKingAudioDirector(asAudioContext(fake))).not.toBe(director);
    });

    it("joue un son synthétisé pour chacune des 93 cartes, avec au moins une voix", () => {
        const fake = new FakeAudioContext();
        const director = createDirector(fake);
        const ctx = asAudioContext(fake);
        for (const card of SKULL_KING_CARDS) {
            const oscillatorsBefore = fake.oscillators.length;
            const noiseBefore = fake.bufferSources.length;
            expect(
                director.playCard(card.id, { seat: 0, selfSeat: 0, playerCount: 4 }),
                card.id,
            ).toBe(true);
            expect(
                fake.oscillators.length > oscillatorsBefore ||
                    fake.bufferSources.length > noiseBefore,
                card.id,
            ).toBe(true);
        }
        // Le bruit n'est pas régénéré à chaque carte (cache par contexte).
        const bufferCountAfterCards = fake.buffers.length;
        director.playCard("X_KRAKEN", { seat: 0, selfSeat: 0, playerCount: 4 });
        expect(fake.buffers.length).toBe(bufferCountAfterCards);
        expect(ctx).toBe(asAudioContext(fake));
        director.dispose();
    });

    it("spatialise les cartes adverses, centre les siennes et filtre les bots", () => {
        const fake = new FakeAudioContext();
        const director = createDirector(fake);

        const pannersBefore = fake.panners.length;
        expect(
            director.playCard("G01", { seat: 0, selfSeat: 0, playerCount: 4 }),
        ).toBe(true);
        expect(fake.panners.length).toBe(pannersBefore);

        expect(
            director.playCard("G01", { seat: 1, selfSeat: 0, playerCount: 4 }),
        ).toBe(true);
        const humanPanners = fake.panners.slice(pannersBefore);
        expect(humanPanners.length).toBeGreaterThan(0);
        expect(
            humanPanners.every((panner) =>
                Math.abs(panner.pan.value - panForSeat(1, 0, 4)) < 0.001,
            ),
        ).toBe(true);

        const pannersBeforeBot = fake.panners.length;
        expect(
            director.playCard("G01", {
                seat: 3,
                selfSeat: 0,
                playerCount: 4,
                isBot: true,
            }),
        ).toBe(true);
        const botPanners = fake.panners.slice(pannersBeforeBot);
        expect(botPanners.length).toBeGreaterThan(0);
        expect(botPanners.every((panner) => panner.pan.value < 0)).toBe(true);
        const lowpass6000 = fake.filters.filter(
            (filter) => filter.type === "lowpass" && filter.frequency.value === 6000,
        );
        expect(lowpass6000.length).toBeGreaterThan(0);
        director.dispose();
    });

    it("joue tous les événements et distingue self, autre, petit et gros gain", () => {
        for (const event of SKULL_KING_AUDIO_EVENT_IDS) {
            const fake = new FakeAudioContext();
            const director = createDirector(fake);
            const before = fake.oscillators.length + fake.bufferSources.length;
            expect(
                director.playEvent(event, {
                    seat: 1,
                    selfSeat: 0,
                    playerCount: 4,
                    seconds: 5,
                    points: 12,
                }),
                event,
            ).toBe(true);
            expect(fake.oscillators.length + fake.bufferSources.length, event).toBeGreaterThan(
                before,
            );
            director.dispose();
        }

        // Petit gain vs gros gain : plus de voix et accord plus long.
        const smallFake = new FakeAudioContext();
        const small = createDirector(smallFake);
        small.playEvent("bid-win", { points: 5 });
        const bigFake = new FakeAudioContext();
        const big = createDirector(bigFake);
        big.playEvent("bid-win", { points: 60 });
        expect(bigFake.oscillators.length).toBeGreaterThan(smallFake.oscillators.length);
        small.dispose();
        big.dispose();

        // Collecte self vs autre : self au centre et plus fort, autre spatialisé.
        const selfFake = new FakeAudioContext();
        const selfDirector = createDirector(selfFake);
        expect(
            selfDirector.playEvent("collect-self", {
                seat: 0,
                selfSeat: 0,
                playerCount: 4,
            }),
        ).toBe(true);
        expect(
            selfFake.panners.every((panner) => Math.abs(panner.pan.value) <= 0.2),
        ).toBe(true);
        selfDirector.dispose();

        const otherFake = new FakeAudioContext();
        const otherDirector = createDirector(otherFake);
        expect(
            otherDirector.playEvent("collect-other", {
                seat: 1,
                selfSeat: 0,
                playerCount: 4,
            }),
        ).toBe(true);
        expect(otherFake.panners.some((panner) => panner.pan.value > 0.5)).toBe(true);
        otherDirector.dispose();

        // Tick plus tendu sous 3 s (deuxième impulsion).
        const calmFake = new FakeAudioContext();
        const calm = createDirector(calmFake);
        calm.playEvent("tick", { seconds: 5 });
        const tenseFake = new FakeAudioContext();
        const tense = createDirector(tenseFake);
        tense.playEvent("tick", { seconds: 2 });
        expect(tenseFake.oscillators.length).toBeGreaterThan(calmFake.oscillators.length);
        calm.dispose();
        tense.dispose();
    });

    it("refuse tick et ambiance en animations réduites et adoucit les gains", () => {
        const normalFake = new FakeAudioContext();
        const normal = createDirector(normalFake);
        normal.playCard("G01", { seat: 0, selfSeat: 0, playerCount: 4 });
        const voicePeak = (fake: FakeAudioContext) =>
            Math.max(
                ...fake.gains.flatMap((node) =>
                    node.gain.events
                        .map((event) => event.value)
                        .filter((value) => value > 0 && value < 0.5),
                ),
            );
        const normalPeak = voicePeak(normalFake);

        const reducedFake = new FakeAudioContext();
        const reduced = createDirector(reducedFake, { reducedMotion: true });
        reduced.playCard("G01", { seat: 0, selfSeat: 0, playerCount: 4 });
        const reducedPeak = voicePeak(reducedFake);
        expect(reducedPeak).toBeLessThan(normalPeak);
        expect(reduced.playEvent("tick", { seconds: 2 })).toBe(false);
        expect(reduced.playLegacy("tick")).toBe(false);
        reduced.startAmbience("game");
        expect(reduced.isAmbienceRunning()).toBe(false);
        expect(loopingSources(reducedFake)).toHaveLength(0);
        reduced.dispose();
        normal.dispose();
    });

    it("conserve la lecture rétrocompatible et le repli historique", () => {
        const richFake = new FakeAudioContext();
        expect(
            playSkullKingSound(asAudioContext(richFake), "win", { volume: 0.8 }),
        ).toBe(true);
        expect(richFake.oscillators.length).toBeGreaterThan(0);
        releaseSkullKingAudioDirector(asAudioContext(richFake));

        // Contexte pauvre (comme les faux tests historiques) : tonalités directes.
        const simple = {
            currentTime: 1,
            state: "running",
            destination: {},
            createOscillator: () => {
                throw new Error("nœud indisponible");
            },
            createGain: () => {
                throw new Error("nœud indisponible");
            },
        };
        expect(
            playSkullKingSound(simple as unknown as AudioContext, "win"),
        ).toBe(false);
        expect(playSkullKingSound(null, "win")).toBe(false);
        expect(
            playSkullKingSound({} as unknown as AudioContext, "inconnu" as never),
        ).toBe(false);
    });

    it("ne lève jamais si le contexte ou un nœud est cassé", () => {
        const throwingGain = {
            currentTime: 0,
            sampleRate: 8_000,
            state: "running",
            destination: {},
            createGain: () => {
                throw new Error("gain refusé");
            },
            createOscillator: () => {
                throw new Error("oscillateur refusé");
            },
            createBiquadFilter: () => {
                throw new Error("filtre refusé");
            },
            createStereoPanner: () => {
                throw new Error("panner refusé");
            },
            createConvolver: () => {
                throw new Error("convolver refusé");
            },
            createBuffer: () => {
                throw new Error("buffer refusé");
            },
            createBufferSource: () => {
                throw new Error("source refusée");
            },
            createDynamicsCompressor: () => {
                throw new Error("compresseur refusé");
            },
        };
        expect(
            getSkullKingAudioDirector(throwingGain as unknown as AudioContext),
        ).toBeNull();
        expect(
            playSkullKingSound(throwingGain as unknown as AudioContext, "win"),
        ).toBe(false);

        // Échec partiel après construction : le directeur reste silencieux sans lever.
        const fake = new FakeAudioContext();
        const director = createDirector(fake);
        fake.createOscillator = () => {
            throw new Error("oscillateur cassé");
        };
        expect(() => director.playCard("X_SKULL_KING")).not.toThrow();
        expect(() => director.playEvent("game-win")).not.toThrow();
        expect(() => director.playLegacy("kraken")).not.toThrow();
        // Un canon peut encore passer par le bruit ; si tout échoue, retour faux sans lever.
        expect(() => director.playCard("X_LAST_VOLLEY")).not.toThrow();
        fake.createBufferSource = () => {
            throw new Error("source cassée");
        };
        expect(director.playCard("X_LAST_VOLLEY")).toBe(false);
        director.dispose();
    });
});

/* -------------------------------------------------------------------------- */
/* Ambiance                                                                    */
/* -------------------------------------------------------------------------- */

describe("Le Chouque — ambiance Bateau du Chouque / Île de Moon", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("démarre vagues, écume, vent et LFO, change de mode et s'arrête proprement", () => {
        const fake = new FakeAudioContext();
        const director = createDirector(fake);

        director.startAmbience("game");
        expect(director.isAmbienceRunning()).toBe(true);
        expect(director.getAmbienceMode()).toBe("game");
        const gameLoops = loopingSources(fake);
        expect(gameLoops.length).toBeGreaterThanOrEqual(3);
        expect(gameLoops.every((source) => source.startedAt.length > 0)).toBe(true);
        // LFO d'ambiance (vagues / écume / vent).
        expect(fake.oscillators.length).toBeGreaterThanOrEqual(4);
        // Les sources bouclent le bruit généré.
        expect(gameLoops.every((source) => source.buffer !== null)).toBe(true);

        director.startAmbience("lobby");
        expect(director.getAmbienceMode()).toBe("lobby");
        expect(gameLoops.every((source) => source.stoppedAt.length > 0)).toBe(true);
        expect(activeLoopingSources(fake).length).toBeGreaterThanOrEqual(3);

        // Les accents et la shanty sont planifiés ; rien ne fuit après l'arrêt.
        vi.advanceTimersByTime(30_000);
        const nodeCountAfterMusic =
            fake.oscillators.length + fake.bufferSources.length + fake.gains.length;
        expect(nodeCountAfterMusic).toBeGreaterThan(0);
        director.stopAmbience();
        expect(director.isAmbienceRunning()).toBe(false);
        expect(director.getAmbienceMode()).toBeNull();
        expect(activeLoopingSources(fake)).toHaveLength(0);
        const nodeCountStopped =
            fake.oscillators.length + fake.bufferSources.length + fake.gains.length;
        vi.advanceTimersByTime(60_000);
        expect(
            fake.oscillators.length + fake.bufferSources.length + fake.gains.length,
        ).toBe(nodeCountStopped);
        director.dispose();
    });

    it("met en pause sans perdre le mode et reprend au retour", () => {
        const fake = new FakeAudioContext();
        const director = createDirector(fake);
        director.startAmbience("game");
        const firstLoops = activeLoopingSources(fake);
        expect(firstLoops.length).toBeGreaterThan(0);

        director.pauseAmbience();
        expect(director.isAmbienceRunning()).toBe(false);
        expect(director.getAmbienceMode()).toBe("game");
        expect(activeLoopingSources(fake)).toHaveLength(0);

        director.resumeAmbience();
        expect(director.isAmbienceRunning()).toBe(true);
        expect(director.getAmbienceMode()).toBe("game");
        expect(activeLoopingSources(fake).length).toBeGreaterThanOrEqual(3);
        director.dispose();
    });

    it("coupe l'ambiance au mute et en animations réduites, et libère tout au dispose", () => {
        const fake = new FakeAudioContext();
        const director = createDirector(fake);
        director.startAmbience("game");
        expect(activeLoopingSources(fake).length).toBeGreaterThan(0);

        director.setMuted(true);
        expect(director.isAmbienceRunning()).toBe(false);
        expect(activeLoopingSources(fake)).toHaveLength(0);
        expect(director.playCard("G01", { seat: 0, selfSeat: 0, playerCount: 4 })).toBe(false);
        // Le gain maître est à zéro.
        expect(fake.gains.some((node) => node.gain.value === 0)).toBe(true);
        director.startAmbience("game");
        expect(director.isAmbienceRunning()).toBe(false);

        director.setMuted(false);
        director.startAmbience("lobby");
        expect(director.isAmbienceRunning()).toBe(true);
        director.setReducedMotion(true);
        expect(director.isAmbienceRunning()).toBe(false);
        expect(activeLoopingSources(fake)).toHaveLength(0);

        director.startAmbience("game");
        expect(director.isAmbienceRunning()).toBe(false);
        const beforeDispose = fake.oscillators.length + fake.bufferSources.length;
        director.dispose();
        vi.advanceTimersByTime(60_000);
        expect(fake.oscillators.length + fake.bufferSources.length).toBe(beforeDispose);
    });
});

/* -------------------------------------------------------------------------- */
/* Hook React                                                                  */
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

describe("Le Chouque — hook useSkullKingSound", () => {
    const created: FakeAudioContext[] = [];
    let originalAudioContext: PropertyDescriptor | undefined;
    let originalWebkitAudioContext: PropertyDescriptor | undefined;
    let originalHidden: PropertyDescriptor | undefined;
    let hiddenValue = false;

    class TrackedFakeAudioContext extends FakeAudioContext {
        constructor() {
            super();
            created.push(this);
        }
    }

    function installAudioContext() {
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
    }

    function setHidden(value: boolean) {
        hiddenValue = value;
        Object.defineProperty(document, "hidden", {
            configurable: true,
            get: () => hiddenValue,
        });
    }

    beforeEach(() => {
        created.length = 0;
        window.localStorage.clear();
        originalAudioContext = Object.getOwnPropertyDescriptor(window, "AudioContext");
        originalWebkitAudioContext = Object.getOwnPropertyDescriptor(
            window,
            "webkitAudioContext",
        );
        originalHidden = Object.getOwnPropertyDescriptor(document, "hidden");
        hiddenValue = false;
        setHidden(false);
        installAudioContext();
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        if (originalAudioContext) {
            Object.defineProperty(window, "AudioContext", originalAudioContext);
        } else {
            delete (window as unknown as Record<string, unknown>).AudioContext;
        }
        if (originalWebkitAudioContext) {
            Object.defineProperty(window, "webkitAudioContext", originalWebkitAudioContext);
        } else {
            delete (window as unknown as Record<string, unknown>).webkitAudioContext;
        }
        if (originalHidden) {
            Object.defineProperty(document, "hidden", originalHidden);
        }
        document.body.innerHTML = "";
        created.length = 0;
    });

    it("n'émet rien avant le premier geste, démarre l'ambiance au geste, puis suit mute/onglet/réduit/démontage", () => {
        const hook = renderSoundHook({ active: true, mode: "game", reducedMotion: false });
        expect(created).toHaveLength(0);
        expect(hook.current.muted).toBe(false);

        // Aucun son tant que l'utilisateur n'a pas interagi.
        hook.current.play("win");
        expect(hook.current.playCard("G01", { seat: 0, selfSeat: 0, playerCount: 4 })).toBe(
            false,
        );
        expect(hook.current.playEvent("bid-win")).toBe(false);
        expect(created).toHaveLength(0);

        // Premier geste : contexte + ambiance du pont.
        act(() => {
            window.dispatchEvent(new Event("pointerdown"));
        });
        expect(created).toHaveLength(1);
        const ctx = created[0];
        expect(activeLoopingSources(ctx).length).toBeGreaterThanOrEqual(3);
        expect(ctx.state).toBe("running");

        // SFX jouables, spatialisés.
        expect(hook.current.playCard("G01", { seat: 1, selfSeat: 0, playerCount: 4 })).toBe(
            true,
        );
        expect(ctx.panners.length).toBeGreaterThan(0);
        expect(hook.current.playEvent("tick", { seconds: 2 })).toBe(true);

        // Mute : tout se coupe, la préférence est persistée.
        act(() => {
            hook.current.toggleMuted();
        });
        expect(hook.current.muted).toBe(true);
        expect(window.localStorage.getItem(SKULL_KING_SOUND_STORAGE_KEY)).toBe("1");
        expect(activeLoopingSources(ctx)).toHaveLength(0);
        expect(hook.current.playCard("G01", { seat: 0, selfSeat: 0, playerCount: 4 })).toBe(
            false,
        );
        expect(hook.current.playEvent("bid-win")).toBe(false);

        // Démute : l'ambiance repart après le geste déjà effectué.
        act(() => {
            hook.current.toggleMuted();
        });
        expect(hook.current.muted).toBe(false);
        expect(activeLoopingSources(ctx).length).toBeGreaterThanOrEqual(3);

        // Onglet caché : pause + suspension du contexte.
        act(() => {
            setHidden(true);
            document.dispatchEvent(new Event("visibilitychange"));
        });
        expect(ctx.suspend).toHaveBeenCalled();
        expect(activeLoopingSources(ctx)).toHaveLength(0);
        expect(hook.current.playEvent("tick", { seconds: 2 })).toBe(false);

        // Onglet revenu : reprise + ambiance.
        act(() => {
            setHidden(false);
            document.dispatchEvent(new Event("visibilitychange"));
        });
        expect(ctx.resume).toHaveBeenCalled();
        expect(activeLoopingSources(ctx).length).toBeGreaterThanOrEqual(3);

        // Animations réduites : plus d'ambiance ni de tick, SFX adoucis.
        act(() => {
            hook.rerender({ active: true, mode: "game", reducedMotion: true });
        });
        expect(activeLoopingSources(ctx)).toHaveLength(0);
        expect(hook.current.playEvent("tick", { seconds: 2 })).toBe(false);
        const oscBeforeTick = ctx.oscillators.length;
        hook.current.play("tick", { seconds: 2 });
        expect(ctx.oscillators.length).toBe(oscBeforeTick);
        expect(hook.current.playCard("G01", { seat: 0, selfSeat: 0, playerCount: 4 })).toBe(
            true,
        );

        // Démontage : tout est arrêté, le contexte est fermé, les timers sont nettoyés.
        hook.unmount();
        expect(ctx.close).toHaveBeenCalled();
        expect(activeLoopingSources(ctx)).toHaveLength(0);
        const nodesAtUnmount = ctx.oscillators.length + ctx.bufferSources.length + ctx.gains.length;
        vi.advanceTimersByTime(60_000);
        expect(ctx.oscillators.length + ctx.bufferSources.length + ctx.gains.length).toBe(
            nodesAtUnmount,
        );
    });

    it("démarre en ambiance salon si active sans partie de pont, et rien si inactif", () => {
        const hook = renderSoundHook({ active: false, mode: "game", reducedMotion: false });
        act(() => {
            window.dispatchEvent(new Event("pointerdown"));
        });
        const ctx = created[0];
        expect(ctx).toBeDefined();
        expect(activeLoopingSources(ctx)).toHaveLength(0);

        act(() => {
            hook.rerender({ active: true, mode: "lobby", reducedMotion: false });
        });
        expect(activeLoopingSources(ctx).length).toBeGreaterThanOrEqual(3);
        hook.unmount();
    });

    it("lit et respecte la coupure persistée sans créer d'ambiance", () => {
        window.localStorage.setItem(SKULL_KING_SOUND_STORAGE_KEY, "1");
        expect(readSkullKingSoundMuted()).toBe(true);
        const hook = renderSoundHook({ active: true, mode: "game", reducedMotion: false });
        expect(hook.current.muted).toBe(true);
        act(() => {
            window.dispatchEvent(new Event("keydown"));
        });
        expect(hook.current.playCard("G01")).toBe(false);
        expect(activeLoopingSources(created[0] ?? new FakeAudioContext())).toHaveLength(0);

        act(() => {
            hook.current.toggleMuted();
        });
        expect(window.localStorage.getItem(SKULL_KING_SOUND_STORAGE_KEY)).toBe("0");
        expect(readSkullKingSoundMuted()).toBe(false);
        expect(activeLoopingSources(created[0]).length).toBeGreaterThanOrEqual(3);
        hook.unmount();
    });

    it("reste silencieux et sans exception si AudioContext est absent ou cassé", () => {
        Object.defineProperty(window, "AudioContext", {
            configurable: true,
            writable: true,
            value: undefined,
        });
        const absent = renderSoundHook({ active: true, mode: "game", reducedMotion: false });
        act(() => {
            window.dispatchEvent(new Event("pointerdown"));
        });
        expect(() => absent.current.play("win")).not.toThrow();
        expect(absent.current.playCard("X_SKULL_KING")).toBe(false);
        expect(absent.current.playEvent("game-win")).toBe(false);
        expect(absent.current.toggleMuted).toBeTypeOf("function");
        expect(() => absent.unmount()).not.toThrow();

        const Throwing = class {
            constructor() {
                throw new Error("AudioContext bloqué");
            }
        };
        Object.defineProperty(window, "AudioContext", {
            configurable: true,
            writable: true,
            value: Throwing,
        });
        const broken = renderSoundHook({ active: true, mode: "game", reducedMotion: false });
        act(() => {
            window.dispatchEvent(new Event("keydown"));
        });
        expect(() => broken.current.play("win")).not.toThrow();
        expect(broken.current.playCard("G01")).toBe(false);
        expect(broken.current.playEvent("bid-reveal")).toBe(false);
        expect(() => broken.unmount()).not.toThrow();
    });

    it("expose setAmbience pour piloter l'ambiance impérativement", () => {
        const hook = renderSoundHook({ active: false, mode: null, reducedMotion: false });
        act(() => {
            window.dispatchEvent(new Event("pointerdown"));
        });
        const ctx = created[0];
        expect(activeLoopingSources(ctx)).toHaveLength(0);

        act(() => {
            hook.current.setAmbience("lobby");
        });
        expect(activeLoopingSources(ctx).length).toBeGreaterThanOrEqual(3);

        act(() => {
            hook.current.setAmbience(null);
        });
        expect(activeLoopingSources(ctx)).toHaveLength(0);

        act(() => {
            hook.current.setAmbience("game");
        });
        expect(activeLoopingSources(ctx).length).toBeGreaterThanOrEqual(3);
        hook.unmount();
    });
});
