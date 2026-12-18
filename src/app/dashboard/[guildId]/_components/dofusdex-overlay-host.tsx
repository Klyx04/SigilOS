"use client";

import { createPortal } from "react-dom";
import { useDofusdexOverlayStore } from "@/store/dofusdex-overlay-store";
import { OverlayToastProvider, OverlayToaster } from "@/components/rush/overlay-toast";
import { DofusDexOverlayClient } from "@/components/dofus-quests/DofusDexOverlayClient";

/**
 * Héberge l'overlay DofusDex dans la fenêtre Document PiP (ou la popup de secours).
 * Monté dans le layout du dashboard `[guildId]` : il survit aux navigations entre modules.
 */
export function DofusdexOverlayHost() {
    const win = useDofusdexOverlayStore((s) => s.win);
    const payload = useDofusdexOverlayStore((s) => s.payload);
    const close = useDofusdexOverlayStore((s) => s.close);

    if (!win || !payload) return null;

    return createPortal(
        <OverlayToastProvider>
            <DofusDexOverlayClient
                payload={payload}
                portalContainer={win.document.body}
                onClose={close}
            />
            <OverlayToaster />
        </OverlayToastProvider>,
        win.document.body,
    );
}
