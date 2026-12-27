"use client";

import { createContext, useContext } from "react";

/**
 * Conteneur de portail de la fenêtre PiP (Document PiP / popup).
 *
 * Un composant Radix (`Dialog`, `Select`, …) rendu dans l'overlay doit porter sa
 * modale/panneau dans le **document de la PiP**, pas dans `document.body` de la
 * page hôte (sinon il s'affiche derrière, dans l'onglet principal). Le provider
 * est posé par l'overlay avec `root.ownerDocument.body` ; hors PiP, la valeur est
 * `null` et Radix reprend son portail par défaut.
 */
const PipPortalContext = createContext<HTMLElement | null>(null);

export function PipPortalProvider({
    container,
    children,
}: {
    container: HTMLElement | null;
    children: React.ReactNode;
}) {
    return <PipPortalContext.Provider value={container}>{children}</PipPortalContext.Provider>;
}

export function usePipPortalContainer(): HTMLElement | null {
    return useContext(PipPortalContext);
}

/** Document propriétaire du portail PiP (ou `document` hors PiP, `null` en SSR) — écouteurs globaux. */
export function usePipPortalDocument(): Document | null {
    const container = usePipPortalContainer();
    if (container?.ownerDocument) return container.ownerDocument;
    return typeof document !== "undefined" ? document : null;
}
