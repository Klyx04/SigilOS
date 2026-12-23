"use client";

import { createPortal } from "react-dom";
import { useRushOverlayStore } from "@/store/rush-overlay-store";
import GuideOverlayClient from "@/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient";
import { OverlayToastProvider } from "@/components/rush/overlay-toast";
import { buildRushOverlayPayload } from "@/server/actions/rush-overlay-actions";

/**
 * Héberge l'overlay Rush dans la fenêtre Document PiP (ou la popup de secours).
 *
 * Ce composant est monté dans le LAYOUT du dashboard `[guildId]` (et non dans la
 * page guide) : il survit donc aux navigations entre les modules. Tant que la
 * fenêtre PiP est ouverte, son contenu React (`createPortal`) reste rendu — plus
 * d'écran noir quand on quitte "rush-sylvestre" pour un autre module.
 */
export function RushOverlayHost() {
  const win = useRushOverlayStore((s) => s.win);
  const payload = useRushOverlayStore((s) => s.payload);

  if (!win || !payload) return null;

  // Un overlay = un personnage : changer de mule (ou de compte) remonte le client
  // pour relire complètement SA progression, ses repères et son canal de synchro.
  const overlayKey = `${payload.guildId}:${payload.guide.id}:${payload.profileId ?? ""}:${payload.altPseudo ?? "PRINCIPAL"}`;

  return createPortal(
    // Le provider + le Toaster sont **dans** le portail : les notifications de l'overlay
    // s'affichent dans SA fenêtre. Sans ça, sonner rend dans le Toaster du document hôte
    // et le message apparaît hors du PiP (mesure du 22/10/2026).
    <OverlayToastProvider>
      <GuideOverlayClient
        key={overlayKey}
        guildId={payload.guildId}
        profileId={payload.profileId ?? null}
        canViewSucces={payload.canViewSucces ?? false}
        guide={payload.guide}
        milestones={payload.milestones}
        community={payload.community}
        altPseudo={payload.altPseudo}
        selfAlignment={payload.selfAlignment ?? null}
        selfOrder={payload.selfOrder ?? null}
        character={payload.character}
        pinned={payload.pinned}
        ocre={payload.ocre ?? null}
        multiCharacters={payload.multi?.characters}
        multiActiveSlot={payload.multi?.activeSlot}
        onSwitchMultiCharacter={async (slot) => {
          const res = await buildRushOverlayPayload(
            payload.guildId,
            slot === "PRINCIPAL" ? "PRINCIPAL" : slot
          );
          if (res.success && res.payload) {
            useRushOverlayStore.getState().sync({
              ...res.payload,
              pinned: payload.pinned,
            });
          }
        }}
      />
      {/* Le Toaster vit désormais DANS `GuideOverlayClient`, sous la portée `data-da` :
          il hérite ainsi des jetons de la DA (thème clair compris). */}
    </OverlayToastProvider>,
    win.document.body
  );
}
