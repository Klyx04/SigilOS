/**
 * Skull King — catalogue exact des 93 cartes jouables (base 70 + avancées 4 +
 * Extension Pack 2025 19). Aucune I/O, aucune dépendance : le catalogue est la
 * source de vérité des identifiants stables partagés par le moteur, le serveur
 * et le pipeline de cartes HD (`G01`..`K14`, `P_ROSIE`, `X_KRAKEN`, `G07X`...).
 */

export const SUITS = ["G", "Y", "B", "K"] as const;
export type Suit = (typeof SUITS)[number];
export type StandardSuit = "G" | "Y" | "B";
export const STANDARD_SUITS: readonly StandardSuit[] = ["G", "Y", "B"];

export type CardId = string;
export type CardKind = "number" | "special";
export type CardCategory =
    | "standard"
    | "pirate"
    | "mermaid"
    | "skullKing"
    | "tigress"
    | "escape"
    | "loot"
    | "creature"
    | "extension"
    | "character";

export type CardFamily =
    | "numbered"
    | "pirate"
    | "mermaid"
    | "skullKing"
    | "tigress"
    | "escape"
    | "loot"
    | "kraken"
    | "whale"
    | "stingray"
    | "wild15"
    | "walkPlank"
    | "davyJones"
    | "lastVolley"
    | "second";

export type PiratePower = "rosie" | "bendt" | "rascal" | "juanita" | "harry" | "mary";
export type BaseDeckOrigin = "base" | "advanced" | "extension";

export interface CardDef {
    id: CardId;
    kind: CardKind;
    suit: Suit | null;
    family: CardFamily;
    rank: number | null;
    nameKey: string;
    nameFr: string;
    category: CardCategory;
    baseDeck: BaseDeckOrigin;
    isTrump: boolean;
    isPirate: boolean;
    isStandardPirate: boolean;
    isMermaid: boolean;
    isSkullKing: boolean;
    isTigress: boolean;
    isEscape: boolean;
    isLoot: boolean;
    isCreature: boolean;
    isWild15: boolean;
    isZeroFourteen: boolean;
    isExtraCopy: boolean;
    isSecond: boolean;
    isNeverWinner: boolean;
    deferSuit: boolean;
    copiesPiratePowers: boolean;
    isAdvanced: boolean;
    isExtension: boolean;
    removedInTwoPlayers: boolean;
    power: PiratePower | null;
}

export interface DeckConfig {
    includeAdvanced: boolean;
    includeExtension: boolean;
    /** 2 joueurs = 3 mains (2 humaines + fantôme de Barbe-Grise) : retire Butin/0-14/15/Planche. */
    playerCount?: number;
}

const SUIT_NAMES_FR: Record<Suit, string> = {
    G: "Feuille de Vieux Grokoko",
    Y: "Pulpe de Nodkoko",
    B: "Carte de Moon",
    K: "Pavillon du Chouque",
};

const UNKNOWN_SUIT_NAME = "Couleur inconnue";

/** Nom thématique lisible d'une couleur ; repli sûr sans jamais exposer la lettre brute. */
export function suitNameFr(suit: Suit | string | null | undefined): string {
    const name = typeof suit === "string" ? SUIT_NAMES_FR[suit as Suit] : undefined;
    return name ?? UNKNOWN_SUIT_NAME;
}

const SUIT_COLOR_LABELS_FR: Record<Suit, string> = {
    G: "Vert (Feuille de Vieux Grokoko)",
    Y: "Jaune (Pulpe de Nodkoko)",
    B: "Bleu (Carte de Moon)",
    K: "Noir/atout (Pavillon du Chouque)",
};

/**
 * Libellé explicite d'une couleur : nom de couleur clair + nom thématique.
 * Utilisé partout où la couleur est lue pour agir (couleur demandée, fil, fiche, aide).
 */
export function suitLabelFr(suit: Suit | string | null | undefined): string {
    const label = typeof suit === "string" ? SUIT_COLOR_LABELS_FR[suit as Suit] : undefined;
    return label ?? UNKNOWN_SUIT_NAME;
}

type CardFlagOverrides = Partial<
    Pick<
        CardDef,
        | "isTrump"
        | "isPirate"
        | "isStandardPirate"
        | "isMermaid"
        | "isSkullKing"
        | "isTigress"
        | "isEscape"
        | "isLoot"
        | "isCreature"
        | "isWild15"
        | "isZeroFourteen"
        | "isExtraCopy"
        | "isSecond"
        | "isNeverWinner"
        | "deferSuit"
        | "copiesPiratePowers"
        | "isAdvanced"
        | "isExtension"
        | "removedInTwoPlayers"
        | "power"
    >
