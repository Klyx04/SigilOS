/**
 * Skull King — RNG injectable déterministe.
 * Aucune source aléatoire globale : le serveur injectera crypto.randomInt,
 * les tests un PRNG seedé. Fisher-Yates n'utilise que le RNG fourni.
 */

export interface Rng {
    /** Entier uniforme dans [0, maxExclusive). */
    nextInt(maxExclusive: number): number;
}

export type RngFn = () => number;
export type RngInput = Rng | RngFn;

export class SkullKingRngError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "SkullKingRngError";
    }
}

function assertMax(maxExclusive: number): void {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
        throw new SkullKingRngError(`Borne RNG invalide : ${String(maxExclusive)} (entier > 0 attendu).`);
    }
}

/** Hash 32 bits (xmur3) pour transformer une graine texte en état PRNG. */
function seedState(seed: number | string): number {
    const text = typeof seed === "number" ? `n:${seed}` : `s:${seed}`;
    let h = 1779033703 ^ text.length;
    for (let i = 0; i < text.length; i++) {
        h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
        h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
}

/**
 * PRNG seedé (mulberry32) : séquence reproductible entre plateformes.
 * La graine accepte un nombre ou une chaîne.
 */
export function createSeededRng(seed: number | string): Rng {
    if (typeof seed === "number" && !Number.isFinite(seed)) {
        throw new SkullKingRngError("Graine RNG invalide : nombre fini attendu.");
    }
    let state = seedState(seed);
    return {
        nextInt(maxExclusive: number): number {
            assertMax(maxExclusive);
            state = (state + 0x6d2b79f5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            return Math.floor(value * maxExclusive);
        },
    };
}

/** Adapte une fonction `() => [0,1)` en Rng contrôlé. */
export function rngFromFn(fn: RngFn): Rng {
    if (typeof fn !== "function") {
        throw new SkullKingRngError("RNG invalide : fonction ou objet { nextInt } attendu.");
    }
    return {
        nextInt(maxExclusive: number): number {
            assertMax(maxExclusive);
            const raw = fn();
            if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw >= 1) {
                throw new SkullKingRngError("RNG invalide : la fonction doit retourner un nombre dans [0, 1).");
            }
            const value = Math.floor(raw * maxExclusive);
            if (value < 0 || value >= maxExclusive) {
                throw new SkullKingRngError("RNG invalide : tirage hors bornes.");
            }
            return value;
        },
    };
}

/** Normalise une entrée RNG (objet `nextInt` ou fonction) en Rng contrôlé. */
export function normalizeRng(input: RngInput): Rng {
    if (input && typeof input === "object" && typeof input.nextInt === "function") {
        return {
            nextInt(maxExclusive: number): number {
                assertMax(maxExclusive);
                const value = input.nextInt(maxExclusive);
                if (!Number.isInteger(value) || value < 0 || value >= maxExclusive) {
                    throw new SkullKingRngError(
                        `RNG invalide : nextInt(${maxExclusive}) a retourné ${String(value)}.`,
                    );
                }
                return value;
            },
        };
    }
    if (typeof input === "function") {
        return rngFromFn(input);
    }
    throw new SkullKingRngError("RNG manquant : objet { nextInt } ou fonction requis.");
}

/** Fisher-Yates (copie, sans mutation) alimenté exclusivement par le RNG injecté. */
export function shuffle<T>(items: readonly T[], rng: RngInput): T[] {
    const source = normalizeRng(rng);
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = source.nextInt(i + 1);
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
    }
    return copy;
}

/** Tir uniforme dans une liste non vide via le RNG injecté. */
export function pickOne<T>(items: readonly T[], rng: RngInput): T {
    if (!items || items.length === 0) {
        throw new SkullKingRngError("Tirage impossible sur une liste vide.");
    }
    const source = normalizeRng(rng);
    return items[source.nextInt(items.length)];
}
