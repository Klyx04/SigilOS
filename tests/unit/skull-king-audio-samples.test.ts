// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { SKULL_KING_CARDS } from "@/lib/games/skull-king/catalog";
import {
    resolveCardSoundProfile,
    SKULL_KING_AUDIO_EVENT_IDS,
    type CardSoundLayer,
} from "@/lib/games/skull-king/sound-profiles";
import { SKULL_KING_ALL_SOUND_IDS } from "@/lib/games/skull-king/sound";
import {
    getSkullKingAudioDirector,
    releaseSkullKingAudioDirector,
    type SkullKingAudioDirector,
} from "@/lib/games/skull-king/audio-director";
import {
    SKULL_KING_ALL_SAMPLE_KEYS,
    SKULL_KING_AMBIENCE_SAMPLE_PLANS,
    SKULL_KING_CARD_SAMPLE_KEYS,
    SKULL_KING_ESSENTIAL_SAMPLE_KEYS,
    SKULL_KING_ESSENTIAL_SAMPLE_KEYS_LIMIT,
    SKULL_KING_EVENT_SAMPLE_KEYS,
    SKULL_KING_LEGACY_SAMPLE_KEYS,
    SKULL_KING_SAMPLE_BASE_PATH,
    SKULL_KING_SAMPLE_DEFS,
    SKULL_KING_SAMPLE_MODE_DEFAULT,
    normalizeSkullKingSampleMode,
    primaryAmbienceSampleKey,
    samplesAllowedForAmbience,
    samplesAllowedForSfx,
    type SkullKingSampleDef,
    type SkullKingSampleKey,
} from "@/lib/games/skull-king/sound-samples";

const CANDIDATES_DIR = resolve(
    process.cwd(),
    "public",
    "assets",
    "games",
    "skull-king",
    "audio",
    "candidates",
);

/* -------------------------------------------------------------------------- */
/* Faux AudioContext minimal avec decodeAudioData                              */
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

interface FakeBuffer {
    readonly marker: string;
    readonly numberOfChannels: number;
    readonly length: number;
    readonly sampleRate: number;
    readonly duration: number;
    getChannelData: (channel: number) => Float32Array;
}

type FakeAudioBuffer = FakeBuffer & AudioBuffer;

function makeFakeBuffer(options: {
    marker?: string;
    duration?: number;
    sampleRate?: number;
} = {}): FakeAudioBuffer {
    const sampleRate = options.sampleRate ?? 8_000;
    const duration = options.duration ?? 0.5;
    const length = Math.max(1, Math.floor(sampleRate * duration));
    const channels = [new Float32Array(length)];
    return {
        marker: options.marker ?? "noise",
        numberOfChannels: 1,
        length,
        sampleRate,
        duration,
        getChannelData: (channel: number) => channels[channel] ?? channels[0],
    } as unknown as FakeAudioBuffer;
}

interface FakeSource extends FakeNodeBase {
    buffer: FakeBuffer | null;
    loop: boolean;
    playbackRate: FakeParam;
    startedAt: number[];
    offsets: Array<number | undefined>;
    stoppedAt: number[];
    start: (when?: number, offset?: number) => void;
    stop: (when?: number) => void;
}

class FakeAudioContext {
    currentTime = 2;
    sampleRate = 8_000;
    state: "suspended" | "running" | "closed" = "running";
    destination = { kind: "destination" };
    oscillators: FakeNodeBase[] = [];
    gains: Array<FakeNodeBase & { gain: FakeParam }> = [];
    filters: Array<FakeNodeBase & { type: BiquadFilterType; frequency: FakeParam }> = [];
    panners: Array<FakeNodeBase & { pan: FakeParam }> = [];
    bufferSources: FakeSource[] = [];
    buffers: FakeBuffer[] = [];

    resume = vi.fn(() => Promise.resolve());
    close = vi.fn(() => {
        this.state = "closed";
        return Promise.resolve();
    });

