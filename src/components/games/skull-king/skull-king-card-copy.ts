/**
 * Textes d'affichage des cartes côté interface (v5) : la fiche brute de
 * `card-detail.ts` reste la source de vérité ; on remplace seulement le
 * libellé générique « Carte spéciale » par la famille réelle et on résume les
 * cartes numérotées pour l'aide-mémoire.
 */
import type { CardDef } from "@/lib/games/skull-king";
import type { SkullKingCardDetail } from "@/lib/games/skull-king/card-detail";

export const NUMBERED_CARD_SUMMARY =
    "Suit la couleur demandée ; la plus haute carte (ou le plus haut atout) remporte le pli.";

export function cardValueSummary(detail: SkullKingCardDetail): string {
    if (detail.valueLabel.startsWith("Carte spéciale")) return detail.familyLabel;
    return detail.valueLabel;
}

export function cardMemoSummary(card: CardDef, detail: SkullKingCardDetail): string {
    if (
        card.family === "numbered" &&
        !card.isTrump &&
        !card.isZeroFourteen &&
        !card.isExtension
    ) {
        return NUMBERED_CARD_SUMMARY;
    }
    return detail.description;
}
