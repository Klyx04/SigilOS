/**
 * Miroir client de la légalité des cartes à partir de la VUE FILTRÉE.
 * Le serveur revalide toujours avec `legal-moves` sur l'état complet.
 */

import { getCard, type CardId } from "./catalog";
import { filterFollowSuit } from "./legal-moves";
import type { PlayerView } from "./view";

/** Cartes jouables par le joueur courant, déduites uniquement de sa vue filtrée. */
export function getPlayableCardIdsFromView(view: PlayerView): CardId[] {
    if (view.phase !== "TRICK_PLAY" || !view.self || !view.trick) return [];
    if (view.turnSeat !== view.self.seat) return [];
    const trick = view.trick;
    const isExtra = trick.extraVolleySeat === view.self.seat && !trick.extraVolleyDone;
    let candidates: CardId[] = [...view.self.hand];
    if (!isExtra) {
        const forced = view.self.forcedCard;
        if (forced && candidates.includes(forced)) {
            candidates = [forced];
        } else {
            candidates = filterFollowSuit(candidates, trick.demandedSuit);
        }
    } else {
        candidates = filterFollowSuit(candidates, trick.demandedSuit);
    }
    return candidates;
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
