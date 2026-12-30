/**
 * Configuration de salon Sigil-Bomb — règles pures partagées.
 *
 * Une seule source de vérité pour :
 *  - les bornes des réglages (schéma Zod serveur, sanitisation salle, sliders UI) ;
 *  - la fusion optimiste d'un patch dans la configuration affichée ;
 *  - la coalescence des émissions `bomb:update-config` (un glissement de slider
 *    ne doit jamais envoyer une rafale d'événements et déclencher le rate limit).
 *
 * Aucune I/O, aucun import serveur : le module est utilisable côté client,
 * côté serveur et dans les tests.
 */

export type BombDictionaryMode = "dofus" | "mixed" | "fr";
export type BombSyllableDifficulty = "easy" | "medium" | "hard";

export interface BombRoomConfig {
    startingLives: number;
    turnTime: number;
    dictionaryMode: BombDictionaryMode;
    syllableDifficulty: BombSyllableDifficulty;
    minWordLength: number;
    isSoloMode: boolean;
    minTurnDuration: number;
    suddenDeathEnabled: boolean;
    suddenDeathExchanges: number;
}

export type BombConfigPatch = Partial<BombRoomConfig>;

/** Bornes uniques des réglages (identiques côté serveur et côté sliders). */
export const BOMB_CONFIG_BOUNDS = {
    startingLives: { min: 1, max: 9 },
    turnTime: { min: 5, max: 25 },
    minTurnDuration: { min: 1, max: 10 },
    suddenDeathExchanges: { min: 5, max: 40 },
    minWordLength: { min: 1, max: 12 },
} as const;

/** Délai d'inactivité avant d'émettre un patch de slider fusionné. */
export const BOMB_CONFIG_DEBOUNCE_MS = 350;
/** Délai minimal des clics discrets (choix, interrupteurs) pour les fusionner. */
export const BOMB_CONFIG_DISCRETE_DELAY_MS = 120;

export const BOMB_CONFIG_KEYS: readonly (keyof BombRoomConfig)[] = [
    "startingLives",
    "turnTime",
    "dictionaryMode",
    "syllableDifficulty",
    "minWordLength",
    "isSoloMode",
    "minTurnDuration",
    "suddenDeathEnabled",
    "suddenDeathExchanges",
];

export function mergeBombConfig(
    current: BombRoomConfig | null | undefined,
    patch: BombConfigPatch,
): BombRoomConfig | null {
    if (!current) return null;
    return { ...current, ...patch };
}

export function bombConfigsEqual(
    a: BombRoomConfig | null | undefined,
    b: BombRoomConfig | null | undefined,
): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return BOMB_CONFIG_KEYS.every((key) => a[key] === b[key]);
}

export interface BombConfigCoalescer {
    /** Glissement / frappe clavier : fusionne et repousse l'émission de `debounceMs`. */
    queue(patch: BombConfigPatch): void;
    /** Clic discret : fusionne et émet après un délai minimal (sans repousser un timer plus proche). */
    queueDiscrete(patch: BombConfigPatch): void;
    /** Émet immédiatement le patch en attente (fermeture, lancement, blur/pointerup). */
    flush(): void;
    hasPending(): boolean;
    /** Annule le timer et jette le patch en attente (démontage / sortie de salle). */
    dispose(): void;
}

export interface BombConfigCoalescerOptions {
    emit: (patch: BombConfigPatch) => void;
    debounceMs?: number;
    discreteDelayMs?: number;
}

function hasKeys(patch: BombConfigPatch | null | undefined): patch is BombConfigPatch {
    return !!patch && Object.keys(patch).length > 0;
}

/**
 * File de coalescence : un seul `emit` porte le patch fusionné.
 * - `queue` (slider) : trailing debounce de `debounceMs` ;
 * - `queueDiscrete` (choix/toggle) : émission rapprochée de `discreteDelayMs`,
 *   sans jamais repousser un timer déjà plus proche ;
 * - `flush` : envoie tout de suite ce qui attend.
 */
export function createBombConfigCoalescer(
    options: BombConfigCoalescerOptions,
): BombConfigCoalescer {
    const debounceMs = options.debounceMs ?? BOMB_CONFIG_DEBOUNCE_MS;
    const discreteDelayMs = options.discreteDelayMs ?? BOMB_CONFIG_DISCRETE_DELAY_MS;

    let pending: BombConfigPatch = {};
    let pendingFlag = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let dueAt = 0;

    const clearTimer = () => {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        dueAt = 0;
    };

    const emitNow = () => {
        clearTimer();
        if (!pendingFlag) return;
        const patch = pending;
        pending = {};
        pendingFlag = false;
        if (hasKeys(patch)) options.emit(patch);
    };

    const schedule = (delay: number, reset: boolean) => {
        const now = Date.now();
        if (timer && reset) {
            clearTimeout(timer);
            timer = null;
        } else if (timer && !reset) {
            const nextDue = now + delay;
            if (nextDue >= dueAt) return;
            clearTimeout(timer);
            timer = null;
        }
        dueAt = now + delay;
        timer = setTimeout(() => {
            timer = null;
            dueAt = 0;
            emitNow();
        }, delay);
    };

    return {
        queue(patch) {
            if (!hasKeys(patch)) return;
            pending = { ...pending, ...patch };
            pendingFlag = true;
            schedule(debounceMs, true);
        },
        queueDiscrete(patch) {
            if (!hasKeys(patch)) return;
            pending = { ...pending, ...patch };
            pendingFlag = true;
            schedule(discreteDelayMs, false);
        },
        flush() {
            emitNow();
        },
        hasPending() {
            return pendingFlag;
        },
        dispose() {
            clearTimer();
            pending = {};
            pendingFlag = false;
        },
    };
}
