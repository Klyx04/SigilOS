/**
 * Sons courts du Chouque : descripteurs purs (synthèse Web Audio côté
 * client) et préférence de coupure persistée. Aucun fichier audio externe.
 * Le directeur procédural (`audio-director.ts`) enrichit la lecture quand le
 * contexte expose le graphe complet ; les descripteurs historiques restent la
 * source de vérité rétrocompatible (et le repli pour les contextes pauvres).
 */

import {
    getSkullKingAudioDirector,
    supportsRichSkullKingAudio,
} from "./audio-director";

export type SkullKingSoundId =
    | "card"
    | "flip"
    | "win"
    | "turn"
    | "tick"
    | "kraken"
    | "whale"
    | "skull"
    | "deal"
    | "land"
    | "collect"
    | "bid-win"
    | "bid-lose";

export interface SkullKingSoundTone {
    freq: number;
    endFreq?: number;
    durationMs: number;
    delayMs: number;
    type: OscillatorType;
    gain: number;
}

/**
 * Catalogue historique (8 sons) conservé tel quel pour rétrocompatibilité.
 * Les nouveaux sons sont listés dans `SKULL_KING_EXTENDED_SOUND_IDS`.
 */
export const SKULL_KING_SOUND_IDS: readonly SkullKingSoundId[] = [
    "card",
    "flip",
    "win",
    "turn",
    "tick",
    "kraken",
    "whale",
    "skull",
] as const;

export const SKULL_KING_EXTENDED_SOUND_IDS: readonly SkullKingSoundId[] = [
    "deal",
    "land",
    "collect",
    "bid-win",
    "bid-lose",
] as const;

export const SKULL_KING_ALL_SOUND_IDS: readonly SkullKingSoundId[] = [
    ...SKULL_KING_SOUND_IDS,
    ...SKULL_KING_EXTENDED_SOUND_IDS,
] as const;

export const SKULL_KING_SOUNDS: Record<SkullKingSoundId, readonly SkullKingSoundTone[]> = {
    card: [{ freq: 540, endFreq: 360, durationMs: 70, delayMs: 0, type: "triangle", gain: 0.12 }],
    flip: [
        { freq: 760, endFreq: 1_120, durationMs: 90, delayMs: 0, type: "square", gain: 0.05 },
        { freq: 920, durationMs: 130, delayMs: 70, type: "sine", gain: 0.08 },
    ],
    win: [
        { freq: 523, durationMs: 130, delayMs: 0, type: "sine", gain: 0.12 },
        { freq: 659, durationMs: 140, delayMs: 95, type: "sine", gain: 0.12 },
        { freq: 784, durationMs: 180, delayMs: 190, type: "sine", gain: 0.14 },
    ],
    turn: [
        { freq: 880, durationMs: 110, delayMs: 0, type: "sine", gain: 0.11 },
        { freq: 1_175, durationMs: 160, delayMs: 105, type: "sine", gain: 0.1 },
    ],
    tick: [{ freq: 740, durationMs: 55, delayMs: 0, type: "square", gain: 0.06 }],
    kraken: [
        { freq: 120, endFreq: 48, durationMs: 520, delayMs: 0, type: "sawtooth", gain: 0.12 },
        { freq: 72, endFreq: 38, durationMs: 460, delayMs: 0, type: "sine", gain: 0.16 },
    ],
    whale: [
        { freq: 240, endFreq: 150, durationMs: 560, delayMs: 0, type: "sine", gain: 0.14 },
        { freq: 340, endFreq: 210, durationMs: 500, delayMs: 0, type: "triangle", gain: 0.06 },
    ],
    skull: [
        { freq: 196, durationMs: 520, delayMs: 0, type: "triangle", gain: 0.09 },
        { freq: 233, durationMs: 520, delayMs: 0, type: "triangle", gain: 0.07 },
        { freq: 294, durationMs: 520, delayMs: 35, type: "sawtooth", gain: 0.05 },
    ],
    deal: [
        { freq: 320, endFreq: 240, durationMs: 38, delayMs: 0, type: "triangle", gain: 0.06 },
        { freq: 410, endFreq: 300, durationMs: 38, delayMs: 24, type: "triangle", gain: 0.055 },
        { freq: 500, endFreq: 360, durationMs: 42, delayMs: 48, type: "triangle", gain: 0.05 },
        { freq: 360, endFreq: 250, durationMs: 46, delayMs: 74, type: "sine", gain: 0.035 },
    ],
    land: [
        { freq: 210, endFreq: 110, durationMs: 85, delayMs: 0, type: "sine", gain: 0.11 },
        { freq: 360, endFreq: 220, durationMs: 55, delayMs: 0, type: "triangle", gain: 0.045 },
    ],
    collect: [
        { freq: 260, endFreq: 620, durationMs: 110, delayMs: 0, type: "triangle", gain: 0.055 },
        { freq: 620, endFreq: 880, durationMs: 90, delayMs: 75, type: "sine", gain: 0.05 },
    ],
    "bid-win": [
        { freq: 587, durationMs: 140, delayMs: 0, type: "sine", gain: 0.1 },
        { freq: 880, durationMs: 170, delayMs: 110, type: "sine", gain: 0.11 },
    ],
    "bid-lose": [
        { freq: 349, endFreq: 277, durationMs: 180, delayMs: 0, type: "triangle", gain: 0.09 },
        { freq: 233, endFreq: 175, durationMs: 220, delayMs: 140, type: "sine", gain: 0.085 },
    ],
};

