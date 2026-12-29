"use client";

import { useEffect, useState } from "react";

/**
 * Indique si l'utilisateur demande une réduction des animations
 * (`prefers-reduced-motion: reduce`). Sûr en SSR : renvoie `false` au premier
 * rendu puis se synchronise après montage, avec écoute des changements.
 */
export function useReducedMotion(): boolean {
    const [reduced, setReduced] = useState(false);

    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
            return;
        }
        const media = window.matchMedia("(prefers-reduced-motion: reduce)");
        const update = () => setReduced(media.matches);
        update();
        if (typeof media.addEventListener === "function") {
            media.addEventListener("change", update);
            return () => media.removeEventListener("change", update);
        }
        media.addListener(update);
        return () => media.removeListener(update);
    }, []);

    return reduced;
}
