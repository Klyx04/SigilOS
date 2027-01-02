/**
 * Chorégraphie v5 pure du Chouque : timeline de cues ordonnés (visuel + audio)
 * et fonctions déterministes `(état, temps écoulé) -> frame`.
 *
 * Aucun import PixiJS ni DOM, aucun aléatoire, aucune règle de jeu :
 * la scène et le directeur audio consomment ces fonctions tells quelles.
 * Toutes les entrées invalides (NaN, infini, hors bornes) retombent sur des
 * valeurs finies bornées.
 */

import type {
    BidRevealCue,
    CollectCue,
    CollectDestination,
    DealCue,
    EffectCue,
    LeaderMarkerCue,
    PlayCue,
    PodiumCue,
    RoundClearCue,
    SceneCue,
    ScenePlay,
    SceneScoreEntry,
    SceneSnapshot,
    ScoreCue,
    TurnCue,
} from "./choreography";
import {
    SCENE_BID_REVEAL_MS,
    SCENE_COLLECT_HIGHLIGHT_MS,
    SCENE_COLLECT_MS,
    SCENE_DEAL_CARD_MS,
    SCENE_DEAL_FLIP_MS,
    SCENE_LEADER_MARKER_MS,
    SCENE_PLAY_LIFT_MS,
    SCENE_PLAY_MOVE_MS,
    SCENE_PLAY_MS,
    SCENE_PODIUM_MS,
    SCENE_ROUND_CLEAR_MS,
    SCENE_SCORE_POP_MS,
    SCENE_TRANSITION_BUDGET_MS,
} from "./choreography";
import {
    FX_CARD_ARC_MS,
    FX_COLLECT_HALO_MS,
    FX_PIRATE_CAPTURE_FREEZE_MS,
    FX_SEAT_VICTORY_MS,
    FX_SHAKE_MAX_PX,
    arcCardPath,
    betFlipFrame,
    collectHaloFrame,
    normalizeFxProgress,
    pirateCaptureFreeze,
    screenShakeFrame,
    seatVictoryFrame,
    type FxPoint,
    type FxShakeKind,
} from "./v4-fx";
import {
    cuePriorityFor,
    type SkullKingAudioCue,
    type SkullKingAudioCueType,
} from "@/lib/games/skull-king/audio-cues";

/* -------------------------------------------------------------------------- */
/* Constantes v5                                                              */
/* -------------------------------------------------------------------------- */

export const V5_TURN_TRANSITION_MS = 300;
export const V5_DEAL_LAND_MS = 20;
export const V5_DEAL_ARC_LIFT = 0.18;
export const V5_PLAY_ARC_LIFT = 0.16;
export const V5_PLAY_MOVE_MS = SCENE_PLAY_MOVE_MS;
export const V5_BID_ANTICIPATION_MS = 55;
export const V5_BID_STAGGER_MS = 40;
export const V5_BID_FLIP_MS = 180;
export const V5_BID_MIN_FLIP_MS = 90;

/** Écart de révélation des mises borné pour que tous les sièges finissent dans le cue. */
export function v5BidStaggerMs(count: number, durationMs: number): number {
    const n = Math.max(1, Math.floor(finiteOr(count, 1)));
    const duration = Math.max(1, finiteOr(durationMs, SCENE_BID_REVEAL_MS));
    if (n <= 1) return 0;
    const budget = Math.max(0, duration - V5_BID_ANTICIPATION_MS - V5_BID_MIN_FLIP_MS);
    return Math.max(0, Math.min(V5_BID_STAGGER_MS, Math.floor(budget / (n - 1))));
}
export const V5_SCORE_STAGGER_MS = 70;
export const V5_SCORE_BIG_THRESHOLD = 30;
export const V5_CAPTURE_FREEZE_MS = FX_PIRATE_CAPTURE_FREEZE_MS;
export const V5_SHAKE_MAX_PX = FX_SHAKE_MAX_PX;
export const V5_MAX_DEAL_CARDS = 90;
export const V5_MAX_PLAYERS = 9;
export const V5_MAX_HAND = 10;

export type V5Quality = "low" | "high";

export type V5EffectKind =
    | "kraken"
    | "whale"
    | "skull"
    | "cannon"
    | "mermaid"
    | "tigress"
    | "capture"
    | "loot"
    | "wild15";

export const V5_EFFECT_DURATION_MS: Readonly<Record<V5EffectKind, number>> = {
    kraken: 650,
    whale: 650,
    skull: 550,
    cannon: 420,
    mermaid: 420,
    tigress: 480,
    capture: FX_PIRATE_CAPTURE_FREEZE_MS,
    loot: 320,
    wild15: 450,
};

export const V5_EFFECT_LABELS: Readonly<Record<V5EffectKind, string>> = {
    kraken: "Tortue Colossale de Moon",
    whale: "Baleine de Moon",
    skull: "Le Chouque",
    cannon: "Dernière Salve du Chouque",
    mermaid: "Sirène",
    tigress: "Tigrokoko",
    capture: "Capture de pirate",
    loot: "Butin",
    wild15: "15 joker",
};

/* -------------------------------------------------------------------------- */
/* Timeline de cues                                                           */
/* -------------------------------------------------------------------------- */

export interface V5RoundClearCue {
    readonly kind: "roundClear";
    readonly id: string;
    readonly atMs: number;
    readonly durationMs: number;
}

export interface V5DealCue {
    readonly kind: "deal";
    readonly id: string;
    readonly atMs: number;
    readonly durationMs: number;
    readonly seat: number;
    readonly cardIndex: number;
    readonly cardId: string | null;
    readonly faceUp: boolean;
    readonly flipMs: number;
    readonly landingAtMs: number;
}

export interface V5LeaderMarkerCue {
    readonly kind: "leaderMarker";
    readonly id: string;
    readonly atMs: number;
    readonly durationMs: number;
    readonly seat: number;
}

export interface V5BidRevealCue {
    readonly kind: "bidReveal";
    readonly id: string;
    readonly atMs: number;
    readonly durationMs: number;
    readonly entries: readonly { readonly seat: number; readonly value: number }[];
    readonly staggerMs: number;
    readonly flipMs: number;
}

export interface V5TurnCue {
    readonly kind: "turn";
    readonly id: string;
    readonly atMs: number;
    readonly durationMs: number;
    readonly seat: number | null;
    readonly focusSelf: boolean;
    readonly persistent: true;
}

export interface V5PlayCue {
    readonly kind: "play";
    readonly id: string;
    readonly atMs: number;
    readonly durationMs: number;
    readonly seat: number;
    readonly cardId: string;
    readonly isExtraVolley: boolean;
    readonly liftMs: number;
    readonly tiltDeg: number;
    readonly landingAtMs: number;
}

export interface V5CollectCue {
    readonly kind: "collect";
    readonly id: string;
    readonly atMs: number;
    readonly durationMs: number;
    readonly winnerSeat: number | null;
    readonly winnerPlayIndex: number | null;
    readonly destination: CollectDestination;
    readonly highlightMs: number;
    readonly plays: readonly ScenePlay[];
    readonly effects: readonly V5EffectKind[];
    readonly captureFreezeMs: number;
}

