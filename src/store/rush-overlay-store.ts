"use client";

import { create } from "zustand";
import type { RushMilestone } from "@/types/rush-guide-types";
import type { RushOverlayCommunity } from "@/lib/guide-progress-helpers";
import type { OcrePanelData } from "@/lib/ocre-soul-stones";

/**
 * Payload nécessaire pour rendre l'overlay Rush hors de la page guide.
 * On le fige à l'ouverture : l'overlay garde son contenu même si la page qui
 * l'a ouvert est démontée (navigation vers un autre module du dashboard).
 */
export interface RushOverlayPayload {
  guildId: string;
  /** Profil interne du membre : isole la synchro par compte + personnage. */
  profileId?: string | null;
  /** Bloc I — le membre peut-il ouvrir le module Succès ? (aucun `+` sinon). */
  canViewSucces?: boolean;
  guide: { id: string; name: string; slug: string; description?: string; imageUrl?: string };
  milestones: RushMilestone[];
  /** Progression de guilde projetée (alignement, repères, présence) — jamais tout `allProgress`. */
  community: RushOverlayCommunity;
  altPseudo: string | null;
  /** Cité / Ordre du personnage actif : pré-remplissent la modale d'alignement du PiP. */
  selfAlignment?: string | null;
  selfOrder?: string | null;
  /** Personnage courant (principal ou mule) pour l'affichage dans l'overlay. */
  character: { pseudo: string; classe: string | null; isMain: boolean };
  /** Rush multi-compte actif : personnages sélectionnés pour le sélecteur de la PiP. */
  multi?: {
    characters: Array<{ slot: string; name: string; classe: string | null; isMain: boolean }>;
    activeSlot: string;
  } | null;
  /**
   * Vrai si la fenêtre est une vraie Document PiP (toujours-au-dessus).
   * Faux si on est tombé sur la popup `about:blank` de secours (navigateur sans
   * Document PiP) → l'overlay affiche un bandeau d'avertissement.
   */
  pinned: boolean;
  /**
   * Quête Ocre du membre (Metamob lié) figée à l'ouverture, comme le reste du
   * payload : l'overlay PiP reste autonome (aucun fetch) — `null` si non lié.
   */
  ocre?: OcrePanelData | null;
}

interface RushOverlayState {
  /** Fenêtre (Document PiP ou popup de secours) qui héberge l'overlay. */
  win: Window | null;
  payload: RushOverlayPayload | null;
  /** Enregistre la fenêtre + les données pour lancer l'overlay. */
  open: (win: Window, payload: RushOverlayPayload) => void;
  /** Ferme la fenêtre et vide l'état (bouton « fermer » de l'overlay). */
  close: () => void;
  /**
   * Met à jour les données d'un overlay **déjà ouvert**, sans toucher à la fenêtre.
   *
   * L'instantané initial (`open`) reste figé par conception ; il doit en revanche
   * suivre les données fraîches de la page (alignement enregistré → `router.refresh()`,
   * changement de personnage). Sans ça, le PiP gardait l'ancienne route à l'écran.
   */
  sync: (patch: Partial<RushOverlayPayload>) => void;
  /** La fenêtre a disparu (fermée par l'utilisateur / pagehide) : on vide l'état. */
  onWindowGone: () => void;
}

// L'état vit au niveau module (hors composant) : il perdure tant que la page
// n'est pas rechargée, y compris quand on change de page/module du dashboard.
export const useRushOverlayStore = create<RushOverlayState>()((set, get) => ({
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
  onWindowGone: () => set({ win: null, payload: null }),
  sync: (patch) =>
    set((state) => (state.payload ? { payload: { ...state.payload, ...patch } } : {})),
}));
