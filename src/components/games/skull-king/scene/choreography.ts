/**
 * Chorégraphie pure de la scène PixiJS du Chouque.
 *
 * Aucun import PixiJS ni DOM obligatoire ici : uniquement des types et des
 * fonctions déterministes, testables en environnement `node`. Le DOM reste la
 * source d'interaction et d'accessibilité ; la scène ne contient aucune règle
 * de jeu et ne lit jamais une main adverse (les cartes des autres sièges sont
 * toujours des dos anonymes).
 */

import type { PlayerView } from "@/lib/games/skull-king/view";
import {
    resolutionEffectKind,
    type SkullKingResolutionEffect,
} from "@/lib/games/skull-king/ui";

/* -------------------------------------------------------------------------- */
/* Constantes de timings (ms)                                                 */
/* -------------------------------------------------------------------------- */

export const SCENE_DEAL_CARD_MS = 220;
export const SCENE_DEAL_FLIP_MS = 180;
export const SCENE_DEAL_STAGGER_NOMINAL_MS = 55;
export const SCENE_DEAL_STAGGER_MIN_MS = 45;
export const SCENE_DEAL_STAGGER_MAX_MS = 70;
export const SCENE_DEAL_MAX_MS = 1_500;

export const SCENE_ROUND_CLEAR_MS = 220;
export const SCENE_LEADER_MARKER_MS = 300;
export const SCENE_BID_REVEAL_MS = 250;

export const SCENE_PLAY_LIFT_MS = 90;
export const SCENE_PLAY_MOVE_MS = 180;
export const SCENE_PLAY_SETTLE_MS = 90;
export const SCENE_PLAY_MS =
    SCENE_PLAY_LIFT_MS + SCENE_PLAY_MOVE_MS + SCENE_PLAY_SETTLE_MS;
export const SCENE_PLAY_STAGGER_MS = 60;

export const SCENE_COLLECT_HIGHLIGHT_MS = 120;
export const SCENE_COLLECT_MOVE_MS = 320;
export const SCENE_COLLECT_MS = SCENE_COLLECT_HIGHLIGHT_MS + SCENE_COLLECT_MOVE_MS;

export const SCENE_EFFECT_DURATION_MS: Readonly<Record<SkullKingResolutionEffect, number>> = {
    kraken: 650,
    whale: 650,
    skull: 550,
};

export const SCENE_SCORE_POP_MS = 200;
export const SCENE_PODIUM_MS = 600;

export const SCENE_MAX_DELTA_MS = 50;
export const SCENE_AMBIENT_MAX_PARTICLES = 60;
export const SCENE_AMBIENT_COUNT = 36;

/** Dimensions des cartes posées au centre (v4) : plus de plafond fixe à 68 px. */
export const SCENE_CARD_ASPECT = 280 / 435;
export const SCENE_TRICK_CARD_MIN_HEIGHT = 52;
export const SCENE_TRICK_CARD_MAX_HEIGHT = 168;
export const SCENE_TRICK_CARD_GAP_RATIO = 0.18;

export interface SceneTrickCardSizeInput {
    stageWidth: number;
    stageHeight: number;
    /** Nombre de cartes actuellement sur le pli (réduit la taille pour rester dans le centre). */
    playCount?: number;
    /** Nombre total de sièges (pression légère à 7–9 joueurs). */
    seatCount?: number;
}

/**
 * Taille (px) d'une carte du pli dans la scène Pixi : proportionnelle à la place
 * disponible, réduite quand le pli se remplit ou que la table est petite.
 * Fonction pure et bornée : jamais sous 52 px de haut, jamais au-delà de 168 px.
 */
export function sceneTrickCardSize(input: SceneTrickCardSizeInput): {
    width: number;
    height: number;
} {
    const stageWidth =
        Number.isFinite(input.stageWidth) && input.stageWidth > 0 ? input.stageWidth : 1;
    const stageHeight =
        Number.isFinite(input.stageHeight) && input.stageHeight > 0 ? input.stageHeight : 1;
    const playCount = Number.isFinite(input.playCount)
        ? Math.max(1, Math.min(9, Math.floor(input.playCount as number)))
        : 1;
    const seatCount = Number.isFinite(input.seatCount)
        ? Math.max(1, Math.min(9, Math.floor(input.seatCount as number)))
        : 1;
    const centerWidth = Math.min(stageWidth * 0.9, 960);
    const byWidth =
        centerWidth / (playCount * (SCENE_CARD_ASPECT + SCENE_TRICK_CARD_GAP_RATIO));
    const heightShare = playCount > 4 ? 0.34 : 0.42;
    const byHeight = stageHeight * heightShare;
    const seatPressure = seatCount > 6 ? 0.9 : seatCount > 4 ? 0.95 : 1;
    const ideal =
        Math.min(byWidth, byHeight, SCENE_TRICK_CARD_MAX_HEIGHT) * seatPressure;
    const height = Math.max(SCENE_TRICK_CARD_MIN_HEIGHT, ideal);
    return { width: Math.round(height * SCENE_CARD_ASPECT), height: Math.round(height) };
}

