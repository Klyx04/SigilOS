/**
 * Cues audio purs du Chouque (lot v5-anim) : types, priorités, bornes et
 * calcul des instants de démarrage Web Audio. Aucun Web Audio ni DOM ici :
 * les timestamps sont planifiés à partir de l'horloge du contexte
 * (`currentTime`) et de la latence de sortie compensée, jamais d'un minuteur
 * React approximatif.
 */

export type SkullKingAudioCueType =
    | "deal-whoosh"
    | "deal-land"
    | "bet-flip"
    | "bet-reveal"
    | "turn"
    | "turn-self"
    | "play-whoosh"
    | "play-land"
    | "collect-self"
    | "collect-other"
    | "collect-destroyed"
    | "collect-discarded"
    | "score"
    | "score-big"
    | "round-clear"
    | "round-end"
    | "leader-marker"
    | "effect-kraken"
    | "effect-whale"
    | "effect-skull"
    | "effect-cannon"
    | "effect-mermaid"
    | "effect-tigress"
    | "effect-capture"
    | "effect-loot"
    | "effect-wild15"
    | "ability"
    | "power"
    | "tick"
    | "think"
    | "game-win"
    | "game-lose";

export const SKULL_KING_AUDIO_CUE_TYPES: readonly SkullKingAudioCueType[] = [
    "deal-whoosh",
    "deal-land",
    "bet-flip",
    "bet-reveal",
    "turn",
    "turn-self",
    "play-whoosh",
    "play-land",
    "collect-self",
    "collect-other",
    "collect-destroyed",
    "collect-discarded",
    "score",
    "score-big",
    "round-clear",
    "round-end",
    "leader-marker",
    "effect-kraken",
    "effect-whale",
    "effect-skull",
    "effect-cannon",
    "effect-mermaid",
    "effect-tigress",
    "effect-capture",
    "effect-loot",
    "effect-wild15",
    "ability",
    "power",
    "tick",
    "think",
    "game-win",
    "game-lose",
] as const;

export type SkullKingCuePriority = "low" | "normal" | "high" | "critical";

export const SKULL_KING_CUE_PRIORITY: Readonly<Record<SkullKingAudioCueType, SkullKingCuePriority>> = {
    "deal-whoosh": "normal",
    "deal-land": "low",
    "bet-flip": "normal",
    "bet-reveal": "high",
    turn: "high",
    "turn-self": "critical",
    "play-whoosh": "high",
    "play-land": "high",
    "collect-self": "high",
    "collect-other": "normal",
    "collect-destroyed": "high",
    "collect-discarded": "normal",
    score: "normal",
    "score-big": "high",
    "round-clear": "high",
    "round-end": "high",
    "leader-marker": "low",
    "effect-kraken": "critical",
    "effect-whale": "critical",
    "effect-skull": "critical",
    "effect-cannon": "critical",
    "effect-mermaid": "high",
    "effect-tigress": "high",
    "effect-capture": "critical",
    "effect-loot": "normal",
    "effect-wild15": "high",
    ability: "normal",
    power: "high",
    tick: "high",
    think: "low",
    "game-win": "critical",
    "game-lose": "critical",
};

export const SKULL_KING_CUE_PRIORITY_RANK: Readonly<Record<SkullKingCuePriority, number>> = {
    low: 0,
    normal: 1,
    high: 2,
    critical: 3,
};

export interface SkullKingAudioCue {
    /** Identifiant unique de cue (anti-doublon, ex. `deal-land:3:2:1:0`). */
    readonly id: string;
    readonly type: SkullKingAudioCueType;
    /** Décalage (ms) depuis l'instant courant ; planifié sur `currentTime`. */
    readonly atMs?: number;
    readonly seat?: number | null;
    readonly selfSeat?: number | null;
    readonly playerCount?: number | null;
    readonly isBot?: boolean;
    readonly cardId?: string | null;
    /** Secondes restantes du chrono (tick sous 5 s). */
    readonly seconds?: number;
    /** Points/butin associés au cue (score, pari). */
    readonly points?: number;
    /** Intensité normalisée 0..1 (volume relatif, effets). */
    readonly intensity?: number;
    readonly volume?: number;
    readonly priority?: SkullKingCuePriority;
}

