"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
    // Rendu inline au SSR / premier rendu, puis portail dans un hôte
    // `data-da="wakfu"` monté dans document.body : la modale échappe aux
    // contextes d'empilement du shell (en-tête compris) tout en gardant la DA.
    const [portalReady, setPortalReady] = useState(false);
    const [portalHost, setPortalHost] = useState<HTMLDivElement | null>(null);
    const portalHostRef = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        setPortalReady(true);
        return () => {
            portalHostRef.current?.remove();
            portalHostRef.current = null;
        };
    }, []);
    useEffect(() => {
        if (!open || !portalReady || typeof document === "undefined") return;
        let host = portalHostRef.current;
        if (!host) {
            host = document.createElement("div");
            host.className = "da-minijeux-dialog-portal";
            host.setAttribute("data-da", "wakfu");
            const source = dialogRef.current?.closest<HTMLElement>('[data-da="wakfu"]');
            for (const attribute of ["data-block", "data-theme"] as const) {
                const value = source?.getAttribute(attribute);
                if (value) host.setAttribute(attribute, value);
            }
            // Marque le portail d'une modale du Chouque pour conserver ses styles
            // (sélecteurs [data-sk-dialog]) une fois sorti de `.da-sk-root`.
            if (dialogRef.current?.closest(".da-sk-root")) {
                host.setAttribute("data-sk-dialog", "true");
            }
            document.body.appendChild(host);
            portalHostRef.current = host;
        }
        setPortalHost(host);
    }, [open, portalReady, dialogRef]);
    useEffect(() => {
        if (!open || !portalHost) return;
        const node = dialogRef.current;
        if (node && !node.contains(document.activeElement)) {
            node.focus();
        }
    }, [open, portalHost, dialogRef]);

    if (!open) return null;

    const content = (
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

    if (portalHost && typeof document !== "undefined") {
        return createPortal(content, portalHost);
    }
    return content;
}
