"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { useModalFocus } from "./useModalFocus";

export type MiniGameDialogProps = {
    open: boolean;
    onClose: () => void;
    titleId: string;
    descriptionId?: string;
    size?: "default" | "wide";
    className?: string;
    children: React.ReactNode;
    closeOnBackdrop?: boolean;
};

/**
 * Dialogue modal commun des mini-jeux (DA Gouache) :
 * role=dialog, aria-modal, aria-labelledby, Échap, piège de focus, retour du focus.
 */
export function MiniGameDialog({
    open,
    onClose,
    titleId,
    descriptionId,
    size,
    className,
    children,
    closeOnBackdrop = true,
}: MiniGameDialogProps) {
    const dialogRef = useModalFocus<HTMLDivElement>({ open, onEscape: onClose });

    if (!open) return null;

    return (
        <div
            className="da-minijeux-dialog-backdrop"
            onMouseDown={(event) => {
                if (closeOnBackdrop && event.target === event.currentTarget) {
                    onClose();
                }
            }}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={descriptionId}
                tabIndex={-1}
                className={cn("da-minijeux-dialog", className)}
                data-size={size === "wide" ? "wide" : undefined}
            >
                {children}
            </div>
        </div>
    );
}
