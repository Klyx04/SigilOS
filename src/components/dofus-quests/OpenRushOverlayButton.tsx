"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { isDocumentPipSupported, openFallbackPopup, openPipWindow } from "@/hooks/use-guide-pip";
import { useRushOverlayStore } from "@/store/rush-overlay-store";
import { buildRushOverlayPayload } from "@/server/actions/rush-overlay-actions";

/**
 * Bouton « Ouvrir l'Overlay PiP » du hub : ouvre une vraie fenêtre Document PiP
 * (ou la popup de secours) et y monte `GuideOverlayClient` via `RushOverlayHost`.
 * L'ancien lien ouvrait une page web `/overlay/guide/...` au lieu de l'overlay.
 */
export function OpenRushOverlayButton({
    guildId,
    character = "PRINCIPAL",
    className,
    children,
}: {
    guildId: string;
    character?: string;
    className?: string;
    children: ReactNode;
}) {
    const [loading, setLoading] = useState(false);

    async function handleClick() {
        if (loading) return;
        const state = useRushOverlayStore.getState();
        if (state.win) {
            state.close();
            return;
        }

        setLoading(true);
        let win: Window | null = null;
        let pinned = false;
        if (isDocumentPipSupported()) {
            try {
                win = await openPipWindow({ width: 470, height: 640 });
                pinned = win !== null;
            } catch {
                win = null;
            }
        }
        if (!win) win = openFallbackPopup({ width: 470, height: 640 });
        if (!win) {
            setLoading(false);
            toast.error("Impossible d'ouvrir l'overlay. Autorise les popups pour ce site.");
            return;
        }
        win.addEventListener("pagehide", () => useRushOverlayStore.getState().onWindowGone());

        try {
            const res = await buildRushOverlayPayload(guildId, character);
            if (!res.success || !res.payload) {
                try { win.close(); } catch { /* déjà fermée */ }
                toast.error(res.error || "Overlay indisponible");
                return;
            }
            useRushOverlayStore.getState().open(win, { ...res.payload, pinned });
        } catch {
            try { win.close(); } catch { /* déjà fermée */ }
            toast.error("Impossible de charger l'overlay Rush.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <button type="button" onClick={handleClick} disabled={loading} className={className}>
            {children}
        </button>
    );
}
