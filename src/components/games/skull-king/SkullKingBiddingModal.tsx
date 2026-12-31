"use client";

import React from "react";
import { Loader2, X } from "lucide-react";
import type { CardId } from "@/lib/games/skull-king";
import type { PlayerView } from "@/lib/games/skull-king/view";
import { bidSubmitLabel, isBidConfirmEnabled } from "@/lib/games/skull-king/ui";
import {
    MiniGameButton,
    MiniGameChip,
    MiniGameIconButton,
} from "@/components/games/shell/MiniGamePrimitives";
import { useModalFocus } from "@/components/games/shell/useModalFocus";
import { SkullKingCardFace, safeCardName } from "./SkullKingCard";

/** Colonnes de la main agrandie dans la modale de mise, par palier. */
export function bidHandColumns(cardCount: number, large: boolean): number {
    const count = Number.isFinite(cardCount) ? Math.max(1, Math.floor(cardCount)) : 1;
    if (large) return Math.min(Math.max(count, 1), 10);
    if (count <= 5) return count;
    if (count <= 6) return 3;
    if (count <= 8) return 4;
    return 5;
}

/**
 * Modale de mise (v4) : au lieu d'un grand panneau inline qui écrase la table,
 * une modale centrée au-dessus du tapis avec la main entière en grand
 * (cartes cliquables pour le zoom) et les boutons de mise 0..N.
 * `aria-modal="true"` + piège de focus + Échap (masque la modale, rouvrable
 * depuis la table). Le clavier global exclut cette modale de sa garde
 * `modalOpen` pour garder les raccourcis chiffres/Entrée.
 */
export function SkullKingBiddingModal({
    open,
    view,
    bidValue,
    pending,
    onSelectBid,
    onSubmit,
    onDismiss,
    onZoomCard,
    timerSlot,
    focusSuspended = false,
}: {
    open: boolean;
    view: PlayerView;
    bidValue: number | null;
    pending: boolean;
    onSelectBid: (value: number) => void;
    onSubmit: () => void;
    onDismiss: () => void;
    onZoomCard?: (cardId: CardId) => void;
    /** Chrono de mise (rendu par le parent) pour rester visible au-dessus du tapis. */
    timerSlot?: React.ReactNode;
    /** Vrai quand une fiche (zoom) est ouverte par-dessus : on suspend piège/Échap. */
    focusSuspended?: boolean;
}) {
    const dialogRef = useModalFocus<HTMLDivElement>({
        open: open && !focusSuspended,
        onEscape: onDismiss,
    });
    if (!open || !view.self) return null;
    const hand = view.self.hand;
    const placed = view.players.filter((player) => player.bidSubmitted).length;
    const handStyle = {
        "--da-sk-bid-cols-sm": String(bidHandColumns(hand.length, false)),
        "--da-sk-bid-cols-lg": String(bidHandColumns(hand.length, true)),
    } as React.CSSProperties;
    return (
        <div
            className="da-sk-bid-overlay"
            data-sk-bid-overlay="true"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onDismiss();
            }}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="da-sk-bid-title"
                aria-describedby="da-sk-bid-desc"
                tabIndex={-1}
                className="da-sk-bid-dialog"
                data-sk-modal="bid"
                data-count={hand.length}
            >
                <div className="da-sk-bid-head">
                    <div className="da-sk-bid-heading">
                        <p className="da-sk-kicker">Annonce tes plis</p>
                        <h2 id="da-sk-bid-title" className="da-sk-bid-title">
                            Manche {view.round} — Combien de plis vas-tu remporter ?
                        </h2>
                    </div>
                    <div className="da-sk-bid-head-tools">
                        {timerSlot ? <div className="da-sk-bid-timer">{timerSlot}</div> : null}
                        <MiniGameChip tone="amber">
                            {placed}/{view.players.length} mises posées
                        </MiniGameChip>
                        <MiniGameIconButton
                            type="button"
                            aria-label="Masquer la modale de mise"
                            title="Masquer (rouvrir depuis la table)"
                            onClick={onDismiss}
                        >
                            <X size={18} aria-hidden="true" />
                        </MiniGameIconButton>
                    </div>
                </div>
                <p id="da-sk-bid-desc" className="da-sk-muted da-sk-bid-desc">
                    Choisis un nombre exact entre 0 et {view.cardsDealt}. Les mises des autres
                    joueurs restent masquées jusqu&apos;à la révélation.{" "}
                    {hand.length} carte{hand.length > 1 ? "s" : ""} en main — touche une carte
                    pour l&apos;agrandir.
                </p>
                <div
                    className="da-sk-bid-hand"
                    role="group"
                    aria-label="Ta main — cartes en grand"
                    style={handStyle}
                >
                    {hand.map((cardId) => (
                        <button
                            key={cardId}
                            type="button"
                            className="da-sk-bid-card"
                            aria-label={`Agrandir : ${safeCardName(cardId)}`}
                            title={safeCardName(cardId)}
                            onClick={() => onZoomCard?.(cardId)}
                        >
                            <SkullKingCardFace cardId={cardId} size={280} loading="eager" />
                            <span className="da-sk-bid-card-name">{safeCardName(cardId)}</span>
                        </button>
                    ))}
                </div>
                <div
                    className="da-sk-bid-grid"
                    role="group"
                    aria-label="Choix de la mise"
                >
                    {Array.from({ length: view.cardsDealt + 1 }, (_, value) => (
                        <button
                            key={value}
                            type="button"
                            className="da-sk-bid-btn"
                            aria-label={`Mise ${value}`}
                            aria-pressed={bidValue === value}
                            disabled={pending}
                            onClick={() => onSelectBid(value)}
                        >
                            {value}
                        </button>
                    ))}
                </div>
                <div className="da-sk-bid-foot">
                    <span className="da-sk-bid-status">
                        {bidValue === null
                            ? "Aucune mise sélectionnée."
                            : `Mise choisie : ${bidValue} pli${bidValue > 1 ? "s" : ""}.`}
                    </span>
                    <div className="da-sk-action-row da-sk-bid-actions">
                        <MiniGameButton
                            variant="ghost"
                            disabled={pending}
                            onClick={onDismiss}
                        >
                            Voir la table
                        </MiniGameButton>
                        <MiniGameButton
                            variant="main"
                            disabled={!isBidConfirmEnabled(bidValue, pending)}
                            onClick={onSubmit}
                        >
                            <Loader2
                                size={15}
                                aria-hidden="true"
                                className={pending ? "da-sk-spin" : undefined}
                            />
                            {bidSubmitLabel(bidValue)}
                        </MiniGameButton>
                    </div>
                </div>
            </div>
        </div>
    );
}