export interface V5EffectCue {
    readonly kind: "effect";
    readonly id: string;
    readonly atMs: number;
    readonly durationMs: number;
    readonly effect: V5EffectKind;
    readonly seat: number | null;
    readonly cardId: string | null;
}

export interface V5ScoreCue {
    readonly kind: "score";
    readonly id: string;
    readonly atMs: number;
    readonly durationMs: number;
    readonly entries: readonly SceneScoreEntry[];
}

export interface V5PodiumCue {
    readonly kind: "podium";
    readonly id: string;
    readonly atMs: number;
    readonly durationMs: number;
    readonly winnerSeats: readonly number[];
}

export type V5TimelineCue =
    | V5RoundClearCue
    | V5DealCue
    | V5LeaderMarkerCue
    | V5BidRevealCue
    | V5TurnCue
    | V5PlayCue
    | V5CollectCue
    | V5EffectCue
    | V5ScoreCue
    | V5PodiumCue;

export interface V5TimelineInput {
    readonly cues: readonly SceneCue[];
    readonly snapshot: SceneSnapshot;
    /** `null` = premier montage / reconnexion : aucune animation rejouée. */
    readonly prev?: SceneSnapshot | null;
    readonly reducedMotion?: boolean;
    readonly quality?: V5Quality;
}

export interface V5TimelinePlan {
    readonly cues: readonly V5TimelineCue[];
    readonly audio: readonly SkullKingAudioCue[];
    readonly durationMs: number;
}

export const EMPTY_V5_PLAN: V5TimelinePlan = {
    cues: [],
    audio: [],
    durationMs: 0,
};

/* -------------------------------------------------------------------------- */
/* Utilitaires bornés                                                         */
/* -------------------------------------------------------------------------- */

function finiteOr(value: number | undefined, fallback: number): number {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number, fallback = min): number {
    const safe = finiteOr(value, fallback);
    if (max < min) return min;
    return Math.min(max, Math.max(min, safe));
}

function clamp01(value: number): number {
    return clamp(value, 0, 1, 0);
}

function easeOutCubic(t: number): number {
    const p = clamp01(t);
    return 1 - (1 - p) ** 3;
}

function easeInOutQuad(t: number): number {
    const p = clamp01(t);
    return p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
}

function lerp(a: number, b: number, t: number): number {
    const p = clamp01(t);
    const from = finiteOr(a, 0);
    const to = finiteOr(b, 0);
    const result = from + (to - from) * p;
    return Number.isFinite(result) ? result : from;
}

function validSeat(value: number | null | undefined): number | null {
    return typeof value === "number" && Number.isFinite(value)
        ? Math.max(0, Math.min(16, Math.floor(value)))
        : null;
}

/* -------------------------------------------------------------------------- */
/* Effets spéciaux et secousses                                               */
/* -------------------------------------------------------------------------- */

const PIRATE_CARD_PATTERN = /^(P_|X_FIRST_MATE$)/;
const MERMAID_CARD_PATTERN = /^X_MERMAID_\d+$/;

/**
 * Effets visuels/sonores d'une résolution, dans l'ordre de priorité :
 * Tortue/Kraken, Baleine, Canon, Chouque, capture Pirate→Sirène, Tigrokoko,
 * Sirène, 15 joker, Butin. Déterministe et borné (max 4 effets).
 */
export function v5SpecialsForPlays(
    plays: readonly { cardId?: string | null }[] | null | undefined,
    activeCreature?: string | null,
): V5EffectKind[] {
    const ids = (plays ?? [])
        .map((play) => (typeof play?.cardId === "string" ? play.cardId : ""))
        .filter((id) => id.length > 0);
    const has = (id: string) => ids.includes(id);
    const found: V5EffectKind[] = [];
    const add = (kind: V5EffectKind) => {
        if (!found.includes(kind)) found.push(kind);
    };

    if (activeCreature === "kraken" || has("X_KRAKEN")) add("kraken");
    if (activeCreature === "whale" || has("X_WHALE")) add("whale");
    if (has("X_LAST_VOLLEY")) add("cannon");
    if (has("X_SKULL_KING")) add("skull");

    const hasMermaid = ids.some((id) => MERMAID_CARD_PATTERN.test(id));
    const hasPirate = ids.some((id) => PIRATE_CARD_PATTERN.test(id));
    if (hasMermaid && hasPirate) {
        add("capture");
    } else if (hasMermaid) {
        add("mermaid");
    }
    if (has("X_TIGER")) add("tigress");
    if (has("X_WILD15")) add("wild15");
    if (has("X_LOOT_1") || has("X_LOOT_2")) add("loot");
    return found.slice(0, 4);
}

export function v5ShakeKindForEffect(kind: V5EffectKind): FxShakeKind | null {
    switch (kind) {
        case "kraken":
            return "kraken";
        case "whale":
            return "whale";
        case "cannon":
            return "cannon";
        case "capture":
            return "capture";
        default:
            return null;
    }
}

export function v5CueTypeForEffect(effect: V5EffectKind): SkullKingAudioCueType {
    switch (effect) {
        case "kraken":
            return "effect-kraken";
        case "whale":
            return "effect-whale";
        case "skull":
            return "effect-skull";
        case "cannon":
            return "effect-cannon";
        case "mermaid":
            return "effect-mermaid";
        case "tigress":
            return "effect-tigress";
        case "capture":
            return "effect-capture";
        case "loot":
            return "effect-loot";
        case "wild15":
            return "effect-wild15";
    }
}

/**
 * Secousse agrégée des cues actifs (bornée à 6 px quelle que soit la somme) :
 * utilisé par la scène et testable seul.
 */
export function v5ShakeAt(
    cues: readonly SceneCue[],
    elapsedMs: number,
    options: { reducedMotion?: boolean } = {},
): { x: number; y: number; active: boolean } {
    if (options.reducedMotion) return { x: 0, y: 0, active: false };
    if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return { x: 0, y: 0, active: false };
    let rawX = 0;
    let rawY = 0;
    let active = false;
    const accumulate = (shake: { x: number; y: number; active: boolean }) => {
        if (!shake.active) return;
        rawX += shake.x;
        rawY += shake.y;
        active = true;
    };
    for (const cue of cues) {
        if (cue.type === "effect") {
            if (cue.delayMs > elapsedMs) continue;
            const local = elapsedMs - cue.delayMs;
            if (local > cue.durationMs) continue;
            const kind: V5EffectKind = cue.kind;
            const shakeKind = v5ShakeKindForEffect(kind);
            if (shakeKind) accumulate(screenShakeFrame(shakeKind, local));
        } else if (cue.type === "collect") {
            if (cue.delayMs > elapsedMs) continue;
            const local = elapsedMs - cue.delayMs;
            if (local > cue.durationMs) continue;
            const specials = v5SpecialsForPlays(cue.plays, cue.activeCreature);
            for (const special of specials) {
                const shakeKind = v5ShakeKindForEffect(special);
                if (shakeKind) accumulate(screenShakeFrame(shakeKind, local));
            }
        }
    }
    if (!active) return { x: 0, y: 0, active: false };
    const magnitude = Math.hypot(rawX, rawY);
    const scale = magnitude > V5_SHAKE_MAX_PX ? V5_SHAKE_MAX_PX / magnitude : 1;
    const x = finiteOr(rawX * scale, 0);
    const y = finiteOr(rawY * scale, 0);
    return { x, y, active: true };
}

