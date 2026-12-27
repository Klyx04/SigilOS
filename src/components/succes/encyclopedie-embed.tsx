"use client";

import { createContext, useContext, type RefObject } from "react";

/**
 * Contexte des écrans Encyclopédie rendus **dans l'overlay PiP**.
 *
 * Les onglets partagés (`SuccesBossGuide`, `SuccesTitanTab`, `SuccesAvisTab`,
 * `SuccesMonstresTab`) restent les mêmes composants que la page interne ; ce
 * contexte leur dit seulement qu'ils sont embarqués :
 *  - `embedded` : masque les actions qui rouvriraient l'overlay ou une page hôte ;
 *  - `publicMode` : overlay ouvert sans guilde (`guildId="public"`) → pas de
 *    personnage/coche authentifiée, Titans chargés depuis le catalogue public ;
 *  - `scrollRootRef` : remonte le conteneur de défilement de la PiP au lieu de
 *    `window.scrollTo` (qui ferait défiler la page hôte).
 */
export interface EncyclopedieEmbedValue {
    embedded: boolean;
    publicMode: boolean;
    scrollRootRef: RefObject<HTMLElement | null> | null;
}

const DEFAULT_VALUE: EncyclopedieEmbedValue = {
    embedded: false,
    publicMode: false,
    scrollRootRef: null,
};

const EncyclopedieEmbedContext = createContext<EncyclopedieEmbedValue>(DEFAULT_VALUE);

export function EncyclopedieEmbedProvider({
    value,
    children,
}: {
    value: EncyclopedieEmbedValue;
    children: React.ReactNode;
}) {
    return (
        <EncyclopedieEmbedContext.Provider value={value}>
            {children}
        </EncyclopedieEmbedContext.Provider>
    );
}

export function useEncyclopedieEmbed(): EncyclopedieEmbedValue {
    return useContext(EncyclopedieEmbedContext);
}