/** Toutes les transitions hors effets restent sous ce plafond (ms). */
export const SCENE_TRANSITION_BUDGET_MS = 450;

/* -------------------------------------------------------------------------- */
/* Capacité et repli                                                          */
/* -------------------------------------------------------------------------- */

export type SceneQuality = "low" | "high";

export interface SceneCapabilityInput {
    quality: SceneQuality | string | null | undefined;
    reducedMotion: boolean;
    webgl2: boolean;
}

/**
 * Fail-closed : la scène n'est activée que si la qualité est haute, sans
 * réduction de mouvement et avec un contexte WebGL2 réellement disponible.
 */
export function shouldEnableScene(input: SceneCapabilityInput): boolean {
    return input.quality === "high" && input.reducedMotion === false && input.webgl2 === true;
}

/** Sonde WebGL2 sans jamais lever : renvoie `false` si le contexte est absent. */
export function probeWebgl2(
    createCanvas?: () => { getContext: (id: string) => unknown } | null,
): boolean {
    try {
        const canvas = createCanvas
            ? createCanvas()
            : typeof document === "undefined"
              ? null
              : (document.createElement("canvas") as unknown as {
                    getContext: (id: string) => unknown;
                });
        if (!canvas || typeof canvas.getContext !== "function") return false;
        const context = canvas.getContext("webgl2");
        return Boolean(context);
    } catch {
        return false;
    }
}

/* -------------------------------------------------------------------------- */
/* Instantané de scène — uniquement des données publiques / visibles          */
/* -------------------------------------------------------------------------- */

export interface ScenePlay {
    seat: number;
    cardId: string;
    isExtraVolley: boolean;
}

export interface SceneResolution {
    key: string;
    trickIndex: number;
    winnerSeat: number | null;
    winningPlayIndex: number | null;
    destroyed: boolean;
    discarded: boolean;
    activeCreature: string | null;
    plays: readonly ScenePlay[];
}

export interface SceneBid {
    seat: number;
    value: number | null;
}

export interface SceneScore {
    seat: number;
    score: number;
}

export interface SceneScoreEntry {
    seat: number;
    total: number;
    delta: number;
    bonusCount: number;
}

export interface SceneSnapshot {
    round: number;
    phase: string;
    cardsDealt: number;
    drawPileCount: number;
    selfSeat: number | null;
    /** Cartes visibles du joueur uniquement (jamais celles des autres). */
    selfHand: readonly string[];
    seats: readonly number[];
    turnSeat: number | null;
    leaderSeat: number | null;
    bidsRevealed: boolean;
    bids: readonly SceneBid[];
    trickIndex: number | null;
    plays: readonly ScenePlay[];
    resolution: SceneResolution | null;
    resolutionKey: string | null;
    scores: readonly SceneScore[];
    roundScoreKey: string | null;
    roundScore: readonly SceneScoreEntry[];
    winnerSeats: readonly number[] | null;
}

function sortedUnique(values: readonly number[]): number[] {
    return [...new Set(values)].sort((a, b) => a - b);
}

/**
 * Construit l'instantané de scène depuis la vue filtrée par le serveur.
 * Les seules cartes exposées sont celles déjà publiques (pli, résolution) ou
 * la main du joueur lui-même ; les adversaires ne transmettent qu'un nombre
 * de cartes, jamais une identité.
 */