/* -------------------------------------------------------------------------- */
/* Plan de timeline et cues audio                                             */
/* -------------------------------------------------------------------------- */

function dealLandingAtMs(cue: DealCue): number {
    return Math.max(0, cue.delayMs + cue.durationMs - V5_DEAL_LAND_MS);
}

function playLandingAtMs(cue: PlayCue): number {
    return Math.max(
        0,
        cue.delayMs + Math.max(1, cue.liftMs) + Math.min(V5_PLAY_MOVE_MS, Math.max(1, cue.durationMs - 1)),
    );
}

function audioBase(
    id: string,
    type: SkullKingAudioCueType,
    atMs: number,
    snapshot: SceneSnapshot,
): SkullKingAudioCue {
    return {
        id,
        type,
        atMs: Math.max(0, finiteOr(atMs, 0)),
        selfSeat: snapshot.selfSeat,
        playerCount: snapshot.seats.length,
        priority: cuePriorityFor(type),
    };
}

function seatAudio(
    cue: SkullKingAudioCue,
    seat: number,
    snapshot: SceneSnapshot,
): SkullKingAudioCue {
    return {
        ...cue,
        seat,
        selfSeat: snapshot.selfSeat,
        playerCount: snapshot.seats.length,
    };
}

function sortedUniqueCues(cues: readonly V5TimelineCue[]): V5TimelineCue[] {
    return cues
        .map((cue, index) => ({ cue, index }))
        .sort((a, b) => a.cue.atMs - b.cue.atMs || a.index - b.index)
        .map((entry) => entry.cue);
}

function sortedAudio(cues: readonly SkullKingAudioCue[]): SkullKingAudioCue[] {
    return cues
        .map((cue, index) => ({ cue, index }))
        .sort((a, b) => (a.cue.atMs ?? 0) - (b.cue.atMs ?? 0) || a.index - b.index)
        .map((entry) => entry.cue);
}

/**
 * Construit la timeline v5 (cues visuels ordonnés + cues audio planifiés)
 * depuis les cues dérivés par `deriveSceneCues`.
 *
 * · `prev === null` : reprise / reconnexion, aucun cue rejoué.
 * · `deal` : un seul whoosh de distribution + un tick d'atterrissage par carte,
 *   espacés exactement comme les cues visuels.
 * · `play` : whoosh au départ, impact au contact (`lift + move`).
 * · `collect` : effets spéciaux, freeze capture, ramassage et score.
 */
