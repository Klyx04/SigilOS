"use client";

import { useEffect, useState } from "react";

/**
 * Respecte `prefers-reduced-motion: reduce`.
 * Retourne `true` si l'utilisateur demande moins d'animations.
 */
export function useReducedMotion(): boolean {
    const [reduced, setReduced] = useState(false);

    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
        const media = window.matchMedia("(prefers-reduced-motion: reduce)");
        const update = () => setReduced(media.matches);
        update();
        if (typeof media.addEventListener === "function") {
            media.addEventListener("change", update);
            return () => media.removeEventListener("change", update);
        }
        return undefined;
    }, []);

    return reduced;
}
