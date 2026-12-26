/**
 * Lot 6 — règles pures de la trame linéaire des overlays de raid.
 *
 * Source unique pour :
 * - l'outil d'énigme affiché en place dans les Ailes 1 à 4 du Jardin Éternel ;
 * - le raccourci direct « Trajet Coffre 10k » des étages -4 et Coffre 10k du Gigalodon ;
 * - la coche locale des étapes (persistée en localStorage par le composant).
 */

export type JardinsEnigmaTab = "echecs" | "objets" | "bateaux" | "statues";

/** Durée du minuteur de baisse de lumière du Gouffre du Gigalodon (2 min). */
export const LIGHT_TIMER_MS = 2 * 60 * 1000;

export interface LightTimerState {
    status: "idle" | "running" | "expired";
    remainingMs: number;
    label: string;
}

/**
 * État pur du minuteur lumière : repos `02:00`, décompte `mm:ss` (arrondi haut
 * pour afficher 02:00 dès le clic), expiration `00:00` — jamais de valeur négative.
 */
export function lightTimerState(startedAtMs: number | null, nowMs: number = Date.now()): LightTimerState {
    if (
        startedAtMs === null ||
        !Number.isFinite(startedAtMs) ||
        startedAtMs <= 0 ||
        !Number.isFinite(nowMs)
    ) {
        return { status: "idle", remainingMs: LIGHT_TIMER_MS, label: "02:00" };
    }
    const remainingMs = Math.min(LIGHT_TIMER_MS, Math.max(0, startedAtMs + LIGHT_TIMER_MS - nowMs));
    if (remainingMs <= 0) {
        return { status: "expired", remainingMs: 0, label: "00:00" };
    }
    const totalS = Math.ceil(remainingMs / 1000);
    const mm = String(Math.floor(totalS / 60)).padStart(2, "0");
    const ss = String(totalS % 60).padStart(2, "0");
    return { status: "running", remainingMs, label: `${mm}:${ss}` };
}

const ENIGMA_TAB_BY_JARDIN_STEP: Record<string, JardinsEnigmaTab> = {
    "sanctuaire-step-1": "bateaux",
    "sanctuaire-step-2": "echecs",
    "sanctuaire-step-3": "objets",
    "sanctuaire-step-4": "statues",
};

/** Onglet du solveur d'énigmes à rendre en place pour une étape du Jardin Éternel. */
export function enigmaTabForJardinStep(stepId: string | undefined): JardinsEnigmaTab | null {
    if (!stepId) return null;
    return ENIGMA_TAB_BY_JARDIN_STEP[stepId] ?? null;
}

/**
 * Raccourci « Trajet Coffre 10k » : depuis l'étage -4 (Exécrabe) et le palier
 * Coffre 10k, ouvre directement l'itinéraire safe de remontée au coffre.
 */
export function chestRouteIdForStep(raidSlug: string, stepId: string | undefined): string | null {
    if (raidSlug !== "gigalodon") return null;
    if (stepId === "step-4" || stepId === "step-5") return "remontee-execrabe";
    return null;
}

/**
 * Détecte les règles de la stratégie Autowin / Ret PM de la Princesse Maudite
 * (FR et EN), sans dépendre de l'ordre exact des règles dans les données.
 */
export function matchesAutowinRule(rule: string): boolean {
    return /autowin|retrait.*pm|entrave|mp\s*(?:drain|remov|retract)|initiative\s+stricte|turn order/i.test(rule);
}

export interface JardinsEnigmaState {
    piecesPos: Record<string, string>;
    objetsSlots: Record<string, [string | null, string | null]>;
    fleursPerRomain: Record<string, number | null>;
    selectedColor: string | null;
    boatsMap1: Record<string, boolean>;
    boatsMap2: Record<string, boolean>;
    statueSelected: string | null;
    activeDirection: "haut" | "bas" | "gauche" | "droite";
}

