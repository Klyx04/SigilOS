"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { isDocumentPipSupported, openFallbackPopup, openPipWindow } from "@/hooks/use-guide-pip";
import { useDofusdexOverlayStore } from "@/store/dofusdex-overlay-store";
import { buildDofusdexOverlayPayload } from "@/server/actions/dofus-quest-extras-actions";

/**
 * Bouton « Ouvrir l'overlay » du parcours DofusDex : ouvre une fenêtre Document PiP
 * (ou la popup de secours) et y monte `DofusDexOverlayClient` via `DofusdexOverlayHost`.
 */
export function OpenDofusDexOverlayButton({
    guildId,
    dofusSlug,
    character = "PRINCIPAL",
    className,
    children,
}: {
    guildId: string;
    dofusSlug: string;
    character?: string;
    className?: string;
    children: ReactNode;
}) {
    const [loading, setLoading] = useState(false);

    async function handleClick() {
        if (loading) return;
        const state = useDofusdexOverlayStore.getState();
        const existingWin = state.win && !state.win.closed ? state.win : null;
        if (!existingWin && state.win) state.onWindowGone();

        setLoading(true);
        try {
            // Déjà ouvert : on bascule sur le Dofus courant (ou on reprend) sans fermer la PiP.
            if (existingWin) {
                const res = await buildDofusdexOverlayPayload({ guildId, dofusSlug, character });
                if (!res.success || !res.data) {
                    toast.error(res.error || "Overlay indisponible");
                    return;
                }
                useDofusdexOverlayStore.getState().sync({
                    ...(res.data as any),
                    pinned: state.payload?.pinned ?? true,
                });
                try {
                    existingWin.focus();
                } catch {
                    // focus refusé par le navigateur
                }
                return;
            }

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
            if (!win) win = openFallbackPopup({ width: 470, height: 640 }, "sigil-dofusdex-overlay");
            if (!win) {
                toast.error("Impossible d'ouvrir l'overlay. Autorise les popups pour ce site.");
                return;
            }
            win.addEventListener("pagehide", () => useDofusdexOverlayStore.getState().onWindowGone());

            const res = await buildDofusdexOverlayPayload({ guildId, dofusSlug, character });
            if (!res.success || !res.data) {
                try {
                    win.close();
                } catch {
                    // déjà fermée
                }
                toast.error(res.error || "Overlay indisponible");
                return;
            }
            useDofusdexOverlayStore.getState().open(win, { ...(res.data as any), pinned });
        } catch {
            toast.error("Impossible de charger l'overlay DofusDex.");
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