>;

function pad2(rank: number): string {
    return String(rank).padStart(2, "0");
}

function nameKeyOf(id: CardId): string {
    return `games.skullKing.cards.${id}`;
}

function makeCard(
    base: Omit<
        CardDef,
        | "nameKey"
        | "isTrump"
        | "isPirate"
        | "isStandardPirate"
        | "isMermaid"
        | "isSkullKing"
        | "isTigress"
        | "isEscape"
        | "isLoot"
        | "isCreature"
        | "isWild15"
        | "isZeroFourteen"
        | "isExtraCopy"
        | "isSecond"
        | "isNeverWinner"
        | "deferSuit"
        | "copiesPiratePowers"
        | "isAdvanced"
        | "isExtension"
        | "removedInTwoPlayers"
        | "power"
    > &
        CardFlagOverrides,
): CardDef {
    const card: CardDef = Object.freeze({
        ...base,
        nameKey: nameKeyOf(base.id),
        isTrump: base.isTrump ?? false,
        isPirate: base.isPirate ?? false,
        isStandardPirate: base.isStandardPirate ?? false,
        isMermaid: base.isMermaid ?? false,
        isSkullKing: base.isSkullKing ?? false,
        isTigress: base.isTigress ?? false,
        isEscape: base.isEscape ?? false,
        isLoot: base.isLoot ?? false,
        isCreature: base.isCreature ?? false,
        isWild15: base.isWild15 ?? false,
        isZeroFourteen: base.isZeroFourteen ?? false,
        isExtraCopy: base.isExtraCopy ?? false,
        isSecond: base.isSecond ?? false,
        isNeverWinner: base.isNeverWinner ?? false,
        deferSuit: base.deferSuit ?? false,
        copiesPiratePowers: base.copiesPiratePowers ?? false,
        isAdvanced: base.isAdvanced ?? false,
        isExtension: base.isExtension ?? false,
        removedInTwoPlayers: base.removedInTwoPlayers ?? false,
        power: base.power ?? null,
    });
    return card;
}

function makeBaseNumbered(suit: Suit, rank: number): CardDef {
    return makeCard({
        id: `${suit}${pad2(rank)}`,
        kind: "number",
        suit,
        family: "numbered",
        rank,
        nameFr: `${SUIT_NAMES_FR[suit]} ${rank}`,
        category: "standard",
        baseDeck: "base",
        isTrump: suit === "K",
    });
}

function makeExtensionNumbered(suit: Suit, rank: 7 | 8 | 0): CardDef {
    const isZeroFourteen = rank === 0;
    const id = isZeroFourteen ? `${suit}00_14` : `${suit}${pad2(rank)}X`;
    const nameFr = isZeroFourteen
        ? `0/14 du Cycle de Moon — ${SUIT_NAMES_FR[suit]}`
        : `${SUIT_NAMES_FR[suit]} ${rank} de la Marée`;
    return makeCard({
        id,
        kind: "number",
        suit,
        family: "numbered",
        rank,
        nameFr,
        category: "extension",
        baseDeck: "extension",
        isTrump: suit === "K",
        isZeroFourteen,
        isExtraCopy: !isZeroFourteen,
        isExtension: true,
        removedInTwoPlayers: isZeroFourteen,
    });
}

