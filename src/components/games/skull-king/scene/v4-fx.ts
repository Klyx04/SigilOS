/**
 * Helpers purs d'animations avancées du Chouque (lot v4-3).
 *
 * Aucun import PixiJS ni DOM : courbes et timings déterministes, bornés,
 * testables en `node`. La scène (`SkullKingScene.tsx`) les consommera au
 * moment du câblage ; tant qu'ils ne sont pas branchés, le comportement de la
 * scène reste inchangé.
 *
 * Toutes les fonctions acceptent des entrées invalides (NaN, t hors [0,1],
 * deltaTime énorme) sans jamais lever ni produire de NaN.
 */

export const FX_MAX_DELTA_MS = 50;
export const FX_CARD_ARC_MS = 260;
export const FX_BET_FLIP_MS = 240;
export const FX_COLLECT_HALO_MS = 420;
export const FX_PIRATE_CAPTURE_FREEZE_MS = 300;
export const FX_PIRATE_CAPTURE_FREEZE_MIN_MS = 250;
export const FX_PIRATE_CAPTURE_FREEZE_MAX_MS = 350;
export const FX_SEAT_VICTORY_MS = 520;
export const FX_SHAKE_MAX_PX = 6;
export const FX_SHAKE_MIN_DURATION_MS = 250;
export const FX_SHAKE_MAX_DURATION_MS = 350;

export type FxShakeKind = "kraken" | "turtle" | "whale" | "capture" | "cannon";

export const FX_SHAKE_DURATION_MS: Readonly<Record<FxShakeKind, number>> = {
    kraken: 340,
    turtle: 280,
    whale: 300,
    capture: 320,
    cannon: 260,
};

function finiteOr(value: number | undefined, fallback: number): number {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number, fallback = min): number {
    const safe = finiteOr(value, fallback);
    if (max < min) return min;
    return Math.min(max, Math.max(min, safe));
}

/** Progression normalisée `t` bornée dans [0, 1] ; non fini → 0. */
export function normalizeFxProgress(t: number): number {
    return clamp(t, 0, 1, 0);
}

function easeOutCubic(t: number): number {
    const p = 1 - normalizeFxProgress(t);
    return 1 - p * p * p;
}

/**
 * Pas de temps borné à 50 ms maximum : absorbe les reprises d'onglet et les
 * hoquets de ticker sans jamais faire sauter une animation.
 */
export function clampFxDelta(deltaMs: number, maxMs: number = FX_MAX_DELTA_MS): number {
    if (typeof deltaMs !== "number" || !Number.isFinite(deltaMs) || deltaMs <= 0) return 0;
    const ceiling = clamp(maxMs, 0, FX_MAX_DELTA_MS, FX_MAX_DELTA_MS);
    return Math.min(deltaMs, ceiling);
}

/** Avance un temps écoulé borné (déterministe, sans dépassement). */
export function advanceFxElapsed(elapsedMs: number, deltaMs: number): number {
    const base = Math.max(0, finiteOr(elapsedMs, 0));
    return base + clampFxDelta(deltaMs);
}

/* -------------------------------------------------------------------------- */
/* Lancer de carte en arc avec rotation                                        */
/* -------------------------------------------------------------------------- */

export interface FxPoint {
    readonly x: number;
    readonly y: number;
}

export interface FxCardArcOptions {
    /** Hauteur de l'arc en fraction de la distance (0.12 par défaut). */
    readonly lift?: number;
    readonly fromRotation?: number;
    readonly toRotation?: number;
    /** Tours complets ajoutés pendant le vol (0 par défaut). */
    readonly spin?: number;
}

export interface FxCardPathPoint {
    readonly x: number;
    readonly y: number;
    readonly rotation: number;
    readonly progress: number;
}

/**
 * Trajectoire de carte : Bézier quadratique bombée vers le haut de l'écran
 * (y décroissant) + rotation interpolée. `t` est borné dans [0, 1].
 */
