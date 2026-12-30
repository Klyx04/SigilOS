"use client";

import React from "react";
import { MiniGameDialog } from "@/components/games/shell/MiniGameDialog";
import { MiniGameButton } from "@/components/games/shell/MiniGamePrimitives";

/**
 * Confirmation avant de quitter une partie en cours : siège laissé à la table.
 * Réutilise la modale commune (role=dialog, aria-modal, piège de focus, Échap).
 */
export function SkullKingLeaveDialog({
    open,
    busy,
    onCancel,
    onConfirm,
}: {
    open: boolean;
    busy: boolean;
    onCancel: () => void;
    onConfirm: () => void;
}) {
    return (
        <MiniGameDialog
            open={open}
            onClose={onCancel}
            titleId="da-sk-leave-title"
            descriptionId="da-sk-leave-desc"
        >
            <div className="da-minijeux-dialog-head">
                <h2 id="da-sk-leave-title" className="da-minijeux-dialog-title">
                    Quitter la partie ?
                </h2>
            </div>
            <div className="da-minijeux-dialog-body">
                <p id="da-sk-leave-desc" className="da-sk-muted">
                    La partie est en cours. Si tu quittes maintenant, ton siège sera laissé à la
                    table et confié à un bot : la partie continuera sans toi.
                </p>
            </div>
            <div className="da-minijeux-dialog-foot">
                <MiniGameButton variant="ghost" disabled={busy} onClick={onCancel}>
                    Rester à la table
                </MiniGameButton>
                <MiniGameButton variant="danger" disabled={busy} onClick={onConfirm}>
                    Quitter la partie
                </MiniGameButton>
            </div>
        </MiniGameDialog>
    );
}
