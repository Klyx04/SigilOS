/**
 * Table de correspondance pure des échantillons audio candidats du Chouque.
 *
 * Aucun Web Audio, aucun DOM ici : uniquement des données testables.
 * Les fichiers vivent dans `public/assets/games/skull-king/audio/candidates/`
 * (licences dans `LICENSES.json`). Le directeur audio charge les échantillons
 * de façon paresseuse et retombe sur la synthèse procédurale tant qu'ils ne
 * sont pas disponibles ; par défaut le mode est `"off"` (phase d'écoute).
 */

import type { CardSoundLayer, SkullKingAudioEventId } from "./sound-profiles";
import type { SkullKingSoundId } from "./sound";

export type SkullKingSampleMode = "off" | "sfx" | "all";

export type SkullKingSampleKey =
    | "card-place"
    | "card-slide"
    | "card-shuffle"
    | "coins"
    | "coins-small"
    | "mug"
    | "cutlass"
    | "ship-creak-1"
    | "ship-creak-2"
    | "ship-creak-3"
    | "cannon"
    | "ocean-waves"
    | "tavern-ambience"
    | "shanty"
    | "seagull";

export const SKULL_KING_SAMPLE_BASE_PATH = "/assets/games/skull-king/audio/candidates";

export interface SkullKingSampleDef {
    readonly key: SkullKingSampleKey;
    readonly file: string;
    readonly url: string;
    readonly label: string;
    readonly loop: boolean;
    /** Gain relatif appliqué au bus SFX (ou au lit d'ambiance). */
    readonly gain: number;
    /** Préchargé après le premier geste (liste volontairement courte). */
    readonly essential: boolean;
}

function sampleDef(
    key: SkullKingSampleKey,
    file: string,
    label: string,
    options: { loop?: boolean; gain?: number; essential?: boolean } = {},
): SkullKingSampleDef {
    return {
        key,
        file,
        url: `${SKULL_KING_SAMPLE_BASE_PATH}/${file}`,
        label,
        loop: Boolean(options.loop),
        gain: options.gain ?? 0.85,
        essential: Boolean(options.essential),
    };
}

export const SKULL_KING_SAMPLE_DEFS: Readonly<Record<SkullKingSampleKey, SkullKingSampleDef>> = {
    "card-place": sampleDef("card-place", "foley-card-place.ogg", "Pose de carte", {
        gain: 0.9,
        essential: true,
    }),
    "card-slide": sampleDef("card-slide", "foley-card-slide.ogg", "Glissement de carte", {
        gain: 0.85,
    }),
    "card-shuffle": sampleDef("card-shuffle", "foley-card-shuffle.ogg", "Mélange de cartes", {
        gain: 0.8,
    }),
    coins: sampleDef("coins", "coins-kamas.ogg", "Pièces / kamas", {
        gain: 0.85,
        essential: true,
    }),
    "coins-small": sampleDef("coins-small", "coins-kamas-2.ogg", "Petites pièces", {
        gain: 0.8,
    }),
    mug: sampleDef("mug", "mug-tankard.ogg", "Choc de chopes (proxy)", { gain: 0.8 }),
    cutlass: sampleDef("cutlass", "cutlass-draw.ogg", "Sabre dégainé", { gain: 0.8 }),
    "ship-creak-1": sampleDef("ship-creak-1", "ship-creak-1.ogg", "Craquement de coque 1", {
        gain: 0.72,
    }),
    "ship-creak-2": sampleDef("ship-creak-2", "ship-creak-2.ogg", "Craquement de coque 2", {
        gain: 0.72,
    }),
    "ship-creak-3": sampleDef("ship-creak-3", "ship-creak-3.ogg", "Craquement de coque 3", {
        gain: 0.7,
    }),
    cannon: sampleDef("cannon", "cannon-oga.ogg", "Canon (Dernière Salve)", {
        gain: 0.95,
        essential: true,
    }),
    "ocean-waves": sampleDef("ocean-waves", "waves-ocean.ogg", "Vagues océan", {
        loop: true,
        gain: 0.46,
    }),
    "tavern-ambience": sampleDef(
        "tavern-ambience",
        "tavern-ambience.mp3",
        "Ambiance taverne",
        { loop: true, gain: 0.5 },
    ),
    shanty: sampleDef("shanty", "shanty-pirates-orchestra.mp3", "Shanty / accordéon", {
        loop: true,
        gain: 0.24,
    }),
    seagull: sampleDef("seagull", "seagull.wav", "Cri de mouette", { gain: 0.55 }),
};

export const SKULL_KING_ALL_SAMPLE_KEYS: readonly SkullKingSampleKey[] = Object.keys(
    SKULL_KING_SAMPLE_DEFS,
) as SkullKingSampleKey[];

export const SKULL_KING_ESSENTIAL_SAMPLE_KEYS: readonly SkullKingSampleKey[] =
    SKULL_KING_ALL_SAMPLE_KEYS.filter((key) => SKULL_KING_SAMPLE_DEFS[key].essential);

export const SKULL_KING_ESSENTIAL_SAMPLE_KEYS_LIMIT = 3;

/**
 * Mode par défaut : `"off"` tant que l'utilisateur n'a pas validé les
 * candidats à l'écoute. Basculer sur `"sfx"` pour les effets seuls ou
 * `"all"` pour ajouter aussi le lit d'ambiance échantillonné.
 */