    decodeAudioData = vi.fn(
        (
            _data: ArrayBuffer,
            success?: (buffer: FakeBuffer) => void,
            _failure?: () => void,
        ): Promise<FakeBuffer> => {
            const buffer = makeFakeBuffer({ marker: "decoded" });
            if (success) success(buffer);
            return Promise.resolve(buffer);
        },
    );

    createOscillator() {
        const base = makeBase();
        const node = {
            ...base,
            type: "sine" as OscillatorType,
            frequency: makeParam(440),
            detune: makeParam(0),
            startedAt: [] as number[],
            stoppedAt: [] as number[],
            start(when?: number) {
                node.startedAt.push(when ?? 0);
            },
            stop(when?: number) {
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
            gain: makeParam(0),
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
        const buffer = makeFakeBuffer({
            marker: "noise",
            duration: length / sampleRate,
            sampleRate,
        });
        void channels;
        this.buffers.push(buffer);
        return buffer;
    }

    createBufferSource(): FakeSource {
        const base = makeBase();
        const node: FakeSource = {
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

    createDynamicsCompressor() {
        return {
            ...makeBase(),
            threshold: makeParam(-24),
            knee: makeParam(30),
            ratio: makeParam(12),
            attack: makeParam(0.003),
            release: makeParam(0.25),
        };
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

async function flush(times = 8): Promise<void> {
    for (let index = 0; index < times; index += 1) {
        await Promise.resolve();
    }
}

function activeLooping(fake: FakeAudioContext): FakeSource[] {
    return fake.bufferSources.filter(
        (source) => source.loop && source.stoppedAt.length === 0 && !source.disconnected,
    );
}

afterEach(() => {
    vi.useRealTimers();
});

/* -------------------------------------------------------------------------- */
/* Mapping pur, fichiers et licences                                           */
/* -------------------------------------------------------------------------- */

describe("Le Chouque — table d'échantillons candidats (pure)", () => {
    it("définit des clés uniques, des URLs de candidats réelles et un preload borné", () => {
        expect(SKULL_KING_ALL_SAMPLE_KEYS.length).toBeGreaterThanOrEqual(10);
        expect(new Set(SKULL_KING_ALL_SAMPLE_KEYS).size).toBe(
            SKULL_KING_ALL_SAMPLE_KEYS.length,
        );
        for (const key of SKULL_KING_ALL_SAMPLE_KEYS) {
            const def = SKULL_KING_SAMPLE_DEFS[key];
            expect(def.key, key).toBe(key);
            expect(def.url.startsWith(`${SKULL_KING_SAMPLE_BASE_PATH}/`), key).toBe(true);
            expect(def.file.endsWith(".ogg") || def.file.endsWith(".mp3") || def.file.endsWith(".wav")).toBe(true);
            const path = resolve(process.cwd(), "public", def.url.replace(/^\/+/, ""));
            expect(existsSync(path), def.url).toBe(true);
            expect(readFileSync(path).byteLength, def.url).toBeGreaterThan(0);
            expect(def.gain, key).toBeGreaterThan(0);
            expect(def.gain, key).toBeLessThanOrEqual(1);
        }
        expect(SKULL_KING_ESSENTIAL_SAMPLE_KEYS.length).toBeGreaterThan(0);
        expect(SKULL_KING_ESSENTIAL_SAMPLE_KEYS.length).toBeLessThanOrEqual(
            SKULL_KING_ESSENTIAL_SAMPLE_KEYS_LIMIT,
        );
        expect(SKULL_KING_ESSENTIAL_SAMPLE_KEYS).toEqual(
            expect.arrayContaining(["card-place", "coins", "cannon"]),
        );

        const total = readdirSync(CANDIDATES_DIR)
            .filter((name) => /\.(ogg|mp3|wav)$/i.test(name))
            .reduce((sum, name) => sum + readFileSync(join(CANDIDATES_DIR, name)).byteLength, 0);
        expect(total).toBeLessThanOrEqual(4_000_000);
    });

    it("couvre tous les fichiers audio retenus par LICENSES.json (CC0 sauf rire fourni, aucune PII)", () => {
        const raw = readFileSync(join(CANDIDATES_DIR, "LICENSES.json"), "utf8");
        const parsed = JSON.parse(raw) as {
            sounds: Array<{
                file: string;
                license: string;
                attributionRequired: boolean;
                sourcePage: string;
                userProvided?: boolean;
            }>;
        };
        const audioFiles = readdirSync(CANDIDATES_DIR)
            .filter((name) => /\.(ogg|mp3|wav)$/i.test(name))
            .sort();
        expect(parsed.sounds.map((entry) => entry.file).sort()).toEqual(audioFiles);
        expect(audioFiles).toEqual(
            [
                "cannon-oga.ogg",
                "coins-kamas-2.ogg",
                "coins-kamas.ogg",
                "foley-card-place.ogg",
                "foley-card-slide.ogg",
                "foley-card-shuffle.ogg",
                "pirates-laugh.ogg",
                "seagull.wav",
                "ship-creak-1.ogg",
                "ship-creak-3.ogg",
            ].sort(),
        );
        for (const entry of parsed.sounds) {
            expect(entry.attributionRequired, entry.file).toBe(false);
            if (entry.userProvided) {
                expect(entry.file).toBe("pirates-laugh.ogg");
                expect(entry.license, entry.file).toContain("Fourni par le propriétaire");
            } else {
                expect(entry.license, entry.file).toBe("CC0-1.0");
                expect(entry.sourcePage, entry.file).toMatch(
                    /^https:\/\/(opengameart\.org|freesound\.org)\//,
                );
            }
        }
        expect(
            parsed.sounds.filter((entry) => entry.userProvided).map((entry) => entry.file),
        ).toEqual(["pirates-laugh.ogg"]);
        // Échantillons écartés à l'écoute (vagues, taverne, shanty, sabre, chope, craquement 2).
        for (const removed of [
            "mug-tankard.ogg",
            "cutlass-draw.ogg",
            "ship-creak-2.ogg",
            "waves-ocean.ogg",
            "tavern-ambience.mp3",
            "shanty-pirates-orchestra.mp3",
        ]) {
            expect(audioFiles, removed).not.toContain(removed);
        }
        expect(raw).not.toMatch(/(api[_-]?key|token|password|secret)/i);
        expect(raw.toLowerCase()).not.toContain("sfxmint");
    });

    it("mappe toutes les cartes, tous les événements et les sons historiques vers une clé valide ou null", () => {
        const layers = new Set<CardSoundLayer>();
        for (const card of SKULL_KING_CARDS) {
            const profile = resolveCardSoundProfile(card.id);
            layers.add(profile.layer);
            const key = SKULL_KING_CARD_SAMPLE_KEYS[profile.layer];
            expect(key === null || key in SKULL_KING_SAMPLE_DEFS, card.id).toBe(true);
        }
        for (const layer of layers) {
            const key = SKULL_KING_CARD_SAMPLE_KEYS[layer];
            expect(key === null || SKULL_KING_ALL_SAMPLE_KEYS.includes(key as SkullKingSampleKey), layer).toBe(true);
        }
        for (const event of SKULL_KING_AUDIO_EVENT_IDS) {
            const key = SKULL_KING_EVENT_SAMPLE_KEYS[event];
            expect(key === null || SKULL_KING_ALL_SAMPLE_KEYS.includes(key as SkullKingSampleKey), event).toBe(true);
        }
        for (const id of SKULL_KING_ALL_SOUND_IDS) {
            const key = SKULL_KING_LEGACY_SAMPLE_KEYS[id];
            expect(key === null || SKULL_KING_ALL_SAMPLE_KEYS.includes(key as SkullKingSampleKey), id).toBe(true);
        }

        expect(SKULL_KING_CARD_SAMPLE_KEYS.numbered).toBe("card-place");
        expect(SKULL_KING_CARD_SAMPLE_KEYS["last-volley"]).toBe("cannon");
        expect(SKULL_KING_CARD_SAMPLE_KEYS.loot).toBe("coins");
        expect(SKULL_KING_CARD_SAMPLE_KEYS["skull-king"]).toBe("chouque-laugh");
        expect(SKULL_KING_CARD_SAMPLE_KEYS["pirate-harry"]).toBeNull();
        expect(SKULL_KING_CARD_SAMPLE_KEYS["walk-plank"]).toBe("ship-creak-3");
        expect(SKULL_KING_CARD_SAMPLE_KEYS.whale).toBeNull();
        expect(SKULL_KING_CARD_SAMPLE_KEYS.kraken).toBe("ship-creak-1");
        expect(SKULL_KING_EVENT_SAMPLE_KEYS.deal).toBe("card-shuffle");
        expect(SKULL_KING_EVENT_SAMPLE_KEYS["bid-win"]).toBe("coins");
        expect(SKULL_KING_EVENT_SAMPLE_KEYS["game-win"]).toBeNull();
        expect(SKULL_KING_EVENT_SAMPLE_KEYS.tick).toBeNull();
        expect(SKULL_KING_LEGACY_SAMPLE_KEYS.win).toBeNull();
        expect(SKULL_KING_LEGACY_SAMPLE_KEYS.skull).toBe("chouque-laugh");
        expect(SKULL_KING_CARD_SAMPLE_KEYS.fallback).toBe("card-place");
        for (const removed of [
            "mug",
            "cutlass",
            "ship-creak-2",
            "ocean-waves",
            "tavern-ambience",
            "shanty",
        ]) {
            expect((SKULL_KING_ALL_SAMPLE_KEYS as readonly string[]).includes(removed), removed).toBe(
                false,
            );
        }
    });

    it("borne les plans d'ambiance sans lit échantillonné et garde le mode brut désactivé par défaut", () => {
        expect(SKULL_KING_SAMPLE_MODE_DEFAULT).toBe("off");
        expect(normalizeSkullKingSampleMode(undefined)).toBe("off");
        expect(normalizeSkullKingSampleMode(false)).toBe("off");
        expect(normalizeSkullKingSampleMode(true)).toBe("sfx");
        expect(normalizeSkullKingSampleMode("all")).toBe("all");
        expect(normalizeSkullKingSampleMode("off")).toBe("off");
        expect(samplesAllowedForSfx("off")).toBe(false);
        expect(samplesAllowedForSfx("sfx")).toBe(true);
        expect(samplesAllowedForAmbience("sfx")).toBe(false);
        expect(samplesAllowedForAmbience("all")).toBe(true);

        // Vagues, taverne et shanty écartées : le lit d'ambiance reste synthétisé.
        expect(primaryAmbienceSampleKey("game")).toBeNull();
        expect(primaryAmbienceSampleKey("lobby")).toBeNull();
        for (const mode of ["game", "lobby"] as const) {
            const plan = SKULL_KING_AMBIENCE_SAMPLE_PLANS[mode];
            expect(plan.bed).toHaveLength(0);
            expect(plan.accents.length).toBeGreaterThan(0);
            for (const key of plan.accents) {
                expect(isValidSampleKey(key), key).toBe(true);
                expect(SKULL_KING_SAMPLE_DEFS[key].loop, key).toBe(false);
                expect(SKULL_KING_SAMPLE_DEFS[key].url).not.toMatch(/vent|wind/i);
            }
            expect(JSON.stringify(plan)).not.toMatch(/wind|vent/i);
        }
    });
});

function isValidSampleKey(key: string): boolean {
    return key in SKULL_KING_SAMPLE_DEFS;
}

/* -------------------------------------------------------------------------- */
/* Ambiance synthétique sans vent                                              */
/* -------------------------------------------------------------------------- */

describe("Le Chouque — ambiance synthétique sans bruit de vent", () => {
    it("garde trois nappes et quatre LFO mais supprime le filtre de vent blanc", () => {
        vi.useFakeTimers();
        const fake = new FakeAudioContext();
        const director = createDirector(fake, { samples: "off" });
        director.startAmbience("game");
        expect(director.isAmbienceRunning()).toBe(true);
        const loops = activeLooping(fake);
        expect(loops.length).toBeGreaterThanOrEqual(3);
        expect(loops.every((source) => source.buffer?.marker === "noise")).toBe(true);
        expect(fake.oscillators.length).toBeGreaterThanOrEqual(4);
        // Ancien vent : bandpass blanc à 1250 Hz (pont) ou 520 Hz (salon).
        expect(
            fake.filters.some(
                (filter) =>
                    filter.type === "bandpass" &&
                    (filter.frequency.value === 1250 || filter.frequency.value === 520),
            ),
        ).toBe(false);
        expect(
            fake.filters.some(
                (filter) => filter.type === "lowpass" && filter.frequency.value === 360,
            ),
        ).toBe(true);

        director.startAmbience("lobby");
        expect(director.getAmbienceMode()).toBe("lobby");
        expect(activeLooping(fake).length).toBeGreaterThanOrEqual(3);
        expect(
            fake.filters.some(
                (filter) =>
                    filter.type === "bandpass" &&
                    (filter.frequency.value === 1250 || filter.frequency.value === 520),
            ),
        ).toBe(false);

        director.stopAmbience();
        expect(activeLooping(fake)).toHaveLength(0);
        director.dispose();
    });

    it("ne mentionne plus de couche de vent dans le directeur", () => {
        const source = readFileSync(
            resolve(process.cwd(), "src/lib/games/skull-king/audio-director.ts"),
            "utf8",
        );
        expect(source).not.toContain("Vent dans le gréement");
        expect(source).not.toContain("const wind = this.createAmbientLayer(\"white\"");
        expect(source).not.toContain("souffle de taverne");
    });
});

/* -------------------------------------------------------------------------- */
/* Échantillons : mode off, cache, repli, échec, mute/réduit                   */
/* -------------------------------------------------------------------------- */

describe("Le Chouque — échantillons réels et repli synthèse", () => {
    it("reste en synthèse par défaut et ne charge aucun échantillon", async () => {
        const fake = new FakeAudioContext();
        const loader = vi.fn(async () => makeFakeBuffer({ marker: "sample" }));
        const director = createDirector(fake, { sampleLoader: loader });
        expect(director.getSampleMode()).toBe("off");
        const before = fake.oscillators.length + fake.bufferSources.length;
        expect(director.playEvent("bid-win")).toBe(true);
        expect(fake.oscillators.length + fake.bufferSources.length).toBeGreaterThan(before);
        director.preloadSamples();
        await flush();
        expect(loader).not.toHaveBeenCalled();
        director.dispose();
    });

    it("charge paresseusement, met en cache, puis joue l'échantillon (repli avant chargement)", async () => {
        const fake = new FakeAudioContext();
        const buffers = new Map<SkullKingSampleKey, FakeBuffer>();
        const loader = vi.fn(async (key: SkullKingSampleKey, def: SkullKingSampleDef) => {
            expect(def.key).toBe(key);
            const buffer = makeFakeBuffer({ marker: `sample-${key}`, duration: 0.5 });
            buffers.set(key, buffer);
            return buffer;
        });
        const director = createDirector(fake, { samples: "sfx", sampleLoader: loader });
        expect(loader).not.toHaveBeenCalled();

        // Premier appel : échantillon pas encore décodé → synthèse immédiate + chargement.
        const synthBefore = fake.oscillators.length + fake.bufferSources.length;
        expect(director.playEvent("bid-win", { seat: 0, selfSeat: 0, playerCount: 4 })).toBe(true);
        expect(fake.oscillators.length + fake.bufferSources.length).toBeGreaterThan(synthBefore);
        expect(loader).toHaveBeenCalled();
        // Preload limité aux essentiels + la clé demandée.
        const loadedKeys = loader.mock.calls.map((call) => call[0]);
        expect(loadedKeys).toContain("coins");
        expect(loadedKeys.filter((key) => key === "card-place").length).toBe(1);
        expect(loadedKeys.filter((key) => key === "cannon").length).toBe(1);
        expect(loadedKeys.length).toBeLessThanOrEqual(SKULL_KING_ESSENTIAL_SAMPLE_KEYS_LIMIT + 1);

        await flush();
        const coinsBuffer = buffers.get("coins");
        expect(coinsBuffer).toBeDefined();
        director.playEvent("bid-win", { seat: 0, selfSeat: 0, playerCount: 4 });
        const sampleSources = fake.bufferSources.filter(
            (source) => source.buffer === coinsBuffer,
        );
        expect(sampleSources.length).toBeGreaterThan(0);
        expect(sampleSources[sampleSources.length - 1].startedAt.length).toBeGreaterThan(0);
        // Cache mémoire : un seul chargement pour "coins" malgré plusieurs lectures.
        expect(loader.mock.calls.filter((call) => call[0] === "coins").length).toBe(1);
        director.dispose();
    });

    it("retombe sur la synthèse si le chargement échoue, sans réessayer en boucle", async () => {
        const fake = new FakeAudioContext();
        const loader = vi.fn(async (key: SkullKingSampleKey) =>
            key === "chouque-laugh" ? null : makeFakeBuffer({ marker: "sample" }),
        );
        const director = createDirector(fake, { samples: "sfx", sampleLoader: loader });

        expect(director.playCard("X_SKULL_KING")).toBe(true);
        await flush();
        const oscBefore = fake.oscillators.length;
        expect(director.playCard("X_SKULL_KING")).toBe(true);
        expect(fake.oscillators.length).toBeGreaterThan(oscBefore);
        expect(loader.mock.calls.filter((call) => call[0] === "chouque-laugh").length).toBe(1);
        director.dispose();
    });

    it("rejette proprement une promesse de chargement en erreur", async () => {
        const fake = new FakeAudioContext();
        const loader = vi.fn(async (_key: SkullKingSampleKey) => {
            throw new Error("decode refusé");
        });
        const director = createDirector(fake, { samples: "sfx", sampleLoader: loader });
        expect(() => director.playEvent("bid-win")).not.toThrow();
        await flush();
        expect(director.playEvent("bid-win")).toBe(true);
        expect(loader.mock.calls.filter((call) => call[0] === "coins").length).toBe(1);
        director.dispose();
    });

    it("décode via fetch + decodeAudioData avec le chargeur par défaut", async () => {
        const fake = new FakeAudioContext();
        const decoded: FakeBuffer[] = [];
        fake.decodeAudioData = vi.fn(
            (_data: ArrayBuffer, success?: (buffer: FakeBuffer) => void) => {
                const buffer = makeFakeBuffer({ marker: "decoded-sample", duration: 0.4 });
                decoded.push(buffer);
                if (success) success(buffer);
                return Promise.resolve(buffer);
            },
        ) as unknown as typeof fake.decodeAudioData;
        const originalFetch = globalThis.fetch;
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            void input;
            return {
                ok: true,
                arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
            } as Response;
        });
        globalThis.fetch = fetchMock as unknown as typeof fetch;
        try {
            const director = createDirector(fake, { samples: "sfx" });
            director.preloadSamples();
            await flush();
            expect(fetchMock).toHaveBeenCalledTimes(SKULL_KING_ESSENTIAL_SAMPLE_KEYS.length);
            const urls = fetchMock.mock.calls.map((call) => String(call[0]));
            expect(urls).toContain(SKULL_KING_SAMPLE_DEFS.cannon.url);
            expect(fake.decodeAudioData).toHaveBeenCalledTimes(
                SKULL_KING_ESSENTIAL_SAMPLE_KEYS.length,
            );
            director.playCard("X_LAST_VOLLEY");
            const cannonSource = fake.bufferSources.find(
                (source) => source.buffer?.marker === "decoded-sample",
            );
            expect(cannonSource).toBeDefined();
            director.dispose();
        } finally {
            globalThis.fetch = originalFetch;
        }
        expect(decoded.length).toBeGreaterThan(0);
    });

    it("repli synthèse si fetch échoue ou renvoie une erreur HTTP", async () => {
        const fake = new FakeAudioContext();
        const originalFetch = globalThis.fetch;
        globalThis.fetch = vi.fn(async () => ({
            ok: false,
            arrayBuffer: async () => new ArrayBuffer(0),
        })) as unknown as typeof fetch;
        try {
            const director = createDirector(fake, { samples: "sfx" });
            director.preloadSamples();
            await flush();
            const before = fake.oscillators.length + fake.bufferSources.length;
            expect(director.playCard("X_LAST_VOLLEY")).toBe(true);
            expect(fake.oscillators.length + fake.bufferSources.length).toBeGreaterThan(before);
            director.dispose();
        } finally {
            globalThis.fetch = originalFetch;
        }
    });

    it("respecte mute, animations réduites et dispose sans fuite", async () => {
        const fake = new FakeAudioContext();
        const loader = vi.fn(async (key: SkullKingSampleKey) =>
            makeFakeBuffer({ marker: `sample-${key}`, duration: 0.5 }),
        );
        const director = createDirector(fake, { samples: "sfx", sampleLoader: loader });
        director.preloadSamples();
        await flush();
        const normalFake = new FakeAudioContext();
        const normal = createDirector(normalFake, { samples: "sfx", sampleLoader: loader });
        normal.preloadSamples();
        await flush();
        const normalBefore = normalFake.bufferSources.length;
        expect(normal.playEvent("bid-win", { volume: 0.4 })).toBe(true);
        expect(normalFake.bufferSources.length).toBeGreaterThan(normalBefore);

        const reducedFake = new FakeAudioContext();
        const reduced = createDirector(reducedFake, {
            samples: "sfx",
            sampleLoader: loader,
            reducedMotion: true,
        });
        reduced.preloadSamples();
        await flush();
        expect(reduced.playEvent("bid-win", { volume: 0.4 })).toBe(true);
        const samplePeak = (ctx: FakeAudioContext): number =>
            Math.max(
                ...ctx.gains.flatMap((node) =>
                    node.gain.events
                        .map((event) => event.value)
                        .filter((value) => value > 0.05 && value < 0.5),
                ),
            );
        expect(samplePeak(reducedFake)).toBeLessThan(samplePeak(normalFake));
        expect(reduced.playEvent("tick")).toBe(false);

        // Mute : plus aucune lecture d'échantillon.
        director.setMuted(true);
        const sourcesBefore = fake.bufferSources.length;
        expect(director.playEvent("bid-win")).toBe(false);
        expect(fake.bufferSources.length).toBe(sourcesBefore);
        director.setMuted(false);
        expect(director.playEvent("bid-win")).toBe(true);

        // Dispose pendant un chargement en cours : résolution ignorée, aucun nœud créé.
        const pendingFake = new FakeAudioContext();
        let resolveLoad: (buffer: AudioBuffer | null) => void = () => undefined;
        const pendingLoader = vi.fn(
            () =>
                new Promise<AudioBuffer | null>((resolve) => {
                    resolveLoad = resolve;
                }),
        );
        const pendingDirector = createDirector(pendingFake, {
            samples: "sfx",
            sampleLoader: pendingLoader,
        });
        pendingDirector.preloadSamples();
        await flush();
        const pendingSources = pendingFake.bufferSources.length;
        pendingDirector.dispose();
        resolveLoad(makeFakeBuffer({ marker: "late", duration: 0.4 }));
        await flush();
        expect(pendingFake.bufferSources.length).toBe(pendingSources);
        expect(pendingDirector.playEvent("bid-win")).toBe(false);

        normal.dispose();
        reduced.dispose();
        director.dispose();
        releaseSkullKingAudioDirector(asAudioContext(fake));
        expect(director.playEvent("bid-win")).toBe(false);
    });
});

/* -------------------------------------------------------------------------- */
/* Ambiance échantillonnée (mode "all")                                        */
/* -------------------------------------------------------------------------- */

describe("Le Chouque — ambiance échantillonnée (accents sur lit synthétisé)", () => {
    it("garde le lit synthétique, charge les accents retenus et les joue ponctuellement", async () => {
        vi.useFakeTimers();
        const fake = new FakeAudioContext();
        const buffers = new Map<SkullKingSampleKey, FakeBuffer>();
        const loader = vi.fn(async (key: SkullKingSampleKey) => {
            const buffer = makeFakeBuffer({ marker: `sample-${key}`, duration: 2 });
            buffers.set(key, buffer);
            return buffer;
        });
        const director = createDirector(fake, { samples: "all", sampleLoader: loader });
        director.startAmbience("game");
        expect(director.isAmbienceRunning()).toBe(true);
        // Au démarrage, rien n'est encore décodé : la synthèse (sans vent) prend le relais.
        expect(activeLooping(fake).every((source) => source.buffer?.marker === "noise")).toBe(true);

        await flush(12);
        for (const key of ["ship-creak-1", "ship-creak-3", "seagull"] as const) {
            expect(buffers.get(key), key).toBeDefined();
            expect(loader.mock.calls.some((call) => call[0] === key), key).toBe(true);
        }
        // Aucun lit échantillonné bouclé : la synthèse reste le seul lit.
        expect(
            activeLooping(fake).some(
                (source) =>
                    typeof source.buffer?.marker === "string" &&
                    source.buffer.marker.startsWith("sample-"),
            ),
        ).toBe(false);
        expect(activeLooping(fake).every((source) => source.buffer?.marker === "noise")).toBe(true);

        // Un accent échantillonné est joué par-dessus le lit synthétique.
        vi.advanceTimersByTime(13_000);
        const accents = fake.bufferSources.filter(
            (source) =>
                !source.loop &&
                typeof source.buffer?.marker === "string" &&
                source.buffer.marker.startsWith("sample-"),
        );
        expect(accents.length).toBeGreaterThan(0);
        expect(
            accents.every((source) =>
                ["ship-creak-1", "ship-creak-3", "seagull"].some(
                    (key) => source.buffer === buffers.get(key as SkullKingSampleKey),
                ),
            ),
        ).toBe(true);

        // Bascule à chaud vers le mode off : plus aucun accent échantillonné, synthèse seule.
        director.setSampleMode("off");
        expect(director.getSampleMode()).toBe("off");
        expect(activeLooping(fake).every((source) => source.buffer?.marker === "noise")).toBe(true);

        director.stopAmbience();
        expect(activeLooping(fake)).toHaveLength(0);
        const beforeDispose = fake.oscillators.length + fake.bufferSources.length;
        director.dispose();
        vi.advanceTimersByTime(60_000);
        expect(fake.oscillators.length + fake.bufferSources.length).toBe(beforeDispose);
    });

    it("charge les accents du salon et coupe tout en animations réduites", async () => {
        vi.useFakeTimers();
        const fake = new FakeAudioContext();
        const loader = vi.fn(async (key: SkullKingSampleKey) =>
            makeFakeBuffer({ marker: `sample-${key}`, duration: 1 }),
        );
        const director = createDirector(fake, { samples: "all", sampleLoader: loader });
        director.startAmbience("lobby");
        await flush(12);
        const loadedKeys = loader.mock.calls.map((call) => call[0]);
        expect(loadedKeys).toEqual(expect.arrayContaining(["coins-small", "ship-creak-1"]));
        expect(loadedKeys).not.toContain("tavern-ambience");
        expect(loadedKeys).not.toContain("mug");
        expect(loadedKeys).not.toContain("shanty");
        expect(activeLooping(fake).length).toBeGreaterThanOrEqual(3);
        expect(activeLooping(fake).every((source) => source.buffer?.marker === "noise")).toBe(true);

        // Animations réduites : pas d'ambiance ni d'accents échantillonnés.
        director.setReducedMotion(true);
        expect(director.isAmbienceRunning()).toBe(false);
        expect(activeLooping(fake)).toHaveLength(0);
        director.startAmbience("lobby");
        expect(director.isAmbienceRunning()).toBe(false);
        director.dispose();
    });
});
