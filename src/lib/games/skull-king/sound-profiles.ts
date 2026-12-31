/**
 * Profils sonores purs du Chouque : correspondance carte → recette, et
 * spatialisation par siège. Aucun Web Audio ici : tout est testable sans DOM
 * et le directeur audio ne fait qu'exécuter ces profils.
 */

import { SKULL_KING_CARDS, type CardDef, type Suit } from "./catalog";

export type SuitTimbre = "leaf" | "pulp" | "moon" | "flag";

export type CardSoundLayer =
    | "numbered"
    | "numbered-tide"
    | "numbered-lunar"
    | "numbered-pennant"
    | "skull-king"
    | "mermaid"
    | "tigress"
    | "pirate-rosie"
    | "pirate-bendt"
    | "pirate-rascal"
    | "pirate-juanita"
    | "pirate-harry"
    | "pirate-mary"
    | "first-mate"
    | "escape"
    | "loot"
    | "kraken"
    | "whale"
    | "stingray"
    | "wild15"
    | "walk-plank"
    | "davy-jones"
    | "last-volley"
    | "fallback";

export type SkullKingAudioEventId =
    | "deal"
    | "card-land"
    | "flip"
    | "bid-reveal"
    | "bid-win"
    | "bid-lose"
    | "collect-self"
    | "collect-other"
    | "score"
    | "score-big"
    | "game-win"
    | "game-lose"
    | "turn"
    | "tick"
    | "ability"
    | "power";

export const SKULL_KING_AUDIO_EVENT_IDS: readonly SkullKingAudioEventId[] = [
    "deal",
    "card-land",
    "flip",
    "bid-reveal",
    "bid-win",
    "bid-lose",
    "collect-self",
    "collect-other",
    "score",
    "score-big",
    "game-win",
    "game-lose",
    "turn",
    "tick",
    "ability",
    "power",
] as const;

export interface CardSoundProfile {
    readonly cardId: string;
    readonly layer: CardSoundLayer;
    readonly suit: Suit | null;
    readonly timbre: SuitTimbre | null;
    readonly rank: number | null;
    /** Gain relatif du profil (0..1), avant mix de siège. */
    readonly gain: number;
    /** Envoi de réverbération (0..1). */
    readonly reverb: number;
    /** Spatialisable selon le siège du joueur. */
    readonly spatial: boolean;
    /** Petite variation déterministe (0..2) pour éviter la répétition mécanique. */
    readonly variant: number;
    readonly label: string;
}

const CARD_BY_ID: ReadonlyMap<string, CardDef> = new Map(
    SKULL_KING_CARDS.map((card) => [card.id, card]),
);

const SUIT_TIMBRE: Readonly<Record<Suit, SuitTimbre>> = {
    G: "leaf",
    Y: "pulp",
    B: "moon",
    K: "flag",
};

const SUIT_LABEL: Readonly<Record<Suit, string>> = {
    G: "Feuille de Vieux Grokoko",
    Y: "Pulpe de Nodkoko",
    B: "Carte de Moon",
    K: "Pavillon du Chouque",
};

const SPECIAL_PROFILES: Readonly<
    Record<
        string,
        {
            layer: CardSoundLayer;
            gain: number;
            reverb: number;
            label: string;
        }
    >