export function buildV5Timeline(input: V5TimelineInput): V5TimelinePlan {
    const { cues, snapshot } = input;
    const prev = input.prev ?? null;
    if (prev === null) return EMPTY_V5_PLAN;
    if (!Array.isArray(cues) || cues.length === 0) return EMPTY_V5_PLAN;

    const visual: V5TimelineCue[] = [];
    const audio: SkullKingAudioCue[] = [];
    const round = Math.max(0, Math.floor(finiteOr(snapshot.round, 0)));
    const selfSeat = snapshot.selfSeat;
    const dealCues: DealCue[] = [];
    const emittedEffects = new Set<V5EffectKind>();

    for (const cue of cues) {
        switch (cue.type) {
            case "roundClear": {
                const typed = cue as RoundClearCue;
                const id = `roundClear:${round}:${typed.delayMs}`;
                visual.push({
                    kind: "roundClear",
                    id,
                    atMs: Math.max(0, typed.delayMs),
                    durationMs: Math.max(1, typed.durationMs),
                });
                audio.push(audioBase(`audio:${id}`, "round-clear", typed.delayMs, snapshot));
                break;
            }
            case "deal": {
                dealCues.push(cue);
                break;
            }
            case "leaderMarker": {
                const typed = cue as LeaderMarkerCue;
                const seat = validSeat(typed.seat) ?? 0;
                const id = `leader:${round}:${seat}:${typed.delayMs}`;
                visual.push({
                    kind: "leaderMarker",
                    id,
                    atMs: Math.max(0, typed.delayMs),
                    durationMs: Math.max(1, typed.durationMs),
                    seat,
                });
                audio.push(
                    seatAudio(
                        audioBase(`audio:${id}`, "leader-marker", typed.delayMs, snapshot),
                        seat,
                        snapshot,
                    ),
                );
                break;
            }
            case "bidReveal": {
                const typed = cue as BidRevealCue;
                const delay = Math.max(0, typed.delayMs);
                const entries = typed.entries
                    .filter((entry) => Number.isFinite(entry.seat) && Number.isFinite(entry.value))
                    .map((entry) => ({ seat: Math.max(0, Math.floor(entry.seat)), value: Math.floor(entry.value) }));
                const id = `bid:${round}:${delay}:${entries.length}`;
                const stagger = v5BidStaggerMs(entries.length, typed.durationMs);
                visual.push({
                    kind: "bidReveal",
                    id,
                    atMs: delay,
                    durationMs: Math.max(1, typed.durationMs),
                    entries,
                    staggerMs: stagger,
                    flipMs: Math.min(V5_BID_FLIP_MS, Math.max(1, typed.durationMs)),
                });
                entries.forEach((entry, index) => {
                    const at = delay + index * stagger;
                    audio.push(
                        seatAudio(
                            audioBase(
                                `audio:bet-flip:${round}:${entry.seat}:${entry.value}:${at}`,
                                "bet-flip",
                                at,
                                snapshot,
                            ),
                            entry.seat,
                            snapshot,
                        ),
                    );
                });
                audio.push(
                    audioBase(
                        `audio:bet-reveal:${round}:${delay}:${entries.length}`,
                        "bet-reveal",
                        delay + Math.round(typed.durationMs * 0.55),
                        snapshot,
                    ),
                );
                break;
            }
            case "turn": {
                const typed = cue as TurnCue;
                const seat = validSeat(typed.seat);
                const focusSelf = seat !== null && selfSeat !== null && seat === selfSeat;
                const id = `turn:${round}:${snapshot.trickIndex ?? -1}:${snapshot.plays.length}:${seat ?? "none"}`;
                visual.push({
                    kind: "turn",
                    id,
                    atMs: 0,
                    durationMs: V5_TURN_TRANSITION_MS,
                    seat,
                    focusSelf,
                    persistent: true,
                });
                audio.push(
                    audioBase(
                        `audio:${id}`,
                        focusSelf ? "turn-self" : "turn",
                        0,
                        snapshot,
                    ),
                );
                break;
            }
            case "play": {
                const typed = cue as PlayCue;
                const delay = Math.max(0, typed.delayMs);
                const seat = validSeat(typed.seat) ?? 0;
                const id = `play:${round}:${seat}:${typed.cardId}:${delay}:${typed.isExtraVolley ? 1 : 0}`;
                const landingAtMs = playLandingAtMs(typed);
                visual.push({
                    kind: "play",
                    id,
                    atMs: delay,
                    durationMs: Math.max(1, typed.durationMs),
                    seat,
                    cardId: typed.cardId,
                    isExtraVolley: Boolean(typed.isExtraVolley),
                    liftMs: Math.max(1, typed.liftMs),
                    tiltDeg: finiteOr(typed.tiltDeg, 0),
                    landingAtMs,
                });
                audio.push(
                    seatAudio(
                        audioBase(`audio:play-whoosh:${id}`, "play-whoosh", delay, snapshot),
                        seat,
                        snapshot,
                    ),
                );
                audio.push(
                    seatAudio(
                        {
                            ...audioBase(`audio:play-land:${id}`, "play-land", landingAtMs, snapshot),
                            cardId: typed.cardId,
                        },
                        seat,
                        snapshot,
                    ),
                );
                break;
            }
            case "collect": {
                const typed = cue as CollectCue;
                const delay = Math.max(0, typed.delayMs);
                const destination = typed.destination;
                const effects = v5SpecialsForPlays(typed.plays, typed.activeCreature ?? null);
                const captures = effects.includes("capture");
                const id = `collect:${round}:${typed.winnerSeat ?? "none"}:${typed.plays.length}:${destination}:${effects.join("+") || "plain"}`;
                visual.push({
                    kind: "collect",
                    id,
                    atMs: delay,
                    durationMs: Math.max(1, typed.durationMs),
                    winnerSeat: validSeat(typed.winnerSeat),
                    winnerPlayIndex:
                        typeof typed.winnerPlayIndex === "number" && Number.isFinite(typed.winnerPlayIndex)
                            ? Math.floor(typed.winnerPlayIndex)
                            : null,
                    destination,
                    highlightMs: Math.max(0, typed.highlightMs),
                    plays: typed.plays.map((play) => ({ ...play })),
                    effects,
                    captureFreezeMs: captures ? V5_CAPTURE_FREEZE_MS : 0,
                });

                const collectType: SkullKingAudioCueType =
                    destination === "destroyed"
                        ? "collect-destroyed"
                        : destination === "discarded"
                          ? "collect-discarded"
                          : destination === "self"
                            ? "collect-self"
                            : "collect-other";
                const collectAt = delay + Math.max(0, typed.highlightMs);
                audio.push(
                    seatAudio(
                        {
                            ...audioBase(`audio:collect:${id}`, collectType, collectAt, snapshot),
                            points: typed.plays.length,
                        },
                        validSeat(typed.winnerSeat) ?? validSeat(selfSeat) ?? 0,
                        snapshot,
                    ),
                );

                for (const effect of effects) {
                    if (emittedEffects.has(effect)) continue;
                    emittedEffects.add(effect);
                    const effectDuration = V5_EFFECT_DURATION_MS[effect];
                    visual.push({
                        kind: "effect",
                        id: `effect:${round}:${snapshot.trickIndex ?? -1}:${effect}`,
                        atMs: delay,
                        durationMs: effectDuration,
                        effect,
                        seat: validSeat(typed.winnerSeat),
                        cardId: null,
                    });
                    audio.push(
                        audioBase(
                            `audio:effect:${effect}:${round}:${snapshot.trickIndex ?? -1}`,
                            v5CueTypeForEffect(effect),
                            delay,
                            snapshot,
                        ),
                    );
                }
                break;
            }
            case "effect": {
                // Les effets sont déjà couverts par `collect` ; fallback si un
                // appelant fournit un cue `effect` isolé.
                const typed = cue as EffectCue;
                const mapped: V5EffectKind = typed.kind;
                if (!emittedEffects.has(mapped)) {
                    emittedEffects.add(mapped);
                    const delay = Math.max(0, typed.delayMs);
                    visual.push({
                        kind: "effect",
                        id: `effect:${round}:${snapshot.trickIndex ?? -1}:${mapped}`,
                        atMs: delay,
                        durationMs: Math.max(1, typed.durationMs),
                        effect: mapped,
                        seat: null,
                        cardId: null,
                    });
                    audio.push(
                        audioBase(
                            `audio:effect:${mapped}:${round}:${snapshot.trickIndex ?? -1}`,
                            v5CueTypeForEffect(mapped),
                            delay,
                            snapshot,
                        ),
                    );
                }
                break;
            }
            case "score": {
                const typed = cue as ScoreCue;
                const delay = Math.max(0, typed.delayMs);
                const entries = typed.entries.map((entry) => ({ ...entry }));
                const id = `score:${round}:${delay}:${entries.length}`;
                visual.push({
                    kind: "score",
                    id,
                    atMs: delay,
                    durationMs: Math.max(1, typed.durationMs),
                    entries,
                });
                entries.forEach((entry, index) => {
                    const big =
                        Math.abs(entry.total) >= V5_SCORE_BIG_THRESHOLD || entry.bonusCount > 0;
                    const at =
                        delay + Math.min(index * V5_SCORE_STAGGER_MS, Math.max(0, SCENE_TRANSITION_BUDGET_MS - 60));
                    audio.push(
                        seatAudio(
                            {
                                ...audioBase(
                                    `audio:score:${round}:${entry.seat}:${entry.total}:${index}`,
                                    big ? "score-big" : "score",
                                    at,
                                    snapshot,
                                ),
                                points: Math.max(-999, Math.min(999, Math.round(entry.total))),
                            },
                            Math.max(0, Math.floor(entry.seat)),
                            snapshot,
                        ),
                    );
                });
                const flourishAt = delay + Math.min(V5_SCORE_STAGGER_MS * Math.max(1, entries.length), 280) + 40;
                audio.push(
                    audioBase(
                        `audio:round-end:${round}:${delay}`,
                        "round-end",
                        flourishAt,
                        snapshot,
                    ),
                );
                break;
            }
            case "podium": {
                const typed = cue as PodiumCue;
                const delay = Math.max(0, typed.delayMs);
                const winners = typed.winnerSeats
                    .filter((seat) => Number.isFinite(seat))
                    .map((seat) => Math.max(0, Math.floor(seat)));
                const id = `podium:${round}:${delay}:${winners.join(",")}`;
                visual.push({
                    kind: "podium",
                    id,
                    atMs: delay,
                    durationMs: Math.max(1, typed.durationMs),
                    winnerSeats: winners,
                });
                if (selfSeat !== null) {
                    const won = winners.includes(Math.floor(selfSeat));
                    audio.push(
                        audioBase(
                            `audio:game:${won ? "win" : "lose"}:${round}:${delay}`,
                            won ? "game-win" : "game-lose",
                            delay,
                            snapshot,
                        ),
                    );
                }
                break;
            }
            default:
                break;
        }
    }

    if (dealCues.length > 0) {
        dealCues.sort((a, b) => a.delayMs - b.delayMs || a.index - b.index);
        const first = dealCues[0];
        const bounded = dealCues.slice(0, V5_MAX_DEAL_CARDS);
        audio.push(
            audioBase(
                `audio:deal-whoosh:${round}:${first.delayMs}:${bounded.length}`,
                "deal-whoosh",
                first.delayMs,
                snapshot,
            ),
        );
        for (const deal of bounded) {
            const seat = validSeat(deal.seat) ?? 0;
            const cardId = deal.cardId ?? null;
            const id = `deal:${round}:${deal.cardIndex}:${seat}:${deal.index}`;
            const landingAtMs = dealLandingAtMs(deal);
            visual.push({
                kind: "deal",
                id,
                atMs: Math.max(0, deal.delayMs),
                durationMs: Math.max(1, deal.durationMs),
                seat,
                cardIndex: Math.max(0, Math.floor(deal.cardIndex)),
                cardId,
                faceUp: Boolean(deal.faceUp) && cardId !== null,
                flipMs: Math.max(1, finiteOr(deal.flipMs, SCENE_DEAL_FLIP_MS)),
                landingAtMs,
            });
            audio.push(
                seatAudio(
                    {
                        ...audioBase(`audio:${id}:land`, "deal-land", landingAtMs, snapshot),
                        cardId,
                    },
                    seat,
                    snapshot,
                ),
            );
        }
    }

    const orderedVisual = sortedUniqueCues(visual);
    const orderedAudio = sortedAudio(audio);
    let durationMs = 0;
    for (const cue of orderedVisual) {
        durationMs = Math.max(durationMs, cue.atMs + cue.durationMs);
    }
    return {
        cues: orderedVisual,
        audio: orderedAudio,
        durationMs: Math.max(0, finiteOr(durationMs, 0)),
    };
}

