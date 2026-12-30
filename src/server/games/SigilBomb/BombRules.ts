/**
 * Règles de game design Sigil-Bomb — fonctions pures et testables.
 *
 * Toute la logique de score, de transmission de la bombe, de courbe de
 * difficulté et de calibration du bot vit ici. `SigilBombRoom` ne fait
 * qu'appliquer ces règles côté serveur (source de vérité unique).
 */

import type { SyllableDifficulty } from "./BombDictionary";

/** Barème de score — une seule source de vérité, appliquée côté serveur. */
export const SCORE_BASE = 10;
export const SCORE_LENGTH_STEP = 2;
export const SCORE_LENGTH_MAX = 20;
export const SCORE_LENGTH_FREE_CHARS = 3;
export const SCORE_SPEED_MAX = 10;
export const SCORE_COMBO_STEP = 2;
export const SCORE_COMBO_MAX = 10;
export const SCORE_DOFUS_BONUS = 5;

/** Mort subite : la mèche maximale est réduite de 30 %. */
export const SUDDEN_DEATH_TIME_FACTOR = 0.7;
export const SUDDEN_DEATH_MIN_TIME = 3;
/** Nombre d'échanges par défaut avant la mort subite (parties plus courtes). */
export const DEFAULT_SUDDEN_DEATH_EXCHANGES = 12;

/** Seuils de la courbe de difficulté (échanges résolus depuis le début). */
export const EASY_RAMP_MEDIUM_AT = 4;
export const EASY_RAMP_HARD_AT = 10;
export const MEDIUM_RAMP_HARD_AT = 8;

/** Taux de réussite du bot par palier de difficulté (jamais constant). */
export const BOT_SUCCESS_RATE: Record<SyllableDifficulty, number> = {
    easy: 0.88,
    medium: 0.72,
    hard: 0.55,
};

export interface BombScoreBreakdown {
    base: number;
    length: number;
    speed: number;
    combo: number;
    dofus: number;
    total: number;
}

export interface BombScoreInput {
    /** Longueur du mot normalisé sans espaces (lettres). */
    wordLength: number;
    /** Vrai si le mot appartient au lexique Dofus. */
    isDofusWord: boolean;
    /** Secondes restantes au moment de la validation. */
    remainingTime: number;
    /** Temps maximal effectif du tour (mort subite incluse). */
    maxTurnTime: number;
    /** Série de réussites consécutives du joueur AVANT ce mot (0 = premier). */
    comboBefore: number;
}

function clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
}

/** Temps maximal d'un tour selon la mort subite. */
export function effectiveTurnTime(turnTime: number, suddenDeath: boolean): number {
    const base = Math.max(1, Math.floor(Number.isFinite(turnTime) ? turnTime : 1));
    if (!suddenDeath) return base;
    return Math.max(
        Math.min(SUDDEN_DEATH_MIN_TIME, base),
        Math.round(base * SUDDEN_DEATH_TIME_FACTOR),
    );
}

/**
 * Calcule le score d'un mot validé.
 * - base 10 ;
 * - longueur : +2 par lettre au-delà de 3, plafonné à +20 ;
 * - rapidité : jusqu'à +10 proportionnellement au temps restant ;
 * - combo : +2 par réussite consécutive précédente, plafonné à +10 ;
 * - mot Dofus : +5.
 */
export function computeBombScore(input: BombScoreInput): BombScoreBreakdown {
    const base = SCORE_BASE;
    const wordLength = Math.max(0, Math.floor(Number.isFinite(input.wordLength) ? input.wordLength : 0));
    const length = Math.min(
        SCORE_LENGTH_MAX,
        Math.max(0, wordLength - SCORE_LENGTH_FREE_CHARS) * SCORE_LENGTH_STEP,
    );
    const maxTime = Math.max(1, input.maxTurnTime);
    const speedRatio = clamp(input.remainingTime / maxTime, 0, 1);
    const speed = Math.round(speedRatio * SCORE_SPEED_MAX);
    const comboBefore = Math.max(0, Math.floor(Number.isFinite(input.comboBefore) ? input.comboBefore : 0));
    const combo = Math.min(SCORE_COMBO_MAX, comboBefore * SCORE_COMBO_STEP);
    const dofus = input.isDofusWord ? SCORE_DOFUS_BONUS : 0;
    return {
        base,
        length,
        speed,
        combo,
        dofus,
        total: base + length + speed + combo + dofus,
    };
}

export interface NextTurnTimeInput {
    /** Secondes restantes quand le mot a été validé (bombe transmise). */
    remainingTime: number;
    /** Temps de tour configuré dans le salon. */
    turnTime: number;
    /** Plancher de mèche transmise (config `minTurnDuration`). */
    minTurnDuration: number;
    suddenDeath: boolean;
}

/**
 * Transmet la bombe avec le temps restant : la mèche n'est jamais remise à
 * plein sur une réussite. Elle est simplement bornée par le temps maximal
 * effectif et par le plancher `minTurnDuration` pour rester jouable.
 */
export function computeNextTurnTime(input: NextTurnTimeInput): number {
    const maxTime = effectiveTurnTime(input.turnTime, input.suddenDeath);
    const floor = clamp(Math.floor(input.minTurnDuration), 1, maxTime);
    const remaining = Math.floor(
        Number.isFinite(input.remainingTime) ? input.remainingTime : maxTime,
    );
    return clamp(remaining, floor, maxTime);
}

/** Courbe de difficulté : la difficulté choisie monte par paliers au fil des échanges. */
export function resolveSyllableDifficulty(
    configured: SyllableDifficulty,
    exchangesPlayed: number,
): SyllableDifficulty {
    const exchanges = Math.max(0, Math.floor(Number.isFinite(exchangesPlayed) ? exchangesPlayed : 0));
    if (configured === "hard") return "hard";
    if (configured === "medium") {
        return exchanges >= MEDIUM_RAMP_HARD_AT ? "hard" : "medium";
    }
    if (exchanges >= EASY_RAMP_HARD_AT) return "hard";
    if (exchanges >= EASY_RAMP_MEDIUM_AT) return "medium";
    return "easy";
}

/** Taux de réussite du bot, cohérent avec la difficulté courante (jamais 88 % partout). */
export function getBotSuccessRate(difficulty: SyllableDifficulty): number {
    return BOT_SUCCESS_RATE[difficulty] ?? BOT_SUCCESS_RATE.medium;
}

/** Le solo contre bot (ou une partie sans plusieurs humains) n'est jamais classé. */
export function isRankedBombMatch(isSoloMode: boolean, humanPlayersCount: number): boolean {
    return !isSoloMode && humanPlayersCount > 1;
}

export const SYLLABLE_DIFFICULTY_LABELS: Record<SyllableDifficulty, string> = {
    easy: "Facile",
    medium: "Normal",
    hard: "Expert",
};