> = {
    X_SKULL_KING: { layer: "skull-king", gain: 1, reverb: 0.55, label: "Le Chouque" },
    X_MERMAID_1: { layer: "mermaid", gain: 0.9, reverb: 0.55, label: "Servante de Moon" },
    X_MERMAID_2: { layer: "mermaid", gain: 0.9, reverb: 0.55, label: "Moon" },
    X_TIGER: { layer: "tigress", gain: 0.88, reverb: 0.22, label: "Tigrokoko" },
    P_ROSIE: { layer: "pirate-rosie", gain: 0.82, reverb: 0.3, label: "Jack Martel" },
    P_BENDT: { layer: "pirate-bendt", gain: 0.84, reverb: 0.42, label: "Pilpoil" },
    P_RASCAL: { layer: "pirate-rascal", gain: 0.86, reverb: 0.28, label: "Gros Bob" },
    P_JUANITA: { layer: "pirate-juanita", gain: 0.82, reverb: 0.3, label: "Nomoon" },
    P_HARRY: { layer: "pirate-harry", gain: 0.8, reverb: 0.24, label: "L'Égorgeur" },
    P_MARY: { layer: "pirate-mary", gain: 0.88, reverb: 0.28, label: "Mamie Voudou" },
    X_FIRST_MATE: { layer: "first-mate", gain: 0.82, reverb: 0.34, label: "Kaponor" },
    X_ESCAPE_1: { layer: "escape", gain: 0.64, reverb: 0.18, label: "Nodkoko" },
    X_ESCAPE_2: { layer: "escape", gain: 0.64, reverb: 0.18, label: "Grokoko Fuyard" },
    X_ESCAPE_3: { layer: "escape", gain: 0.64, reverb: 0.18, label: "Grokoko Peureux" },
    X_ESCAPE_4: { layer: "escape", gain: 0.64, reverb: 0.22, label: "Brume de Moon" },
    X_ESCAPE_5: { layer: "escape", gain: 0.64, reverb: 0.18, label: "Tikoko" },
    X_LOOT_1: { layer: "loot", gain: 0.82, reverb: 0.24, label: "Œuf de Kokoko" },
    X_LOOT_2: { layer: "loot", gain: 0.82, reverb: 0.24, label: "Œuf de Kokoko" },
    X_KRAKEN: {
        layer: "kraken",
        gain: 1,
        reverb: 0.4,
        label: "Tortue Colossale de Moon",
    },
    X_WHALE: { layer: "whale", gain: 0.94, reverb: 0.5, label: "Baleine de Moon" },
    X_STINGRAY: { layer: "stingray", gain: 0.8, reverb: 0.4, label: "Raie de Moon" },
    X_WILD15: { layer: "wild15", gain: 0.9, reverb: 0.52, label: "15 de Moon" },
    X_WALK_PLANK: { layer: "walk-plank", gain: 0.84, reverb: 0.2, label: "Planche du Chouque" },
    X_DAVY_JONES: { layer: "davy-jones", gain: 0.95, reverb: 0.42, label: "Casier des Noyés" },
    X_LAST_VOLLEY: { layer: "last-volley", gain: 1, reverb: 0.4, label: "Dernière Salve du Chouque" },
};

function hashCardId(cardId: string): number {
    let hash = 0;
    for (let index = 0; index < cardId.length; index += 1) {
        hash = (hash * 31 + cardId.charCodeAt(index)) >>> 0;
    }
    return hash;
}

function fallbackProfile(cardId: string): CardSoundProfile {
    return {
        cardId,
        layer: "fallback",
        suit: null,
        timbre: null,
        rank: null,
        gain: 0.55,
        reverb: 0.12,
        spatial: true,
        variant: hashCardId(cardId) % 3,
        label: "Carte inconnue",
    };
}

/**
 * Résout le profil sonore d'une carte du catalogue. Fail-safe : un identifiant
 * absent ou inconnu retombe sur un profil générique discret, jamais une erreur.
 */