export function buildSceneSnapshot(view: PlayerView): SceneSnapshot {
    const selfSeat = view.self?.seat ?? null;
    const seats = sortedUnique([
        ...view.players.map((player) => player.seat),
        ...(view.ghost ? [view.ghost.seat] : []),
        ...(selfSeat !== null ? [selfSeat] : []),
    ]);

    const bids: SceneBid[] = view.bidsRevealed
        ? view.players
              .filter((player) => player.bid !== null)
              .map((player) => ({ seat: player.seat, value: player.bid }))
              .sort((a, b) => a.seat - b.seat)
        : [];

    const trickPlays: ScenePlay[] = (view.trick?.plays ?? []).map((play) => ({
        seat: play.seat,
        cardId: play.cardId,
        isExtraVolley: play.isExtraVolley,
    }));

    let resolution: SceneResolution | null = null;
    if (view.lastResolution) {
        const record = view.lastResolution;
        const plays: ScenePlay[] = record.plays.map((play) => ({
            seat: play.seat,
            cardId: play.cardId,
            isExtraVolley: play.isExtraVolley,
        }));
        const effect = resolutionEffectKind(plays, record.activeCreature);
        const key = `${view.round}:${record.trickIndex}:${plays.length}:${record.winnerSeat ?? "none"}:${record.destroyed ? 1 : 0}:${record.discarded ? 1 : 0}:${effect ?? "none"}`;
        resolution = {
            key,
            trickIndex: record.trickIndex,
            winnerSeat: record.winnerSeat,
            winningPlayIndex: record.winningPlayIndex,
            destroyed: record.destroyed,
            discarded: record.discarded,
            activeCreature: record.activeCreature ?? null,
            plays,
        };
    }

    const scores: SceneScore[] = view.players
        .map((player) => ({ seat: player.seat, score: player.score }))
        .sort((a, b) => a.seat - b.seat);

    const roundScore: SceneScoreEntry[] = view.roundScore
        ? view.roundScore
              .map((breakdown) => ({
                  seat: breakdown.seat,
                  total: breakdown.total,
                  delta: breakdown.total,
                  bonusCount: breakdown.bonusLines.length,
              }))
              .sort((a, b) => a.seat - b.seat)
        : [];
    const roundScoreKey = view.roundScore
        ? `${view.round}:${roundScore.map((entry) => `${entry.seat}:${entry.total}:${entry.bonusCount}`).join("|")}`
        : null;

    return {
        round: view.round,
        phase: view.phase,
        cardsDealt: view.cardsDealt,
        drawPileCount: view.drawPileCount,
        selfSeat,
        selfHand: view.self ? [...view.self.hand] : [],
        seats,
        turnSeat: view.turnSeat,
        leaderSeat: view.trick?.leaderSeat ?? view.roundLeaderSeat ?? null,
        bidsRevealed: view.bidsRevealed,
        bids,
        trickIndex: view.trick?.index ?? null,
        plays: trickPlays,
        resolution,
        resolutionKey: resolution?.key ?? null,
        scores,
        roundScoreKey,
        roundScore,
        winnerSeats: view.winnerSeats ? [...view.winnerSeats] : null,
    };
}

/* -------------------------------------------------------------------------- */
/* Événements de scène                                                        */
/* -------------------------------------------------------------------------- */

interface CueBase {
    /** Décalage depuis le début de la transition (ms). */
    readonly delayMs: number;
    /** Durée propre du cue (ms) ; 0 pour un cue persistant comme le tour actif. */
    readonly durationMs: number;
}

export interface RoundClearCue extends CueBase {
    readonly type: "roundClear";
}

export interface DealCue extends CueBase {
    readonly type: "deal";
    readonly seat: number;
    readonly cardIndex: number;
    readonly index: number;
    /** Identité uniquement pour la main du joueur ; `null` = dos de carte. */
    readonly cardId: string | null;
    readonly faceUp: boolean;
    readonly flipMs: number;
}

export interface LeaderMarkerCue extends CueBase {
    readonly type: "leaderMarker";
    readonly seat: number;
}

export interface BidRevealCue extends CueBase {
    readonly type: "bidReveal";
    readonly entries: readonly { readonly seat: number; readonly value: number }[];
}

export interface PlayCue extends CueBase {
    readonly type: "play";
    readonly seat: number;
    readonly cardId: string;
    readonly isExtraVolley: boolean;
    readonly liftMs: number;
    readonly tiltDeg: number;
}

export type CollectDestination = "self" | "seat" | "destroyed" | "discarded" | "none";

export interface CollectCue extends CueBase {
    readonly type: "collect";
    readonly winnerSeat: number | null;
    readonly winnerPlayIndex: number | null;
    readonly destination: CollectDestination;
    readonly highlightMs: number;
    readonly plays: readonly ScenePlay[];
    /** Créature active de la résolution (effets v5 : Tortue, Baleine, etc.). */
    readonly activeCreature?: string | null;
}

