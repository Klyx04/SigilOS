/**
 * Directeur audio procédural du Chouque (Skull King).
 *
 * Web Audio : synthèse procédurale par défaut, avec échantillons candidats
 * libres de droits (CC0) décodés à la demande quand le mode échantillons est
 * activé ; repli automatique sur la synthèse si un échantillon manque ou
 * échoue. Aucun son Ankama. Graphe : voix → bus (sfx / ambience / music)
 * → master → compresseur → sortie,
 * avec réverbération courte générée (bruit décroissant), spatialisation par
 * siège, bruit blanc/rose/brun en buffers et LFO pour l'ambiance.
 *
 * Toutes les API publiques sont silencieuses en cas d'échec (jamais de throw)
 * et le directeur est réutilisable tant que le contexte vit.
 */

import type { SkullKingSoundId, SkullKingSoundPlaybackOptions } from "./sound";
import {
    SKULL_KING_CUE_SEEN_LIMIT,
    SKULL_KING_CUE_VOICE_SECONDS,
    SKULL_KING_CRITICAL_CUE_CEILING,
    SKULL_KING_MAX_CONCURRENT_CUES,
    SKULL_KING_MAX_CONCURRENT_CUES_LOW,
    SKULL_KING_MAX_PENDING_CUES,
    cuePriorityFor,
    normalizeAudioCue,
    priorityRank,
    resolveCueStartTime,
    resolveSkullKingLatencyMs,
    shouldDuckAmbience,
    type SkullKingAudioCue,
    type SkullKingCueOptions,
    type SkullKingCueStats,
} from "./audio-cues";
import {
    resolveCardSoundProfile,
    seatMixForCard,
    type CardSeatMixInput,
    type CardSoundLayer,
    type CardSoundProfile,
    type SkullKingAudioEventId,
    type SuitTimbre,
} from "./sound-profiles";
import {
    SKULL_KING_AMBIENCE_SAMPLE_PLANS,
    SKULL_KING_CARD_SAMPLE_KEYS,
    SKULL_KING_ESSENTIAL_SAMPLE_KEYS,
    SKULL_KING_EVENT_SAMPLE_KEYS,
    SKULL_KING_LEGACY_SAMPLE_KEYS,
    SKULL_KING_SAMPLE_DEFS,
    SKULL_KING_SAMPLE_MODE_DEFAULT,
    normalizeSkullKingSampleMode,
    primaryAmbienceSampleKey,
    samplesAllowedForAmbience,
    samplesAllowedForSfx,
    type SkullKingSampleDef,
    type SkullKingSampleKey,
    type SkullKingSampleMode,
} from "./sound-samples";

export type SkullKingAmbienceMode = "game" | "lobby";

/** Charge un échantillon décodé ; renvoie `null` en cas d'échec (repli synthèse). */
export type SkullKingSampleLoader = (
    key: SkullKingSampleKey,
    def: SkullKingSampleDef,
) => Promise<AudioBuffer | null>;

export type SkullKingAudioQuality = "low" | "high";

export interface SkullKingAudioDirectorOptions {
    reducedMotion?: boolean;
    muted?: boolean;
    seed?: number;
    /** `"off"` par défaut (phase écoute), `"sfx"` ou `"all"` (avec lit d'ambiance). */
    samples?: boolean | SkullKingSampleMode;
    /** Chargeur d'échantillons injectable (tests / cache externe). */
    sampleLoader?: SkullKingSampleLoader;
    /** Qualité basse : moins de polyphonie, pas de couches secondaires. */
    quality?: SkullKingAudioQuality;
    /** Compensation de latence injectable (ms), sinon lue sur le contexte. */
    latencyCompensationMs?: number;
}

export interface CardPlayOptions extends CardSeatMixInput {
    delayMs?: number;
    volume?: number;
}

export interface EventPlayOptions extends CardSeatMixInput {
    delayMs?: number;
    volume?: number;
    seconds?: number;
    points?: number;
    pan?: number;
}

export interface SkullKingAudioDirector {
    playLegacy(id: SkullKingSoundId, options?: SkullKingSoundPlaybackOptions): boolean;
    playCard(cardId: string, options?: CardPlayOptions): boolean;
    playEvent(event: SkullKingAudioEventId, options?: EventPlayOptions): boolean;
    /** Planifie un cue de la timeline au timestamp Web Audio exact. */
    playCue(cue: SkullKingAudioCue, options?: SkullKingCueOptions): boolean;
    /** Planifie un lot ordonné de cues (timeline v5) ; retourne le nombre accepté. */
    scheduleCues(cues: readonly SkullKingAudioCue[], options?: SkullKingCueOptions): number;
    getCueStats(): SkullKingCueStats;
    setQuality(quality: SkullKingAudioQuality): void;
    startAmbience(mode: SkullKingAmbienceMode): void;
    stopAmbience(): void;
    pauseAmbience(): void;
    resumeAmbience(): void;
    isAmbienceRunning(): boolean;
    getAmbienceMode(): SkullKingAmbienceMode | null;
    setMuted(muted: boolean): void;
    setReducedMotion(reduced: boolean): void;
    /** Bascule le mode échantillons à chaud (`"off"` / `"sfx"` / `"all"`). */
    setSampleMode(mode: boolean | SkullKingSampleMode): void;
    getSampleMode(): SkullKingSampleMode;
    /** Précharge uniquement les sons essentiels (non bloquant). */
    preloadSamples(): void;
    dispose(): void;
}

type ParamLike = {
    value?: number;
    setValueAtTime?: (value: number, time: number) => unknown;
    linearRampToValueAtTime?: (value: number, time: number) => unknown;
    exponentialRampToValueAtTime?: (value: number, time: number) => unknown;
    cancelScheduledValues?: (time: number) => unknown;
} | null | undefined;

type NoiseKind = "white" | "pink" | "brown";

const MASTER_LEVEL = 0.72;
const DEFAULT_SAMPLE_RATE = 48_000;

function clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
}