export interface SkullKingCueOptions {
    /** Compensation de latence de sortie (ms), prioritaire sur l'auto-détection. */
    readonly latencyMs?: number;
    /** Décalage global optionnel (ms) pour caler l'horloge visuelle/audio. */
    readonly offsetMs?: number;
}

export interface SkullKingCueStats {
    readonly accepted: number;
    readonly dropped: number;
    readonly duplicates: number;
    readonly active: number;
}

export const SKULL_KING_CUE_LOOKAHEAD_MS = 4_500;
export const SKULL_KING_CUE_LATENCY_MAX_MS = 250;
export const SKULL_KING_CUE_OFFSET_MAX_MS = 250;
export const SKULL_KING_CUE_LATENCY_OVERRIDE_MAX_MS = 500;
export const SKULL_KING_MAX_CONCURRENT_CUES = 16;
export const SKULL_KING_MAX_CONCURRENT_CUES_LOW = 8;
export const SKULL_KING_CRITICAL_CUE_CEILING = 24;
export const SKULL_KING_MAX_PENDING_CUES = 96;
export const SKULL_KING_CUE_SEEN_LIMIT = 512;

/** Durée approximative de voix d'un cue (fenêtre de polyphonie, secondes). */
export const SKULL_KING_CUE_VOICE_SECONDS: Readonly<Record<SkullKingAudioCueType, number>> = {
    "deal-whoosh": 0.22,
    "deal-land": 0.12,
    "bet-flip": 0.2,
    "bet-reveal": 0.55,
    turn: 0.65,
    "turn-self": 0.95,
    "play-whoosh": 0.22,
    "play-land": 0.2,
    "collect-self": 0.85,
    "collect-other": 0.65,
    "collect-destroyed": 0.7,
    "collect-discarded": 0.55,
    score: 0.75,
    "score-big": 1.1,
    "round-clear": 0.5,
    "round-end": 0.65,
    "leader-marker": 0.35,
    "effect-kraken": 1.2,
    "effect-whale": 1.3,
    "effect-skull": 1.1,
    "effect-cannon": 1.5,
    "effect-mermaid": 1.1,
    "effect-tigress": 0.6,
    "effect-capture": 0.6,
    "effect-loot": 0.6,
    "effect-wild15": 0.8,
    ability: 0.55,
    power: 0.6,
    tick: 0.12,
    think: 0.15,
    "game-win": 1.8,
    "game-lose": 1.6,
};

/** Cue dont la lecture abaisse brièvement le lit d'ambiance (ducking). */
export function shouldDuckAmbience(type: SkullKingAudioCueType): boolean {
    return (
        type === "turn-self" ||
        type === "effect-kraken" ||
        type === "effect-whale" ||
        type === "effect-skull" ||
        type === "effect-cannon" ||
        type === "effect-capture" ||
        type === "game-win" ||
        type === "game-lose" ||
        type === "round-clear"
    );
}

export function cuePriorityFor(type: SkullKingAudioCueType): SkullKingCuePriority {
    return SKULL_KING_CUE_PRIORITY[type] ?? "normal";
}

export function priorityRank(priority: SkullKingCuePriority | undefined): number {
    return SKULL_KING_CUE_PRIORITY_RANK[priority ?? "normal"] ?? 1;
}

/**
 * Noms de sons écartés à l'écoute (vagues, taverne, shanty, sabre, chope,
 * craquement 2, vent). Sert de garde-fou pur contre toute réintroduction.
 */
export const SKULL_KING_REJECTED_SOUND_HINTS: readonly string[] = [
    "wind",
    "vent",
    "wave",
    "vague",
    "ocean",
    "tavern",
    "taverne",
    "shanty",
    "mug",
    "chope",
    "cutlass",
    "sabre",
    "saber",
    "ship-creak-2",
] as const;

export function isRejectedSkullKingSoundName(value: string): boolean {
    const normalized = typeof value === "string" ? value.toLowerCase() : "";
    if (!normalized) return false;
    return SKULL_KING_REJECTED_SOUND_HINTS.some((hint) => normalized.includes(hint));
}

