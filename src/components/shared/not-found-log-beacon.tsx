"use client";

import { useEffect, useRef } from "react";

/**
 * Signalement client d'une **vraie** 404.
 *
 * Next.js 16 pré-rend les fichiers `not-found.tsx` dans le flux RSC de pages `200` :
 * journaliser côté serveur pendant le rendu créait de faux `[404]` sur `/` et
 * `/guides/rush-sylvestre` (mesuré le 22/12/2026). Ce composant ne s'exécute
 * qu'une fois **réellement monté** dans le navigateur.
 */
export function NotFoundLogBeacon() {
    const sentRef = useRef(false);

    useEffect(() => {
        if (sentRef.current) return;
        sentRef.current = true;

        try {
            const payload = JSON.stringify({
                path: window.location.pathname,
                referer: document.referrer || undefined,
            });
            if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
                const blob = new Blob([payload], { type: "application/json" });
                navigator.sendBeacon("/api/not-found-log", blob);
                return;
            }
            void fetch("/api/not-found-log", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: payload,
                keepalive: true,
            });
        } catch {
            // Une page 404 ne doit jamais échouer à cause de sa journalisation.
        }
    }, []);

    return null;
}