export interface EffectCue extends CueBase {
    readonly type: "effect";
    readonly kind: SkullKingResolutionEffect;
}

export interface ScoreCue extends CueBase {
    readonly type: "score";
    readonly entries: readonly SceneScoreEntry[];
}

export interface PodiumCue extends CueBase {
    readonly type: "podium";
    readonly winnerSeats: readonly number[];
}

export interface TurnCue extends CueBase {
    readonly type: "turn";
    readonly seat: number | null;
    readonly persistent: true;
}

export type SceneCue =
    | RoundClearCue
    | DealCue
    | LeaderMarkerCue
    | BidRevealCue
    | PlayCue
    | CollectCue
    | EffectCue
    | ScoreCue
    | PodiumCue
    | TurnCue;

export function isPersistentCue(cue: SceneCue): cue is TurnCue {
    return cue.type === "turn";
}

/** Cue de halo de tour actif, persistant tant que le siège ne change pas. */
export function turnCue(seat: number | null): TurnCue {
    return { type: "turn", seat, delayMs: 0, durationMs: 0, persistent: true };
}

/** Décalage de distribution borné : ~55 ms/carte, jamais au-delà de 1,5 s. */
export function sceneDealStaggerMs(totalCards: number): number {
    const count = Number.isFinite(totalCards) ? Math.max(0, Math.floor(totalCards)) : 0;
    if (count <= 1) return 0;
    const budget = SCENE_DEAL_MAX_MS - SCENE_DEAL_CARD_MS;
    return Math.max(0, Math.min(SCENE_DEAL_STAGGER_NOMINAL_MS, Math.floor(budget / (count - 1))));
}

/** Durée totale (dernière carte comprise) d'une distribution de `cards` cartes. */
export function sceneDealDurationMs(totalCards: number): number {
    const count = Number.isFinite(totalCards) ? Math.max(0, Math.floor(totalCards)) : 0;
    if (count <= 0) return 0;
    return SCENE_DEAL_CARD_MS + sceneDealStaggerMs(count) * (count - 1);
}

function buildDealCues(next: SceneSnapshot, baseDelay: number): DealCue[] {
    const seats = next.seats;
    if (seats.length === 0 || next.cardsDealt <= 0) return [];
    const rounds = Math.max(0, Math.floor(next.cardsDealt));
    const totalCards = seats.length * rounds;
    const stagger = sceneDealStaggerMs(totalCards);
    const cues: DealCue[] = [];
    let order = 0;
    for (let cardIndex = 0; cardIndex < rounds; cardIndex += 1) {
        for (const seat of seats) {
            const isSelf = next.selfSeat !== null && seat === next.selfSeat;
            const visibleCard = isSelf ? (next.selfHand[cardIndex] ?? null) : null;
            cues.push({
                type: "deal",
                seat,
                cardIndex,
                index: order,
                cardId: visibleCard,
                faceUp: visibleCard !== null,
                flipMs: SCENE_DEAL_FLIP_MS,
                delayMs: baseDelay + order * stagger,
                durationMs: SCENE_DEAL_CARD_MS,
            });
            order += 1;
        }
    }
    return cues;
}

function buildTurnCue(next: SceneSnapshot, prev: SceneSnapshot): TurnCue[] {
    if (next.turnSeat === prev.turnSeat) return [];
    return [
        {
            type: "turn",
            seat: next.turnSeat,
            delayMs: 0,
            durationMs: 0,
            persistent: true,
        },
    ];
}

/**
 * Dérive les cues de scène entre deux instantanés successifs.
 *
 * · `prev === null` : simple prise de repère, aucune animation au montage.
 * · nouvel état pendant une animation : le composant appelle `pushCues`, qui
 *   solde les cues en cours (`skipToEnd`) sans attendre le serveur.
 * · aucune mutation des instantanés d'entrée, aucune règle de jeu.
 */