function buildCatalog(): CardDef[] {
    const cards: CardDef[] = [];

    for (const suit of SUITS) {
        for (let rank = 1; rank <= 14; rank++) {
            cards.push(makeBaseNumbered(suit, rank));
        }
    }

    // Base spéciale (14) : 5 Pirates, Tigresse, Skull King, 2 Sirènes, 5 Fuites.
    cards.push(
        makeCard({
            id: "P_ROSIE",
            kind: "special",
            suit: null,
            family: "pirate",
            rank: null,
            nameFr: "Jack Martel",
            category: "pirate",
            baseDeck: "base",
            isPirate: true,
            isStandardPirate: true,
            power: "rosie",
        }),
        makeCard({
            id: "P_BENDT",
            kind: "special",
            suit: null,
            family: "pirate",
            rank: null,
            nameFr: "Pilpoil",
            category: "pirate",
            baseDeck: "base",
            isPirate: true,
            isStandardPirate: true,
            power: "bendt",
        }),
        makeCard({
            id: "P_RASCAL",
            kind: "special",
            suit: null,
            family: "pirate",
            rank: null,
            nameFr: "Gros Bob",
            category: "pirate",
            baseDeck: "base",
            isPirate: true,
            isStandardPirate: true,
            power: "rascal",
        }),
        makeCard({
            id: "P_JUANITA",
            kind: "special",
            suit: null,
            family: "pirate",
            rank: null,
            nameFr: "Nomoon",
            category: "pirate",
            baseDeck: "base",
            isPirate: true,
            isStandardPirate: true,
            power: "juanita",
        }),
        makeCard({
            id: "P_HARRY",
            kind: "special",
            suit: null,
            family: "pirate",
            rank: null,
            nameFr: "L'Égorgeur",
            category: "pirate",
            baseDeck: "base",
            isPirate: true,
            isStandardPirate: true,
            power: "harry",
        }),
        makeCard({
            id: "X_TIGER",
            kind: "special",
            suit: null,
            family: "tigress",
            rank: null,
            nameFr: "Tigrokoko",
            category: "tigress",
            baseDeck: "base",
            isTigress: true,
        }),
        makeCard({
            id: "X_SKULL_KING",
            kind: "special",
            suit: null,
            family: "skullKing",
            rank: null,
            nameFr: "Le Chouque",
            category: "skullKing",
            baseDeck: "base",
            isSkullKing: true,
        }),
        makeCard({
            id: "X_MERMAID_1",
            kind: "special",
            suit: null,
            family: "mermaid",
            rank: null,
            nameFr: "Servante de Moon",
            category: "mermaid",
            baseDeck: "base",
            isMermaid: true,
        }),
        makeCard({
            id: "X_MERMAID_2",
            kind: "special",
            suit: null,
            family: "mermaid",
            rank: null,
            nameFr: "Moon",
            category: "mermaid",
            baseDeck: "base",
            isMermaid: true,
        }),
    );

    const escapeNames = ["Nodkoko", "Grokoko Fuyard", "Grokoko Peureux", "Brume de Moon", "Tikoko"];
    for (let i = 0; i < escapeNames.length; i++) {
        cards.push(
            makeCard({
                id: `X_ESCAPE_${i + 1}`,
                kind: "special",
                suit: null,
                family: "escape",
                rank: null,
                nameFr: escapeNames[i],
                category: "escape",
                baseDeck: "base",
                isEscape: true,
                deferSuit: true,
            }),
        );
    }

    // Avancées (« Ye Be Warned! ») : +4 = 74.
    cards.push(
        makeCard({
            id: "X_KRAKEN",
            kind: "special",
            suit: null,
            family: "kraken",
            rank: null,
            nameFr: "La Tortue Colossale de Moon",
            category: "creature",
            baseDeck: "advanced",
            isCreature: true,
            isAdvanced: true,
        }),
        makeCard({
            id: "X_WHALE",
            kind: "special",
            suit: null,
            family: "whale",
            rank: null,
            nameFr: "La Baleine de Moon",
            category: "creature",
            baseDeck: "advanced",
            isCreature: true,
            isAdvanced: true,
        }),
        makeCard({
            id: "X_LOOT_1",
            kind: "special",
            suit: null,
            family: "loot",
            rank: null,
            nameFr: "Œuf de Kokoko",
            category: "loot",
            baseDeck: "advanced",
            isLoot: true,
            deferSuit: true,
            isAdvanced: true,
            removedInTwoPlayers: true,
        }),
        makeCard({
            id: "X_LOOT_2",
            kind: "special",
            suit: null,
            family: "loot",
            rank: null,
            nameFr: "Œuf de Kokoko",
            category: "loot",
            baseDeck: "advanced",
            isLoot: true,
            deferSuit: true,
            isAdvanced: true,
            removedInTwoPlayers: true,
        }),
    );

    // Extension Pack 2025 : +19 = 93.
    for (const suit of SUITS) {
        cards.push(makeExtensionNumbered(suit, 7));
        cards.push(makeExtensionNumbered(suit, 8));
        cards.push(makeExtensionNumbered(suit, 0));
    }

    cards.push(
        makeCard({
            id: "X_WILD15",
            kind: "special",
            suit: null,
            family: "wild15",
            rank: null,
            nameFr: "Le 15 de Moon",
            category: "extension",
            baseDeck: "extension",
            isWild15: true,
            isExtension: true,
            removedInTwoPlayers: true,
        }),
        makeCard({
            id: "P_MARY",
            kind: "special",
            suit: null,
            family: "pirate",
            rank: null,
            nameFr: "Mamie Voudou",
            category: "character",
            baseDeck: "extension",
            isPirate: true,
            isStandardPirate: true,
            isExtension: true,
            power: "mary",
        }),
        makeCard({
            id: "X_FIRST_MATE",
            kind: "special",
            suit: null,
            family: "second",
            rank: null,
            nameFr: "Kaponor",
            category: "character",
            baseDeck: "extension",
            isSecond: true,
            copiesPiratePowers: true,
            isExtension: true,
        }),
        makeCard({
            id: "X_STINGRAY",
            kind: "special",
            suit: null,
            family: "stingray",
            rank: null,
            nameFr: "La Raie de Moon",
            category: "creature",
            baseDeck: "extension",
            isCreature: true,
            isExtension: true,
        }),
        makeCard({
            id: "X_WALK_PLANK",
            kind: "special",
            suit: null,
            family: "walkPlank",
            rank: null,
            nameFr: "La Planche du Chouque",
            category: "extension",
            baseDeck: "extension",
            isNeverWinner: true,
            deferSuit: true,
            isExtension: true,
            removedInTwoPlayers: true,
        }),
        makeCard({
            id: "X_DAVY_JONES",
            kind: "special",
            suit: null,
            family: "davyJones",
            rank: null,
            nameFr: "Le Casier des Noyés",
            category: "extension",
            baseDeck: "extension",
            isNeverWinner: true,
            deferSuit: true,
            isExtension: true,
        }),
        makeCard({
            id: "X_LAST_VOLLEY",
            kind: "special",
            suit: null,
            family: "lastVolley",
            rank: null,
            nameFr: "La Dernière Salve du Chouque",
            category: "extension",
            baseDeck: "extension",
            isNeverWinner: true,
            deferSuit: true,
            isExtension: true,
        }),
    );

    return cards;
}

