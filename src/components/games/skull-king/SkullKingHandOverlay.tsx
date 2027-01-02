"use client";

import React, { useEffect } from "react";
import type { CardId } from "@/lib/games/skull-king";
import { getCardDetail } from "@/lib/games/skull-king/card-detail";
import { MiniGameButton } from "@/components/games/shell/MiniGamePrimitives";
import { useModalFocus } from "@/components/games/shell/useModalFocus";
import { SkullKingCardFace, safeCardLabel, safeCardName } from "./SkullKingCard";
import { cardValueSummary } from "./skull-king-card-copy";

/** Durée d'affichage automatique de la main en grand au début d'une manche. */
export const SKULL_KING_HAND_OVERLAY_MS = 3_000;

/** Colonnes de l'overlay de main : rangée desktop, grille 2/3/5 colonnes mobile. */
export function handOverlayColumns(cardCount: number, large: boolean): number {
    const count = Number.isFinite(cardCount) ? Math.max(1, Math.floor(cardCount)) : 1;
    if (large) return Math.min(count, 10);
    if (count <= 2) return count;
    if (count <= 4) return 2;
    if (count <= 6) return 3;
    return 5;
}

/**
 * Overlay de début de manche : toutes les cartes de la main en grand, côte à
 * côte sur desktop, en grille adaptée sur mobile. Fermeture au clic, avec Échap
 * ou automatiquement après ~3 s. Le clic sur une carte ouvre son zoom.
 * Ne s'affiche jamais à l'hydratation (décision portée par `SkullKingGame`).
 */
export function SkullKingHandOverlay({
    open,
    hand,
    round,
    cardsDealt,
    autoDismissMs = 0,
    onClose,
    onZoomCard,
}: {
    open: boolean;
    hand: readonly CardId[];
    round: number;
    cardsDealt: number;
    /** > 0 : fermeture automatique (début de manche). 0 : reste jusqu'à fermeture. */
    autoDismissMs?: number;
    onClose: () => void;
    onZoomCard?: (cardId: CardId) => void;
}) {
    const dialogRef = useModalFocus<HTMLDivElement>({ open, onEscape: onClose });
    useEffect(() => {
        if (!open || autoDismissMs <= 0) return;
        const timeout = setTimeout(onClose, autoDismissMs);
        return () => clearTimeout(timeout);
    }, [open, autoDismissMs, onClose]);
    if (!open || hand.length === 0) return null;
    const cardsStyle = {
        "--da-sk-hand-overlay-cols-sm": String(handOverlayColumns(hand.length, false)),
        "--da-sk-hand-overlay-cols-lg": String(handOverlayColumns(hand.length, true)),
    } as React.CSSProperties;
    return (
        <div
            className="da-sk-hand-overlay"
            data-sk-hand-overlay="true"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="da-sk-hand-overlay-title"
                aria-describedby="da-sk-hand-overlay-desc"
                tabIndex={-1}
                className="da-sk-hand-overlay-dialog"
                data-sk-modal="hand-overlay"
                data-count={hand.length}
            >
                <div className="da-sk-hand-overlay-head">
                    <div>
                        <p className="da-sk-kicker">
                            Manche {round} · {cardsDealt} carte{cardsDealt > 1 ? "s" : ""} à miser
                        </p>
                        <h2 id="da-sk-hand-overlay-title" className="da-sk-hand-overlay-title">
                            Ta main — {hand.length} carte{hand.length > 1 ? "s" : ""}
                        </h2>
                    </div>
                    <MiniGameButton variant="ghost" size="sm" onClick={onClose}>
                        Fermer
                    </MiniGameButton>
                </div>
                <p id="da-sk-hand-overlay-desc" className="da-sk-muted da-sk-hand-overlay-desc">
                    Touche une carte pour ouvrir sa fiche complète.
                    {autoDismissMs > 0
                        ? ` Cette fenêtre se referme seule après ${Math.round(autoDismissMs / 1000)} s ou avec Échap.`
                        : " Ferme-la avec Échap ou le bouton Fermer."}
                </p>
                <ul className="da-sk-hand-overlay-cards" style={cardsStyle}>
                    {hand.map((cardId) => {
                        const detail = getCardDetail(cardId);
                        return (
                            <li key={cardId} className="da-sk-hand-overlay-item">
                                <button
                                    type="button"
                                    className="da-sk-hand-overlay-card"
                                    aria-label={`${safeCardLabel(cardId)} — ouvrir la fiche`}
                                    title={`${safeCardName(cardId)} · ${cardValueSummary(detail)}`}
                                    onClick={() => onZoomCard?.(cardId)}
                                >
                                    <SkullKingCardFace
                                        cardId={cardId}
                                        size={420}
                                        loading="eager"
                                    />
                                    <span className="da-sk-hand-overlay-name">
                                        {safeCardName(cardId)}
                                    </span>
                                    <span className="da-sk-hand-overlay-value">
                                        {cardValueSummary(detail)}
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </div>
        </div>
    );
}