export function arcCardPath(
    start: FxPoint,
    end: FxPoint,
    t: number,
    options: FxCardArcOptions = {},
): FxCardPathPoint {
    const sx = finiteOr(start?.x, 0);
    const sy = finiteOr(start?.y, 0);
    const ex = finiteOr(end?.x, 0);
    const ey = finiteOr(end?.y, 0);
    const progress = normalizeFxProgress(t);
    const eased = progress;
    const dx = ex - sx;
    const dy = ey - sy;
    const distance = Math.hypot(dx, dy);
    const lift = clamp(options.lift ?? 0.12, 0, 1, 0.12);
    const arc = distance > 0 ? distance * lift : 0;

    let perpX = 0;
    let perpY = -1;
    if (distance > 0) {
        perpX = -dy / distance;
        perpY = dx / distance;
        // Oriente l'arc vers le haut de l'écran (y négatif).
        if (perpY > 0 || (perpY === 0 && perpX > 0)) {
            perpX = -perpX;
            perpY = -perpY;
        }
    }
    const cx = (sx + ex) / 2 + perpX * arc;
    const cy = (sy + ey) / 2 + perpY * arc;
    const inv = 1 - eased;
    const x = inv * inv * sx + 2 * inv * eased * cx + eased * eased * ex;
    const y = inv * inv * sy + 2 * inv * eased * cy + eased * eased * ey;
    const fromRotation = finiteOr(options.fromRotation, 0);
    const toRotation = finiteOr(options.toRotation, 0);
    const spin = finiteOr(options.spin, 0);
    const rotation =
        fromRotation + (toRotation - fromRotation) * eased + spin * Math.PI * 2 * eased;
    return {
        x: finiteOr(x, sx),
        y: finiteOr(y, sy),
        rotation: finiteOr(rotation, 0),
        progress,
    };
}

/* -------------------------------------------------------------------------- */
/* Flip de mise                                                                */
/* -------------------------------------------------------------------------- */

export interface FxBetFlipFrame {
    readonly progress: number;
    readonly scaleX: number;
    readonly lift: number;
    readonly rotation: number;
    readonly flipping: boolean;
}

/** Flip de mise : écrasement horizontal (cosinus) + petite levée. */
export function betFlipFrame(
    t: number,
    options: { reducedMotion?: boolean } = {},
): FxBetFlipFrame {
    const progress = normalizeFxProgress(t);
    if (options.reducedMotion) {
        return { progress, scaleX: 1, lift: 0, rotation: 0, flipping: false };
    }
    const wave = Math.sin(Math.PI * progress);
    return {
        progress,
        scaleX: finiteOr(Math.abs(Math.cos(Math.PI * progress)), 1),
        lift: finiteOr(wave * 10, 0),
        rotation: finiteOr(wave * 0.35, 0),
        flipping: progress > 0 && progress < 1,
    };
}

/* -------------------------------------------------------------------------- */
/* Ramassage de pli avec halo                                                  */
/* -------------------------------------------------------------------------- */

export interface FxCollectHaloFrame {
    readonly progress: number;
    readonly radius: number;
    readonly opacity: number;
}

export function collectHaloFrame(
    t: number,
    options: { baseRadius?: number; maxRadius?: number; reducedMotion?: boolean } = {},
): FxCollectHaloFrame {
    const progress = normalizeFxProgress(t);
    const baseRadius = clamp(options.baseRadius ?? 10, 0, 200, 10);
    const maxRadius = clamp(options.maxRadius ?? 42, baseRadius, 240, baseRadius);
    if (options.reducedMotion) {
        return { progress, radius: baseRadius, opacity: 0 };
    }
    const radius = baseRadius + (maxRadius - baseRadius) * easeOutCubic(progress);
    const opacity =
        progress <= 0 || progress >= 1 ? 0 : Math.max(0, Math.sin(Math.PI * progress));
    return {
        progress,
        radius: finiteOr(radius, baseRadius),
        opacity: finiteOr(opacity, 0),
    };
}

/* -------------------------------------------------------------------------- */
/* Secousse d'écran bornée (Kraken / Tortue / Baleine / capture / canon)       */
/* -------------------------------------------------------------------------- */

export interface FxShakeFrame {
    readonly x: number;
    readonly y: number;
    readonly amplitude: number;
    readonly active: boolean;
}