function createRng(seed: number): () => number {
    let state = (Number.isFinite(seed) ? Math.floor(seed) : 1) >>> 0;
    if (state === 0) state = 1;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function setParam(param: unknown, value: number, time?: number): void {
    const p = param as ParamLike;
    if (!p) return;
    try {
        if (time !== undefined && typeof p.setValueAtTime === "function") {
            p.setValueAtTime(value, time);
        } else if ("value" in p) {
            p.value = value;
        }
    } catch {
        // Paramètre audio indisponible : le son reste optionnel.
    }
}

function rampParam(
    param: unknown,
    value: number,
    time: number,
    mode: "linear" | "exponential" = "linear",
): void {
    const p = param as ParamLike;
    if (!p) return;
    try {
        if (mode === "exponential" && typeof p.exponentialRampToValueAtTime === "function") {
            p.exponentialRampToValueAtTime(Math.max(0.0001, value), time);
            return;
        }
        if (typeof p.linearRampToValueAtTime === "function") {
            p.linearRampToValueAtTime(value, time);
            return;
        }
        if ("value" in p) p.value = value;
    } catch {
        // Paramètre audio refusé : silencieux.
    }
}

function connectNodes(source: unknown, destination: unknown): boolean {
    if (!source || !destination) return false;
    const node = source as unknown as { connect?: (target: unknown) => unknown };
    if (typeof node.connect !== "function") return false;
    try {
        node.connect(destination);
        return true;
    } catch {
        return false;
    }
}

function disconnectNode(node: unknown): void {
    if (!node) return;
    const target = node as unknown as { disconnect?: () => void };
    if (typeof target.disconnect !== "function") return;
    try {
        target.disconnect();
    } catch {
        // Nœud déjà déconnecté.
    }
}

function startSource(source: unknown, when: number, offset?: number): boolean {
    const node = source as unknown as {
        start?: (when?: number, offset?: number) => void;
    };
    if (!node || typeof node.start !== "function") return false;
    try {
        if (offset !== undefined && offset > 0) node.start(when, offset);
        else node.start(when);
        return true;
    } catch {
        try {
            node.start();
            return true;
        } catch {
            return false;
        }
    }
}

function stopSource(source: unknown, when?: number): void {
    const node = source as unknown as { stop?: (when?: number) => void };
    if (!node || typeof node.stop !== "function") return;
    try {
        if (when !== undefined) node.stop(when);
        else node.stop();
    } catch {
        // Source déjà arrêtée.
    }
}

interface ToneSpec {
    type?: OscillatorType;
    freq: number;
    endFreq?: number;
    duration: number;
    start?: number;
    delay?: number;
    gain: number;
    attack?: number;
    release?: number;
    pan?: number;
    bus?: AudioNode;
    reverb?: number;
    lowpassHz?: number | null;
    filter?: { type: BiquadFilterType; freq: number; endFreq?: number; q?: number };
    detune?: number;
    vibrato?: { rate: number; depth: number };
}

interface NoiseSpec {
    kind: NoiseKind;
    duration: number;
    start?: number;
    delay?: number;
    gain: number;
    attack?: number;
    release?: number;
    loop?: boolean;
    pan?: number;
    bus?: AudioNode;
    reverb?: number;
    lowpassHz?: number | null;
    filter?: { type: BiquadFilterType; freq: number; endFreq?: number; q?: number };
    playbackRate?: number;
    offset?: number;
}

interface VoiceCtx {
    start: number;
    gain: number;
    pan: number;
    bus?: AudioNode;
    lowpassHz?: number | null;
}

type ToneVoiceSpec = Omit<
    ToneSpec,
    "start" | "delay" | "pan" | "bus" | "lowpassHz" | "gain"
> & { gain: number; delay?: number; pan?: number };

type NoiseVoiceSpec = Omit<
    NoiseSpec,
    "start" | "delay" | "pan" | "bus" | "lowpassHz" | "gain" | "loop"
> & { gain: number; delay?: number; pan?: number };

interface AmbientLayer {
    source: AudioBufferSourceNode;
    gainNode: GainNode;
    filterNode?: BiquadFilterNode;
}

class SkullKingAudioDirectorImpl implements SkullKingAudioDirector {
    private readonly ctx: AudioContext;
    private readonly rng: () => number;
    private readonly master: GainNode;
    private readonly sfxBus: GainNode;
    private readonly ambienceBus: GainNode;
    private readonly musicBus: GainNode;
    private readonly convolver: ConvolverNode | null = null;
    private readonly reverbReturn: GainNode | null = null;
    private readonly noiseCache = new Map<NoiseKind, AudioBuffer | null>();
    private readonly ambientSources: AudioScheduledSourceNode[] = [];
    private readonly ambientNodes: AudioNode[] = [];
    private readonly ambientTimers = new Set<ReturnType<typeof setTimeout>>();
    private readonly sampleCache = new Map<SkullKingSampleKey, AudioBuffer | null>();
    private readonly sampleLoading = new Map<SkullKingSampleKey, Promise<AudioBuffer | null>>();
    private sampleLoader: SkullKingSampleLoader;
    private sampleMode: SkullKingSampleMode;
    private samplesAmbienceActive = false;
    private preloadStarted = false;
    private muted: boolean;
    private reducedMotion: boolean;
    private quality: SkullKingAudioQuality;
    private latencyOverrideMs: number | undefined;
    private disposed = false;
    private ambienceRunning = false;
    private ambienceMode: SkullKingAmbienceMode | null = null;
    private readonly cueSeen = new Set<string>();
    private readonly cueSeenOrder: string[] = [];
    private scheduledCueWindows: Array<{
        start: number;
        end: number;
        priority: number;
        id: string;
    }> = [];
    private cueStats = { accepted: 0, dropped: 0, duplicates: 0 };

    constructor(ctx: AudioContext, options: SkullKingAudioDirectorOptions = {}) {
        this.ctx = ctx;
        this.rng = createRng(options.seed ?? 0x5c011);
        this.muted = Boolean(options.muted);
        this.reducedMotion = Boolean(options.reducedMotion);
        this.quality = options.quality === "low" ? "low" : "high";
        this.latencyOverrideMs = options.latencyCompensationMs;
        this.sampleMode =
            options.samples === undefined
                ? SKULL_KING_SAMPLE_MODE_DEFAULT
                : normalizeSkullKingSampleMode(options.samples);
        this.sampleLoader = options.sampleLoader ?? this.createDefaultSampleLoader();

        this.master = ctx.createGain();
        setParam(this.master.gain, this.muted ? 0 : MASTER_LEVEL, ctx.currentTime);

        if (typeof ctx.createDynamicsCompressor === "function") {
            try {
                const compressor = ctx.createDynamicsCompressor();
                setParam(compressor.threshold, -14);
                setParam(compressor.knee, 12);
                setParam(compressor.ratio, 3);
                setParam(compressor.attack, 0.003);
                setParam(compressor.release, 0.18);
                connectNodes(this.master, compressor);
                connectNodes(compressor, ctx.destination);
            } catch {
                connectNodes(this.master, ctx.destination);
            }
        } else {
            connectNodes(this.master, ctx.destination);
        }

        this.sfxBus = ctx.createGain();
        setParam(this.sfxBus.gain, 0.9, ctx.currentTime);
        connectNodes(this.sfxBus, this.master);

        this.ambienceBus = ctx.createGain();
        setParam(this.ambienceBus.gain, 0.0001, ctx.currentTime);
        connectNodes(this.ambienceBus, this.master);

        this.musicBus = ctx.createGain();
        setParam(this.musicBus.gain, 0.0001, ctx.currentTime);
        connectNodes(this.musicBus, this.master);

        if (
            typeof ctx.createConvolver === "function" &&
            typeof ctx.createBuffer === "function"
        ) {
            try {
                const impulse = this.buildImpulseResponse();
                if (impulse) {
                    const convolver = ctx.createConvolver();
                    convolver.buffer = impulse;
                    const wet = ctx.createGain();
                    setParam(wet.gain, 0.5, ctx.currentTime);
                    connectNodes(convolver, wet);
                    connectNodes(wet, this.master);
                    this.convolver = convolver;
                    this.reverbReturn = wet;
                }
            } catch {
                // Réverbération optionnelle : on garde le son sec.
            }
        }
    }

    /* ------------------------------------------------------------------ */
    /* Échantillons (décodés à la demande, repli synthèse automatique)     */
    /* ------------------------------------------------------------------ */

    private createDefaultSampleLoader(): SkullKingSampleLoader {
        return async (_key, def) => {
            if (this.disposed || typeof fetch !== "function") return null;
            try {
                const response = await fetch(def.url);
                if (!response || !response.ok) return null;
                const data = await response.arrayBuffer();
                if (!data || data.byteLength === 0) return null;
                return await this.decodeAudio(data.slice(0));
            } catch {
                return null;
            }
        };
    }

    private decodeAudio(data: ArrayBuffer): Promise<AudioBuffer | null> {
        return new Promise((resolve) => {
            let settled = false;
            const done = (buffer: AudioBuffer | null | undefined) => {
                if (settled) return;
                settled = true;
                resolve(buffer && typeof buffer === "object" ? buffer : null);
            };
            try {
                const decode = this.ctx.decodeAudioData as unknown as
                    | ((
                          data: ArrayBuffer,
                          success?: (buffer: AudioBuffer) => void,
                          failure?: () => void,
                      ) => Promise<AudioBuffer> | void)
                    | undefined;
                if (typeof decode !== "function") {
                    done(null);
                    return;
                }
                const maybe = decode.call(this.ctx, data, (b) => done(b), () => done(null));
                if (maybe && typeof (maybe as Promise<AudioBuffer>).then === "function") {
                    (maybe as Promise<AudioBuffer>).then((b) => done(b), () => done(null));
                }
            } catch {
                done(null);
            }
        });
    }

    /** Charge un échantillon avec cache mémoire ; `null` = échec définitif (repli synthèse). */
    private loadSample(key: SkullKingSampleKey): Promise<AudioBuffer | null> {
        if (this.disposed) return Promise.resolve(null);
        if (this.sampleCache.has(key)) {
            return Promise.resolve(this.sampleCache.get(key) ?? null);
        }
        const pending = this.sampleLoading.get(key);
        if (pending) return pending;
        const def = SKULL_KING_SAMPLE_DEFS[key];
        if (!def) return Promise.resolve(null);
        let source: Promise<AudioBuffer | null>;
        try {
            source = Promise.resolve(this.sampleLoader(key, def)).catch(() => null);
        } catch {
            source = Promise.resolve(null);
        }
        const tracked = source.then((buffer) => {
            this.sampleLoading.delete(key);
            if (this.disposed) return null;
            const resolved = buffer && typeof buffer === "object" ? buffer : null;
            this.sampleCache.set(key, resolved);
            if (
                resolved &&
                samplesAllowedForAmbience(this.sampleMode) &&
                this.ambienceRunning &&
                !this.samplesAmbienceActive
            ) {
                this.restartAmbienceWithSamples();
            }
            return resolved;
        });
        this.sampleLoading.set(key, tracked);
        return tracked;
    }

    private peekSample(key: SkullKingSampleKey): AudioBuffer | null {
        const buffer = this.sampleCache.get(key);
        return buffer && typeof buffer === "object" ? buffer : null;
    }

    private ensurePreload(): void {
        if (this.preloadStarted || !samplesAllowedForSfx(this.sampleMode)) return;
        this.preloadStarted = true;
        for (const key of SKULL_KING_ESSENTIAL_SAMPLE_KEYS) {
            void this.loadSample(key);
        }
    }

    private restartAmbienceWithSamples(): void {
        if (this.disposed || !this.ambienceMode) return;
        const mode = this.ambienceMode;
        this.stopAmbienceInternal(false);
        this.ambienceMode = mode;
        this.startAmbience(mode);
    }

    private planHasLoadedBed(mode: SkullKingAmbienceMode): boolean {
        const first = primaryAmbienceSampleKey(mode);
        return first !== null && this.peekSample(first) !== null;
    }

    private startSampleAmbienceBed(mode: SkullKingAmbienceMode, start: number): boolean {
        const plan = SKULL_KING_AMBIENCE_SAMPLE_PLANS[mode];
        let started = false;
        let pan = mode === "game" ? -0.18 : 0.15;
        for (const entry of plan.bed) {
            if (!this.peekSample(entry.key)) continue;
            const ok = this.playSample(entry.key, {
                start,
                gain: entry.gain,
                pan,
                loop: true,
                bus: entry.bus === "music" ? this.musicBus : this.ambienceBus,
                fadeIn: 1.4,
                trackAmbient: true,
            });
            if (ok) started = true;
            pan = -pan;
        }
        return started;
    }

    /**
     * Joue un échantillon déjà décodé ; retourne `false` s'il n'est pas encore
     * en cache (l'appelant retombe alors sur la synthèse procédurale).
     */
    private playSample(
        key: SkullKingSampleKey,
        options: {
            start: number;
            gain: number;
            pan?: number;
            lowpassHz?: number | null;
            bus?: AudioNode;
            reverb?: number;
            loop?: boolean;
            fadeIn?: number;
            trackAmbient?: boolean;
        },
    ): boolean {
        if (this.disposed || this.muted) return false;
        const def = SKULL_KING_SAMPLE_DEFS[key];
        if (!def) return false;
        const buffer = this.peekSample(key);
        if (!buffer) return false;
        try {
            const ctx = this.ctx;
            const start = Number.isFinite(options.start) ? options.start : this.baseStart(0);
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            const loop = options.loop ?? def.loop;
            if (loop) source.loop = true;
            const gainNode = ctx.createGain();
            const peak = this.effectiveGain(Math.max(0.0001, options.gain * def.gain));
            const duration =
                Number.isFinite(buffer.duration) && buffer.duration > 0 ? buffer.duration : 0.5;
            if (loop) {
                const fade = clamp(options.fadeIn ?? 1.2, 0.02, 8);
                setParam(gainNode.gain, 0.0001, start);
                rampParam(gainNode.gain, peak, start + fade, "linear");
            } else {
                this.envelope(
                    gainNode,
                    start,
                    duration,
                    peak,
                    0.004,
                    Math.min(0.06, duration * 0.25),
                );
            }
            connectNodes(source, gainNode);
            this.route(gainNode, {
                bus: options.bus ?? this.sfxBus,
                pan: options.pan ?? 0,
                reverb: options.reverb ?? 0,
                lowpassHz: options.lowpassHz ?? null,
            });
            if (!startSource(source, start)) {
                disconnectNode(gainNode);
                return false;
            }
            if (!loop) stopSource(source, start + duration + 0.05);
            if (options.trackAmbient) {
                this.ambientSources.push(source);
                this.ambientNodes.push(gainNode);
            }
            return true;
        } catch {
            return false;
        }
    }

    setSampleMode(mode: boolean | SkullKingSampleMode): void {
        const next = normalizeSkullKingSampleMode(mode);
        if (next === this.sampleMode) return;
        this.sampleMode = next;
        if (samplesAllowedForSfx(next)) this.ensurePreload();
        if (this.ambienceRunning && this.ambienceMode) {
            const current = this.ambienceMode;
            this.stopAmbienceInternal(false);
            this.ambienceMode = current;
            this.startAmbience(current);
        }
    }

    getSampleMode(): SkullKingSampleMode {
        return this.sampleMode;
    }

    preloadSamples(): void {
        this.ensurePreload();
    }

    /* ------------------------------------------------------------------ */
    /* Graphe et matières premières                                        */
    /* ------------------------------------------------------------------ */

    private buildImpulseResponse(): AudioBuffer | null {
        const ctx = this.ctx;
        const sampleRate =
            Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0
                ? ctx.sampleRate
                : DEFAULT_SAMPLE_RATE;
        const seconds = 1.35;
        const length = Math.max(1, Math.floor(sampleRate * seconds));
        const impulse = ctx.createBuffer(2, length, sampleRate);
        for (let channel = 0; channel < 2; channel += 1) {
            const data = impulse.getChannelData(Math.min(channel, impulse.numberOfChannels - 1));
            if (!data) continue;
            for (let index = 0; index < length; index += 1) {
                const progress = index / length;
                const decay = Math.pow(1 - progress, 2.6);
                const early = index < sampleRate * 0.018 ? 0.35 : 0;
                data[index] = (this.rng() * 2 - 1) * decay + early * (this.rng() * 2 - 1);
            }
        }
        return impulse;
    }

    private getNoise(kind: NoiseKind): AudioBuffer | null {
        if (this.noiseCache.has(kind)) return this.noiseCache.get(kind) ?? null;
        let buffer: AudioBuffer | null = null;
        try {
            const ctx = this.ctx;
            const sampleRate =
                Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0
                    ? ctx.sampleRate
                    : DEFAULT_SAMPLE_RATE;
            const seconds = kind === "brown" ? 4 : 2;
            const length = Math.max(1, Math.floor(sampleRate * seconds));
            const created = ctx.createBuffer(1, length, sampleRate);
            const data = created.getChannelData(0);
            let brown = 0;
            let b0 = 0;
            let b1 = 0;
            let b2 = 0;
            let b3 = 0;
            let b4 = 0;
            let b5 = 0;
            let b6 = 0;
            for (let index = 0; index < length; index += 1) {
                const white = this.rng() * 2 - 1;
                let sample = white;
                if (kind === "pink") {
                    b0 = 0.99886 * b0 + white * 0.0555179;
                    b1 = 0.99332 * b1 + white * 0.0750759;
                    b2 = 0.969 * b2 + white * 0.153852;
                    b3 = 0.8665 * b3 + white * 0.3104856;
                    b4 = 0.55 * b4 + white * 0.5329522;
                    b5 = -0.7616 * b5 - white * 0.016898;
                    sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
                    b6 = white * 0.115926;
                } else if (kind === "brown") {
                    brown = (brown + 0.02 * white) / 1.02;
                    sample = brown * 3.5;
                }
                data[index] = clamp(sample, -1, 1);
            }
            buffer = created;
        } catch {
            buffer = null;
        }
        this.noiseCache.set(kind, buffer);
        return buffer;
    }

    private effectiveGain(gain: number): number {
        return Math.max(0.0001, gain * (this.reducedMotion ? 0.55 : 1));
    }

    private reverbAmount(reverb: number | undefined): number {
        if (!reverb || reverb <= 0) return 0;
        return clamp(reverb * (this.reducedMotion ? 0.3 : 1), 0, 1);
    }

    private route(
        node: AudioNode,
        options: {
            bus?: AudioNode;
            pan?: number;
            reverb?: number;
            lowpassHz?: number | null;
        },
    ): void {
        try {
            let tail: AudioNode = node;
            if (
                options.lowpassHz &&
                options.lowpassHz > 0 &&
                typeof this.ctx.createBiquadFilter === "function"
            ) {
                try {
                    const lowpass = this.ctx.createBiquadFilter();
                    lowpass.type = "lowpass";
                    setParam(lowpass.frequency, clamp(options.lowpassHz, 300, 20_000));
                    setParam(lowpass.Q, 0.6);
                    connectNodes(tail, lowpass);
                    tail = lowpass;
                } catch {
                    // Filtre indisponible : voix non filtrée.
                }
            }
            const pan = options.pan ?? 0;
            if (
                Math.abs(pan) > 0.001 &&
                typeof this.ctx.createStereoPanner === "function"
            ) {
                try {
                    const panner = this.ctx.createStereoPanner();
                    setParam(panner.pan, clamp(pan, -1, 1));
                    connectNodes(tail, panner);
                    tail = panner;
                } catch {
                    // Spatialisation optionnelle.
                }
            }
            connectNodes(tail, options.bus ?? this.sfxBus);
            const reverb = this.reverbAmount(options.reverb);
            if (reverb > 0 && this.convolver) {
                try {
                    const send = this.ctx.createGain();
                    setParam(send.gain, reverb * 0.55);
                    connectNodes(tail, send);
                    connectNodes(send, this.convolver);
                } catch {
                    // Envoi de réverbération optionnel.
                }
            }
        } catch {
            // Chaîne de routage refusée : le son reste optionnel.
        }
    }

    private envelope(
        gainNode: GainNode,
        start: number,
        duration: number,
        peak: number,
        attack?: number,
        release?: number,
    ): void {
        const param = gainNode.gain;
        const safeDuration = Math.max(0.01, duration);
        const safePeak = Math.max(0.0001, peak);
        const attackTime = clamp(
            attack ?? 0.006,
            0.001,
            Math.max(0.002, Math.min(0.35, safeDuration * 0.5)),
        );
        setParam(param, 0.0001, start);
        rampParam(param, safePeak, start + attackTime, "linear");
        if (
            release !== undefined &&
            release > 0 &&
            safeDuration - attackTime > release
        ) {
            setParam(param, safePeak, start + safeDuration - release);
            rampParam(param, 0.0001, start + safeDuration, "exponential");
        } else {
            rampParam(param, 0.0001, start + safeDuration, "exponential");
        }
    }

    private tone(spec: ToneSpec): boolean {
        if (this.disposed) return false;
        try {
            const ctx = this.ctx;
            const start = spec.start ?? ctx.currentTime;
            if (!Number.isFinite(start)) return false;
            const duration = Number.isFinite(spec.duration)
                ? Math.max(0.015, spec.duration)
                : 0.05;
            const end = start + duration;
            const oscillator = ctx.createOscillator();
            if (typeof spec.type === "string") oscillator.type = spec.type;
            const freq = clamp(spec.freq, 1, 20_000);
            setParam(oscillator.frequency, freq, start);
            if (
                spec.endFreq !== undefined &&
                Number.isFinite(spec.endFreq) &&
                spec.endFreq > 0 &&
                spec.endFreq !== spec.freq
            ) {
                rampParam(
                    oscillator.frequency,
                    clamp(spec.endFreq, 1, 20_000),
                    end,
                    "exponential",
                );
            }
            if (spec.detune) setParam(oscillator.detune, spec.detune, start);
            if (spec.vibrato) {
                try {
                    const lfo = ctx.createOscillator();
                    lfo.type = "sine";
                    setParam(lfo.frequency, spec.vibrato.rate, start);
                    const lfoGain = ctx.createGain();
                    setParam(lfoGain.gain, spec.vibrato.depth, start);
                    connectNodes(lfo, lfoGain);
                    connectNodes(lfoGain, oscillator.detune);
                    startSource(lfo, start);
                    stopSource(lfo, end + 0.04);
                } catch {
                    // Vibrato optionnel.
                }
            }
            const gainNode = ctx.createGain();
            this.envelope(
                gainNode,
                start,
                duration,
                this.effectiveGain(spec.gain),
                spec.attack,
                spec.release,
            );
            let tail: AudioNode = oscillator;
            if (spec.filter) {
                try {
                    const filter = ctx.createBiquadFilter();
                    filter.type = spec.filter.type;
                    setParam(filter.frequency, clamp(spec.filter.freq, 20, 20_000), start);
                    if (spec.filter.endFreq !== undefined) {
                        rampParam(
                            filter.frequency,
                            clamp(spec.filter.endFreq, 20, 20_000),
                            end,
                            "linear",
                        );
                    }
                    setParam(filter.Q, spec.filter.q ?? 0.8, start);
                    connectNodes(tail, filter);
                    tail = filter;
                } catch {
                    // Filtre indisponible : son direct.
                }
            }
            connectNodes(tail, gainNode);
            this.route(gainNode, {
                bus: spec.bus,
                pan: spec.pan,
                reverb: spec.reverb,
                lowpassHz: spec.lowpassHz,
            });
            startSource(oscillator, start);
            stopSource(oscillator, end + 0.035);
            return true;
        } catch {
            return false;
        }
    }

    private noise(spec: NoiseSpec): boolean {
        if (this.disposed) return false;
        try {
            const buffer = this.getNoise(spec.kind);
            if (!buffer) return false;
            const ctx = this.ctx;
            const start = spec.start ?? ctx.currentTime;
            if (!Number.isFinite(start)) return false;
            const duration = Number.isFinite(spec.duration)
                ? Math.max(0.015, spec.duration)
                : 0.05;
            const end = start + duration;
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            if (spec.loop) source.loop = true;
            if (spec.playbackRate && spec.playbackRate > 0) {
                setParam(source.playbackRate, clamp(spec.playbackRate, 0.1, 4), start);
            }
            const gainNode = ctx.createGain();
            const peak = this.effectiveGain(spec.gain);
            if (spec.loop) {
                setParam(gainNode.gain, 0.0001, start);
                rampParam(
                    gainNode.gain,
                    peak,
                    start + clamp(spec.attack ?? 0.8, 0.01, 4),
                    "linear",
                );
            } else {
                this.envelope(gainNode, start, duration, peak, spec.attack ?? 0.004, spec.release);
            }
            let tail: AudioNode = source;
            if (spec.filter) {
                try {
                    const filter = ctx.createBiquadFilter();
                    filter.type = spec.filter.type;
                    setParam(filter.frequency, clamp(spec.filter.freq, 20, 20_000), start);
                    if (spec.filter.endFreq !== undefined) {
                        rampParam(
                            filter.frequency,
                            clamp(spec.filter.endFreq, 20, 20_000),
                            end,
                            "linear",
                        );
                    }
                    setParam(filter.Q, spec.filter.q ?? 0.8, start);
                    connectNodes(tail, filter);
                    tail = filter;
                } catch {
                    // Filtre indisponible : bruit direct.
                }
            }
            connectNodes(tail, gainNode);
            this.route(gainNode, {
                bus: spec.bus,
                pan: spec.pan,
                reverb: spec.reverb,
                lowpassHz: spec.lowpassHz,
            });
            startSource(source, start, spec.offset);
            stopSource(source, end + 0.04);
            return true;
        } catch {
            return false;
        }
    }

    private vTone(c: VoiceCtx, spec: ToneVoiceSpec): boolean {
        return this.tone({
            ...spec,
            start: c.start + (spec.delay ?? 0),
            gain: spec.gain * c.gain,
            pan: spec.pan !== undefined ? spec.pan : c.pan,
            bus: c.bus,
            lowpassHz: c.lowpassHz,
        });
    }

    private vNoise(c: VoiceCtx, spec: NoiseVoiceSpec): boolean {
        return this.noise({
            ...spec,
            start: c.start + (spec.delay ?? 0),
            gain: spec.gain * c.gain,
            pan: spec.pan !== undefined ? spec.pan : c.pan,
            bus: c.bus,
            lowpassHz: c.lowpassHz,
        });
    }

    private canPlay(): boolean {
        if (this.disposed || this.muted) return false;
        try {
            if (this.ctx.state === "closed") return false;
        } catch {
            // État illisible : on tente quand même.
        }
        return true;
    }

    private baseStart(delayMs?: number): number {
        let now = 0;
        try {
            now = Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0;
        } catch {
            now = 0;
        }
        const delay = typeof delayMs === "number" && Number.isFinite(delayMs)
            ? Math.max(0, delayMs)
            : 0;
        return now + delay / 1000;
    }

    /* ------------------------------------------------------------------ */
    /* Ambiance bateau / taverne                                           */
    /* ------------------------------------------------------------------ */

    private addLfo(target: unknown, rate: number, depth: number, start: number): void {
        try {
            const lfo = this.ctx.createOscillator();
            lfo.type = "sine";
            setParam(lfo.frequency, clamp(rate, 0.01, 30), start);
            const lfoGain = this.ctx.createGain();
            setParam(lfoGain.gain, depth, start);
            connectNodes(lfo, lfoGain);
            connectNodes(lfoGain, target);
            startSource(lfo, start);
            this.ambientSources.push(lfo);
            this.ambientNodes.push(lfoGain);
        } catch {
            // LFO optionnel : la couche reste audible sans modulation.
        }
    }

    private createAmbientLayer(
        kind: NoiseKind,
        options: {
            gain: number;
            bus: AudioNode;
            filter?: { type: BiquadFilterType; freq: number; q?: number };
            pan?: number;
            reverb?: number;
            start: number;
            playbackRate?: number;
            fadeIn?: number;
        },
    ): AmbientLayer | null {
        try {
            const buffer = this.getNoise(kind);
            if (!buffer) return null;
            const source = this.ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            if (options.playbackRate && options.playbackRate > 0) {
                setParam(source.playbackRate, options.playbackRate, options.start);
            }
            let tail: AudioNode = source;
            let filterNode: BiquadFilterNode | undefined;
            if (options.filter) {
                const filter = this.ctx.createBiquadFilter();
                filter.type = options.filter.type;
                setParam(filter.frequency, options.filter.freq, options.start);
                setParam(filter.Q, options.filter.q ?? 0.8, options.start);
                connectNodes(tail, filter);
                tail = filter;
                filterNode = filter;
                this.ambientNodes.push(filter);
            }
            const gainNode = this.ctx.createGain();
            setParam(gainNode.gain, 0.0001, options.start);
            rampParam(
                gainNode.gain,
                Math.max(0.0001, options.gain),
                options.start + (options.fadeIn ?? 1.2),
                "linear",
            );
            connectNodes(tail, gainNode);
            this.ambientNodes.push(gainNode);
            this.route(gainNode, {
                bus: options.bus,
                pan: options.pan ?? 0,
                reverb: options.reverb ?? 0,
            });
            if (!startSource(source, options.start)) return null;
            this.ambientSources.push(source);
            return { source, gainNode, filterNode };
        } catch {
            return null;
        }
    }

    private fadeBus(bus: GainNode, value: number, start: number, duration: number): void {
        try {
            setParam(bus.gain, 0.0001, start);
            rampParam(bus.gain, Math.max(0.0001, value), start + duration, "linear");
        } catch {
            // Bus déjà fermé.
        }
    }

    startAmbience(mode: SkullKingAmbienceMode): void {
        if (this.disposed) return;
        if (this.muted || this.reducedMotion) {
            this.stopAmbienceInternal(false);
            return;
        }
        if (this.ambienceRunning && this.ambienceMode === mode) return;
        this.stopAmbienceInternal(false);
        this.ambienceMode = mode;
        this.ambienceRunning = true;
        const start = this.baseStart(0);
        const game = mode === "game";
        if (samplesAllowedForSfx(this.sampleMode)) this.ensurePreload();
        const useSampleBed =
            samplesAllowedForAmbience(this.sampleMode) && this.planHasLoadedBed(mode);
        this.samplesAmbienceActive = false;

        try {
            this.fadeBus(this.ambienceBus, game ? 0.52 : 0.32, start, 1.1);
            this.fadeBus(this.musicBus, game ? 0.26 : 0.16, start, 1.4);

            if (useSampleBed) {
                this.samplesAmbienceActive = this.startSampleAmbienceBed(mode, start);
            } else {
                // Vagues océan : bruit brun filtré, respiration lente.
                const wave = this.createAmbientLayer("brown", {
                    gain: game ? 0.26 : 0.15,
                    bus: this.ambienceBus,
                    filter: { type: "lowpass", freq: game ? 520 : 420, q: 0.7 },
                    start,
                });
                if (wave) {
                    this.addLfo(wave.gainNode.gain, 0.07, game ? 0.11 : 0.06, start);
                    if (wave.filterNode) {
                        this.addLfo(wave.filterNode.frequency, 0.055, game ? 140 : 80, start);
                    }
                }

                // Écume / ressac : bruit rose en bande passante.
                const foam = this.createAmbientLayer("pink", {
                    gain: game ? 0.075 : 0.04,
                    bus: this.ambienceBus,
                    filter: { type: "bandpass", freq: game ? 850 : 700, q: 0.6 },
                    pan: game ? 0.18 : -0.12,
                    start,
                });
                if (foam) {
                    this.addLfo(foam.gainNode.gain, 0.09, game ? 0.045 : 0.02, start);
                }

                // Houle lointaine discrète (aucun bruit de vent).
                const swell = this.createAmbientLayer("brown", {
                    gain: game ? 0.06 : 0.045,
                    bus: this.ambienceBus,
                    filter: {
                        type: "lowpass",
                        freq: game ? 360 : 300,
                        q: 0.5,
                    },
                    pan: game ? 0.22 : 0.15,
                    start,
                });
                if (swell) {
                    this.addLfo(swell.gainNode.gain, 0.045, game ? 0.028 : 0.016, start);
                }

                if (samplesAllowedForAmbience(this.sampleMode)) {
                    const plan = SKULL_KING_AMBIENCE_SAMPLE_PLANS[mode];
                    for (const entry of plan.bed) {
                        void this.loadSample(entry.key);
                    }
                    for (const key of plan.accents) {
                        void this.loadSample(key);
                    }
                }
            }
        } catch {
            // Ambiance partielle tolérée.
        }

        this.scheduleAmbientAccent(mode);
    }

    stopAmbience(): void {
        this.stopAmbienceInternal(true);
    }

    pauseAmbience(): void {
        this.stopAmbienceInternal(false);
    }

    resumeAmbience(): void {
        if (this.ambienceMode && this.ambienceRunning === false && !this.disposed) {
            this.startAmbience(this.ambienceMode);
        }
    }

    private stopAmbienceInternal(clearMode: boolean): void {
        this.ambienceRunning = false;
        this.samplesAmbienceActive = false;
        if (clearMode) this.ambienceMode = null;
        for (const timer of this.ambientTimers) {
            try {
                clearTimeout(timer);
            } catch {
                // Minuteur déjà nettoyé.
            }
        }
        this.ambientTimers.clear();
        for (const source of this.ambientSources) stopSource(source);
        this.ambientSources.length = 0;
        for (const node of this.ambientNodes) disconnectNode(node);
        this.ambientNodes.length = 0;
        try {
            if (!this.disposed) {
                const now = this.baseStart(0);
                rampParam(this.ambienceBus.gain, 0.0001, now + 0.18, "linear");
                rampParam(this.musicBus.gain, 0.0001, now + 0.18, "linear");
            }
        } catch {
            // Bus déjà libéré.
        }
    }

    isAmbienceRunning(): boolean {
        return this.ambienceRunning;
    }

    getAmbienceMode(): SkullKingAmbienceMode | null {
        return this.ambienceMode;
    }

    private scheduleAmbientAccent(mode: SkullKingAmbienceMode): void {
        if (!this.ambienceRunning || this.disposed) return;
        const min = mode === "game" ? 6500 : 9500;
        const max = mode === "game" ? 12_500 : 17_000;
        const delay = min + this.rng() * (max - min);
        const handle = setTimeout(() => {
            this.ambientTimers.delete(handle);
            if (!this.ambienceRunning || this.disposed || this.muted || this.reducedMotion) {
                return;
            }
            try {
                this.playAmbientAccent(mode);
            } catch {
                // Accent discret optionnel.
            }
            this.scheduleAmbientAccent(mode);
        }, delay);
        this.ambientTimers.add(handle);
    }

    private playAmbientAccent(mode: SkullKingAmbienceMode): void {
        const start = this.baseStart(0);
        if (this.sampleMode === "all") {
            const loadedAccents = SKULL_KING_AMBIENCE_SAMPLE_PLANS[mode].accents.filter(
                (key) => this.peekSample(key) !== null,
            );
            if (loadedAccents.length > 0) {
                const key =
                    loadedAccents[Math.floor(this.rng() * loadedAccents.length)] ??
                    loadedAccents[0];
                if (
                    key &&
                    this.playSample(key, {
                        start,
                        gain: 0.6,
                        pan: (this.rng() - 0.5) * 0.6,
                        bus: this.ambienceBus,
                        reverb: 0.35,
                    })
                ) {
                    return;
                }
            }
        }
        const c: VoiceCtx = {
            start,
            gain: 1,
            pan: (this.rng() - 0.5) * 0.6,
            bus: this.ambienceBus,
        };
        const roll = this.rng();
        if (mode === "game" && roll >= 0.55 && roll < 0.8) {
            // Mouette lointaine.
            this.vTone(c, {
                type: "sine",
                freq: 1500,
                endFreq: 1880,
                duration: 0.12,
                gain: 0.024,
                attack: 0.03,
                vibrato: { rate: 18, depth: 25 },
                reverb: 0.55,
            });
            this.vTone(c, {
                type: "sine",
                freq: 1740,
                endFreq: 1400,
                duration: 0.11,
                delay: 0.16,
                gain: 0.016,
                attack: 0.03,
                reverb: 0.5,
            });
            return;
        }
        if (roll >= 0.85) {
            // Cloche de navire lointaine.
            this.vTone(c, {
                type: "sine",
                freq: 523.25,
                duration: 1.25,
                gain: 0.032,
                attack: 0.01,
                reverb: 0.6,
            });
            this.vTone(c, {
                type: "sine",
                freq: 1046.5,
                duration: 0.85,
                gain: 0.014,
                reverb: 0.55,
            });
            return;
        }
        // Craquement de bois du navire / pilier de taverne.
        this.vNoise(c, {
            kind: "brown",
            duration: 0.4,
            gain: 0.05,
            attack: 0.14,
            filter: { type: "bandpass", freq: 330, endFreq: 250, q: 1.4 },
            reverb: 0.35,
        });
        this.vTone(c, {
            type: "sawtooth",
            freq: 92,
            endFreq: 68,
            duration: 0.38,
            gain: 0.045,
            attack: 0.12,
            filter: { type: "lowpass", freq: 380, q: 0.8 },
            reverb: 0.3,
        });
    }

    setMuted(muted: boolean): void {
        this.muted = Boolean(muted);
        try {
            const now = this.baseStart(0);
            setParam(this.master.gain, this.muted ? 0 : MASTER_LEVEL, now);
        } catch {
            // Gain maître indisponible.
        }
        if (this.muted) this.stopAmbienceInternal(false);
    }

    setReducedMotion(reduced: boolean): void {
        this.reducedMotion = Boolean(reduced);
        if (this.reducedMotion) this.stopAmbienceInternal(false);
    }

    dispose(): void {
        if (this.disposed) return;
        this.stopAmbienceInternal(true);
        this.disposed = true;
        disconnectNode(this.master);
        disconnectNode(this.sfxBus);
        disconnectNode(this.ambienceBus);
        disconnectNode(this.musicBus);
        disconnectNode(this.convolver);
        disconnectNode(this.reverbReturn);
        this.noiseCache.clear();
        this.sampleCache.clear();
        this.sampleLoading.clear();
        this.cueSeen.clear();
        this.cueSeenOrder.length = 0;
        this.scheduledCueWindows.length = 0;
        this.samplesAmbienceActive = false;
    }

    /* ------------------------------------------------------------------ */
    /* Cues planifiés (timeline v5 → Web Audio)                            */
    /* ------------------------------------------------------------------ */

    setQuality(quality: SkullKingAudioQuality): void {
        this.quality = quality === "low" ? "low" : "high";
    }

    private currentTimeSec(): number {
        try {
            const now = this.ctx.currentTime;
            return Number.isFinite(now) && now >= 0 ? now : 0;
        } catch {
            return 0;
        }
    }

    private pruneCueWindows(now: number): void {
        if (this.scheduledCueWindows.length === 0) return;
        this.scheduledCueWindows = this.scheduledCueWindows.filter((w) => w.end > now - 0.05);
    }

    private rememberCueId(id: string): void {
        if (this.cueSeen.has(id)) return;
        this.cueSeen.add(id);
        this.cueSeenOrder.push(id);
        while (this.cueSeenOrder.length > SKULL_KING_CUE_SEEN_LIMIT) {
            const oldest = this.cueSeenOrder.shift();
            if (oldest !== undefined) this.cueSeen.delete(oldest);
        }
    }

    getCueStats(): SkullKingCueStats {
        this.pruneCueWindows(this.currentTimeSec());
        return {
            accepted: this.cueStats.accepted,
            dropped: this.cueStats.dropped,
            duplicates: this.cueStats.duplicates,
            active: this.scheduledCueWindows.length,
        };
    }

    private cueLatencyMs(options?: SkullKingCueOptions): number {
        return resolveSkullKingLatencyMs(
            this.ctx as unknown as { outputLatency?: number; baseLatency?: number },
            options?.latencyMs ?? this.latencyOverrideMs,
        );
    }

    private duckAmbience(start: number, priority: number, durationMs = 240): void {
        if (!this.ambienceRunning || this.disposed) return;
        if (this.quality === "low" && priority < 3) return;
        const game = this.ambienceMode === "game";
        const ambienceTarget = game ? 0.52 : 0.32;
        const musicTarget = game ? 0.26 : 0.16;
        const depth = priority >= 3 ? 0.42 : 0.68;
        const span = Math.max(0.08, durationMs / 1000);
        try {
            setParam(this.ambienceBus.gain, ambienceTarget, start);
            rampParam(
                this.ambienceBus.gain,
                Math.max(0.0001, ambienceTarget * depth),
                start + 0.02,
                "linear",
            );
            rampParam(this.ambienceBus.gain, ambienceTarget, start + span, "linear");
            setParam(this.musicBus.gain, musicTarget, start);
            rampParam(
                this.musicBus.gain,
                Math.max(0.0001, musicTarget * Math.min(1, depth + 0.15)),
                start + 0.02,
                "linear",
            );
            rampParam(this.musicBus.gain, musicTarget, start + span, "linear");
        } catch {
            // Ducking optionnel : le mix reste audible sans.
        }
    }

    scheduleCues(cues: readonly SkullKingAudioCue[], options: SkullKingCueOptions = {}): number {
        if (!this.canPlay() || !Array.isArray(cues) || cues.length === 0) return 0;
        const normalized: Array<{ cue: NonNullable<ReturnType<typeof normalizeAudioCue>>; index: number }> = [];
        cues.forEach((raw, index) => {
            const cue = normalizeAudioCue(raw);
            if (cue) normalized.push({ cue, index });
        });
        if (normalized.length === 0) return 0;
        normalized.sort((a, b) => {
            const delta = (a.cue.atMs ?? 0) - (b.cue.atMs ?? 0);
            if (delta !== 0) return delta;
            const pa = priorityRank(a.cue.priority ?? cuePriorityFor(a.cue.type));
            const pb = priorityRank(b.cue.priority ?? cuePriorityFor(b.cue.type));
            if (pa !== pb) return pb - pa;
            return a.index - b.index;
        });
        const now = this.currentTimeSec();
        this.pruneCueWindows(now);
        const latency = this.cueLatencyMs(options);
        const offset = options.offsetMs ?? 0;
        const limit =
            this.quality === "low"
                ? SKULL_KING_MAX_CONCURRENT_CUES_LOW
                : SKULL_KING_MAX_CONCURRENT_CUES;
        let accepted = 0;

        for (const entry of normalized) {
            const cue = entry.cue;
            if (this.cueSeen.has(cue.id)) {
                this.cueStats.duplicates += 1;
                continue;
            }
            const priority = priorityRank(cue.priority ?? cuePriorityFor(cue.type));
            const start = resolveCueStartTime(now, cue.atMs ?? 0, latency, offset);
            const duration = SKULL_KING_CUE_VOICE_SECONDS[cue.type] ?? 0.4;
            const end = start + duration;
            const overlapping = this.scheduledCueWindows.filter(
                (window) => window.start < end && window.end > start,
            ).length;
            if (this.scheduledCueWindows.length >= SKULL_KING_MAX_PENDING_CUES && priority < 3) {
                this.cueStats.dropped += 1;
                continue;
            }
            if (overlapping >= limit) {
                const criticalBypass = priority >= 3 && overlapping < SKULL_KING_CRITICAL_CUE_CEILING;
                if (!criticalBypass) {
                    this.cueStats.dropped += 1;
                    continue;
                }
            }
            const played = this.playCueAt(cue, start, latency);
            if (!played) {
                this.cueStats.dropped += 1;
                continue;
            }
            this.rememberCueId(cue.id);
            this.scheduledCueWindows.push({ start, end, priority, id: cue.id });
            this.cueStats.accepted += 1;
            accepted += 1;
            if (shouldDuckAmbience(cue.type)) {
                const duckMs =
                    cue.type === "effect-cannon" || cue.type === "game-win" || cue.type === "game-lose"
                        ? 360
                        : 240;
                this.duckAmbience(start, priority, duckMs);
            }
        }
        return accepted;
    }

    playCue(cue: SkullKingAudioCue, options: SkullKingCueOptions = {}): boolean {
        return this.scheduleCues([cue], options) > 0;
    }

    private playCueSample(
        c: VoiceCtx,
        key: SkullKingSampleKey,
        gain = 1,
        reverb = 0.16,
    ): boolean {
        if (!samplesAllowedForSfx(this.sampleMode)) return false;
        this.ensurePreload();
        if (!this.peekSample(key)) {
            void this.loadSample(key);
            return false;
        }
        return this.playSample(key, {
            start: c.start,
            gain: Math.max(0.0001, c.gain * gain),
            pan: c.pan,
            lowpassHz: c.lowpassHz,
            bus: this.sfxBus,
            reverb,
        });
    }

    private playCueAt(cue: SkullKingAudioCue, start: number, _latencyMs: number): boolean {
        if (!this.canPlay()) return false;
        if (this.reducedMotion && (cue.type === "tick" || cue.type === "think")) return false;
        if (
            this.quality === "low" &&
            (cue.type === "think" || cue.type === "round-end" || cue.type === "leader-marker")
        ) {
            return false;
        }
        if (cue.type === "tick") {
            if (
                typeof cue.seconds !== "number" ||
                !Number.isFinite(cue.seconds) ||
                cue.seconds <= 0 ||
                cue.seconds > 5
            ) {
                return false;
            }
        }
        try {
            const mix = seatMixForCard({
                seat: cue.seat,
                selfSeat: cue.selfSeat,
                playerCount: cue.playerCount,
                isBot: cue.isBot,
            });
            const volume = clamp(cue.volume ?? 1, 0, 2) * clamp(cue.intensity ?? 1, 0, 1);
            const pitch = 1 + (this.rng() - 0.5) * 0.05;
            const gainVar = 1 + (this.rng() - 0.5) * 0.1;
            const isTurnSelf = cue.type === "turn-self";
            const gain = Math.min(
                1.35,
                Math.max(0.0001, mix.volume * volume * gainVar * (isTurnSelf ? 1.22 : 1)),
            );
            const c: VoiceCtx = {
                start,
                gain,
                pan: isTurnSelf ? 0 : mix.pan,
                lowpassHz: mix.filterHz,
            };
            switch (cue.type) {
                case "deal-whoosh":
                    if (this.playCueSample(c, "card-slide", 0.5, 0.1)) return true;
                    return this.playDealWhoosh(c, pitch);
                case "deal-land":
                    if (this.playCueSample(c, "card-place", 0.5, 0.1)) return true;
                    return this.playDealLand(c, pitch);
                case "bet-flip":
                    if (this.playCueSample(c, "card-slide", 0.55, 0.12)) return true;
                    return this.playBetFlip(c, pitch);
                case "bet-reveal":
                    return this.playBetReveal(c);
                case "turn":
                    return this.playTurn(c);
                case "turn-self":
                    return this.playTurnSelf(c);
                case "play-whoosh":
                    if (this.playCueSample(c, "card-slide", 0.7, 0.12)) return true;
                    return this.playPlayWhoosh(c, pitch);
                case "play-land":
                    if (this.playCueSample(c, "card-place", 0.85, 0.14)) return true;
                    return this.playCardLandingCue(c, pitch);
                case "collect-self":
                    if (this.playCueSample(c, "coins", 0.9, 0.18)) return true;
                    return this.playCollectSelf(c);
                case "collect-other":
                    if (this.playCueSample(c, "coins-small", 0.8, 0.18)) return true;
                    return this.playCollectOther(c);
                case "collect-destroyed":
                    return this.playCollectDestroyed(c);
                case "collect-discarded":
                    return this.playCollectDiscarded(c);
                case "score":
                    if (this.playCueSample(c, "coins-small", 0.7, 0.14)) return true;
                    return this.playScore(c, false);
                case "score-big":
                    if (this.playCueSample(c, "coins", 0.9, 0.18)) return true;
                    return this.playScore(c, true);
                case "round-clear":
                    return this.playRoundClear(c);
                case "round-end":
                    return this.playRoundEnd(c);
                case "leader-marker":
                    return this.playLeaderMarker(c);
                case "effect-kraken":
                    if (this.playCueSample(c, "ship-creak-1", 0.85, 0.3)) return true;
                    return this.playKraken(c);
                case "effect-whale":
                    return this.playWhale(c);
                case "effect-skull":
                    if (this.playCueSample(c, "chouque-laugh", 0.9, 0.3)) return true;
                    return this.playSkullKing(c);
                case "effect-cannon":
                    if (this.playCueSample(c, "cannon", 0.9, 0.28)) return true;
                    return this.playLastVolley(c);
                case "effect-mermaid":
                    if (this.playCueSample(c, "seagull", 0.55, 0.3)) return true;
                    return this.playMermaid(c);
                case "effect-tigress":
                    return this.playTigress(c);
                case "effect-capture":
                    return this.playCaptureSting(c);
                case "effect-loot":
                    if (this.playCueSample(c, "coins", 0.8, 0.22)) return true;
                    return this.playLoot(c);
                case "effect-wild15":
                    return this.playWild15(c);
                case "ability":
                    return this.playAbility(c);
                case "power":
                    return this.playPower(c);
                case "tick":
                    return this.playTick(c, cue.seconds);
                case "think":
                    return this.playThink(c);
                case "game-win":
                    return this.playGameWin(c);
                case "game-lose":
                    return this.playGameLose(c);
                default:
                    return false;
            }
        } catch {
            return false;
        }
    }

    private playDealWhoosh(c: VoiceCtx, pitch: number): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.16,
                gain: 0.075,
                attack: 0.012,
                release: 0.08,
                filter: { type: "bandpass", freq: 1500 * pitch, endFreq: 2600 * pitch, q: 1.2 },
                reverb: 0.12,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 420 * pitch,
                endFreq: 520 * pitch,
                duration: 0.12,
                gain: 0.035,
                attack: 0.01,
                reverb: 0.12,
            }) || ok;
        return ok;
    }

    private playDealLand(c: VoiceCtx, pitch: number): boolean {
        // Transitoire clair + corps court + queue très discrète.
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.025,
                gain: 0.09,
                attack: 0.001,
                filter: { type: "highpass", freq: 1900 * pitch, q: 0.8 },
                reverb: 0.08,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 185 * pitch,
                endFreq: 130 * pitch,
                duration: 0.075,
                gain: 0.12,
                attack: 0.002,
                reverb: 0.1,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.055,
                gain: 0.035,
                attack: 0.004,
                filter: { type: "lowpass", freq: 780, q: 0.6 },
                reverb: 0.12,
            }) || ok;
        return ok;
    }

    private playBetFlip(c: VoiceCtx, pitch: number): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.13,
                gain: 0.065,
                attack: 0.01,
                filter: { type: "bandpass", freq: 1300 * pitch, endFreq: 3000 * pitch, q: 1.1 },
                reverb: 0.14,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 980 * pitch,
                duration: 0.07,
                delay: 0.07,
                gain: 0.05,
                attack: 0.003,
                reverb: 0.18,
            }) || ok;
        return ok;
    }

    private playBetReveal(c: VoiceCtx): boolean {
        let ok = this.playFlip(c);
        const notes = [523.25, 659.25, 783.99, 1046.5];
        for (let index = 0; index < notes.length; index += 1) {
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq: notes[index] ?? 523.25,
                    duration: 0.18,
                    delay: 0.02 + index * 0.045,
                    gain: 0.075 - index * 0.008,
                    attack: 0.008,
                    filter: { type: "lowpass", freq: 2200, q: 0.6 },
                    reverb: 0.32,
                }) || ok;
        }
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 116,
                endFreq: 82,
                duration: 0.12,
                delay: 0.16,
                gain: 0.22,
                attack: 0.003,
                reverb: 0.2,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "brown",
                duration: 0.07,
                delay: 0.16,
                gain: 0.11,
                filter: { type: "lowpass", freq: 520, q: 0.7 },
                reverb: 0.18,
            }) || ok;
        return ok;
    }

    private playTurnSelf(c: VoiceCtx): boolean {
        let ok = this.playTurn(c);
        const notes = [659.25, 987.77, 1318.51];
        for (let index = 0; index < notes.length; index += 1) {
            ok =
                this.vTone(c, {
                    type: "sine",
                    freq: notes[index] ?? 659.25,
                    duration: index === notes.length - 1 ? 0.36 : 0.18,
                    delay: index * 0.06,
                    gain: 0.12 - index * 0.015,
                    attack: 0.004,
                    reverb: 0.42,
                }) || ok;
        }
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 392,
                endFreq: 440,
                duration: 0.28,
                delay: 0.12,
                gain: 0.06,
                attack: 0.02,
                release: 0.08,
                filter: { type: "lowpass", freq: 1400, q: 0.7 },
                reverb: 0.35,
            }) || ok;
        return ok;
    }

    private playPlayWhoosh(c: VoiceCtx, pitch: number): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.18,
                gain: 0.085,
                attack: 0.018,
                release: 0.07,
                filter: { type: "bandpass", freq: 900 * pitch, endFreq: 2700 * pitch, q: 1.3 },
                reverb: 0.14,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 320 * pitch,
                endFreq: 460 * pitch,
                duration: 0.13,
                gain: 0.03,
                attack: 0.01,
                reverb: 0.14,
            }) || ok;
        return ok;
    }

    private playCardLandingCue(c: VoiceCtx, pitch: number): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.04,
                gain: 0.12,
                attack: 0.001,
                filter: { type: "bandpass", freq: 1050 * pitch, q: 1 },
                reverb: 0.12,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 215 * pitch,
                endFreq: 130 * pitch,
                duration: 0.1,
                gain: 0.17,
                attack: 0.002,
                reverb: 0.13,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.07,
                gain: 0.045,
                attack: 0.004,
                filter: { type: "lowpass", freq: 900, q: 0.6 },
                reverb: 0.14,
              }) || ok;
        return ok;
    }

    private playCollectDestroyed(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "brown",
                duration: 0.42,
                gain: 0.18,
                attack: 0.03,
                release: 0.18,
                filter: { type: "lowpass", freq: 420, endFreq: 170, q: 0.8 },
                reverb: 0.28,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 120,
                endFreq: 48,
                duration: 0.4,
                gain: 0.22,
                attack: 0.01,
                release: 0.16,
                reverb: 0.26,
            }) || ok;
        return ok;
    }

    private playCollectDiscarded(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.3,
                gain: 0.09,
                attack: 0.05,
                release: 0.14,
                filter: { type: "bandpass", freq: 700, endFreq: 1900, q: 0.9 },
                reverb: 0.22,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 520,
                endFreq: 300,
                duration: 0.22,
                gain: 0.05,
                attack: 0.02,
                reverb: 0.24,
            }) || ok;
        return ok;
    }

    private playRoundClear(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.32,
                gain: 0.08,
                attack: 0.04,
                release: 0.14,
                filter: { type: "bandpass", freq: 1100, endFreq: 420, q: 0.8 },
                reverb: 0.24,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 196,
                endFreq: 146.83,
                duration: 0.36,
                gain: 0.09,
                attack: 0.02,
                release: 0.16,
                reverb: 0.3,
            }) || ok;
        return ok;
    }

    private playRoundEnd(c: VoiceCtx): boolean {
        const notes = [392, 493.88, 587.33];
        let ok = false;
        for (let index = 0; index < notes.length; index += 1) {
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq: notes[index] ?? 392,
                    duration: 0.28,
                    delay: index * 0.075,
                    gain: 0.085 - index * 0.008,
                    attack: 0.012,
                    release: 0.1,
                    filter: { type: "lowpass", freq: 1900, q: 0.6 },
                    reverb: 0.38,
                }) || ok;
        }
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.18,
                delay: 0.05,
                gain: 0.025,
                attack: 0.06,
                filter: { type: "highpass", freq: 3800, q: 0.7 },
                reverb: 0.35,
            }) || ok;
        return ok;
    }

    private playLeaderMarker(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 587.33,
                duration: 0.22,
                gain: 0.09,
                attack: 0.004,
                reverb: 0.36,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 880,
                duration: 0.14,
                delay: 0.02,
                gain: 0.04,
                attack: 0.004,
                reverb: 0.34,
            }) || ok;
        return ok;
    }

    private playCaptureSting(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.12,
                gain: 0.12,
                attack: 0.002,
                filter: { type: "bandpass", freq: 3200, endFreq: 1500, q: 1.4 },
                reverb: 0.24,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 140,
                endFreq: 58,
                duration: 0.3,
                gain: 0.28,
                attack: 0.003,
                reverb: 0.26,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 740,
                endFreq: 520,
                duration: 0.14,
                delay: 0.04,
                gain: 0.09,
                attack: 0.005,
                reverb: 0.3,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 392,
                endFreq: 293.66,
                duration: 0.26,
                delay: 0.1,
                gain: 0.075,
                attack: 0.02,
                reverb: 0.32,
            }) || ok;
        return ok;
    }

    private playThink(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 440,
                endFreq: 392,
                duration: 0.08,
                gain: 0.075,
                attack: 0.015,
                reverb: 0.2,
            }) || ok;
        return ok;
    }

    /* ------------------------------------------------------------------ */
    /* Cartes                                                              */
    /* ------------------------------------------------------------------ */

    private rankPitch(rank: number | null): number {
        if (rank === null || !Number.isFinite(rank)) return 1;
        return clamp(1 + (rank - 7) * 0.012, 0.86, 1.18);
    }

    playCard(cardId: string, options: CardPlayOptions = {}): boolean {
        if (!this.canPlay()) return false;
        try {
            const profile = resolveCardSoundProfile(cardId);
            const mix = seatMixForCard({
                seat: options.seat,
                selfSeat: options.selfSeat,
                playerCount: options.playerCount,
                isBot: options.isBot,
            });
            const volume = clamp(options.volume ?? 1, 0, 2);
            const c: VoiceCtx = {
                start: this.baseStart(options.delayMs),
                gain: Math.max(0.0001, profile.gain * mix.volume * volume),
                pan: mix.pan,
                lowpassHz: mix.filterHz,
            };
            if (samplesAllowedForSfx(this.sampleMode)) {
                this.ensurePreload();
                const key = SKULL_KING_CARD_SAMPLE_KEYS[profile.layer];
                if (key) {
                    if (this.peekSample(key)) {
                        if (
                            this.playSample(key, {
                                start: c.start,
                                gain: profile.gain * mix.volume * volume,
                                pan: mix.pan,
                                lowpassHz: mix.filterHz,
                                bus: this.sfxBus,
                                reverb: profile.reverb,
                            })
                        ) {
                            return true;
                        }
                    } else {
                        void this.loadSample(key);
                    }
                }
            }
            return this.playCardLayer(profile, c);
        } catch {
            return false;
        }
    }

    private playCardLayer(profile: CardSoundProfile, c: VoiceCtx): boolean {
        const layer: CardSoundLayer = profile.layer;
        switch (layer) {
            case "numbered":
                return this.playSuitTimbre(profile.timbre ?? "leaf", c, this.rankPitch(profile.rank));
            case "numbered-tide":
                return this.playTide(profile, c);
            case "numbered-lunar":
                return this.playLunar(profile, c);
            case "numbered-pennant":
                return this.playPennant(profile, c);
            case "skull-king":
                return this.playSkullKing(c);
            case "mermaid":
                return this.playMermaid(c);
            case "tigress":
                return this.playTigress(c);
            case "pirate-rosie":
                return this.playPirateRosie(c);
            case "pirate-bendt":
                return this.playPirateBendt(c);
            case "pirate-rascal":
                return this.playPirateRascal(c);
            case "pirate-juanita":
                return this.playPirateJuanita(c);
            case "pirate-harry":
                return this.playPirateHarry(c);
            case "pirate-mary":
                return this.playPirateMary(c);
            case "first-mate":
                return this.playFirstMate(c);
            case "escape":
                return this.playEscape(profile, c);
            case "loot":
                return this.playLoot(c);
            case "kraken":
                return this.playKraken(c);
            case "whale":
                return this.playWhale(c);
            case "stingray":
                return this.playStingray(c);
            case "wild15":
                return this.playWild15(c);
            case "walk-plank":
                return this.playWalkPlank(c);
            case "davy-jones":
                return this.playDavyJones(c);
            case "last-volley":
                return this.playLastVolley(c);
            default:
                return this.playFallback(c);
        }
    }

    private playSuitTimbre(timbre: SuitTimbre, c: VoiceCtx, pitch: number): boolean {
        let ok = false;
        if (timbre === "leaf") {
            // Feuille de Vieux Grokoko : bois / roseau clair.
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq: 300 * pitch,
                    endFreq: 188 * pitch,
                    duration: 0.14,
                    gain: 0.34,
                    attack: 0.004,
                    filter: { type: "bandpass", freq: 520 * pitch, q: 1.2 },
                    reverb: 0.14,
                }) || ok;
            ok =
                this.vTone(c, {
                    type: "sine",
                    freq: 560 * pitch,
                    duration: 0.08,
                    gain: 0.13,
                    attack: 0.003,
                    reverb: 0.12,
                }) || ok;
            ok =
                this.vNoise(c, {
                    kind: "white",
                    duration: 0.05,
                    gain: 0.11,
                    attack: 0.002,
                    filter: { type: "bandpass", freq: 1500 * pitch, q: 1.1 },
                    reverb: 0.1,
                }) || ok;
            return ok;
        }
        if (timbre === "pulp") {
            // Pulpe de Nodkoko : tambour / calebasse.
            ok =
                this.vTone(c, {
                    type: "sine",
                    freq: 140 * pitch,
                    endFreq: 88 * pitch,
                    duration: 0.22,
                    gain: 0.5,
                    attack: 0.003,
                    reverb: 0.16,
                }) || ok;
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq: 250 * pitch,
                    endFreq: 180 * pitch,
                    duration: 0.12,
                    gain: 0.16,
                    attack: 0.003,
                    reverb: 0.14,
                }) || ok;
            ok =
                this.vNoise(c, {
                    kind: "pink",
                    duration: 0.06,
                    gain: 0.1,
                    filter: { type: "lowpass", freq: 900, q: 0.7 },
                    reverb: 0.1,
                }) || ok;
            return ok;
        }
        if (timbre === "moon") {
            // Carte de Moon : verre / carillon.
            ok =
                this.vTone(c, {
                    type: "sine",
                    freq: 1175 * pitch,
                    duration: 0.38,
                    gain: 0.17,
                    attack: 0.004,
                    reverb: 0.34,
                }) || ok;
            ok =
                this.vTone(c, {
                    type: "sine",
                    freq: 1760 * pitch,
                    duration: 0.3,
                    delay: 0.01,
                    gain: 0.09,
                    attack: 0.004,
                    reverb: 0.34,
                }) || ok;
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq: 2349 * pitch,
                    duration: 0.2,
                    gain: 0.035,
                    attack: 0.004,
                    reverb: 0.3,
                }) || ok;
            ok =
                this.vNoise(c, {
                    kind: "white",
                    duration: 0.11,
                    gain: 0.03,
                    attack: 0.002,
                    filter: { type: "highpass", freq: 3200, q: 0.7 },
                    reverb: 0.3,
                }) || ok;
            return ok;
        }
        // Pavillon du Chouque : bois grave / tambour de coque.
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 86 * pitch,
                endFreq: 56 * pitch,
                duration: 0.3,
                gain: 0.55,
                attack: 0.003,
                reverb: 0.22,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 170 * pitch,
                endFreq: 120 * pitch,
                duration: 0.15,
                gain: 0.15,
                attack: 0.003,
                reverb: 0.2,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "brown",
                duration: 0.12,
                gain: 0.18,
                filter: { type: "lowpass", freq: 500, q: 0.7 },
                reverb: 0.18,
            }) || ok;
        return ok;
    }

    private playTide(profile: CardSoundProfile, c: VoiceCtx): boolean {
        const pitch = this.rankPitch(profile.rank);
        let ok = this.playSuitTimbre(profile.timbre ?? "leaf", c, pitch);
        // Écho marin : queue de vague et réponses atténuées.
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.42,
                delay: 0.02,
                gain: 0.09,
                attack: 0.04,
                filter: { type: "bandpass", freq: 700, endFreq: 360, q: 0.7 },
                reverb: 0.35,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 660 * pitch,
                endFreq: 590 * pitch,
                duration: 0.28,
                delay: 0.14,
                gain: 0.065,
                attack: 0.02,
                pan: c.pan * 0.7,
                reverb: 0.42,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 590 * pitch,
                endFreq: 520 * pitch,
                duration: 0.34,
                delay: 0.3,
                gain: 0.038,
                attack: 0.03,
                pan: c.pan * 0.4,
                reverb: 0.5,
            }) || ok;
        return ok;
    }

    private playLunar(_profile: CardSoundProfile, c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 587.33,
                duration: 0.5,
                gain: 0.15,
                attack: 0.02,
                reverb: 0.5,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 880,
                duration: 0.46,
                delay: 0.07,
                gain: 0.12,
                attack: 0.02,
                reverb: 0.5,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 1174.66,
                duration: 0.32,
                delay: 0.14,
                gain: 0.045,
                attack: 0.02,
                reverb: 0.5,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.22,
                delay: 0.05,
                gain: 0.025,
                attack: 0.06,
                filter: { type: "highpass", freq: 3200, q: 0.7 },
                reverb: 0.4,
            }) || ok;
        return ok;
    }

    private playPennant(profile: CardSoundProfile, c: VoiceCtx): boolean {
        const pitch = this.rankPitch(profile.rank);
        let ok = this.playSuitTimbre(profile.timbre ?? "flag", c, pitch);
        // Petit fanion / couronne : mini fanfare claire.
        const notes = [523.25, 659.25, 783.99];
        for (let index = 0; index < notes.length; index += 1) {
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq: notes[index] ?? 523.25,
                    duration: index === notes.length - 1 ? 0.24 : 0.16,
                    delay: 0.04 + index * 0.07,
                    gain: index === notes.length - 1 ? 0.11 : 0.09,
                    attack: 0.012,
                    filter: { type: "lowpass", freq: 2000, q: 0.6 },
                    reverb: 0.32,
                }) || ok;
        }
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.07,
                delay: 0.04,
                gain: 0.03,
                attack: 0.005,
                filter: { type: "bandpass", freq: 2400, q: 0.9 },
                reverb: 0.25,
            }) || ok;
        return ok;
    }

    private playSkullKing(c: VoiceCtx): boolean {
        let ok = false;
        // Coup grave.
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 70,
                endFreq: 38,
                duration: 0.6,
                gain: 0.58,
                attack: 0.006,
                reverb: 0.55,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 140,
                endFreq: 70,
                duration: 0.3,
                gain: 0.18,
                attack: 0.004,
                reverb: 0.5,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "brown",
                duration: 0.5,
                gain: 0.12,
                attack: 0.03,
                filter: { type: "lowpass", freq: 400, q: 0.7 },
                reverb: 0.5,
            }) || ok;
        // Rire / grognement synthétique descendant.
        const growls: readonly [number, number, number, number][] = [
            [190, 160, 0.08, 0.2],
            [160, 125, 0.26, 0.17],
            [125, 88, 0.44, 0.14],
        ];
        for (const [freq, endFreq, delay, gain] of growls) {
            ok =
                this.vTone(c, {
                    type: "sawtooth",
                    freq,
                    endFreq,
                    duration: 0.16,
                    delay,
                    gain,
                    attack: 0.015,
                    filter: { type: "lowpass", freq: 680, q: 1.3 },
                    reverb: 0.5,
                }) || ok;
        }
        return ok;
    }

    private playMermaid(c: VoiceCtx): boolean {
        let ok = false;
        const notes: readonly [number, number, number][] = [
            [880, 0, 0.3],
            [1174.66, 0.09, 0.28],
            [1567.98, 0.18, 0.42],
        ];
        for (const [freq, delay, duration] of notes) {
            ok =
                this.vTone(c, {
                    type: "sine",
                    freq,
                    duration,
                    delay,
                    gain: 0.14,
                    attack: 0.025,
                    release: 0.12,
                    reverb: 0.55,
                }) || ok;
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq: freq * 2,
                    duration: duration * 0.7,
                    delay,
                    gain: 0.03,
                    attack: 0.02,
                    reverb: 0.5,
                }) || ok;
        }
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.8,
                delay: 0.05,
                gain: 0.14,
                attack: 0.25,
                release: 0.32,
                filter: { type: "lowpass", freq: 700, q: 0.6 },
                reverb: 0.45,
            }) || ok;
        return ok;
    }

    private playTigress(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sawtooth",
                freq: 105,
                endFreq: 72,
                duration: 0.42,
                gain: 0.3,
                attack: 0.04,
                release: 0.12,
                filter: { type: "bandpass", freq: 380, q: 1.5 },
                reverb: 0.22,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sawtooth",
                freq: 98,
                endFreq: 66,
                duration: 0.4,
                gain: 0.15,
                attack: 0.05,
                detune: -12,
                filter: { type: "lowpass", freq: 520, q: 0.9 },
                reverb: 0.2,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.38,
                gain: 0.17,
                attack: 0.05,
                filter: { type: "bandpass", freq: 450, endFreq: 250, q: 1.2 },
                reverb: 0.2,
            }) || ok;
        return ok;
    }

    private playPirateRosie(c: VoiceCtx): boolean {
        // Jack Martel : sifflet de quart.
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 880,
                endFreq: 1320,
                duration: 0.14,
                gain: 0.16,
                attack: 0.015,
                vibrato: { rate: 6, depth: 8 },
                reverb: 0.3,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 1320,
                endFreq: 990,
                duration: 0.16,
                delay: 0.14,
                gain: 0.14,
                attack: 0.015,
                reverb: 0.3,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 990,
                endFreq: 1175,
                duration: 0.12,
                delay: 0.3,
                gain: 0.1,
                attack: 0.012,
                reverb: 0.3,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.25,
                gain: 0.032,
                attack: 0.04,
                filter: { type: "bandpass", freq: 2400, q: 0.9 },
                reverb: 0.25,
            }) || ok;
        return ok;
    }

    private playPirateBendt(c: VoiceCtx): boolean {
        // Pilpoil : cloche de navire.
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 660,
                duration: 0.6,
                gain: 0.19,
                attack: 0.004,
                reverb: 0.45,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 1320,
                duration: 0.45,
                gain: 0.09,
                attack: 0.004,
                reverb: 0.42,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 1980,
                duration: 0.3,
                gain: 0.035,
                attack: 0.004,
                reverb: 0.4,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.08,
                gain: 0.04,
                filter: { type: "bandpass", freq: 3000, q: 1.5 },
                reverb: 0.35,
            }) || ok;
        return ok;
    }

    private playPirateRascal(c: VoiceCtx): boolean {
        // Gros Bob : cor grave.
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sawtooth",
                freq: 130,
                endFreq: 117,
                duration: 0.5,
                gain: 0.25,
                attack: 0.05,
                release: 0.12,
                filter: { type: "lowpass", freq: 480, q: 0.9 },
                reverb: 0.3,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sawtooth",
                freq: 131,
                endFreq: 118,
                duration: 0.5,
                gain: 0.13,
                attack: 0.06,
                detune: 6,
                filter: { type: "lowpass", freq: 460, q: 0.8 },
                reverb: 0.28,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 65,
                duration: 0.5,
                gain: 0.14,
                attack: 0.04,
                release: 0.14,
                reverb: 0.24,
            }) || ok;
        return ok;
    }

    private playPirateJuanita(c: VoiceCtx): boolean {
        // Nomoon : corde pincée / kalimba.
        let ok = false;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 440,
                duration: 0.24,
                gain: 0.22,
                attack: 0.003,
                reverb: 0.3,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 660,
                duration: 0.18,
                delay: 0.02,
                gain: 0.09,
                attack: 0.003,
                reverb: 0.3,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 440,
                duration: 0.12,
                delay: 0.22,
                gain: 0.055,
                attack: 0.004,
                reverb: 0.38,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.03,
                gain: 0.045,
                filter: { type: "bandpass", freq: 1200, q: 1.4 },
                reverb: 0.2,
            }) || ok;
        return ok;
    }

    private playPirateHarry(c: VoiceCtx): boolean {
        // L'Égorgeur : lame / whoosh métallique adouci.
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.16,
                gain: 0.09,
                attack: 0.02,
                filter: { type: "bandpass", freq: 3500, endFreq: 1800, q: 1.3 },
                reverb: 0.25,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 1760,
                endFreq: 1320,
                duration: 0.12,
                delay: 0.04,
                gain: 0.06,
                attack: 0.008,
                reverb: 0.28,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 880,
                duration: 0.12,
                delay: 0.08,
                gain: 0.075,
                attack: 0.01,
                reverb: 0.25,
            }) || ok;
        return ok;
    }

    private playPirateMary(c: VoiceCtx): boolean {
        // Mamie Voudou : tambour vaudou et hochet.
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 96,
                endFreq: 62,
                duration: 0.35,
                gain: 0.44,
                attack: 0.003,
                reverb: 0.28,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 190,
                duration: 0.12,
                gain: 0.12,
                attack: 0.003,
                reverb: 0.24,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.04,
                delay: 0.02,
                gain: 0.075,
                filter: { type: "bandpass", freq: 3800, q: 1.8 },
                reverb: 0.2,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.05,
                delay: 0.12,
                gain: 0.06,
                filter: { type: "bandpass", freq: 4200, q: 1.8 },
                reverb: 0.2,
            }) || ok;
        return ok;
    }

    private playFirstMate(c: VoiceCtx): boolean {
        // Kaponor : sifflet de maître d'équipage, deux notes.
        let ok = false;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 587.33,
                duration: 0.14,
                gain: 0.16,
                attack: 0.015,
                vibrato: { rate: 5.5, depth: 6 },
                reverb: 0.35,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 783.99,
                duration: 0.18,
                delay: 0.13,
                gain: 0.14,
                attack: 0.015,
                vibrato: { rate: 5.5, depth: 6 },
                reverb: 0.35,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.18,
                gain: 0.028,
                attack: 0.03,
                filter: { type: "bandpass", freq: 2000, q: 0.9 },
                reverb: 0.3,
            }) || ok;
        return ok;
    }

    private playEscape(profile: CardSoundProfile, c: VoiceCtx): boolean {
        const lift = 1 + profile.variant * 0.08;
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.2,
                gain: 0.1,
                attack: 0.03,
                filter: { type: "bandpass", freq: 500 * lift, endFreq: 1800 * lift, q: 1.1 },
                reverb: 0.18,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 660 * lift,
                endFreq: 880 * lift,
                duration: 0.14,
                delay: 0.05,
                gain: 0.08,
                attack: 0.01,
                reverb: 0.2,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.12,
                delay: 0.03,
                gain: 0.05,
                filter: { type: "lowpass", freq: 700, q: 0.6 },
                reverb: 0.15,
            }) || ok;
        return ok;
    }

    private coinCascade(c: VoiceCtx, count: number, startDelay: number, spread = 0.045): boolean {
        const freqs = [2093, 2637, 2349, 3136, 1975.5];
        let ok = false;
        for (let index = 0; index < count; index += 1) {
            const freq = (freqs[index % freqs.length] ?? 2093) * (1 + (this.rng() - 0.5) * 0.025);
            ok =
                this.vTone(c, {
                    type: index % 3 === 0 ? "triangle" : "sine",
                    freq,
                    duration: 0.16 + this.rng() * 0.08,
                    delay: startDelay + index * spread + this.rng() * 0.012,
                    gain: 0.052 - Math.min(0.02, index * 0.002),
                    attack: 0.002,
                    pan: c.pan + (index % 2 === 0 ? 0.14 : -0.14),
                    reverb: 0.26,
                }) || ok;
        }
        return ok;
    }

    private playLoot(c: VoiceCtx): boolean {
        let ok = this.coinCascade(c, 5, 0, 0.05);
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.06,
                delay: 0.01,
                gain: 0.03,
                filter: { type: "highpass", freq: 4200, q: 0.7 },
                reverb: 0.24,
            }) || ok;
        return ok;
    }

    private playKraken(c: VoiceCtx): boolean {
        let ok = false;
        // Sub-basse + grondement.
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 58,
                endFreq: 34,
                duration: 0.9,
                gain: 0.58,
                attack: 0.02,
                release: 0.2,
                reverb: 0.4,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 90,
                endFreq: 50,
                duration: 0.5,
                gain: 0.18,
                attack: 0.03,
                reverb: 0.36,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "brown",
                duration: 0.7,
                gain: 0.17,
                attack: 0.06,
                filter: { type: "lowpass", freq: 300, q: 0.7 },
                reverb: 0.36,
            }) || ok;
        // Bulles.
        const bubbles: readonly [number, number, number][] = [
            [260, 340, 0.18],
            [200, 280, 0.32],
            [320, 400, 0.48],
        ];
        for (const [freq, endFreq, delay] of bubbles) {
            ok =
                this.vTone(c, {
                    type: "sine",
                    freq,
                    endFreq,
                    duration: 0.08,
                    delay,
                    gain: 0.075,
                    attack: 0.01,
                    pan: c.pan + (delay - 0.3) * 0.5,
                    reverb: 0.36,
                }) || ok;
        }
        // Bois qui craque.
        ok =
            this.vTone(c, {
                type: "sawtooth",
                freq: 85,
                endFreq: 60,
                duration: 0.5,
                delay: 0.1,
                gain: 0.11,
                attack: 0.08,
                filter: { type: "bandpass", freq: 180, q: 2.2 },
                reverb: 0.34,
            }) || ok;
        return ok;
    }

    private playWhale(c: VoiceCtx): boolean {
        let ok = false;
        // Chant de baleine : glissandos sinusoïdaux doux.
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 200,
                endFreq: 320,
                duration: 0.5,
                gain: 0.22,
                attack: 0.12,
                release: 0.16,
                vibrato: { rate: 4.5, depth: 12 },
                reverb: 0.55,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 320,
                endFreq: 190,
                duration: 0.55,
                delay: 0.45,
                gain: 0.18,
                attack: 0.1,
                release: 0.2,
                vibrato: { rate: 4.2, depth: 14 },
                reverb: 0.55,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 300,
                endFreq: 240,
                duration: 1,
                delay: 0.02,
                gain: 0.055,
                attack: 0.2,
                release: 0.3,
                reverb: 0.5,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 1,
                delay: 0.04,
                gain: 0.075,
                attack: 0.3,
                release: 0.35,
                filter: { type: "lowpass", freq: 500, q: 0.6 },
                reverb: 0.45,
            }) || ok;
        return ok;
    }

    private playStingray(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 1320,
                duration: 0.35,
                gain: 0.07,
                attack: 0.03,
                vibrato: { rate: 18, depth: 20 },
                reverb: 0.42,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 1760,
                duration: 0.3,
                delay: 0.02,
                gain: 0.05,
                attack: 0.03,
                vibrato: { rate: 22, depth: 16 },
                reverb: 0.42,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 2637,
                duration: 0.18,
                delay: 0.05,
                gain: 0.022,
                attack: 0.02,
                reverb: 0.4,
            }) || ok;
        // Petites étincelles électriques (bruit filtré, pas agressif).
        for (const [delay, gain] of [
            [0, 0.06],
            [0.09, 0.045],
            [0.18, 0.03],
        ] as const) {
            ok =
                this.vNoise(c, {
                    kind: "white",
                    duration: 0.05,
                    delay,
                    gain,
                    attack: 0.004,
                    filter: { type: "bandpass", freq: 3800, q: 2 },
                    reverb: 0.38,
                }) || ok;
        }
        return ok;
    }

    private playWild15(c: VoiceCtx): boolean {
        const notes = [783.99, 987.77, 1174.66, 1567.98, 1975.53];
        let ok = false;
        for (let index = 0; index < notes.length; index += 1) {
            ok =
                this.vTone(c, {
                    type: index % 2 === 0 ? "sine" : "triangle",
                    freq: notes[index] ?? 783.99,
                    duration: 0.24 + index * 0.04,
                    delay: index * 0.07,
                    gain: 0.095 - index * 0.012,
                    attack: 0.01,
                    pan: c.pan + (index - 2) * 0.08,
                    reverb: 0.55,
                }) || ok;
        }
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.3,
                delay: 0.05,
                gain: 0.022,
                attack: 0.12,
                filter: { type: "highpass", freq: 5000, q: 0.7 },
                reverb: 0.5,
            }) || ok;
        return ok;
    }

    private playWalkPlank(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.05,
                gain: 0.15,
                filter: { type: "bandpass", freq: 1100, q: 0.9 },
                reverb: 0.2,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 190,
                endFreq: 120,
                duration: 0.12,
                gain: 0.24,
                attack: 0.003,
                reverb: 0.2,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.05,
                delay: 0.14,
                gain: 0.11,
                filter: { type: "bandpass", freq: 950, q: 0.9 },
                reverb: 0.2,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 260,
                endFreq: 170,
                duration: 0.1,
                delay: 0.14,
                gain: 0.09,
                attack: 0.003,
                reverb: 0.18,
            }) || ok;
        return ok;
    }

    private playDavyJones(c: VoiceCtx): boolean {
        let ok = false;
        // Lourdeur sourde.
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 55,
                duration: 0.9,
                gain: 0.34,
                attack: 0.06,
                release: 0.25,
                reverb: 0.42,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 82,
                duration: 0.7,
                gain: 0.13,
                attack: 0.05,
                reverb: 0.4,
            }) || ok;
        // Chaînes : maillons métalliques espacés.
        const links: readonly [number, number, number][] = [
            [1320, 0.05, 0.055],
            [1760, 0.18, 0.045],
            [2093, 0.3, 0.04],
            [1568, 0.42, 0.032],
        ];
        for (const [freq, delay, gain] of links) {
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq,
                    duration: 0.12,
                    delay,
                    gain,
                    attack: 0.004,
                    reverb: 0.4,
                }) || ok;
        }
        for (const [delay, gain] of [
            [0.07, 0.055],
            [0.21, 0.045],
            [0.36, 0.035],
        ] as const) {
            ok =
                this.vNoise(c, {
                    kind: "white",
                    duration: 0.07,
                    delay,
                    gain,
                    filter: { type: "bandpass", freq: 2800, q: 3 },
                    reverb: 0.38,
                }) || ok;
        }
        return ok;
    }

    private playLastVolley(c: VoiceCtx): boolean {
        let ok = false;
        // Canon sourd : détonation grave + souffle filtré.
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 72,
                endFreq: 30,
                duration: 1,
                gain: 0.62,
                attack: 0.005,
                release: 0.3,
                reverb: 0.4,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 110,
                endFreq: 45,
                duration: 0.5,
                gain: 0.18,
                attack: 0.004,
                reverb: 0.35,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "brown",
                duration: 0.9,
                gain: 0.38,
                attack: 0.004,
                release: 0.25,
                filter: { type: "lowpass", freq: 380, q: 0.7 },
                reverb: 0.38,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.25,
                gain: 0.13,
                attack: 0.003,
                filter: { type: "lowpass", freq: 1200, q: 0.6 },
                reverb: 0.3,
            }) || ok;
        return ok;
    }

    private playFallback(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.05,
                gain: 0.12,
                filter: { type: "bandpass", freq: 1400, q: 1 },
                reverb: 0.1,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 240,
                endFreq: 170,
                duration: 0.08,
                gain: 0.13,
                attack: 0.003,
                reverb: 0.1,
            }) || ok;
        return ok;
    }

    /* ------------------------------------------------------------------ */
    /* Événements                                                          */
    /* ------------------------------------------------------------------ */

    playEvent(event: SkullKingAudioEventId, options: EventPlayOptions = {}): boolean {
        if (!this.canPlay()) return false;
        if (this.reducedMotion && event === "tick") return false;
        try {
            const mix = seatMixForCard({
                seat: options.seat,
                selfSeat: options.selfSeat,
                playerCount: options.playerCount,
                isBot: options.isBot,
            });
            const volume = clamp(options.volume ?? 1, 0, 2);
            const pan = options.pan !== undefined ? clamp(options.pan, -1, 1) : mix.pan;
            const c: VoiceCtx = {
                start: this.baseStart(options.delayMs),
                gain: Math.max(0.0001, volume * mix.volume),
                pan,
                lowpassHz: mix.filterHz,
            };
            if (samplesAllowedForSfx(this.sampleMode)) {
                this.ensurePreload();
                const key = SKULL_KING_EVENT_SAMPLE_KEYS[event];
                if (key) {
                    if (this.peekSample(key)) {
                        if (
                            this.playSample(key, {
                                start: c.start,
                                gain: volume * mix.volume,
                                pan: c.pan,
                                lowpassHz: mix.filterHz,
                                bus: this.sfxBus,
                                reverb: 0.18,
                            })
                        ) {
                            return true;
                        }
                    } else {
                        void this.loadSample(key);
                    }
                }
            }
            switch (event) {
                case "deal":
                    return this.playDealRiffle(c);
                case "card-land":
                    return this.playCardLanding(c);
                case "flip":
                    return this.playFlip(c);
                case "bid-reveal":
                    return this.playBidReveal(c);
                case "bid-win":
                    return this.playBidWin(c, options.points ?? 0);
                case "bid-lose":
                    return this.playBidLose(c);
                case "collect-self":
                    return this.playCollectSelf(c);
                case "collect-other":
                    return this.playCollectOther(c);
                case "score":
                    return this.playScore(c, false);
                case "score-big":
                    return this.playScore(c, true);
                case "game-win":
                    return this.playGameWin(c);
                case "game-lose":
                    return this.playGameLose(c);
                case "turn":
                    return this.playTurn(c);
                case "tick":
                    return this.playTick(c, options.seconds);
                case "ability":
                    return this.playAbility(c);
                case "power":
                    return this.playPower(c);
                default:
                    return false;
            }
        } catch {
            return false;
        }
    }

    playLegacy(
        id: SkullKingSoundId,
        options: SkullKingSoundPlaybackOptions = {},
    ): boolean {
        if (!this.canPlay()) return false;
        if (this.reducedMotion && id === "tick") return false;
        try {
            const volume = clamp(options.volume ?? 1, 0, 2);
            const c: VoiceCtx = {
                start: this.baseStart(options.delayMs ?? 0),
                gain: Math.max(0.0001, volume),
                pan: 0,
            };
            if (samplesAllowedForSfx(this.sampleMode)) {
                this.ensurePreload();
                const key = SKULL_KING_LEGACY_SAMPLE_KEYS[id];
                if (key) {
                    if (this.peekSample(key)) {
                        if (
                            this.playSample(key, {
                                start: c.start,
                                gain: volume,
                                pan: 0,
                                bus: this.sfxBus,
                                reverb: 0.16,
                            })
                        ) {
                            return true;
                        }
                    } else {
                        void this.loadSample(key);
                    }
                }
            }
            switch (id) {
                case "card":
                    return this.playFallback(c);
                case "flip":
                    return this.playFlip(c);
                case "win":
                    return this.playWinChime(c);
                case "turn":
                    return this.playTurn(c);
                case "tick":
                    return this.playTick(c, options.seconds);
                case "kraken":
                    return this.playKraken(c);
                case "whale":
                    return this.playWhale(c);
                case "skull":
                    return this.playSkullKing(c);
                case "deal":
                    return this.playDealRiffle(c);
                case "land":
                    return this.playCardLanding(c);
                case "collect":
                    return this.playCollectSelf(c);
                case "bid-win":
                    return this.playBidWin(c, options.points ?? 0);
                case "bid-lose":
                    return this.playBidLose(c);
                default:
                    return false;
            }
        } catch {
            return false;
        }
    }

    private playDealRiffle(c: VoiceCtx): boolean {
        let ok = false;
        const cards = 14;
        let cursor = 0;
        for (let index = 0; index < cards; index += 1) {
            const progress = index / (cards - 1);
            const interval = 0.046 - progress * 0.024;
            const jitter = (this.rng() - 0.5) * 0.008;
            if (index > 0) cursor += Math.max(0.012, interval + jitter);
            const freq = 2100 + this.rng() * 1300 + progress * 500;
            const duration = 0.024 + this.rng() * 0.014;
            const gain = 0.04 + this.rng() * 0.028;
            ok =
                this.vNoise(c, {
                    kind: "white",
                    duration,
                    delay: cursor,
                    gain,
                    attack: 0.002,
                    filter: { type: "bandpass", freq, q: 1.3 },
                    pan: (this.rng() - 0.5) * 0.22,
                    reverb: 0.08,
                }) || ok;
        }
        const tail = cursor + 0.05;
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.07,
                delay: tail,
                gain: 0.1,
                attack: 0.004,
                filter: { type: "lowpass", freq: 900, q: 0.6 },
                reverb: 0.12,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 190,
                endFreq: 130,
                duration: 0.09,
                delay: tail,
                gain: 0.11,
                attack: 0.004,
                reverb: 0.1,
            }) || ok;
        return ok;
    }

    private playCardLanding(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.04,
                gain: 0.1,
                filter: { type: "bandpass", freq: 1200, q: 1 },
                reverb: 0.1,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 220,
                endFreq: 150,
                duration: 0.08,
                gain: 0.14,
                attack: 0.003,
                reverb: 0.1,
            }) || ok;
        return ok;
    }

    private playFlip(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.12,
                gain: 0.07,
                attack: 0.012,
                filter: { type: "bandpass", freq: 1400, endFreq: 3200, q: 1.1 },
                reverb: 0.14,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 1100,
                duration: 0.1,
                delay: 0.06,
                gain: 0.06,
                attack: 0.004,
                reverb: 0.2,
            }) || ok;
        return ok;
    }

    private playBidReveal(c: VoiceCtx): boolean {
        let ok = this.playFlip(c);
        // Petit coup de tampon.
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 108,
                endFreq: 78,
                duration: 0.14,
                delay: 0.09,
                gain: 0.33,
                attack: 0.003,
                reverb: 0.22,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "brown",
                duration: 0.08,
                delay: 0.09,
                gain: 0.17,
                filter: { type: "lowpass", freq: 500, q: 0.7 },
                reverb: 0.2,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 220,
                duration: 0.05,
                delay: 0.09,
                gain: 0.075,
                attack: 0.003,
                reverb: 0.18,
            }) || ok;
        return ok;
    }

    private playBidWin(c: VoiceCtx, points: number): boolean {
        const big = Number.isFinite(points) && points >= 30;
        let ok = this.coinCascade(c, big ? 8 : 5, 0.02, big ? 0.04 : 0.055);
        const notes = big
            ? [392, 523.25, 659.25, 783.99]
            : [440, 587.33];
        for (let index = 0; index < notes.length; index += 1) {
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq: notes[index] ?? 440,
                    duration: big ? 0.5 : 0.36,
                    delay: 0.02 + index * (big ? 0.08 : 0.14),
                    gain: big ? 0.1 : 0.12,
                    attack: 0.02,
                    release: 0.12,
                    filter: { type: "lowpass", freq: 1800, q: 0.6 },
                    reverb: 0.36,
                }) || ok;
        }
        if (big) {
            ok =
                this.vTone(c, {
                    type: "sawtooth",
                    freq: 293.66,
                    duration: 0.7,
                    delay: 0.04,
                    gain: 0.045,
                    attack: 0.08,
                    release: 0.2,
                    filter: { type: "lowpass", freq: 860, q: 1 },
                    reverb: 0.4,
                }) || ok;
        }
        return ok;
    }

    private playBidLose(c: VoiceCtx): boolean {
        let ok = false;
        // Cor grave descendant + bois.
        ok =
            this.vTone(c, {
                type: "sawtooth",
                freq: 196,
                endFreq: 147,
                duration: 0.35,
                gain: 0.23,
                attack: 0.03,
                release: 0.1,
                filter: { type: "lowpass", freq: 420, q: 0.9 },
                reverb: 0.26,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sawtooth",
                freq: 185,
                endFreq: 139,
                duration: 0.35,
                gain: 0.1,
                attack: 0.035,
                detune: -8,
                filter: { type: "lowpass", freq: 400, q: 0.8 },
                reverb: 0.24,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sawtooth",
                freq: 147,
                endFreq: 110,
                duration: 0.4,
                delay: 0.26,
                gain: 0.19,
                attack: 0.03,
                release: 0.12,
                filter: { type: "lowpass", freq: 380, q: 0.9 },
                reverb: 0.26,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 120,
                endFreq: 80,
                duration: 0.12,
                delay: 0.05,
                gain: 0.19,
                attack: 0.003,
                reverb: 0.2,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "brown",
                duration: 0.07,
                delay: 0.05,
                gain: 0.1,
                filter: { type: "lowpass", freq: 420, q: 0.7 },
                reverb: 0.18,
            }) || ok;
        return ok;
    }

    private playCollectSelf(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.3,
                gain: 0.1,
                attack: 0.08,
                release: 0.1,
                filter: { type: "bandpass", freq: 500, endFreq: 1500, q: 0.9 },
                reverb: 0.24,
            }) || ok;
        ok = this.coinCascade(c, 6, 0.1, 0.04);
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 293.66,
                duration: 0.3,
                delay: 0.1,
                gain: 0.075,
                attack: 0.03,
                release: 0.1,
                reverb: 0.3,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 440,
                duration: 0.3,
                delay: 0.13,
                gain: 0.065,
                attack: 0.03,
                release: 0.1,
                reverb: 0.3,
            }) || ok;
        return ok;
    }

    private playCollectOther(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vNoise(c, {
                kind: "pink",
                duration: 0.28,
                gain: 0.065,
                attack: 0.07,
                release: 0.1,
                filter: { type: "bandpass", freq: 500, endFreq: 1200, q: 0.9 },
                reverb: 0.25,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 660,
                duration: 0.2,
                delay: 0.1,
                gain: 0.04,
                attack: 0.01,
                reverb: 0.28,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 880,
                duration: 0.16,
                delay: 0.15,
                gain: 0.025,
                attack: 0.01,
                reverb: 0.28,
            }) || ok;
        return ok;
    }

    private playWinChime(c: VoiceCtx): boolean {
        let ok = false;
        const notes: readonly [number, number, number][] = [
            [523.25, 0, 0.3],
            [659.25, 0.09, 0.32],
            [783.99, 0.18, 0.42],
        ];
        for (const [freq, delay, duration] of notes) {
            ok =
                this.vTone(c, {
                    type: "sine",
                    freq,
                    duration,
                    delay,
                    gain: 0.12,
                    attack: 0.012,
                    release: 0.12,
                    reverb: 0.36,
                }) || ok;
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq: freq / 2,
                    duration,
                    delay,
                    gain: 0.045,
                    attack: 0.015,
                    reverb: 0.34,
                }) || ok;
        }
        ok = this.coinCascade(c, 4, 0.08, 0.055);
        return ok;
    }

    private playTurn(c: VoiceCtx): boolean {
        let ok = false;
        // Cloche de navire discrète + cor doux.
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 659.25,
                duration: 0.55,
                gain: 0.15,
                attack: 0.004,
                reverb: 0.45,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 1318.5,
                duration: 0.35,
                gain: 0.065,
                attack: 0.004,
                reverb: 0.42,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 1975.5,
                duration: 0.22,
                gain: 0.028,
                attack: 0.004,
                reverb: 0.38,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 196,
                duration: 0.4,
                delay: 0.04,
                gain: 0.075,
                attack: 0.05,
                release: 0.12,
                filter: { type: "lowpass", freq: 520, q: 0.8 },
                reverb: 0.35,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 293.66,
                duration: 0.38,
                delay: 0.05,
                gain: 0.055,
                attack: 0.05,
                release: 0.12,
                filter: { type: "lowpass", freq: 560, q: 0.8 },
                reverb: 0.35,
            }) || ok;
        return ok;
    }

    private playTick(c: VoiceCtx, seconds?: number): boolean {
        if (this.reducedMotion) return false;
        const urgent =
            typeof seconds === "number" && Number.isFinite(seconds) && seconds <= 3;
        const freq = urgent ? 780 : 920;
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sine",
                freq,
                endFreq: freq * 0.92,
                duration: 0.055,
                gain: urgent ? 0.15 : 0.1,
                attack: 0.002,
                reverb: 0.08,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.018,
                gain: 0.035,
                filter: { type: "bandpass", freq: 1900, q: 1.4 },
                reverb: 0.06,
            }) || ok;
        if (urgent) {
            ok =
                this.vTone(c, {
                    type: "sine",
                    freq: freq * 0.82,
                    duration: 0.045,
                    delay: 0.05,
                    gain: 0.06,
                    attack: 0.002,
                    reverb: 0.08,
                }) || ok;
        }
        return ok;
    }

    private playAbility(c: VoiceCtx): boolean {
        const notes = [392, 493.88, 587.33, 783.99];
        let ok = false;
        for (let index = 0; index < notes.length; index += 1) {
            ok =
                this.vTone(c, {
                    type: index % 2 === 0 ? "triangle" : "sine",
                    freq: notes[index] ?? 392,
                    duration: 0.26,
                    delay: index * 0.06,
                    gain: 0.095,
                    attack: 0.015,
                    reverb: 0.45,
                }) || ok;
        }
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.25,
                delay: 0.03,
                gain: 0.035,
                attack: 0.08,
                filter: { type: "bandpass", freq: 2400, q: 0.9 },
                reverb: 0.42,
            }) || ok;
        return ok;
    }

    private playPower(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sine",
                freq: 110,
                endFreq: 70,
                duration: 0.2,
                gain: 0.32,
                attack: 0.004,
                reverb: 0.3,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "triangle",
                freq: 523.25,
                endFreq: 783.99,
                duration: 0.25,
                delay: 0.03,
                gain: 0.1,
                attack: 0.02,
                reverb: 0.38,
            }) || ok;
        ok =
            this.vNoise(c, {
                kind: "white",
                duration: 0.12,
                delay: 0.02,
                gain: 0.045,
                filter: { type: "bandpass", freq: 1500, q: 1 },
                reverb: 0.3,
            }) || ok;
        return ok;
    }

    private playScore(c: VoiceCtx, big: boolean): boolean {
        let ok = false;
        const ticks = big ? 6 : 3;
        for (let index = 0; index < ticks; index += 1) {
            ok =
                this.vTone(c, {
                    type: "sine",
                    freq: 880,
                    endFreq: 760,
                    duration: 0.04,
                    delay: index * 0.07,
                    gain: 0.085,
                    attack: 0.002,
                    reverb: 0.12,
                }) || ok;
            ok =
                this.vNoise(c, {
                    kind: "white",
                    duration: 0.018,
                    delay: index * 0.07,
                    gain: 0.028,
                    filter: { type: "bandpass", freq: 1600, q: 1.5 },
                    reverb: 0.1,
                }) || ok;
        }
        const coinsStart = ticks * 0.07 + 0.04;
        ok = this.coinCascade(c, big ? 9 : 4, coinsStart, 0.045) || ok;
        if (big) {
            const chord = [392, 523.25, 659.25, 783.99];
            for (let index = 0; index < chord.length; index += 1) {
                ok =
                    this.vTone(c, {
                        type: "triangle",
                        freq: chord[index] ?? 392,
                        duration: 0.45,
                        delay: coinsStart + 0.12 + index * 0.07,
                        gain: 0.08,
                        attack: 0.025,
                        release: 0.14,
                        filter: { type: "lowpass", freq: 1800, q: 0.6 },
                        reverb: 0.42,
                    }) || ok;
            }
        }
        return ok;
    }

    private playGameWin(c: VoiceCtx): boolean {
        let ok = false;
        const notes = [293.66, 369.99, 440, 587.33];
        for (let index = 0; index < notes.length; index += 1) {
            const freq = notes[index] ?? 293.66;
            const delay = index * 0.11;
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq,
                    duration: 0.55,
                    delay,
                    gain: 0.12,
                    attack: 0.025,
                    release: 0.14,
                    reverb: 0.45,
                }) || ok;
            ok =
                this.vTone(c, {
                    type: "sawtooth",
                    freq,
                    duration: 0.45,
                    delay,
                    gain: 0.045,
                    attack: 0.03,
                    filter: { type: "lowpass", freq: 1500, q: 0.8 },
                    reverb: 0.4,
                }) || ok;
        }
        for (const freq of [293.66, 440, 587.33, 739.99]) {
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq,
                    duration: 1,
                    delay: 0.5,
                    gain: 0.065,
                    attack: 0.05,
                    release: 0.25,
                    reverb: 0.5,
                }) || ok;
        }
        for (const delay of [0.46, 0.55, 0.64]) {
            ok =
                this.vNoise(c, {
                    kind: "pink",
                    duration: 0.12,
                    delay,
                    gain: 0.032,
                    attack: 0.02,
                    filter: { type: "bandpass", freq: 1800, q: 0.8 },
                    reverb: 0.35,
                }) || ok;
        }
        ok = this.coinCascade(c, 6, 0.5, 0.05);
        return ok;
    }

    private playGameLose(c: VoiceCtx): boolean {
        let ok = false;
        ok =
            this.vTone(c, {
                type: "sawtooth",
                freq: 349.23,
                endFreq: 293.66,
                duration: 0.5,
                gain: 0.13,
                attack: 0.04,
                release: 0.16,
                filter: { type: "lowpass", freq: 650, q: 0.8 },
                reverb: 0.42,
            }) || ok;
        ok =
            this.vTone(c, {
                type: "sawtooth",
                freq: 293.66,
                endFreq: 220,
                duration: 0.65,
                delay: 0.35,
                gain: 0.12,
                attack: 0.04,
                release: 0.2,
                filter: { type: "lowpass", freq: 600, q: 0.8 },
                reverb: 0.42,
            }) || ok;
        for (const freq of [220, 261.63, 329.63]) {
            ok =
                this.vTone(c, {
                    type: "triangle",
                    freq,
                    duration: 0.9,
                    delay: 0.65,
                    gain: 0.05,
                    attack: 0.08,
                    release: 0.3,
                    reverb: 0.45,
                }) || ok;
        }
        return ok;
    }
}