export class SkullKingCatalogError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "SkullKingCatalogError";
    }
}

const BASE_NUMBERED_ID = /^(G|Y|B|K)(0[1-9]|1[0-4])$/;
const EXTRA_NUMBERED_ID = /^(G|Y|B|K)0[78]X$/;
const ZERO_FOURTEEN_ID = /^(G|Y|B|K)00_14$/;

const SPECIAL_IDS = new Set<string>([
    "P_ROSIE",
    "P_BENDT",
    "P_RASCAL",
    "P_JUANITA",
    "P_HARRY",
    "X_TIGER",
    "X_SKULL_KING",
    "X_MERMAID_1",
    "X_MERMAID_2",
    "X_ESCAPE_1",
    "X_ESCAPE_2",
    "X_ESCAPE_3",
    "X_ESCAPE_4",
    "X_ESCAPE_5",
    "X_KRAKEN",
    "X_WHALE",
    "X_LOOT_1",
    "X_LOOT_2",
    "X_WILD15",
    "P_MARY",
    "X_FIRST_MATE",
    "X_STINGRAY",
    "X_WALK_PLANK",
    "X_DAVY_JONES",
    "X_LAST_VOLLEY",
]);

/** Validation fail-closed du catalogue : quantités exactes, unicité, ids/rangs/couleurs. */
export function validateCardCatalog(cards: readonly CardDef[]): void {
    if (!Array.isArray(cards)) {
        throw new SkullKingCatalogError("Catalogue invalide : tableau attendu.");
    }
    const list: readonly CardDef[] = cards as readonly CardDef[];
    if (list.length !== 93) {
        throw new SkullKingCatalogError(`Catalogue invalide : 93 cartes attendues, reçu ${list.length}.`);
    }

    const ids = new Set<string>();
    let baseCount = 0;
    let advancedCount = 0;
    let extensionCount = 0;
    let standardCount = 0;
    let baseSpecialCount = 0;
    const basePerSuit: Record<Suit, number> = { G: 0, Y: 0, B: 0, K: 0 };
    let extExtra7 = 0;
    let extExtra8 = 0;
    let extZero14 = 0;

    for (const card of list) {
        if (!card || typeof card.id !== "string" || card.id.length === 0) {
            throw new SkullKingCatalogError("Catalogue invalide : carte sans id.");
        }
        if (ids.has(card.id)) {
            throw new SkullKingCatalogError(`Catalogue invalide : doublon d'id ${card.id}.`);
        }
        ids.add(card.id);

        if (card.baseDeck === "base") baseCount++;
        else if (card.baseDeck === "advanced") advancedCount++;
        else if (card.baseDeck === "extension") extensionCount++;
        else throw new SkullKingCatalogError(`Catalogue invalide : origine inconnue pour ${card.id}.`);

        if (card.kind === "number") {
            if (card.suit === null || !SUITS.includes(card.suit)) {
                throw new SkullKingCatalogError(`Catalogue invalide : couleur invalide pour ${card.id}.`);
            }
            if (card.rank === null || !Number.isInteger(card.rank)) {
                throw new SkullKingCatalogError(`Catalogue invalide : rang invalide pour ${card.id}.`);
            }
            if (card.baseDeck === "base") {
                if (card.rank < 1 || card.rank > 14) {
                    throw new SkullKingCatalogError(`Catalogue invalide : rang hors 1..14 pour ${card.id}.`);
                }
                if (!BASE_NUMBERED_ID.test(card.id) || card.id.slice(0, 1) !== card.suit || Number(card.id.slice(1)) !== card.rank) {
                    throw new SkullKingCatalogError(`Catalogue invalide : id de couleur incohérent ${card.id}.`);
                }
                if (card.isTrump !== (card.suit === "K")) {
                    throw new SkullKingCatalogError(`Catalogue invalide : drapeau atout incohérent pour ${card.id}.`);
                }
                standardCount++;
                basePerSuit[card.suit]++;
            } else if (card.baseDeck === "extension") {
                if (card.rank === 0) {
                    if (!card.isZeroFourteen || !ZERO_FOURTEEN_ID.test(card.id) || card.id.slice(0, 1) !== card.suit) {
                        throw new SkullKingCatalogError(`Catalogue invalide : 0/14 incohérent ${card.id}.`);
                    }
                    extZero14++;
                } else if (card.rank === 7 || card.rank === 8) {
                    if (
                        !card.isExtraCopy ||
                        !EXTRA_NUMBERED_ID.test(card.id) ||
                        card.id.slice(0, 1) !== card.suit ||
                        Number(card.id.slice(1, 3)) !== card.rank
                    ) {
                        throw new SkullKingCatalogError(`Catalogue invalide : 7/8 supplémentaire incohérent ${card.id}.`);
                    }
                    if (card.rank === 7) extExtra7++;
                    else extExtra8++;
                } else {
                    throw new SkullKingCatalogError(`Catalogue invalide : rang d'extension invalide pour ${card.id}.`);
                }
                if (card.isTrump !== (card.suit === "K")) {
                    throw new SkullKingCatalogError(`Catalogue invalide : drapeau atout incohérent pour ${card.id}.`);
                }
            } else {
                throw new SkullKingCatalogError(`Catalogue invalide : carte numérotée avancée inattendue ${card.id}.`);
            }
        } else if (card.kind === "special") {
            if (card.suit !== null || card.rank !== null) {
                throw new SkullKingCatalogError(`Catalogue invalide : spéciale avec couleur/rang ${card.id}.`);
            }
            if (!SPECIAL_IDS.has(card.id)) {
                throw new SkullKingCatalogError(`Catalogue invalide : id spécial inconnu ${card.id}.`);
            }
            if (card.baseDeck === "base") baseSpecialCount++;
        } else {
            throw new SkullKingCatalogError(`Catalogue invalide : type de carte inconnu pour ${card.id}.`);
        }
    }

    if (baseCount !== 70 || advancedCount !== 4 || extensionCount !== 19) {
        throw new SkullKingCatalogError(
            `Catalogue invalide : répartition base/avancées/extension = ${baseCount}/${advancedCount}/${extensionCount} (attendu 70/4/19).`,
        );
    }
    if (standardCount !== 56 || baseSpecialCount !== 14) {
        throw new SkullKingCatalogError(
            `Catalogue invalide : base = ${standardCount} couleur + ${baseSpecialCount} spéciales (attendu 56 + 14).`,
        );
    }
    for (const suit of SUITS) {
        if (basePerSuit[suit] !== 14) {
            throw new SkullKingCatalogError(`Catalogue invalide : ${basePerSuit[suit]} cartes de base pour ${suit} (attendu 14).`);
        }
    }
    if (extExtra7 !== 4 || extExtra8 !== 4 || extZero14 !== 4) {
        throw new SkullKingCatalogError(
            `Catalogue invalide : extension 7/8/0-14 = ${extExtra7}/${extExtra8}/${extZero14} (attendu 4/4/4).`,
        );
    }
}

