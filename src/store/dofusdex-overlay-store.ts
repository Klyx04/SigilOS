"use client";

import { create } from "zustand";
import type { DofusFicheChain, DofusFicheEntry } from "@/lib/dofus-fiche";

export interface DofusdexOverlayCommunityMember {
    profileId: string;
    pseudo: string;
    classe: string | null;
    avatarUrl: string | null;
    status: "COMPLETED" | "IN_PROGRESS";
}

export interface DofusdexOverlayPayload {
    guildId: string;
    character: string;
    dofus: {
        slug: string;
        name: string;
        imageUrl: string | null;
        successName: string | null;
        color: string | null;
        levelMin: number | null;
        levelMax: number | null;
        progressPercent: number;
    };
    chains: DofusFicheChain[];
    externalEntries: DofusFicheEntry[];
    obtainedDofusSlugs: Record<string, boolean>;
    community: Record<string, DofusdexOverlayCommunityMember[]>;
    pinned: boolean;
}

interface DofusdexOverlayState {
    win: Window | null;
    payload: DofusdexOverlayPayload | null;
    open: (win: Window, payload: DofusdexOverlayPayload) => void;
    close: () => void;
    sync: (patch: Partial<DofusdexOverlayPayload>) => void;
    onWindowGone: () => void;
}

export const useDofusdexOverlayStore = create<DofusdexOverlayState>()((set, get) => ({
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