const DIRECTOR_CACHE = new WeakMap<object, SkullKingAudioDirectorImpl>();

/** Vrai si le contexte expose les nœuds nécessaires au directeur riche. */
export function supportsRichSkullKingAudio(ctx: unknown): boolean {
    if (!ctx || typeof ctx !== "object") return false;
    const candidate = ctx as Partial<Record<string, unknown>>;
    return (
        typeof candidate.createOscillator === "function" &&
        typeof candidate.createGain === "function" &&
        typeof candidate.createBiquadFilter === "function" &&
        typeof candidate.createStereoPanner === "function" &&
        typeof candidate.createConvolver === "function" &&
        typeof candidate.createBuffer === "function" &&
        typeof candidate.createBufferSource === "function" &&
        typeof candidate.createDynamicsCompressor === "function"
    );
}

/**
 * Obtient (ou crée) le directeur partagé pour un contexte Web Audio.
 * Retourne `null` si le contexte est trop pauvre ou si un nœud refuse de se créer.
 */
export function getSkullKingAudioDirector(
    ctx: AudioContext | null | undefined,
    options: SkullKingAudioDirectorOptions = {},
): SkullKingAudioDirector | null {
    if (!ctx || !supportsRichSkullKingAudio(ctx)) return null;
    const existing = DIRECTOR_CACHE.get(ctx as unknown as object);
    if (existing) {
        if (options.muted !== undefined) existing.setMuted(options.muted);
        if (options.reducedMotion !== undefined) existing.setReducedMotion(options.reducedMotion);
        if (options.samples !== undefined) existing.setSampleMode(options.samples);
        if (options.quality !== undefined) existing.setQuality(options.quality);
        return existing;
    }
    try {
        const director = new SkullKingAudioDirectorImpl(ctx, options);
        DIRECTOR_CACHE.set(ctx as unknown as object, director);
        return director;
    } catch {
        return null;
    }
}

/** Retire le directeur partagé (fermeture de contexte / démontage). */
export function releaseSkullKingAudioDirector(ctx: AudioContext | null | undefined): void {
    if (!ctx) return;
    const key = ctx as unknown as object;
    const existing = DIRECTOR_CACHE.get(key);
    if (!existing) return;
    DIRECTOR_CACHE.delete(key);
    try {
        existing.dispose();
    } catch {
        // Déjà libéré.
    }
}

