"use client";

import { create } from "zustand";

export interface BossOverlayPayload {
  guildId: string;
  monsterName?: string;
  dungeonName?: string;
  /** Onglet Encyclopédie ouvert à l'ouverture (iso onglets internes). */
  tab?: "boss" | "avis" | "anomalies" | "titans" | "raids" | "monstres";
  /**
   * Vrai si la fenêtre est une vraie Document PiP (toujours-au-dessus).
   * Faux si on est tombé sur la popup `about:blank` de secours (navigateur sans
   * Document PiP) → l'overlay affiche un bandeau d'avertissement.
   */
  pinned: boolean;
}

interface BossOverlayState {
  /** Fenêtre (Document PiP ou popup de secours) qui héberge l'overlay Bestiaire/Boss. */
  win: Window | null;
  payload: BossOverlayPayload | null;
  /** Enregistre la fenêtre + les données pour lancer l'overlay. */
  open: (win: Window, payload: BossOverlayPayload) => void;
  /** Ferme la fenêtre et vide l'état (bouton « fermer » de l'overlay). */
  close: () => void;
  /** Met à jour la cible et/ou l'onglet actif directement depuis la page hôte. */
  setMonster: (
    monsterName?: string,
    dungeonName?: string,
    tab?: BossOverlayPayload["tab"]
  ) => void;
  /** La fenêtre a disparu (fermée par l'utilisateur / pagehide) : on vide l'état. */
  onWindowGone: () => void;
}

export const useBossOverlayStore = create<BossOverlayState>()((set, get) => ({
  win: null,
  payload: null,
  open: (win, payload) => set({ win, payload }),
  close: () => {
    const { win } = get();
    try {
      win?.close();
    } catch {
      // fenêtre déjà fermée
    }
    set({ win: null, payload: null });
  },
  setMonster: (monsterName, dungeonName, tab) => {
    const current = get().payload;
    if (current) {
      set({
        payload: {
          ...current,
          ...(monsterName !== undefined ? { monsterName } : {}),
          ...(dungeonName !== undefined ? { dungeonName } : {}),
          ...(tab !== undefined ? { tab } : {}),
        },
      });
    }
  },
  onWindowGone: () => set({ win: null, payload: null }),
}));