/* -------------------------------------------------------------------------- */
/* Frames visuelles déterministes                                             */
/* -------------------------------------------------------------------------- */

export interface V5DealFrame {
    readonly progress: number;
    readonly x: number;
    readonly y: number;
    readonly rotation: number;
    readonly scaleX: number;
    readonly scaleY: number;
    readonly alpha: number;
    readonly shadowOpacity: number;
    readonly shadowOffset: number;
    readonly faceUp: boolean;
    readonly landed: boolean;
}

export interface V5DealFrameInput {
    readonly start: FxPoint;
    readonly end: FxPoint;
    readonly elapsedMs: number;
    readonly durationMs: number;
    readonly flipMs: number;
    readonly faceUp: boolean;
    readonly seat: number;
    readonly reducedMotion?: boolean;
}

/** Frame de distribution d'une carte : arc, rotation, flip, ombre, atterrissage. */
export function v5DealFrame(input: V5DealFrameInput): V5DealFrame {
    const duration = Math.max(1, finiteOr(input.durationMs, SCENE_DEAL_CARD_MS));
    const elapsed = Math.max(0, finiteOr(input.elapsedMs, 0));
    const progress = normalizeFxProgress(elapsed / duration);
    const endX = finiteOr(input.end?.x, 0);
    const endY = finiteOr(input.end?.y, 0);
    if (input.reducedMotion) {
        return {
            progress,
            x: endX,
            y: endY,
            rotation: 0,
            scaleX: 1,
            scaleY: 1,
            alpha: progress > 0 || elapsed >= 0 ? 1 : 0,
            shadowOpacity: 0,
            shadowOffset: 0,
            faceUp: Boolean(input.faceUp),
            landed: true,
        };
    }
    const start: FxPoint = {
        x: finiteOr(input.start?.x, 0),
        y: finiteOr(input.start?.y, 0),
    };
    const end: FxPoint = { x: endX, y: endY };
    const direction = (validSeat(input.seat) ?? 0) % 2 === 0 ? 1 : -1;
    const path = arcCardPath(start, end, progress, {
        lift: V5_DEAL_ARC_LIFT,
        fromRotation: direction * 0.28,
        toRotation: direction * 0.04,
        spin: 0,
    });
    const flipMs = Math.max(1, finiteOr(input.flipMs, SCENE_DEAL_FLIP_MS));
    const flipStart = Math.max(0, duration - flipMs);
    const flipT = clamp01((elapsed - flipStart) / flipMs);
    const face = Boolean(input.faceUp) && flipT >= 0.5;
    const flipScale = input.faceUp ? Math.max(0.08, Math.abs(Math.cos(Math.PI * flipT))) : 1;
    const entry = 0.86 + 0.14 * easeOutCubic(clamp01(elapsed / 90));
    const landT = clamp01((progress - 0.8) / 0.2);
    const squash = 1 - 0.12 * Math.sin(Math.PI * landT);
    const alpha = progress >= 0.96 ? Math.max(0, (1 - progress) / 0.04) : 1;
    const shadowOpacity = clamp(0.18 + 0.34 * Math.sin(Math.PI * progress), 0, 0.6);
    return {
        progress,
        x: finiteOr(path.x, endX),
        y: finiteOr(path.y, endY),
        rotation: finiteOr(path.rotation, 0),
        scaleX: finiteOr(entry * flipScale, 1),
        scaleY: finiteOr(entry * squash, 1),
        alpha: finiteOr(alpha, 1),
        shadowOpacity: finiteOr(shadowOpacity, 0),
        shadowOffset: finiteOr(8 * Math.sin(Math.PI * progress), 0),
        faceUp: face,
        landed: progress >= 1,
    };
}

export interface V5BidRevealFrame {
    readonly visible: boolean;
    readonly phase: "hidden" | "anticipation" | "flip" | "settle";
    readonly scaleX: number;
    readonly scaleY: number;
    readonly lift: number;
    readonly rotation: number;
    readonly pop: number;
    readonly revealed: boolean;
    readonly alpha: number;
}

export interface V5BidRevealFrameInput {
    readonly index: number;
    readonly elapsedMs: number;
    readonly durationMs: number;
    readonly staggerMs?: number;
    readonly flipMs?: number;
    readonly reducedMotion?: boolean;
}

