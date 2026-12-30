import React from "react";
import { cn } from "@/lib/utils";
import { getCard, type CardId } from "@/lib/games/skull-king";
import { cardAssetUrl, cardBackUrl, type CardAssetSize } from "@/lib/games/skull-king/protocol";

export const SKULL_KING_CARD_HAND_SIZE: CardAssetSize = 280;
export const SKULL_KING_CARD_TRICK_SIZE: CardAssetSize = 420;
export const SKULL_KING_CARD_BACK_SIZE: CardAssetSize = 280;

export type CardImageLoading = "eager" | "lazy";

export interface PreloadableImage {
    decoding: string;
    src: string;
}

export function safeCardLabel(cardId: CardId): string {
    try {
        const card = getCard(cardId);
        if (card.rank !== null) {
            return `${card.nameFr} — rang ${card.rank}${card.isTrump ? ", atout" : ""}`;
        }
        return card.nameFr;
    } catch {
        return cardId;
    }
}

export function safeCardName(cardId: CardId): string {
    try {
        return getCard(cardId).nameFr;
    } catch {
        return cardId;
    }
}

/** URLs de la main : 280 pour la main, 420 pour le pli (mêmes URLs que le rendu). */
export function cardPreloadUrlsForHand(hand: readonly CardId[]): string[] {
    const urls = new Set<string>();
    for (const cardId of hand) {
        urls.add(cardAssetUrl(cardId, SKULL_KING_CARD_HAND_SIZE));
        urls.add(cardAssetUrl(cardId, SKULL_KING_CARD_TRICK_SIZE));
    }
    return [...urls];
}

export function cardBackPreloadUrls(): string[] {
    return [cardBackUrl(SKULL_KING_CARD_BACK_SIZE)];
}

/**
 * Précharge des URLs via `new Image()` sans bloquer ni toucher au réseau si
 * `Image` n'existe pas (SSR, tests). Un chargeur injectable permet de tester
 * les URLs sans aucune requête.
 */
export function preloadImages(
    urls: readonly string[],
    createImage?: () => PreloadableImage,
): number {
    const factory =
        createImage ??
        (typeof Image === "undefined" ? null : () => new Image() as PreloadableImage);
    if (!factory) return 0;
    let loaded = 0;
    for (const url of urls) {
        if (!url) continue;
        const image = factory();
        image.decoding = "async";
        image.src = url;
        loaded += 1;
    }
    return loaded;
}

export function SkullKingCardFace({
    cardId,
    size = 280,
    className,
    loading = "lazy",
}: {
    cardId: CardId;
    size?: CardAssetSize;
    className?: string;
    loading?: CardImageLoading;
}) {
    return (
        <img
            src={cardAssetUrl(cardId, size)}
            alt=""
            draggable={false}
            loading={loading}
            decoding="async"
            className={cn("da-sk-card-img", className)}
        />
    );
}

export function SkullKingCardBack({
    size = 280,
    className,
    loading = "lazy",
}: {
    size?: CardAssetSize;
    className?: string;
    loading?: CardImageLoading;
}) {
    return (
        <img
            src={cardBackUrl(size)}
            alt=""
            draggable={false}
            loading={loading}
            decoding="async"
            className={cn("da-sk-card-img", className)}
        />
    );
}