/** Volume maître appliqué à chaque tonalité pour éviter la saturation. */
export const SKULL_KING_MASTER_GAIN = 0.8;

export const SKULL_KING_SOUND_STORAGE_KEY = "sigilos.skull-king.muted";

export interface SkullKingSoundStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

function defaultStorage(): SkullKingSoundStorage | null {
    if (typeof window === "undefined") return null;
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

/** Coupure persistée : `true` = muet. Par défaut les sons sont actifs. */
export function readSkullKingSoundMuted(storage?: SkullKingSoundStorage | null): boolean {
    const store = storage === undefined ? defaultStorage() : storage;
    if (!store) return false;
    try {
        return store.getItem(SKULL_KING_SOUND_STORAGE_KEY) === "1";
    } catch {
        return false;
    }
}

export function writeSkullKingSoundMuted(
    muted: boolean,
    storage?: SkullKingSoundStorage | null,
): void {
    const store = storage === undefined ? defaultStorage() : storage;
    if (!store) return;
    try {
        store.setItem(SKULL_KING_SOUND_STORAGE_KEY, muted ? "1" : "0");
    } catch {
        // Stockage indisponible : la préférence reste en mémoire pour la session.
    }
}

export interface SkullKingSoundPlaybackOptions {
    volume?: number;
    delayMs?: number;
    now?: number;
    /** Secondes restantes du chrono : intensifie doucement le tick sous 3 s. */
    seconds?: number;
    /** Points/plis gagnés : module l'accord des sons de réussite. */
    points?: number;
    /** Adoucit les sons et supprime les boucles en animations réduites. */
    reducedMotion?: boolean;
}

type SkullKingAudioCtor = typeof AudioContext;

export interface SkullKingAudioScope {
    AudioContext?: SkullKingAudioCtor;
    webkitAudioContext?: SkullKingAudioCtor;
}

/** Résout le constructeur Web Audio disponible (standard ou préfixé WebKit). */
export function resolveSkullKingAudioContextCtor(
    scope: SkullKingAudioScope | null | undefined,
): SkullKingAudioCtor | null {
    if (!scope) return null;
    return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

/** Crée un contexte audio uniquement si le navigateur le permet ; sinon `null`. */
export function createSkullKingAudioContext(
    scope?: SkullKingAudioScope | null,
): AudioContext | null {
    const source =
        scope === undefined
            ? typeof window !== "undefined"
                ? (window as unknown as SkullKingAudioScope)
                : null
            : scope;
    const Ctor = resolveSkullKingAudioContextCtor(source);
    if (!Ctor) return null;
    try {
        return new Ctor();
    } catch {
        return null;
    }
}

/** Reprend un contexte suspendu après geste utilisateur, sans jamais échouer bruyamment. */
export function resumeSkullKingAudioContext(
    ctx: Pick<AudioContext, "state" | "resume"> | null | undefined,
): boolean {
    if (!ctx) return false;
    try {
        if (ctx.state === "closed") return false;
        if (ctx.state === "suspended" && typeof ctx.resume === "function") {
            void Promise.resolve(ctx.resume()).catch(() => undefined);
        }
        return true;
    } catch {
        return false;
    }
}

function clampVolume(volume: number | undefined): number {
    if (volume === undefined || !Number.isFinite(volume)) return 1;
    return Math.min(1, Math.max(0, volume));
}

/**
 * Planifie des tonalités synthétisées sur un contexte Web Audio. Retourne le
 * nombre de tonalités effectivement programmées. Chaque tonalité est isolée :
 * un nœud refusé n'empêche pas les suivants.
 */
export function playSkullKingTones(
    ctx: Pick<AudioContext, "currentTime" | "createOscillator" | "createGain" | "destination">,
    tones: readonly SkullKingSoundTone[],
    options: SkullKingSoundPlaybackOptions = {},
): number {
    const volume = clampVolume(options.volume) * SKULL_KING_MASTER_GAIN;
    if (volume <= 0 || tones.length === 0) return 0;
    const delayMs = Number.isFinite(options.delayMs) ? Math.max(0, options.delayMs ?? 0) : 0;
    const baseTime = (options.now ?? ctx.currentTime) + delayMs / 1000;
    let scheduled = 0;
    for (const tone of tones) {
        if (
            !Number.isFinite(tone.freq) ||
            tone.freq <= 0 ||
            !Number.isFinite(tone.durationMs) ||
            tone.durationMs <= 0 ||
            !Number.isFinite(tone.delayMs) ||
            tone.delayMs < 0 ||
            !Number.isFinite(tone.gain) ||
            tone.gain <= 0
        ) {
            continue;
        }
        try {
            const start = baseTime + tone.delayMs / 1000;
            const end = start + tone.durationMs / 1000;
            const oscillator = ctx.createOscillator();
            const gain = ctx.createGain();
            oscillator.type = tone.type;
            oscillator.frequency.setValueAtTime(Math.max(1, tone.freq), start);
            if (
                tone.endFreq !== undefined &&
                Number.isFinite(tone.endFreq) &&
                tone.endFreq > 0
            ) {
                oscillator.frequency.exponentialRampToValueAtTime(
                    Math.max(1, tone.endFreq),
                    end,
                );
            }
            const peak = Math.max(0.0001, Math.min(1, tone.gain) * volume);
            gain.gain.setValueAtTime(peak, start);
            gain.gain.exponentialRampToValueAtTime(0.0001, end);
            oscillator.connect(gain);
            gain.connect(ctx.destination);
            oscillator.start(start);
            oscillator.stop(end + 0.01);
            scheduled += 1;
        } catch {
            // Nœud audio refusé : les autres tonalités restent indépendantes.
        }
    }
    return scheduled;
}

/**
 * Joue un son du catalogue ; silencieux si le contexte est absent ou en échec.
 * Si le contexte expose le graphe riche, la lecture passe par le directeur
 * procédural ; sinon les tonalités historiques sont jouées directement.
 */
export function playSkullKingSound(
    ctx: Pick<
        AudioContext,
        "currentTime" | "createOscillator" | "createGain" | "destination"
    > | null | undefined,
    id: SkullKingSoundId,
    options: SkullKingSoundPlaybackOptions = {},
): boolean {
    if (!ctx) return false;
    const tones = SKULL_KING_SOUNDS[id];
    if (!tones) return false;
    try {
        if (supportsRichSkullKingAudio(ctx)) {
            const director = getSkullKingAudioDirector(ctx as unknown as AudioContext, {
                reducedMotion: options.reducedMotion,
                samples: "all",
            });
            if (director) {
                return director.playLegacy(id, {
                    ...options,
                    volume: clampVolume(options.volume),
                });
            }
        }
        return playSkullKingTones(ctx, tones, options) > 0;
    } catch {
        return false;
    }
}

export const SKULL_KING_TICK_MAX_SECONDS = 5;

/**
 * Décide si le tick des dernières secondes doit être joué : borné aux 5
 * dernières secondes, une seule fois par seconde, coupé en animations
 * réduites, en sourdine ou quand l'onglet est masqué.
 */
export function shouldPlaySkullKingTick(params: {
    seconds: number;
    lastTickSecond: number | null;
    reducedMotion?: boolean;
    muted?: boolean;
    hidden?: boolean;
}): boolean {
    if (params.muted || params.hidden || params.reducedMotion) return false;
    if (!Number.isFinite(params.seconds)) return false;
    if (params.seconds <= 0 || params.seconds > SKULL_KING_TICK_MAX_SECONDS) return false;
    return params.lastTickSecond !== params.seconds;
}