/** Frame d'une mise : attente, petite tension, flip (betFlipFrame), pop. */
export function v5BidRevealFrame(input: V5BidRevealFrameInput): V5BidRevealFrame {
    const index = Math.max(0, Math.floor(finiteOr(input.index, 0)));
    const duration = Math.max(1, finiteOr(input.durationMs, SCENE_BID_REVEAL_MS));
    const elapsed = Math.max(0, finiteOr(input.elapsedMs, 0));
    const stagger = clamp(input.staggerMs ?? V5_BID_STAGGER_MS, 0, 120, V5_BID_STAGGER_MS);
    const local = elapsed - index * stagger;
    if (local < 0) {
        return {
            visible: false,
            phase: "hidden",
            scaleX: 1,
            scaleY: 1,
            lift: 0,
            rotation: 0,
            pop: 1,
            revealed: false,
            alpha: 0,
        };
    }
    if (input.reducedMotion) {
        return {
            visible: true,
            phase: "settle",
            scaleX: 1,
            scaleY: 1,
            lift: 0,
            rotation: 0,
            pop: 1,
            revealed: true,
            alpha: 1,
        };
    }
    const anticipation = Math.min(
        V5_BID_ANTICIPATION_MS,
        Math.max(0, duration * 0.25),
    );
    if (local < anticipation) {
        const t = clamp01(local / Math.max(1, anticipation));
        return {
            visible: true,
            phase: "anticipation",
            scaleX: 1 + 0.05 * Math.sin(Math.PI * t),
            scaleY: 1 + 0.05 * Math.sin(Math.PI * t),
            lift: 0,
            rotation: 0,
            pop: 1,
            revealed: false,
            alpha: clamp01(t * 2),
        };
    }
    const remaining = Math.max(1, duration - anticipation - index * stagger);
    const flipDuration = Math.min(
        Math.max(1, finiteOr(input.flipMs, V5_BID_FLIP_MS)),
        Math.max(1, remaining),
    );
    const flipT = clamp01((local - anticipation) / flipDuration);
    const frame = betFlipFrame(flipT);
    const settleT = clamp01((local - anticipation - flipDuration) / 140);
    const pop = frame.flipping || flipT < 1 ? 1 : 1 + 0.14 * Math.sin(Math.PI * settleT);
    return {
        visible: true,
        phase: flipT < 1 ? "flip" : "settle",
        scaleX: finiteOr(frame.scaleX, 1),
        scaleY: finiteOr(1 + 0.04 * Math.sin(Math.PI * flipT), 1),
        lift: finiteOr(frame.lift, 0),
        rotation: finiteOr(frame.rotation, 0),
        pop: finiteOr(pop, 1),
        revealed: flipT >= 0.5,
        alpha: 1,
    };
}

export interface V5PlayFrame {
    readonly progress: number;
    readonly x: number;
    readonly y: number;
    readonly rotation: number;
    readonly scale: number;
    readonly alpha: number;
    readonly shadowOpacity: number;
    readonly shadowOffset: number;
    readonly landed: boolean;
}

export interface V5PlayFrameInput {
    readonly start: FxPoint;
    readonly end: FxPoint;
    readonly elapsedMs: number;
    readonly durationMs: number;
    readonly liftMs: number;
    readonly tiltDeg: number;
    readonly reducedMotion?: boolean;
}

/** Frame de pose de carte : lever, arc, inclinaison, squash d'atterrissage. */
export function v5PlayFrame(input: V5PlayFrameInput): V5PlayFrame {
    const duration = Math.max(1, finiteOr(input.durationMs, SCENE_PLAY_MS));
    const elapsed = Math.max(0, finiteOr(input.elapsedMs, 0));
    const progress = normalizeFxProgress(elapsed / duration);
    const start: FxPoint = {
        x: finiteOr(input.start?.x, 0),
        y: finiteOr(input.start?.y, 0),
    };
    const end: FxPoint = {
        x: finiteOr(input.end?.x, 0),
        y: finiteOr(input.end?.y, 0),
    };
    const tilt = (clamp(input.tiltDeg, -45, 45, 0) * Math.PI) / 180;
    if (input.reducedMotion) {
        return {
            progress,
            x: end.x,
            y: end.y,
            rotation: tilt,
            scale: 1,
            alpha: 1,
            shadowOpacity: 0,
            shadowOffset: 0,
            landed: true,
        };
    }
    const liftMs = Math.max(1, Math.min(duration - 2, finiteOr(input.liftMs, SCENE_PLAY_LIFT_MS)));
    const moveMs = Math.max(1, Math.min(V5_PLAY_MOVE_MS, duration - liftMs));
    const settleMs = Math.max(1, duration - liftMs - moveMs);
    const liftT = easeOutCubic(clamp01(elapsed / liftMs));
    const moveT = clamp01((elapsed - liftMs) / moveMs);
    const settleT = clamp01((elapsed - liftMs - moveMs) / settleMs);
    const liftedStart: FxPoint = { x: start.x, y: start.y - 12 * liftT };
    const path = arcCardPath(liftedStart, end, easeOutCubic(moveT), {
        lift: V5_PLAY_ARC_LIFT,
        fromRotation: 0,
        toRotation: tilt,
        spin: 0,
    });
    const landSquash = Math.sin(Math.PI * settleT) * 0.06;
    const elevation = Math.sin(Math.PI * moveT);
    return {
        progress,
        x: finiteOr(moveT > 0 ? path.x : liftedStart.x, start.x),
        y: finiteOr(moveT > 0 ? path.y : liftedStart.y, start.y),
        rotation: finiteOr(path.rotation + tilt * 0.25 * Math.sin(Math.PI * settleT), tilt),
        scale: finiteOr(1 + 0.06 * liftT - landSquash, 1),
        alpha: 1,
        shadowOpacity: finiteOr(0.16 + 0.26 * elevation, 0),
        shadowOffset: finiteOr(10 * elevation, 0),
        landed: elapsed >= liftMs + moveMs,
    };
}

export interface V5TurnFrame {
    readonly active: boolean;
    readonly progress: number;
    readonly isSelf: boolean;
    readonly ringRadius: number;
    readonly ringOpacity: number;
    readonly pulseScale: number;
    readonly focusAlpha: number;
}

/** Transition de tour : anneau bref (300 ms) + focus sur la main du joueur. */
export function v5TurnFrame(
    elapsedMs: number,
    options: {
        seat?: number | null;
        selfSeat?: number | null;
        durationMs?: number;
        reducedMotion?: boolean;
    } = {},
): V5TurnFrame {
    const duration = Math.max(1, finiteOr(options.durationMs, V5_TURN_TRANSITION_MS));
    const isSelf =
        typeof options.seat === "number" &&
        Number.isFinite(options.seat) &&
        typeof options.selfSeat === "number" &&
        Number.isFinite(options.selfSeat) &&
        Math.floor(options.seat) === Math.floor(options.selfSeat);
    const elapsed = finiteOr(elapsedMs, -1);
    if (options.reducedMotion || elapsed < 0 || elapsed >= duration) {
        return {
            active: false,
            progress: elapsed >= duration ? 1 : 0,
            isSelf,
            ringRadius: 0,
            ringOpacity: 0,
            pulseScale: 1,
            focusAlpha: 0,
        };
    }
    const progress = clamp01(elapsed / duration);
    const ease = easeOutCubic(progress);
    return {
        active: true,
        progress,
        isSelf,
        ringRadius: 26 + 22 * ease,
        ringOpacity: finiteOr((1 - progress) * 0.8, 0),
        pulseScale: finiteOr(1 + 0.06 * Math.sin(Math.PI * progress), 1),
        focusAlpha: isSelf ? finiteOr((1 - progress) * 0.5, 0) : 0,
    };
}

export interface V5CollectFrameInput {
    readonly index: number;
    readonly count: number;
    readonly start: FxPoint;
    readonly end: FxPoint;
    readonly winnerSeat: number | null;
    readonly seat: number;
    readonly elapsedMs: number;
    readonly highlightMs: number;
    readonly durationMs: number;
    readonly destination: CollectDestination;
    readonly effect?: V5EffectKind | null;
    readonly reducedMotion?: boolean;
}