export function deriveSceneCues(
    prev: SceneSnapshot | null,
    next: SceneSnapshot,
): SceneCue[] {
    if (prev === null) return [];

    const cues: SceneCue[] = [];
    const roundReset =
        next.round !== prev.round ||
        (prev.phase === "GAME_END" && next.phase !== "GAME_END" && next.phase !== "LOBBY");

    const turnCues: TurnCue[] = buildTurnCue(next, prev);

    if (roundReset) {
        const clearDelay = 0;
        if (
            prev.plays.length > 0 ||
            prev.resolution !== null ||
            prev.phase === "ROUND_SCORING" ||
            prev.phase === "GAME_END"
        ) {
            cues.push({
                type: "roundClear",
                delayMs: clearDelay,
                durationMs: SCENE_ROUND_CLEAR_MS,
            });
        }
        const dealBase = prev.plays.length > 0 || prev.resolution !== null ? SCENE_ROUND_CLEAR_MS : 0;
        if (next.phase !== "GAME_END" && next.cardsDealt > 0) {
            cues.push(...buildDealCues(next, dealBase));
            if (next.leaderSeat !== null) {
                const dealEnd = dealBase + sceneDealDurationMs(next.seats.length * next.cardsDealt);
                cues.push({
                    type: "leaderMarker",
                    seat: next.leaderSeat,
                    delayMs: dealEnd,
                    durationMs: SCENE_LEADER_MARKER_MS,
                });
            }
        }
    }

    if (next.bidsRevealed && !prev.bidsRevealed && next.bids.length > 0) {
        cues.push({
            type: "bidReveal",
            entries: next.bids
                .filter((bid): bid is { seat: number; value: number } => bid.value !== null)
                .map((bid) => ({ seat: bid.seat, value: bid.value })),
            delayMs: 0,
            durationMs: SCENE_BID_REVEAL_MS,
        });
    }

    if (!roundReset) {
        const trickChanged = next.trickIndex !== prev.trickIndex;
        const newPlays =
            next.plays.length > prev.plays.length
                ? next.plays.slice(prev.plays.length)
                : trickChanged && next.plays.length > 0
                  ? next.plays
                  : [];
        for (let index = 0; index < newPlays.length; index += 1) {
            const play = newPlays[index];
            cues.push({
                type: "play",
                seat: play.seat,
                cardId: play.cardId,
                isExtraVolley: play.isExtraVolley,
                liftMs: SCENE_PLAY_LIFT_MS,
                tiltDeg: ((play.seat * 7) % 9) - 4,
                delayMs: index * SCENE_PLAY_STAGGER_MS,
                durationMs: SCENE_PLAY_MS,
            });
        }
    }

    const newResolution =
        !roundReset &&
        next.resolution !== null &&
        next.resolutionKey !== null &&
        next.resolutionKey !== prev.resolutionKey
            ? next.resolution
            : null;
    if (newResolution) {
        const destination: CollectDestination = newResolution.destroyed
            ? "destroyed"
            : newResolution.discarded
              ? "discarded"
              : newResolution.winnerSeat === null
                ? "none"
                : next.selfSeat !== null && newResolution.winnerSeat === next.selfSeat
                  ? "self"
                  : "seat";
        cues.push({
            type: "collect",
            winnerSeat: newResolution.winnerSeat,
            winnerPlayIndex: newResolution.winningPlayIndex,
            destination,
            highlightMs: SCENE_COLLECT_HIGHLIGHT_MS,
            plays: newResolution.plays,
            activeCreature: newResolution.activeCreature,
            delayMs: 0,
            durationMs: SCENE_COLLECT_MS,
        });
        const effect = resolutionEffectKind(
            newResolution.plays,
            newResolution.activeCreature,
        );
        if (effect) {
            cues.push({
                type: "effect",
                kind: effect,
                delayMs: 0,
                durationMs: SCENE_EFFECT_DURATION_MS[effect],
            });
        }
    }

    const newRoundScore =
        next.roundScoreKey !== null &&
        next.roundScoreKey !== prev.roundScoreKey &&
        next.roundScore.length > 0;
    if (newRoundScore) {
        cues.push({
            type: "score",
            // `roundScore` porte déjà le total de la manche et son écart (bonus
            // compris) : on ne recalcule rien ici, aucune règle de score.
            entries: next.roundScore.map((entry) => ({ ...entry })),
            delayMs: 0,
            durationMs: SCENE_SCORE_POP_MS,
        });
    }

    if (next.phase === "GAME_END" && prev.phase !== "GAME_END") {
        cues.push({
            type: "podium",
            winnerSeats: next.winnerSeats ? [...next.winnerSeats] : [],
            delayMs: 0,
            durationMs: SCENE_PODIUM_MS,
        });
    }

    const sortedAnimated = cues
        .map((cue, index) => ({ cue, index }))
        .sort((a, b) => a.cue.delayMs - b.cue.delayMs || a.index - b.index)
        .map((entry) => entry.cue);
    return [...sortedAnimated, ...turnCues];
}