const RAW_CARDS = buildCatalog();
validateCardCatalog(RAW_CARDS);

/** Les 93 cartes jouables, figées, dans l'ordre canonique. */
export const SKULL_KING_CARDS: readonly CardDef[] = Object.freeze(RAW_CARDS);

const CARD_BY_ID: ReadonlyMap<CardId, CardDef> = new Map(SKULL_KING_CARDS.map((card) => [card.id, card]));

/** Retourne la définition d'une carte ; échoue explicitement sur un id inconnu. */
export function getCard(id: CardId): CardDef {
    const card = CARD_BY_ID.get(id);
    if (!card) {
        throw new SkullKingCatalogError(`Carte inconnue : ${String(id)}`);
    }
    return card;
}

export const DECK_SIZES = {
    base: 70,
    advanced: 74,
    /** Base + 19 cartes de l'extension, sans les 4 avancées : combinaison officielle. */
    extensionOnly: 89,
    extension: 93,
} as const;

const TWO_PLAYER_REMOVED_COUNT = 8; // 2 Butin + 4× 0/14 + 15 joker + Planche

/**
 * Construit la pioche jouable (ids de cartes) selon la config.
 * Fail-closed : toute combinaison incohérente ou tout écart de quantité lève.
 * Les cartes avancées et l'extension sont combinables à volonté (livret/extension) :
 * base 70, avancées seules 74, légendaires seules 89, les deux 93.
 * 9 joueurs exigent les 93 cartes (avancées + légendaires).
 * - `playerCount: 2` retire Butin, 0/14, 15 joker et Supplice de la planche.
 */
