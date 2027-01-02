"use client";

import React from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { CardId } from "@/lib/games/skull-king";
import { getCardDetail } from "@/lib/games/skull-king/card-detail";
import { cardAssetUrl } from "@/lib/games/skull-king/protocol";
import { MiniGameDialog } from "@/components/games/shell/MiniGameDialog";
import { MiniGameButton, MiniGameIconButton } from "@/components/games/shell/MiniGamePrimitives";
import { cardValueSummary } from "./skull-king-card-copy";

export const SKULL_KING_CARD_ZOOM_SIZE = 560;

/**
 * Zoom accessible d'une carte de la main : carte en grand (asset 560), nom,
 * famille, valeur et description du pouvoir ou de l'effet. Réutilise la modale
 * commune (role=dialog, aria-modal, Échap, piège de focus et retour au déclencheur).
 */
export function SkullKingCardZoom({
    open,
    cardId,
    hand,
    contextLabel,
    timerSlot,
    onNavigate,
    onClose,
}: {
    open: boolean;
    cardId: CardId | null;
    hand?: readonly CardId[];
    /** Contexte affiché au-dessus de la fiche (ex. « Carte posée sur le pli »). */
    contextLabel?: string;
    /** Chrono de la partie rendu dans la fiche pour rester visible pendant le zoom. */
    timerSlot?: React.ReactNode;
    onNavigate?: (cardId: CardId) => void;
    onClose: () => void;
}) {
    if (!open || !cardId) return null;
    const detail = getCardDetail(cardId);
    const index = hand ? hand.indexOf(cardId) : -1;
    const total = hand?.length ?? 0;
    const canNavigate = Boolean(onNavigate && hand && total > 1 && index >= 0);
    const previousId = canNavigate && hand ? hand[(index - 1 + total) % total] : null;
    const nextId = canNavigate && hand ? hand[(index + 1) % total] : null;
    const inHand = index >= 0;
    const resolvedContext = contextLabel ?? (inHand ? undefined : "Carte posée sur le pli");

    return (
        <MiniGameDialog
            open={open}
            onClose={onClose}
            titleId="da-sk-zoom-title"
            descriptionId="da-sk-zoom-desc"
            size="wide"
        >
            <div className="da-minijeux-dialog-head">
                <h2 id="da-sk-zoom-title" className="da-minijeux-dialog-title">
                    {detail.name}
                </h2>
                <div className="da-sk-zoom-head-tools">
                    {timerSlot ? <div className="da-sk-zoom-timer">{timerSlot}</div> : null}
                    <MiniGameIconButton
                        type="button"
                        aria-label="Fermer"
                        title="Fermer"
                        onClick={onClose}
                    >
                        <X size={20} aria-hidden="true" />
                    </MiniGameIconButton>
                </div>
            </div>
            <div
                className="da-minijeux-dialog-body"
                data-sk-zoom-source={inHand ? "hand" : "detail"}
            >
                <div className="da-sk-zoom-body">
                    <div className="da-sk-zoom-figure">
                        <img
                            src={cardAssetUrl(cardId, SKULL_KING_CARD_ZOOM_SIZE)}
                            alt={`Carte ${detail.name}`}
                            width={SKULL_KING_CARD_ZOOM_SIZE}
                            height={Math.round((SKULL_KING_CARD_ZOOM_SIZE * 14) / 9)}
                            draggable={false}
                            loading="eager"
                            decoding="async"
                            className="da-sk-card-img da-sk-zoom-img"
                        />
                    </div>
                    <div className="da-sk-zoom-info">
                        {resolvedContext ? (
                            <p className="da-sk-zoom-context">{resolvedContext}</p>
                        ) : null}
                        <p className="da-sk-zoom-family">{detail.familyLabel}</p>
                        <p className="da-sk-zoom-value">{cardValueSummary(detail)}</p>
                        <p id="da-sk-zoom-desc" className="da-sk-zoom-desc">
                            {detail.description}
                        </p>
                    </div>
                </div>
            </div>
            {canNavigate && onNavigate ? (
                <div className="da-minijeux-dialog-foot da-sk-zoom-nav">
                    <MiniGameButton
                        type="button"
                        variant="ghost"
                        disabled={!previousId}
                        aria-label="Carte précédente"
                        onClick={() => {
                            if (previousId) onNavigate(previousId);
                        }}
                    >
                        <ChevronLeft size={16} aria-hidden="true" />
                        Précédente
                    </MiniGameButton>
                    <span className="da-sk-zoom-pos" aria-live="polite">
                        {index + 1} / {total}
                    </span>
                    <MiniGameButton
                        type="button"
                        variant="ghost"
                        disabled={!nextId}
                        aria-label="Carte suivante"
                        onClick={() => {
                            if (nextId) onNavigate(nextId);
                        }}
                    >
                        Suivante
                        <ChevronRight size={16} aria-hidden="true" />
                    </MiniGameButton>
                </div>
            ) : null}
        </MiniGameDialog>
    );
}
