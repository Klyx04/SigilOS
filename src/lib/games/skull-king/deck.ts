/**
 * Skull King — distribution et pioche.
 * 10 manches, `cartes(r) = min(r, floor(tailleDeck / nbMains))`, plafonné à
 * 8 cartes par joueur à 8 joueurs (règle officielle), le reste du paquet reste
 * face cachée (pioche non distribuée). Les manches de départage (r > 10)
 * reprennent la distribution de la manche 10 : jusqu'à 5 manches
 * supplémentaires, puis victoire partagée si l'égalité persiste. Aucune I/O.
 */

import type { CardId } from "./catalog";
import { shuffle, type RngInput } from "./rng";

export { buildDeck, DECK_SIZES, getCard, SKULL_KING_CARDS } from "./catalog";
export type { DeckConfig } from "./catalog";

export const TOTAL_ROUNDS = 10;
/** Plafond de sécurité des manches de départage après la 10e manche. */
export const MAX_TIEBREAK_ROUNDS = 5;
/** Règle officielle du livret 2024 : à 8 joueurs, les manches 9 et 10 se jouent avec 8 cartes. */
export const EIGHT_PLAYER_CARD_CAP = 8;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS_WITH_EXTENSION = 9;
export const MAX_PLAYERS_BASE = 8;
/** Siège spécial du fantôme de Barbe-Grise à 2 joueurs (les humains sont 0 et 1). */
export const GHOST_SEAT = 2;

export class SkullKingDeckError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "SkullKingDeckError";
    }
}

function assertPositiveInt(value: number, label: string): void {
    if (!Number.isInteger(value) || value <= 0) {
        throw new SkullKingDeckError(`${label} invalide : entier > 0 attendu (reçu ${String(value)}).`);
    }
}

/**
 * Nombre de cartes distribuées à chaque main pour la manche `round`.
 * Les manches 1..10 suivent `min(r, floor(deck / mains))` ; au-delà (manches
 * de départage), la distribution reprend celle de la manche 10. À 8 joueurs,
 * la main est plafonnée à 8 cartes (règle officielle).
 */
export function cardsForRound(round: number, deckSize: number, handCount: number): number {
    if (!Number.isInteger(round) || round < 1) {
        throw new SkullKingDeckError(`Manche invalide : ${String(round)} (entier >= 1 attendu).`);
    }
    assertPositiveInt(deckSize, "Taille de pioche");
    assertPositiveInt(handCount, "Nombre de mains");
    const maxByDeck = Math.floor(deckSize / handCount);
    if (maxByDeck < 1) {
        throw new SkullKingDeckError(
            `Distribution impossible : ${deckSize} cartes pour ${handCount} mains (au moins une carte par main requise).`,
        );
    }
    const cappedBySeatCount = handCount === 8 ? Math.min(maxByDeck, EIGHT_PLAYER_CARD_CAP) : maxByDeck;
    const effectiveRound = Math.min(round, TOTAL_ROUNDS);
    return Math.min(effectiveRound, cappedBySeatCount);
}

/** Plan des 10 manches (ou `totalRounds` borné 1..10) pour une pioche et un nombre de mains. */
export function buildRoundSchedule(deckSize: number, handCount: number, totalRounds = TOTAL_ROUNDS): number[] {
    if (!Number.isInteger(totalRounds) || totalRounds < 1 || totalRounds > TOTAL_ROUNDS) {
        throw new SkullKingDeckError(`Nombre de manches invalide : ${String(totalRounds)} (1..${TOTAL_ROUNDS}).`);
    }
    const schedule: number[] = [];
    for (let round = 1; round <= totalRounds; round++) {
        schedule.push(cardsForRound(round, deckSize, handCount));
    }
    return schedule;
}

export interface DealResult {
    cardsPerPlayer: number;
    /** Une main par "main jouée" (à 2 joueurs : 3 mains = 2 humains + fantôme). */
    hands: CardId[][];
    /** Cartes non distribuées, face cachée (pioche de la manche). */
    drawPile: CardId[];
}

/**
 * Mélange la pioche complète (Fisher-Yates, RNG injecté) puis distribue
 * `cartes(r)` cartes à chaque main en tournant. Le reste forme la pioche
 * non distribuée. La pioche d'entrée n'est jamais mutée.
 */
export function dealRound(
    deck: readonly CardId[],
    handCount: number,
    round: number,
    rng: RngInput,
): DealResult {
    if (!Array.isArray(deck) || deck.length === 0) {
        throw new SkullKingDeckError("Pioche vide ou invalide.");
    }
    if (new Set(deck).size !== deck.length) {
        throw new SkullKingDeckError("Pioche invalide : doublon d'id.");
    }
    const cardsPerPlayer = cardsForRound(round, deck.length, handCount);
    const shuffled = shuffle(deck, rng);
    const hands: CardId[][] = Array.from({ length: handCount }, () => []);
    const dealt = cardsPerPlayer * handCount;
    for (let i = 0; i < dealt; i++) {
        hands[i % handCount].push(shuffled[i]);
    }
    const drawPile = shuffled.slice(dealt);
    return { cardsPerPlayer, hands, drawPile };
}
