/**
 * Sons courts du Roi des Crânes : descripteurs purs (synthèse Web Audio côté
 * client) et préférence de coupure persistée. Aucun fichier audio externe.
 */

export type SkullKingSoundId =
    | "card"
    | "flip"
    | "win"
    | "turn"
    | "tick"
    | "kraken"
    | "whale"
    | "skull";

export interface SkullKingSoundTone {
    freq: number;
    endFreq?: number;
    durationMs: number;
    delayMs: number;
    type: OscillatorType;
    gain: number;
}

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
};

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