/* -------------------------------------------------------------------------- */
/* Timeline : avance, skip, interruption                                      */
/* -------------------------------------------------------------------------- */

export interface SceneTimelineState {
    readonly cues: readonly SceneCue[];
    readonly elapsedMs: number;
    /** Cues terminés normalement (non persistants). */
    readonly completedCount: number;
    /** Cues écourtés (skip manuel ou nouvel événement pendant l'animation). */
    readonly skippedCount: number;
}

export const EMPTY_TIMELINE: SceneTimelineState = {
    cues: [],
    elapsedMs: 0,
    completedCount: 0,
    skippedCount: 0,
};

export function clampDeltaMs(deltaMs: number, max = SCENE_MAX_DELTA_MS): number {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return 0;
    const bound = Number.isFinite(max) && max > 0 ? max : SCENE_MAX_DELTA_MS;
    return Math.min(deltaMs, bound);
}

/** Progression 0..1 d'un cue à l'instant `elapsedMs` (persistant = 1). */
export function cueProgress(cue: SceneCue, elapsedMs: number): number {
    if (isPersistentCue(cue)) return 1;
    if (!Number.isFinite(elapsedMs)) return 0;
    if (elapsedMs <= cue.delayMs) return 0;
    const duration = cue.durationMs;
    if (duration <= 0) return 1;
    return Math.min(1, (elapsedMs - cue.delayMs) / duration);
}

/** Temps local écoulé dans le cue (borné à sa durée, 0 avant son départ). */
export function cueLocalElapsedMs(cue: SceneCue, elapsedMs: number): number {
    if (!Number.isFinite(elapsedMs)) return 0;
    return Math.max(0, Math.min(cue.durationMs, elapsedMs - cue.delayMs));
}

/** Instant de fin du dernier cue animé (les cues persistants sont ignorés). */
export function totalDurationMs(cues: readonly SceneCue[]): number {
    let total = 0;
    for (const cue of cues) {
        if (isPersistentCue(cue)) continue;
        total = Math.max(total, cue.delayMs + cue.durationMs);
    }
    return total;
}

export function hasAnimatedCue(cues: readonly SceneCue[]): boolean {
    return cues.some((cue) => !isPersistentCue(cue));
}

/** Plus grand séjour restant avant la fin de l'animation (0 si plus rien). */
export function remainingDurationMs(cues: readonly SceneCue[], elapsedMs: number): number {
    const total = totalDurationMs(cues);
    if (!Number.isFinite(elapsedMs)) return total;
    return Math.max(0, total - Math.max(0, elapsedMs));
}

/** Avance la timeline en bornant le delta (tab caché, frame lente). */
export function advanceTimeline(
    state: SceneTimelineState,
    deltaMs: number,
): SceneTimelineState {
    if (!hasAnimatedCue(state.cues)) return state;
    const elapsed = state.elapsedMs + clampDeltaMs(deltaMs);
    const kept: SceneCue[] = [];
    let completed = state.completedCount;
    for (const cue of state.cues) {
        if (isPersistentCue(cue)) {
            kept.push(cue);
            continue;
        }
        if (elapsed >= cue.delayMs + cue.durationMs) {
            completed += 1;
        } else {
            kept.push(cue);
        }
    }
    return { ...state, cues: kept, elapsedMs: elapsed, completedCount: completed };
}

/**
 * Intègre de nouveaux cues :
 * · s'ils contiennent une animation et qu'une animation est en cours, les cues
 *   en cours sont immédiatement soldés (`skipToEnd`), l'état serveur prime ;
 * · un cue persistant `turn` remplace simplement l'ancien, sans interrompre.
 */