export interface V5CollectFrame {
    readonly progress: number;
    readonly highlightT: number;
    readonly moveT: number;
    readonly x: number;
    readonly y: number;
    readonly rotation: number;
    readonly scale: number;
    readonly alpha: number;
    readonly haloRadius: number;
    readonly haloOpacity: number;
    readonly winnerElevation: number;
    readonly winnerGlow: number;
    readonly winnerScale: number;
    readonly seatBounce: number;
    readonly seatLift: number;
    readonly seatGlow: number;
    readonly freezeActive: boolean;
    readonly freezeFlash: number;
    readonly shakeX: number;
    readonly shakeY: number;
    readonly shakeActive: boolean;
}

/**
 * Frame d'une carte pendant la résolution : surbrillance du gagnant, halo,
 * ramassage en éventail vers le gagnant, destruction/dispersion, pulsation du
 * siège gagnant, freeze capture Pirate→Sirène et secousse bornée.
 */
export function v5CollectFrame(input: V5CollectFrameInput): V5CollectFrame {
    const duration = Math.max(1, finiteOr(input.durationMs, SCENE_COLLECT_MS));
    const elapsed = Math.max(0, finiteOr(input.elapsedMs, 0));
    const highlight = clamp(input.highlightMs, 0, duration, SCENE_COLLECT_HIGHLIGHT_MS);
    const moveMs = Math.max(1, duration - highlight);
    const progress = normalizeFxProgress(elapsed / duration);
    const highlightT = clamp01(elapsed / Math.max(1, highlight));
    const moveT = clamp01((elapsed - highlight) / moveMs);
    const start: FxPoint = {
        x: finiteOr(input.start?.x, 0),
        y: finiteOr(input.start?.y, 0),
    };
    const end: FxPoint = {
        x: finiteOr(input.end?.x, 0),
        y: finiteOr(input.end?.y, 0),
    };
    const index = Math.max(0, Math.floor(finiteOr(input.index, 0)));
    const count = Math.max(1, Math.floor(finiteOr(input.count, 1)));
    const baseRotation = ((index % 5) - 2) * 0.04;
    const reduced = Boolean(input.reducedMotion);

    if (reduced) {
        const settled = input.destination === "self" || input.destination === "seat";
        return {
            progress,
            highlightT,
            moveT,
            x: settled ? end.x : start.x,
            y: settled ? end.y : start.y,
            rotation: 0,
            scale: 1,
            alpha: moveT >= 1 ? 0 : 1,
            haloRadius: 0,
            haloOpacity: 0,
            winnerElevation: 0,
            winnerGlow: 0,
            winnerScale: 1,
            seatBounce: 0,
            seatLift: 0,
            seatGlow: 0,
            freezeActive: false,
            freezeFlash: 0,
            shakeX: 0,
            shakeY: 0,
            shakeActive: false,
        };
    }

    const seatFrame = seatVictoryFrame(
        input.winnerSeat ?? input.seat,
        input.winnerSeat,
        clamp01(elapsed / FX_SEAT_VICTORY_MS),
    );
    const winnerIndex =
        typeof input.winnerSeat === "number" && Number.isFinite(input.winnerSeat)
            ? input.winnerSeat
            : null;
    void winnerIndex;
    const halo = collectHaloFrame(clamp01(elapsed / Math.max(FX_COLLECT_HALO_MS, duration)));
    const isWinner =
        input.winnerSeat !== null &&
        Number.isFinite(input.winnerSeat) &&
        Math.floor(input.seat) === Math.floor(input.winnerSeat);
    const pulse = moveT <= 0 && isWinner ? 1 + 0.12 * Math.sin(Math.PI * highlightT) : 1;
    const ease = easeOutCubic(moveT);
    const restX = start.x;
    const restY = start.y;
    const spreadX = (index - (count - 1) / 2) * 4;
    let x = restX;
    let y = restY;
    let rotation = baseRotation;
    let scale = pulse;
    let alpha = 1;

    if (input.destination === "destroyed") {
        const sink = easeInOutQuad(moveT);
        x = restX + Math.sin(moveT * 8 + index) * 8;
        y = restY + 64 * sink;
        rotation = baseRotation + 0.4 * sink;
        scale = pulse * (1 - 0.8 * sink);
        alpha = 1 - moveT;
    } else if (input.destination === "discarded") {
        const dir = index % 2 === 0 ? -1 : 1;
        const scatter = easeInOutQuad(moveT);
        x = restX + dir * 84 * scatter;
        y = restY + 18 * Math.sin(Math.PI * scatter);
        rotation = baseRotation + dir * 0.5 * scatter;
        scale = pulse * (1 - 0.15 * scatter);
        alpha = 1 - scatter * 0.9;
    } else if (input.destination === "none") {
        scale = pulse * (1 - 0.2 * ease);
        alpha = 1 - moveT;
    } else {
        const targetX = end.x + spreadX;
        const targetY = end.y;
        const fan = isWinner ? -14 : -8;
        x = lerp(restX, targetX, ease);
        y = lerp(restY, targetY, ease) - fan * Math.sin(Math.PI * ease);
        rotation = baseRotation + ((index % 3) - 1) * 0.25 * ease;
        scale = pulse * lerp(1, 0.55, ease);
        alpha = 1 - clamp01((moveT - 0.72) / 0.28);
    }

    const effect = input.effect ?? null;
    const shakeKind = effect ? v5ShakeKindForEffect(effect) : null;
    const shake = shakeKind ? screenShakeFrame(shakeKind, elapsed) : { x: 0, y: 0, active: false };
    const freeze =
        effect === "capture" ? pirateCaptureFreeze(elapsed, { durationMs: FX_PIRATE_CAPTURE_FREEZE_MS }) : null;
    const winnerGlow = isWinner ? seatFrame.glow : 0;

    return {
        progress,
        highlightT,
        moveT,
        x: finiteOr(x, restX),
        y: finiteOr(y, restY),
        rotation: finiteOr(rotation, 0),
        scale: finiteOr(scale, 1),
        alpha: finiteOr(clamp01(alpha), 1),
        haloRadius: finiteOr(halo.radius, 0),
        haloOpacity: finiteOr(halo.opacity, 0),
        winnerElevation: finiteOr(isWinner ? -10 * easeOutCubic(highlightT) : 0, 0),
        winnerGlow,
        winnerScale: finiteOr(isWinner ? 1 + 0.12 * highlightT + winnerGlow * 0.08 : 1, 1),
        seatBounce: finiteOr(seatFrame.bounce, 0),
        seatLift: finiteOr(seatFrame.lift, 0),
        seatGlow: finiteOr(seatFrame.glow, 0),
        freezeActive: Boolean(freeze?.active),
        freezeFlash: finiteOr(freeze?.flashOpacity ?? 0, 0),
        shakeX: finiteOr(shake.x, 0),
        shakeY: finiteOr(shake.y, 0),
        shakeActive: Boolean(shake.active),
    };
}

