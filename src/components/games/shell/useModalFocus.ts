"use client";

import { useEffect, useRef, type RefObject } from "react";
import { nextFocusIndex } from "@/lib/focus-trap";

export const MODAL_FOCUSABLE_SELECTOR =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Comportement commun des dialogues de mini-jeux : focus initial, piège à Tab
 * cyclique (`nextFocusIndex`), Échap non bloquant et retour du focus à l'ouvreur.
 */
export function useModalFocus<T extends HTMLElement>({
    open,
    onEscape,
}: {
    open: boolean;
    onEscape?: () => void;
}): RefObject<T | null> {
    const dialogRef = useRef<T>(null);
    const onEscapeRef = useRef(onEscape);

    useEffect(() => {
        onEscapeRef.current = onEscape;
    }, [onEscape]);

    useEffect(() => {
        if (!open) return;
        const previousFocus =
            typeof document !== "undefined"
                ? (document.activeElement as HTMLElement | null)
                : null;
        const node = dialogRef.current;
        if (!node) return;

        // Le nœud peut être recréé après hydratation (portail) : on relit toujours
        // `dialogRef.current` dans le gestionnaire pour ne pas piéger un nœud détaché.
        const getNode = () => dialogRef.current ?? node;
        const getFocusable = () =>
            Array.from(getNode().querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR));

        (node as HTMLElement).focus();

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                onEscapeRef.current?.();
                return;
            }
            if (event.key !== "Tab") return;
            const root = getNode();
            const focusable = getFocusable();
            if (focusable.length === 0) {
                event.preventDefault();
                root.focus();
                return;
            }
            const current = focusable.indexOf(document.activeElement as HTMLElement);
            const next = nextFocusIndex(current, focusable.length, event.shiftKey);
            event.preventDefault();
            focusable[next]?.focus();
        };

        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
            previousFocus?.focus?.();
        };
    }, [open]);

    return dialogRef;
}
