import React from "react";
import { cn } from "@/lib/utils";
import { getCard, type CardId } from "@/lib/games/skull-king";
import { cardAssetUrl, cardBackUrl, type CardAssetSize } from "@/lib/games/skull-king/protocol";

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

export function SkullKingCardFace({
    cardId,
    size = 280,
    className,
}: {
    cardId: CardId;
    size?: CardAssetSize;
    className?: string;
}) {
    return (
        <img
            src={cardAssetUrl(cardId, size)}
            alt=""
            draggable={false}
            loading="lazy"
            decoding="async"
            className={cn("da-sk-card-img", className)}
        />
    );
}

export function SkullKingCardBack({
    size = 280,
    className,
}: {
    size?: CardAssetSize;
    className?: string;
}) {
    return (
        <img
            src={cardBackUrl(size)}
            alt=""
            draggable={false}
            loading="lazy"
            decoding="async"
            className={cn("da-sk-card-img", className)}
        />
    );
}
