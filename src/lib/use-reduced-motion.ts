"use client";

import { useEffect, useState } from "react";

/**
 * `prefers-reduced-motion: reduce` côté client — une seule règle partagée par
 * les surfaces de jeu (Bomb, HUD Guesser, widget des parties en cours).
 * Le CSS coupe déjà toutes les animations sous `[data-da="wakfu"]` ; le hook
 * sert aux comportements JS (haptique, transitions Framer Motion, spinner).
 */
export function useReducedMotion(): boolean {
    const [reduced, setReduced] = useState(false);

    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
        const query = window.matchMedia("(prefers-reduced-motion: reduce)");
        const update = () => setReduced(query.matches);
        update();
        query.addEventListener?.("change", update);
        return () => query.removeEventListener?.("change", update);
    }, []);

    return reduced;
}