export function resolveCardSoundProfile(cardId: string | null | undefined): CardSoundProfile {
    const id = typeof cardId === "string" ? cardId : "";
    const card = id ? CARD_BY_ID.get(id) : undefined;
    if (!card) return fallbackProfile(id);

    const variant = hashCardId(card.id) % 3;

    if (card.kind === "number" && card.suit) {
        const timbre = SUIT_TIMBRE[card.suit];
        const suitLabel = SUIT_LABEL[card.suit];
        if (card.isZeroFourteen) {
            return {
                cardId: card.id,
                layer: "numbered-lunar",
                suit: card.suit,
                timbre,
                rank: 0,
                gain: 0.86,
                reverb: 0.5,
                spatial: true,
                variant,
                label: `0/14 du Cycle de Moon — ${suitLabel}`,
            };
        }
        if (card.isExtension) {
            return {
                cardId: card.id,
                layer: "numbered-tide",
                suit: card.suit,
                timbre,
                rank: card.rank,
                gain: 0.8,
                reverb: 0.36,
                spatial: true,
                variant,
                label: `${card.rank} de la Marée — ${suitLabel}`,
            };
        }
        if (card.rank === 14) {
            return {
                cardId: card.id,
                layer: "numbered-pennant",
                suit: card.suit,
                timbre,
                rank: 14,
                gain: 0.88,
                reverb: 0.3,
                spatial: true,
                variant,
                label: `Fanion 14 — ${suitLabel}`,
            };
        }
        return {
            cardId: card.id,
            layer: "numbered",
            suit: card.suit,
            timbre,
            rank: card.rank,
            gain: 0.74,
            reverb: 0.16,
            spatial: true,
            variant,
            label: `${card.rank} — ${suitLabel}`,
        };
    }

    const special = SPECIAL_PROFILES[card.id];
    if (!special) return fallbackProfile(card.id);
    return {
        cardId: card.id,
        layer: special.layer,
        suit: null,
        timbre: null,
        rank: null,
        gain: special.gain,
        reverb: special.reverb,
        spatial: true,
        variant,
        label: special.label,
    };
}

/**
 * Position stéréo d'un siège relativement au joueur (self au centre).
 * Le siège `self` est placé en bas de la table ; les autres suivent le cercle :
 * `+` à droite, `-` à gauche, borné à ±0,85 pour rester confortable au casque.
 */
export function panForSeat(seat: number, selfSeat: number, playerCount: number): number {
    if (
        !Number.isFinite(seat) ||
        !Number.isFinite(selfSeat) ||
        !Number.isFinite(playerCount)
    ) {
        return 0;
    }
    const count = Math.floor(playerCount);
    if (count < 2) return 0;
    const self = Math.floor(selfSeat);
    const target = Math.floor(seat);
    const delta = (((target - self) % count) + count) % count;
    if (delta === 0) return 0;
    const angle = (delta / count) * Math.PI * 2;
    const pan = Math.sin(angle) * 0.85;
    return Math.round(Math.max(-0.85, Math.min(0.85, pan)) * 100) / 100;
}

export interface CardSeatMix {
    readonly pan: number;
    readonly volume: number;
    /** Filtre passe-bas discret appliqué aux bots (timbre légèrement assourdi). */
    readonly filterHz: number | null;
    readonly isSelf: boolean;
    readonly isOther: boolean;
}

export interface CardSeatMixInput {
    seat?: number | null;
    selfSeat?: number | null;
    playerCount?: number | null;
    isBot?: boolean;
}

/** Mix de siège d'une carte : self au centre fort, adversaires spatialisés et plus discrets. */
export function seatMixForCard(input: CardSeatMixInput): CardSeatMix {
    const { seat, selfSeat } = input;
    const isBot = Boolean(input.isBot);
    if (
        seat === null ||
        seat === undefined ||
        selfSeat === null ||
        selfSeat === undefined ||
        !Number.isFinite(seat) ||
        !Number.isFinite(selfSeat)
    ) {
        return {
            pan: 0,
            volume: 0.85,
            filterHz: isBot ? 6000 : null,
            isSelf: false,
            isOther: false,
        };
    }
    if (Math.floor(seat) === Math.floor(selfSeat)) {
        return { pan: 0, volume: 1, filterHz: null, isSelf: true, isOther: false };
    }
    const count =
        typeof input.playerCount === "number" && Number.isFinite(input.playerCount)
            ? input.playerCount
            : 4;
    return {
        pan: panForSeat(seat, selfSeat, count),
        volume: isBot ? 0.66 : 0.74,
        filterHz: isBot ? 6000 : null,
        isSelf: false,
        isOther: true,
    };
}
