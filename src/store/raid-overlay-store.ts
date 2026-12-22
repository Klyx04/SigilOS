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
const LIGHT_STARTED_STORAGE_KEY = "sigilos:raid:light-started-at";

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

const DEFAULT_EXECRABE_SHAPES = ["", "", "", ""];

function readStoredShapes(): string[] {
  const raw = safeReadJson<unknown>(EXECRABE_STORAGE_KEY, DEFAULT_EXECRABE_SHAPES);
  if (!Array.isArray(raw) || raw.length !== 4) return [...DEFAULT_EXECRABE_SHAPES];
  return raw.map((v) => (typeof v === "string" ? v.slice(0, 24) : ""));
}

function readStoredPinceHolder(): string {
  const raw = safeReadJson<unknown>(PINCE_STORAGE_KEY, "");
  return typeof raw === "string" ? raw.slice(0, 40) : "";
}

function readStoredJardinHp(): number {
  const raw = safeReadJson<unknown>(JARDIN_HP_STORAGE_KEY, 20);
  const n = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : 20;
  return Math.max(0, Math.min(20, n));
}

function readStoredLightStartedAtMs(): number | null {
  const raw = safeReadJson<unknown>(LIGHT_STARTED_STORAGE_KEY, null);
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : null;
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
  /** Départ du minuteur lumière 2 min Gigalodon (mode solo/public persisté localement) */
  lightStartedAtMs: number | null;
  /** Mode compact activé ou non dans l'overlay */
  compact: boolean;
  open: (win: Window, payload: RaidOverlayPayload) => void;
  close: () => void;
  setRaid: (raidSlug: RaidSlug) => void;
  setActiveStep: (stepIndex: number) => void;
  /** Lot 2 — rattache l'overlay ouvert à une session live (event + guilde). */
  setLive: (eventId: string | undefined, guildId: string | undefined) => void;
  /** Hydrate les champs persistés côté client (évite tout mismatch SSR). */
  hydrate: () => void;
  setExecrabeShape: (index: number, shape: string) => void;
  clearExecrabeShapes: () => void;
  setPinceHolder: (holder: string) => void;
  setJardinHp: (hp: number) => void;
  setLightStartedAtMs: (value: number | null) => void;
  setCompact: (compact: boolean | ((prev: boolean) => boolean)) => void;
  onWindowGone: () => void;
}

export const useRaidOverlayStore = create<RaidOverlayState>()((set, get) => ({
  win: null,
  payload: null,
  execrabeShapes: [...DEFAULT_EXECRABE_SHAPES],
  pinceHolder: "",
  jardinHp: 20,
  lightStartedAtMs: null,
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

  hydrate: () => {
    set({
      execrabeShapes: readStoredShapes(),
      pinceHolder: readStoredPinceHolder(),
      jardinHp: readStoredJardinHp(),
      lightStartedAtMs: readStoredLightStartedAtMs(),
    });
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

  setLightStartedAtMs: (value) => {
    const clean = typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
    safeWriteJson(LIGHT_STARTED_STORAGE_KEY, clean);
    set({ lightStartedAtMs: clean });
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