const ENIGMA_PIECE_IDS = ["tour-blanche", "tour-noire", "fou-blanc", "fou-noir"];
const ENIGMA_ITEM_IDS = ["crayon", "bobine", "lanterne", "kamas", "arakne", "bougie", "bague", "regle"];
const ENIGMA_COLORS = ["orange", "bleu", "rouge", "vert"];
const ENIGMA_STATUES = ["statue1", "statue2", "statue3", "statue4"];
const ENIGMA_DIRECTIONS = ["haut", "bas", "gauche", "droite"] as const;
const ENIGMA_ROMANS = ["I", "II", "III", "IV"] as const;
const ENIGMA_BOARD_RE = /^[A-K](?:[1-9]|10|11)$/;
const ENIGMA_BOAT_RE = /^[A-D][1-3]$/;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeBoats(raw: unknown): Record<string, boolean> {
    if (!isRecord(raw)) return {};
    const out: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(raw)) {
        if (ENIGMA_BOAT_RE.test(key) && typeof value === "boolean") out[key] = value;
    }
    return out;
}

/**
 * Valide l'état persisté des 4 solveurs du Jardin Éternel (localStorage).
 * Toute valeur absente ou corrompue retombe sur le défaut du champ — jamais de crash.
 */
export function sanitizeJardinsEnigmaState(raw: unknown): JardinsEnigmaState {
    const state: JardinsEnigmaState = {
        piecesPos: {},
        objetsSlots: { I: [null, null], II: [null, null], III: [null, null], IV: [null, null] },
        fleursPerRomain: { I: null, II: null, III: null, IV: null },
        selectedColor: "orange",
        boatsMap1: {},
        boatsMap2: {},
        statueSelected: "statue1",
        activeDirection: "haut",
    };
    if (!isRecord(raw)) return state;

    if (isRecord(raw.piecesPos)) {
        for (const [key, value] of Object.entries(raw.piecesPos)) {
            if (ENIGMA_PIECE_IDS.includes(key) && typeof value === "string" && (value === "" || ENIGMA_BOARD_RE.test(value))) {
                state.piecesPos[key] = value;
            }
        }
    }

    if (isRecord(raw.objetsSlots)) {
        for (const roman of ENIGMA_ROMANS) {
            const slots = raw.objetsSlots[roman];
            if (Array.isArray(slots) && slots.length === 2) {
                const clean = slots.map((entry) =>
                    typeof entry === "string" && ENIGMA_ITEM_IDS.includes(entry) ? entry : null
                ) as [string | null, string | null];
                state.objetsSlots[roman] = clean;
            }
        }
    }

    if (isRecord(raw.fleursPerRomain)) {
        for (const roman of ENIGMA_ROMANS) {
            const value = raw.fleursPerRomain[roman];
            state.fleursPerRomain[roman] = value === 0 || value === 1 ? value : null;
        }
    }

    if (raw.selectedColor === null || (typeof raw.selectedColor === "string" && ENIGMA_COLORS.includes(raw.selectedColor))) {
        state.selectedColor = raw.selectedColor;
    }
    if (raw.statueSelected === null || (typeof raw.statueSelected === "string" && ENIGMA_STATUES.includes(raw.statueSelected))) {
        state.statueSelected = raw.statueSelected;
    }
    if (typeof raw.activeDirection === "string" && (ENIGMA_DIRECTIONS as readonly string[]).includes(raw.activeDirection)) {
        state.activeDirection = raw.activeDirection as JardinsEnigmaState["activeDirection"];
    }
    state.boatsMap1 = sanitizeBoats(raw.boatsMap1);
    state.boatsMap2 = sanitizeBoats(raw.boatsMap2);
    return state;
}

/** Normalise une liste d'index d'étapes cochées lue depuis localStorage (fail-closed). */
export function normalizeDoneSteps(raw: unknown, maxSteps = 32): number[] {
    if (!Array.isArray(raw)) return [];
    const unique = new Set<number>();
    for (const value of raw) {
        if (Number.isInteger(value) && value >= 0 && value < maxSteps) unique.add(value);
    }
    return [...unique].sort((a, b) => a - b);
}

/** Coche ou décoche une étape (retour trié, sans doublon, borné à maxSteps). */
export function toggleStepDone(done: number[], stepIndex: number, maxSteps = 32): number[] {
    const next = new Set(normalizeDoneSteps(done, maxSteps));
    if (next.has(stepIndex)) next.delete(stepIndex);
    else if (Number.isInteger(stepIndex) && stepIndex >= 0 && stepIndex < maxSteps) next.add(stepIndex);
    return [...next].sort((a, b) => a - b);
}