export function screenShakeFrame(
    kind: FxShakeKind,
    elapsedMs: number,
    options: { reducedMotion?: boolean; intensity?: number } = {},
): FxShakeFrame {
    const idle: FxShakeFrame = { x: 0, y: 0, amplitude: 0, active: false };
    if (options.reducedMotion) return idle;
    const duration = FX_SHAKE_DURATION_MS[kind] ?? 300;
    if (typeof elapsedMs !== "number" || !Number.isFinite(elapsedMs)) return idle;
    if (elapsedMs < 0 || elapsedMs >= duration) return idle;
    const progress = elapsedMs / duration;
    const intensity = clamp(options.intensity ?? 1, 0, 1, 1);
    const envelope = (1 - progress) * (1 - progress);
    const amplitude = FX_SHAKE_MAX_PX * intensity * envelope;
    const rawX = amplitude * Math.sin(progress * Math.PI * 2 * 3.1);
    const rawY = amplitude * Math.cos(progress * Math.PI * 2 * 2.3) * 0.8;
    const magnitude = Math.hypot(rawX, rawY);
    const scale = magnitude > FX_SHAKE_MAX_PX ? FX_SHAKE_MAX_PX / magnitude : 1;
    return {
        x: finiteOr(rawX * scale, 0),
        y: finiteOr(rawY * scale, 0),
        amplitude: finiteOr(amplitude, 0),
        active: true,
    };
}

/* -------------------------------------------------------------------------- */
/* Freeze-frame capture Pirate → Sirène (~300 ms)                              */
/* -------------------------------------------------------------------------- */

export interface FxCaptureFreezeFrame {
    readonly active: boolean;
    readonly progress: number;
    readonly remainingMs: number;
    readonly flashOpacity: number;
}

export function pirateCaptureFreeze(
    elapsedMs: number,
    options: { durationMs?: number; reducedMotion?: boolean } = {},
): FxCaptureFreezeFrame {
    const duration = clamp(
        options.durationMs ?? FX_PIRATE_CAPTURE_FREEZE_MS,
        FX_PIRATE_CAPTURE_FREEZE_MIN_MS,
        FX_PIRATE_CAPTURE_FREEZE_MAX_MS,
        FX_PIRATE_CAPTURE_FREEZE_MS,
    );
    if (options.reducedMotion) {
        return { active: false, progress: 1, remainingMs: 0, flashOpacity: 0 };
    }
    if (typeof elapsedMs !== "number" || !Number.isFinite(elapsedMs) || elapsedMs < 0) {
        return { active: false, progress: 1, remainingMs: 0, flashOpacity: 0 };
    }
    if (elapsedMs >= duration) {
        return { active: false, progress: 1, remainingMs: 0, flashOpacity: 0 };
    }
    const progress = elapsedMs / duration;
    return {
        active: true,
        progress,
        remainingMs: duration - elapsedMs,
        flashOpacity: finiteOr(0.75 * (1 - progress) * (1 - progress), 0),
    };
}

/* -------------------------------------------------------------------------- */
/* Réaction de siège (victoire)                                                */
/* -------------------------------------------------------------------------- */

export interface FxSeatVictoryFrame {
    readonly active: boolean;
    readonly isWinner: boolean;
    readonly progress: number;
    readonly bounce: number;
    readonly lift: number;
    readonly glow: number;
}

export function seatVictoryFrame(
    seat: number,
    winnerSeat: number | null | undefined,
    t: number,
    options: { reducedMotion?: boolean } = {},
): FxSeatVictoryFrame {
    const progress = normalizeFxProgress(t);
    const valid =
        typeof seat === "number" &&
        Number.isFinite(seat) &&
        typeof winnerSeat === "number" &&
        Number.isFinite(winnerSeat);
    const isWinner = valid && Math.floor(seat) === Math.floor(winnerSeat as number);
    const idle: FxSeatVictoryFrame = {
        active: false,
        isWinner,
        progress,
        bounce: 0,
        lift: 0,
        glow: 0,
    };
    if (!isWinner || options.reducedMotion || progress >= 1) return idle;
    const wave = Math.abs(Math.sin(progress * Math.PI * 2));
    const decay = 1 - progress;
    return {
        active: true,
        isWinner: true,
        progress,
        bounce: finiteOr(wave * 8 * decay, 0),
        lift: finiteOr(-6 * Math.sin(Math.PI * progress), 0),
        glow: finiteOr(Math.sin(Math.PI * progress), 0),
    };
}