export function buildDeck(config: DeckConfig): CardId[] {
    if (!config || typeof config !== "object") {
        throw new SkullKingCatalogError("Configuration de pioche invalide.");
    }
    if (typeof config.includeAdvanced !== "boolean" || typeof config.includeExtension !== "boolean") {
        throw new SkullKingCatalogError("Configuration de pioche invalide : drapeaux booléens attendus.");
    }
    if (config.playerCount !== undefined) {
        if (!Number.isInteger(config.playerCount) || config.playerCount < 2 || config.playerCount > 9) {
            throw new SkullKingCatalogError("Nombre de joueurs invalide pour la pioche (2..9).");
        }
        if (config.playerCount === 9 && !(config.includeAdvanced && config.includeExtension)) {
            throw new SkullKingCatalogError("9 joueurs exigent les 93 cartes (avancées et légendaires).");
        }
    }

    validateCardCatalog(SKULL_KING_CARDS);

    const expected =
        DECK_SIZES.base +
        (config.includeAdvanced ? DECK_SIZES.advanced - DECK_SIZES.base : 0) +
        (config.includeExtension ? DECK_SIZES.extensionOnly - DECK_SIZES.base : 0);

    const selected = SKULL_KING_CARDS.filter((card) => {
        if (card.isExtension) return config.includeExtension;
        if (card.isAdvanced) return config.includeAdvanced;
        return true;
    }).map((card) => card.id);

    if (selected.length !== expected) {
        throw new SkullKingCatalogError(`Pioche incohérente : ${selected.length} cartes au lieu de ${expected}.`);
    }
    if (new Set(selected).size !== selected.length) {
        throw new SkullKingCatalogError("Pioche incohérente : doublon d'id détecté.");
    }
    for (const id of selected) {
        if (!CARD_BY_ID.has(id)) {
            throw new SkullKingCatalogError(`Pioche incohérente : id inconnu ${id}.`);
        }
    }

    if (config.playerCount === 2) {
        const removedCount = selected.filter((id) => getCard(id).removedInTwoPlayers).length;
        const filtered = selected.filter((id) => !getCard(id).removedInTwoPlayers);
        if (removedCount > TWO_PLAYER_REMOVED_COUNT || filtered.length === 0) {
            throw new SkullKingCatalogError("Pioche 2 joueurs incohérente : trop de cartes retirées.");
        }
        return filtered;
    }
    return selected;
}