export interface V5EffectFrame {
    readonly active: boolean;
    readonly progress: number;
    readonly glow: number;
    readonly flash: number;
    readonly scale: number;
    readonly shakeX: number;
    readonly shakeY: number;
    readonly shakeActive: boolean;
    readonly freezeActive: boolean;
    readonly freezeFlash: number;
    readonly recoil: number;
    readonly waveAmplitude: number;
    readonly particleOpacity: number;
}

/**
 * Frame d'un effet spécial : enveloppe bornée, secousse ≤ 6 px selon l'effet,
 * flash court, gel capture ~300 ms ; réduit à un fondu en reduced-motion.
 */
export function v5EffectFrame(
    effect: V5EffectKind,
    elapsedMs: number,
    options: { durationMs?: number; reducedMotion?: boolean } = {},
): V5EffectFrame {
    const duration = Math.max(1, finiteOr(options.durationMs, V5_EFFECT_DURATION_MS[effect] ?? 400));
    const elapsed = finiteOr(elapsedMs, -1);
    const active = elapsed >= 0 && elapsed < duration;
    const progress = normalizeFxProgress(active ? elapsed / duration : elapsed >= duration ? 1 : 0);
    if (!active || options.reducedMotion) {
        return {
            active: options.reducedMotion ? active : false,
            progress,
            glow: options.reducedMotion && active ? Math.sin(Math.PI * progress) * 0.5 : 0,
            flash: 0,
            scale: 1,
            shakeX: 0,
            shakeY: 0,
            shakeActive: false,
            freezeActive: false,
            freezeFlash: 0,
            recoil: 0,
            waveAmplitude: 0,
            particleOpacity: 0,
        };
    }
    const shakeKind = v5ShakeKindForEffect(effect);
    const shake = shakeKind
        ? screenShakeFrame(shakeKind, elapsed)
        : { x: 0, y: 0, active: false };
    const freeze =
        effect === "capture"
            ? pirateCaptureFreeze(elapsed, { durationMs: V5_CAPTURE_FREEZE_MS })
            : { active: false, flashOpacity: 0 };
    const fadeIn = Math.min(1, progress * 6);
    const fadeOut = Math.min(1, (1 - progress) * 6);
    const envelope = Math.max(0, fadeIn * fadeOut);
    return {
        active: true,
        progress,
        glow: finiteOr(envelope, 0),
        flash:
            effect === "cannon"
                ? finiteOr(Math.max(0, 1 - progress * 3.2), 0)
                : effect === "skull"
                  ? finiteOr(0.35 * Math.sin(Math.PI * progress), 0)
                  : 0,
        scale: finiteOr(1 + 0.14 * Math.sin(Math.PI * progress), 1),
        shakeX: finiteOr(shake.x, 0),
        shakeY: finiteOr(shake.y, 0),
        shakeActive: Boolean(shake.active),
        freezeActive: Boolean(freeze.active),
        freezeFlash: finiteOr(freeze.flashOpacity, 0),
        recoil: finiteOr(effect === "cannon" ? 10 * Math.sin(Math.PI * progress) : 0, 0),
        waveAmplitude: finiteOr(effect === "whale" ? 16 * envelope : 0, 0),
        particleOpacity: finiteOr(envelope, 0),
    };
}

export interface V5ScoreFrame {
    readonly progress: number;
    readonly displayedValue: number;
    readonly pop: number;
    readonly alpha: number;
    readonly glow: number;
}

/** Frame de score : pop + count-up visuel borné à la valeur finale. */
export function v5ScoreFrame(
    elapsedMs: number,
    total: number,
    options: { durationMs?: number; reducedMotion?: boolean } = {},
): V5ScoreFrame {
    const duration = Math.max(1, finiteOr(options.durationMs, SCENE_SCORE_POP_MS));
    const elapsed = Math.max(0, finiteOr(elapsedMs, 0));
    const progress = normalizeFxProgress(elapsed / duration);
    const safeTotal = Math.max(-999, Math.min(999, Math.round(finiteOr(total, 0))));
    if (options.reducedMotion) {
        return {
            progress,
            displayedValue: safeTotal,
            pop: 1,
            alpha: progress >= 1 ? 0 : 1,
            glow: 0,
        };
    }
    const eased = easeOutCubic(progress);
    const displayedValue = Math.round(safeTotal * eased);
    const pop =
        progress < 0.4 ? 0.7 + 0.42 * easeOutCubic(progress / 0.4) : 1.12 - 0.12 * ((progress - 0.4) / 0.6);
    return {
        progress,
        displayedValue,
        pop: finiteOr(pop, 1),
        alpha: finiteOr(1 - clamp01((progress - 0.7) / 0.3), 1),
        glow: finiteOr(Math.sin(Math.PI * progress), 0),
    };
}

/* -------------------------------------------------------------------------- */
/* Petits helpers exportés pour les tests et la scène                         */
/* -------------------------------------------------------------------------- */

export function v5DealLandingAtMs(deal: Pick<DealCue, "delayMs" | "durationMs">): number {
    return Math.max(0, finiteOr(deal.delayMs + deal.durationMs - V5_DEAL_LAND_MS, 0));
}

export function v5PlayLandingAtMs(play: Pick<PlayCue, "delayMs" | "liftMs" | "durationMs">): number {
    const lift = Math.max(1, finiteOr(play.liftMs, SCENE_PLAY_LIFT_MS));
    const duration = Math.max(2, finiteOr(play.durationMs, SCENE_PLAY_MS));
    const move = Math.max(1, Math.min(V5_PLAY_MOVE_MS, duration - lift));
    return Math.max(0, finiteOr(play.delayMs + lift + move, 0));
}

export function v5EffectDurationMs(effect: V5EffectKind): number {
    return V5_EFFECT_DURATION_MS[effect] ?? 400;
}

export function v5ArcDurationMs(): number {
    return FX_CARD_ARC_MS;
}

export function v5LeaderMarkerMs(): number {
    return SCENE_LEADER_MARKER_MS;
}

export function v5PodiumMs(): number {
    return SCENE_PODIUM_MS;
}

export function v5RoundClearMs(): number {
    return SCENE_ROUND_CLEAR_MS;
}

export function v5DealCardMs(): number {
    return SCENE_DEAL_CARD_MS;
}

export function v5BidRevealMs(): number {
    return SCENE_BID_REVEAL_MS;
}

export function v5ScorePopMs(): number {
    return SCENE_SCORE_POP_MS;
}

export function v5PirateCaptureFreezeMs(): number {
    return FX_PIRATE_CAPTURE_FREEZE_MS;
}

export function v5SeatVictoryMs(): number {
    return FX_SEAT_VICTORY_MS;
}

/** Nettoyage des valeurs non finies d'un frame (garde-fou de test/scène). */
export function v5AllFinite<T extends Record<string, unknown>>(frame: T): boolean {
    return Object.values(frame).every((value) => {
        if (typeof value === "number") return Number.isFinite(value);
        if (typeof value === "boolean" || typeof value === "string" || value === null) return true;
        return true;
    });
}
