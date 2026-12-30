"use client";

import { useEffect, useRef } from "react";

/** Intervalle unique du rafraîchissement du « Droit de Parole » (30 s, onglet visible seulement). */
export const MICRO_STATUS_POLL_INTERVAL_MS = 30_000;

/**
 * Rafraîchit le statut du micro à intervalle raisonnable, uniquement quand
 * l'onglet est visible (pas de requêtes en arrière-plan) et immédiatement au
 * retour sur l'onglet. Le callback passe par une ref pour ne pas recréer
 * l'intervalle à chaque rendu.
 */
export function useMicroStatusPolling(
    guildId: string,
    refresh: () => Promise<void> | void,
    enabled: boolean = true
) {
    const refreshRef = useRef(refresh);
    useEffect(() => {
        refreshRef.current = refresh;
    }, [refresh]);

    useEffect(() => {
        if (!enabled) return;
        const tick = () => {
            if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
            void refreshRef.current();
        };
        tick();
        const interval = setInterval(tick, MICRO_STATUS_POLL_INTERVAL_MS);
        const onVisibilityChange = () => {
            if (document.visibilityState === "visible") {
                void refreshRef.current();
            }
        };
        document.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            clearInterval(interval);
            document.removeEventListener("visibilitychange", onVisibilityChange);
        };
    }, [guildId, enabled]);
}