export function pushCues(
    state: SceneTimelineState,
    incoming: readonly SceneCue[],
): SceneTimelineState {
    if (incoming.length === 0) return state;
    const incomingAnimated = hasAnimatedCue(incoming);
    const currentAnimated = state.cues.filter((cue) => !isPersistentCue(cue));
    const skipped = state.skippedCount + (incomingAnimated ? currentAnimated.length : 0);
    const persistent = state.cues.filter(isPersistentCue);
    const incomingPersistent = incoming.filter(isPersistentCue);
    const animatedIncoming = incoming.filter((cue) => !isPersistentCue(cue));
    if (!incomingAnimated) {
        const incomingTypes = new Set(incomingPersistent.map((cue) => cue.type));
        const kept = state.cues.filter(
            (cue) => !(isPersistentCue(cue) && incomingTypes.has(cue.type)),
        );
        return {
            ...state,
            cues: [...kept, ...incomingPersistent],
            skippedCount: skipped,
        };
    }
    return {
        cues: [
            ...animatedIncoming,
            ...incomingPersistent,
            ...persistent.filter((cue) => !incomingPersistent.some((next) => next.type === cue.type)),
        ],
        elapsedMs: 0,
        completedCount: state.completedCount,
        skippedCount: skipped,
    };
}

/** Clic / touche : solde immédiatement les animations en cours, garde le halo. */
export function skipTimeline(state: SceneTimelineState): SceneTimelineState {
    if (!hasAnimatedCue(state.cues)) return state;
    const animatedCount = state.cues.filter((cue) => !isPersistentCue(cue)).length;
    return {
        cues: state.cues.filter(isPersistentCue),
        elapsedMs: 0,
        completedCount: state.completedCount,
        skippedCount: state.skippedCount + animatedCount,
    };
}

export function timelineIsIdle(state: SceneTimelineState): boolean {
    return !hasAnimatedCue(state.cues);
}

/** Siège du halo de tour actif, ou `null` si aucun. */
export function activeTurnSeat(state: SceneTimelineState): number | null {
    for (let index = state.cues.length - 1; index >= 0; index -= 1) {
        const cue = state.cues[index];
        if (cue.type === "turn") return cue.seat;
    }
    return null;
}

/* -------------------------------------------------------------------------- */
/* Ambiance discrète                                                          */
/* -------------------------------------------------------------------------- */

export interface AmbientSpecInput {
    sceneEnabled: boolean;
    hidden: boolean;
    quality: SceneQuality | string | null | undefined;
    reducedMotion: boolean;
}

export interface AmbientSpec {
    readonly enabled: boolean;
    readonly paused: boolean;
    readonly count: number;
}

/** Ambiance : rien en qualité basse / reduced-motion, pause si onglet caché. */
export function ambientSpec(input: AmbientSpecInput): AmbientSpec {
    if (!input.sceneEnabled || input.quality !== "high" || input.reducedMotion) {
        return { enabled: false, paused: true, count: 0 };
    }
    if (input.hidden) {
        return { enabled: true, paused: true, count: SCENE_AMBIENT_COUNT };
    }
    return { enabled: true, paused: false, count: SCENE_AMBIENT_COUNT };
}

export interface AmbientParticle {
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    readonly speed: number;
    readonly phase: number;
    readonly drift: number;
    readonly tone: 0 | 1 | 2;
}

function seedRandom(seed: number): () => number {
    let state = Number.isFinite(seed) ? Math.floor(seed) >>> 0 : 1;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

/** Pool déterministe de particules d'ambiance, plafonné à 60. */
export function ambientParticles(
    seed: number,
    count = SCENE_AMBIENT_COUNT,
): AmbientParticle[] {
    const bounded = Math.max(
        0,
        Math.min(SCENE_AMBIENT_MAX_PARTICLES, Number.isFinite(count) ? Math.floor(count) : 0),
    );
    const random = seedRandom(seed);
    const particles: AmbientParticle[] = [];
    for (let id = 0; id < bounded; id += 1) {
        particles.push({
            id,
            x: random(),
            y: random(),
            radius: 1.4 + random() * 1.8,
            speed: 0.06 + random() * 0.14,
            phase: random() * Math.PI * 2,
            drift: 0.02 + random() * 0.05,
            tone: (id % 3) as 0 | 1 | 2,
        });
    }
    return particles;
}

/** Position normalisée d'une particule à l'instant `timeSec` (déterministe). */
export function ambientParticlePosition(
    particle: AmbientParticle,
    timeSec: number,
): { x: number; y: number } {
    const t = Number.isFinite(timeSec) ? timeSec : 0;
    const y = (particle.y - t * particle.speed) % 1;
    const x =
        particle.x + Math.sin(t * particle.speed * 6 + particle.phase) * particle.drift;
    return {
        x: ((x % 1) + 1) % 1,
        y: ((y % 1) + 1) % 1,
    };
}
