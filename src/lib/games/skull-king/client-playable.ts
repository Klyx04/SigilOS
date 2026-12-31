/**
 * Miroir client de la légalité des cartes à partir de la VUE FILTRÉE.
 * Le serveur revalide toujours avec `legal-moves` sur l'état complet.
 */

import { getCard, suitLabelFr, type CardId } from "./catalog";
import { filterFollowSuit } from "./legal-moves";
import type { PlayerView } from "./view";

export type CardPlayBlockReason = "absent" | "phase" | "not-turn" | "forced" | "follow-suit";

export interface CardPlayability {
    /** Jouable immédiatement (c'est mon tour et la carte est légale). */
    playable: boolean;
    /** Sélectionnable : pré-sélection hors tour autorisée, pose sinon. */
    selectable: boolean;
    reason: CardPlayBlockReason | null;
}

function safeCardName(cardId: CardId): string {
    try {
        return getCard(cardId).nameFr;
    } catch {
        return cardId;
    }
}

function demandedSuitAllows(view: PlayerView, cardId: CardId): boolean {
    const demanded = view.trick?.demandedSuit ?? null;
    if (demanded === null || !view.self) return true;
    // Source unique côté client : le même filtre que le serveur (`filterFollowSuit`).
    return filterFollowSuit(view.self.hand, demanded).includes(cardId);
}

function isExtraVolleyTurn(view: PlayerView): boolean {
    if (!view.self || !view.trick) return false;
    return view.trick.extraVolleySeat === view.self.seat && !view.trick.extraVolleyDone;
}

/** Cartes jouables par le joueur courant, déduites uniquement de sa vue filtrée. */
export function getPlayableCardIdsFromView(view: PlayerView): CardId[] {
    if (view.phase !== "TRICK_PLAY" || !view.self || !view.trick) return [];
    if (view.turnSeat !== view.self.seat) return [];
    const forced = view.self.forcedCard;
    if (!isExtraVolleyTurn(view) && forced && view.self.hand.includes(forced)) {
        return [forced];
    }
    return view.self.hand.filter((cardId) => demandedSuitAllows(view, cardId));
}

/** Explique pourquoi une carte est jouable, pré-sélectionnable ou grisée. */
export function getCardPlayability(
    view: PlayerView | null | undefined,
    cardId: CardId,
    absent = false,
): CardPlayability {
    if (!view || !view.self || view.phase !== "TRICK_PLAY" || !view.trick) {
        return { playable: false, selectable: false, reason: absent ? "absent" : "phase" };
    }
    if (absent) return { playable: false, selectable: false, reason: "absent" };
    if (!view.self.hand.includes(cardId)) {
        return { playable: false, selectable: false, reason: "phase" };
    }
    if (view.turnSeat !== view.self.seat) {
        return { playable: false, selectable: true, reason: "not-turn" };
    }
    const forced = view.self.forcedCard;
    if (!isExtraVolleyTurn(view) && forced && view.self.hand.includes(forced)) {
        return cardId === forced
            ? { playable: true, selectable: true, reason: null }
            : { playable: false, selectable: false, reason: "forced" };
    }
    return demandedSuitAllows(view, cardId)
        ? { playable: true, selectable: true, reason: null }
        : { playable: false, selectable: false, reason: "follow-suit" };
}

/** Libellé lisible de la raison qui grise une carte (jamais de lettre de couleur brute). */
export function cardBlockReasonLabel(
    reason: CardPlayBlockReason | null,
    view?: PlayerView | null,
): string {
    switch (reason) {
        case "follow-suit": {
            const suit = view?.trick?.demandedSuit ?? null;
            return suit ? `Suit la couleur : ${suitLabelFr(suit)}` : "Suit la couleur demandée";
        }
        case "forced": {
            const forced = view?.self?.forcedCard ?? null;
            return forced ? `Carte forcée : ${safeCardName(forced)}` : "Carte forcée";
        }
        case "not-turn":
            return "Pas ton tour — pré-sélection";
        case "absent":
            return "Absence — bot";
        case "phase":
            return "Pas en phase de pose";
        default:
            return "";
    }
}

export type CardDeclarationField = "tigress" | "zeroFourteen" | "wildSuit";

/** Déclarations requises à la pose d'une carte (Tigresse, 0/14, 15 joker). */
export function getRequiredDeclaration(cardId: CardId, demandedSuit: string | null): CardDeclarationField | null {
    let card;
    try {
        card = getCard(cardId);
    } catch {
        return null;
    }
    if (card.isTigress) return "tigress";
    if (card.isZeroFourteen) return "zeroFourteen";
    if (card.isWild15 && demandedSuit === null) return "wildSuit";
    return null;
}
