"use client";

import { create } from "zustand";

export type RaidSlug = "gigalodon" | "jardin-eternel";

export interface RaidOverlayPayload {
  raidSlug: RaidSlug;
  activeStepIndex?: number;
  /** Vrai si ouvert en Document PiP (toujours-au-dessus), faux si popup fallback */
  pinned: boolean;
  /**
   * Lot 2 — session live : event calendrier + guilde (tous deux optionnels).
   * Présents quand l'overlay est ouvert DEPUIS un event (modale, carte) :
   * l'overlay affiche alors le bandeau live (chrono, étape, objectifs).
   * Absents (guide public, random) ⇒ overlay statique inchangé.
   */
  eventId?: string;
  guildId?: string;
}

const EXECRABE_STORAGE_KEY = "sigilos:raid:execrabe-shapes";
const PINCE_STORAGE_KEY = "sigilos:raid:pince-holder";
const JARDIN_HP_STORAGE_KEY = "sigilos:raid:jardin-hp";

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // mode privé / quota plein — silencieux
  }
}

interface RaidOverlayState {
  win: Window | null;
  payload: RaidOverlayPayload | null;
  /** Note interactive des 4 formes pour l'énigme d'Exécrabe (persistée localement) */
  execrabeShapes: string[];
  /** Porte-pince Gigalodon (mode solo/public persisté localement) */
  pinceHolder: string;
  /** Compteur de PV partagés Jardin Éternel (0..20, mode solo/public persisté localement) */
  jardinHp: number;
  /** Mode compact activé ou non dans l'overlay */
  compact: boolean;
  open: (win: Window, payload: RaidOverlayPayload) => void;
  close: () => void;
  setRaid: (raidSlug: RaidSlug) => void;
  setActiveStep: (stepIndex: number) => void;
  /** Lot 2 — rattache l'overlay ouvert à une session live (event + guilde). */
  setLive: (eventId: string | undefined, guildId: string | undefined) => void;
  setExecrabeShape: (index: number, shape: string) => void;
  clearExecrabeShapes: () => void;
  setPinceHolder: (holder: string) => void;
  setJardinHp: (hp: number) => void;
  setCompact: (compact: boolean | ((prev: boolean) => boolean)) => void;
  onWindowGone: () => void;
}

export const useRaidOverlayStore = create<RaidOverlayState>()((set, get) => ({
  win: null,
  payload: null,
  execrabeShapes: safeReadJson<string[]>(EXECRABE_STORAGE_KEY, ["", "", "", ""]),
  pinceHolder: safeReadJson<string>(PINCE_STORAGE_KEY, ""),
  jardinHp: safeReadJson<number>(JARDIN_HP_STORAGE_KEY, 20),
  compact: false,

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

  setRaid: (raidSlug) => {
    const current = get().payload;
    if (current) {
      set({ payload: { ...current, raidSlug, activeStepIndex: 0 } });
    }
  },

  setActiveStep: (stepIndex) => {
    const current = get().payload;
    if (current) {
      set({ payload: { ...current, activeStepIndex: stepIndex } });
    }
  },

  setLive: (eventId, guildId) => {
    const current = get().payload;
    if (current) {
      set({ payload: { ...current, eventId, guildId } });
    }
  },

  setExecrabeShape: (index, shape) => {
    const shapes = [...get().execrabeShapes];
    shapes[index] = shape.slice(0, 24);
    safeWriteJson(EXECRABE_STORAGE_KEY, shapes);
    set({ execrabeShapes: shapes });
  },

  clearExecrabeShapes: () => {
    const empty = ["", "", "", ""];
    safeWriteJson(EXECRABE_STORAGE_KEY, empty);
    set({ execrabeShapes: empty });
  },

  setPinceHolder: (holder) => {
    const clean = holder.slice(0, 40);
    safeWriteJson(PINCE_STORAGE_KEY, clean);
    set({ pinceHolder: clean });
  },

  setJardinHp: (hp) => {
    const clamped = Math.max(0, Math.min(20, Math.floor(hp)));
    safeWriteJson(JARDIN_HP_STORAGE_KEY, clamped);
    set({ jardinHp: clamped });
  },

  setCompact: (compact) => {
    if (typeof compact === "function") {
      set({ compact: compact(get().compact) });
    } else {
      set({ compact });
    }
  },

  onWindowGone: () => set({ win: null, payload: null }),
}));
