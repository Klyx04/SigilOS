/**
 * Règles d'interface pures du Chouque (testables sans DOM) :
 * libellé de validation de mise, confirmation de sortie, grille des sièges,
 * gestes de pose, distribution, anneau de chrono et effets de résolution.
 */

export function bidSubmitLabel(bid: number | null): string {
    return bid === null ? "Choisis ta mise" : `Valider la mise ${bid}`;
}

export function isBidConfirmEnabled(bid: number | null, pending: boolean): boolean {
    return bid !== null && !pending;
}

export function shouldConfirmLeave(
    status: "LOBBY" | "IN_GAME" | null | undefined,
    phase: string | null | undefined,
): boolean {
    return status === "IN_GAME" && phase !== "GAME_END";
}

/** Colonnes de sièges adverses : au plus quatre en une rangée, sinon deux rangées. */
export function seatGridColumns(enemyCount: number): number {
    if (!Number.isFinite(enemyCount) || enemyCount <= 1) return 1;
    const count = Math.floor(enemyCount);
    if (count <= 4) return count;
    return Math.ceil(count / 2);
}

export const SKULL_KING_DEAL_STAGGER_MS = 70;
export const SKULL_KING_DEAL_CARD_MS = 260;
export const SKULL_KING_DEAL_MAX_MS = 1_500;
export const SKULL_KING_DRAG_PLAY_THRESHOLD_PX = 48;

/**
 * Écart entre deux cartes distribuées : 70 ms au plus, réduit pour que la
 * distribution complète (dernière carte comprise) tienne en 1,5 s.
 */
export function dealStaggerMs(cardCount: number): number {
    const count = Number.isFinite(cardCount) ? Math.max(0, Math.floor(cardCount)) : 0;
    if (count <= 1) return 0;
    const budget = SKULL_KING_DEAL_MAX_MS - SKULL_KING_DEAL_CARD_MS;
    return Math.min(SKULL_KING_DEAL_STAGGER_MS, Math.floor(budget / (count - 1)));
}

/** Durée totale de la distribution de `cardCount` cartes (ms). */
export function dealAnimationMs(cardCount: number): number {
    const count = Number.isFinite(cardCount) ? Math.max(0, Math.floor(cardCount)) : 0;
    if (count <= 0) return 0;
    return SKULL_KING_DEAL_CARD_MS + dealStaggerMs(count) * (count - 1);
}

/** Glisser vers le haut (vertical dominant) au-delà du seuil = intention de pose. */
export function isPlayCardDrag(deltaX: number, deltaY: number): boolean {
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return false;
    return (
        deltaY <= -SKULL_KING_DRAG_PLAY_THRESHOLD_PX && Math.abs(deltaY) >= Math.abs(deltaX)
    );
}

/** Temps restant d'un chrono serveur, cohérent entre SSR (`now = null`) et client. */
export function timerRemainingMs(
    deadlineAt: number,
    serverTime: number,
    serverOffset: number,
    now: number | null,
): number {
    const reference = now === null ? serverTime : now + serverOffset;
    return Math.max(0, deadlineAt - reference);
}

/** Fraction restante (0..1) de l'anneau de chrono ; `null` si la durée est inconnue. */
export function timerRingFraction(
    remainingMs: number,
    durationMs: number | null | undefined,
): number | null {
    if (
        !Number.isFinite(remainingMs) ||
        durationMs === null ||
        durationMs === undefined ||
        !Number.isFinite(durationMs) ||
        durationMs <= 0
    ) {
        return null;
    }
    return Math.min(1, Math.max(0, remainingMs / durationMs));
}

/** Durée totale d'un chrono en secondes entières ; `null` si inconnue ou non positive. */
export function timerTotalSeconds(durationMs: number | null | undefined): number | null {
    if (
        durationMs === null ||
        durationMs === undefined ||
        !Number.isFinite(durationMs) ||
        durationMs <= 0
    ) {
        return null;
    }
    return Math.ceil(durationMs / 1000);
}

export type SkullKingResolutionEffect = "kraken" | "whale" | "skull";

/** Effet dédié d'un pli résolu : Tortue Colossale prioritaire, puis Baleine de Moon, puis Chouque. */
export function resolutionEffectKind(
    plays: readonly { cardId: string }[],
    activeCreature?: string | null,
): SkullKingResolutionEffect | null {
    const has = (cardId: string) => plays.some((play) => play.cardId === cardId);
    if (activeCreature === "kraken" || has("X_KRAKEN")) return "kraken";
    if (activeCreature === "whale" || has("X_WHALE")) return "whale";
    if (has("X_SKULL_KING")) return "skull";
    return null;
}

export const SKULL_KING_RESOLUTION_EFFECT_LABELS: Record<SkullKingResolutionEffect, string> = {
    kraken: "La Tortue Colossale de Moon renverse le pli",
    whale: "La Baleine de Moon disperse le pli",
    skull: "Le Chouque impose sa loi",
};

const PHASE_NOMINAL_LABELS: Readonly<Record<string, string>> = {
    LOBBY: "Salon",
    ROUND_START: "Début de manche",
    BIDDING: "Mise",
    BID_REVEAL: "Révélation des mises",
    TRICK_PLAY: "Jeu de carte",
    ABILITY_PENDING: "Pouvoir de pirate",
    TRICK_RESOLVE: "Résolution du pli",
    ROUND_SCORING: "Décompte des points",
    GAME_END: "Fin de partie",
    ABORTED: "Partie annulée",
};

/**
 * Libellé humain d'une phase de partie (chrono, HUD). Une phase absente
 * retombe sur le salon, une valeur inconnue sur un libellé neutre — jamais
 * l'identifiant technique brut.
 */
export function phaseNominalLabel(phase: string | null | undefined): string {
    if (!phase) return "Salon";
    return Object.prototype.hasOwnProperty.call(PHASE_NOMINAL_LABELS, phase)
        ? PHASE_NOMINAL_LABELS[phase]
        : "Phase de jeu";
}

/** Durée totale d'un chrono lisible : 30 → « 30 s », 90 → « 1 min 30 s ». */
export function formatTimerTotal(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds <= 0) return "0 s";
    const total = Math.floor(seconds);
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    if (minutes === 0) return `${rest} s`;
    if (rest === 0) return `${minutes} min`;
    return `${minutes} min ${rest} s`;
}