export const SKULL_KING_SAMPLE_MODE_DEFAULT: SkullKingSampleMode = "off";

export function normalizeSkullKingSampleMode(
    value: boolean | SkullKingSampleMode | undefined | null,
): SkullKingSampleMode {
    if (value === true) return "sfx";
    if (value === "sfx" || value === "all" || value === "off") return value;
    return SKULL_KING_SAMPLE_MODE_DEFAULT;
}

/** Vrai si les effets (cartes, événements, accents) peuvent utiliser un échantillon. */
export function samplesAllowedForSfx(mode: SkullKingSampleMode): boolean {
    return mode === "sfx" || mode === "all";
}

/** Vrai si le lit d'ambiance peut être remplacé par les échantillons bouclés. */
export function samplesAllowedForAmbience(mode: SkullKingSampleMode): boolean {
    return mode === "all";
}

/** Carte (profil sonore) → échantillon candidat, ou `null` = synthèse seule. */
export const SKULL_KING_CARD_SAMPLE_KEYS: Readonly<
    Record<CardSoundLayer, SkullKingSampleKey | null>
> = {
    numbered: "card-place",
    "numbered-tide": "card-slide",
    "numbered-lunar": "card-slide",
    "numbered-pennant": "card-slide",
    "skull-king": null,
    mermaid: "seagull",
    tigress: null,
    "pirate-rosie": null,
    "pirate-bendt": null,
    "pirate-rascal": null,
    "pirate-juanita": null,
    "pirate-harry": "cutlass",
    "pirate-mary": null,
    "first-mate": null,
    escape: "card-slide",
    loot: "coins",
    kraken: "ship-creak-1",
    whale: null,
    stingray: null,
    wild15: null,
    "walk-plank": "ship-creak-2",
    "davy-jones": "ship-creak-3",
    "last-volley": "cannon",
    fallback: "card-place",
};

/** Événements de jeu → échantillon candidat, ou `null` = synthèse seule. */
export const SKULL_KING_EVENT_SAMPLE_KEYS: Readonly<
    Record<SkullKingAudioEventId, SkullKingSampleKey | null>
> = {
    deal: "card-shuffle",
    "card-land": "card-place",
    flip: "card-slide",
    "bid-reveal": "card-slide",
    "bid-win": "coins",
    "bid-lose": null,
    "collect-self": "coins",
    "collect-other": "coins-small",
    score: "coins-small",
    "score-big": "coins",
    "game-win": "mug",
    "game-lose": null,
    turn: null,
    tick: null,
    ability: null,
    power: null,
};

/** Sons historiques (`SkullKingSoundId`) → échantillon candidat. */
export const SKULL_KING_LEGACY_SAMPLE_KEYS: Readonly<
    Record<SkullKingSoundId, SkullKingSampleKey | null>
> = {
    card: "card-place",
    flip: "card-slide",
    win: "mug",
    turn: null,
    tick: null,
    kraken: "ship-creak-1",
    whale: null,
    skull: null,
    deal: "card-shuffle",
    land: "card-place",
    collect: "coins",
    "bid-win": "coins",
    "bid-lose": null,
};

export type SkullKingSampleAmbienceMode = "game" | "lobby";

export interface SkullKingSampleAmbienceBedEntry {
    readonly key: SkullKingSampleKey;
    readonly gain: number;
    readonly bus?: "ambience" | "music";
}

export interface SkullKingSampleAmbiencePlan {
    /** Premier lit obligatoire pour remplacer la synthèse ; suivants optionnels. */
    readonly bed: readonly SkullKingSampleAmbienceBedEntry[];
    readonly accents: readonly SkullKingSampleKey[];
}

export const SKULL_KING_AMBIENCE_SAMPLE_PLANS: Readonly<
    Record<SkullKingSampleAmbienceMode, SkullKingSampleAmbiencePlan>
> = {
    game: {
        bed: [
            { key: "ocean-waves", gain: 0.46, bus: "ambience" },
            { key: "shanty", gain: 0.24, bus: "music" },
        ],
        accents: ["ship-creak-1", "seagull", "ship-creak-2"],
    },
    lobby: {
        bed: [{ key: "tavern-ambience", gain: 0.5, bus: "ambience" }],
        accents: ["mug", "coins-small", "ship-creak-2"],
    },
};

export function sampleKeyForCardLayer(layer: CardSoundLayer): SkullKingSampleKey | null {
    return SKULL_KING_CARD_SAMPLE_KEYS[layer] ?? null;
}

export function sampleKeyForEvent(event: SkullKingAudioEventId): SkullKingSampleKey | null {
    return SKULL_KING_EVENT_SAMPLE_KEYS[event] ?? null;
}

export function sampleKeyForLegacySound(id: SkullKingSoundId): SkullKingSampleKey | null {
    return SKULL_KING_LEGACY_SAMPLE_KEYS[id] ?? null;
}

export function ambiencePlanFor(
    mode: SkullKingSampleAmbienceMode,
): SkullKingSampleAmbiencePlan {
    return SKULL_KING_AMBIENCE_SAMPLE_PLANS[mode];
}

export function primaryAmbienceSampleKey(
    mode: SkullKingSampleAmbienceMode,
): SkullKingSampleKey | null {
    return SKULL_KING_AMBIENCE_SAMPLE_PLANS[mode].bed[0]?.key ?? null;
}