function finite(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function clampInt(value: unknown, min: number, max: number): number | null {
    const n = finite(value);
    if (n === null) return null;
    return Math.round(clamp(n, min, max));
}

/**
 * Nettoie et borne un cue : identifiant non vide, type connu, `atMs` dans
 * l'horizon, valeurs finies. Retourne `null` si le cue est inexploitable.
 */
export function normalizeAudioCue(
    cue: SkullKingAudioCue | null | undefined,
): SkullKingAudioCue | null {
    if (!cue || typeof cue !== "object") return null;
    const id = typeof cue.id === "string" ? cue.id.trim().slice(0, 160) : "";
    if (!id) return null;
    const type = cue.type;
    if (
        typeof type !== "string" ||
        !Object.prototype.hasOwnProperty.call(SKULL_KING_CUE_PRIORITY, type)
    ) {
        return null;
    }
    const at = finite(cue.atMs) ?? 0;
    const atMs = clamp(at, 0, SKULL_KING_CUE_LOOKAHEAD_MS);
    const volumeRaw = finite(cue.volume);
    const volume = volumeRaw === null ? 1 : clamp(volumeRaw, 0, 2);
    const intensityRaw = finite(cue.intensity);
    const intensity = intensityRaw === null ? 1 : clamp(intensityRaw, 0, 1);
    const pointsRaw = finite(cue.points);
    const points = pointsRaw === null ? 0 : clamp(Math.round(pointsRaw), -999, 999);
    const secondsRaw = finite(cue.seconds);
    const seconds = secondsRaw === null ? undefined : clamp(secondsRaw, 0, 999);
    const seat = clampInt(cue.seat, 0, 16);
    const selfSeat = clampInt(cue.selfSeat, 0, 16);
    const playerCount = clampInt(cue.playerCount, 0, 16);
    const cardId =
        typeof cue.cardId === "string" && cue.cardId.length > 0
            ? cue.cardId.slice(0, 64)
            : null;
    const priority =
        cue.priority && Object.prototype.hasOwnProperty.call(SKULL_KING_CUE_PRIORITY_RANK, cue.priority)
            ? cue.priority
            : cuePriorityFor(type);
    return {
        id,
        type,
        atMs,
        seat,
        selfSeat,
        playerCount,
        isBot: Boolean(cue.isBot),
        cardId,
        seconds,
        points: points === 0 ? undefined : points,
        intensity,
        volume,
        priority,
    };
}

/** Latence de sortie à compenser (ms) : `outputLatency` puis `baseLatency`. */
export function resolveSkullKingLatencyMs(
    ctxLike:
        | {
              outputLatency?: number;
              baseLatency?: number;
          }
        | null
        | undefined,
    overrideMs?: number,
): number {
    const override = finite(overrideMs);
    if (override !== null) {
        return clamp(override, 0, SKULL_KING_CUE_LATENCY_OVERRIDE_MAX_MS);
    }
    if (!ctxLike || typeof ctxLike !== "object") return 0;
    const output = finite(ctxLike.outputLatency);
    const base = finite(ctxLike.baseLatency);
    const seconds = output !== null && output >= 0 ? output : base !== null && base >= 0 ? base : 0;
    return Math.round(clamp(seconds * 1000, 0, SKULL_KING_CUE_LATENCY_MAX_MS) * 100) / 100;
}

/**
 * Instant Web Audio absolu d'un cue : `currentTime` + latence compensée +
 * `atMs` + offset global, borné et toujours fini.
 */
export function resolveCueStartTime(
    currentTime: number,
    atMs: number,
    latencyMs: number,
    offsetMs = 0,
): number {
    const now = finite(currentTime);
    const base = now === null || now < 0 ? 0 : now;
    const at = clamp(finite(atMs) ?? 0, 0, SKULL_KING_CUE_LOOKAHEAD_MS) / 1000;
    const latency = clamp(finite(latencyMs) ?? 0, 0, SKULL_KING_CUE_LATENCY_OVERRIDE_MAX_MS) / 1000;
    const offset = clamp(finite(offsetMs) ?? 0, -SKULL_KING_CUE_OFFSET_MAX_MS, SKULL_KING_CUE_OFFSET_MAX_MS) / 1000;
    const result = base + latency + offset + at;
    return Number.isFinite(result) && result >= 0 ? result : base;
}
