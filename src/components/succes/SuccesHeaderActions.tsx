"use client";

import { BookOpen, CircleHelp, PictureInPicture2 } from "lucide-react";
import { useBossOverlay } from "@/hooks/use-boss-overlay";
import { useDocDrawer } from "@/components/doc/doc-drawer-context";
import { useTour } from "@/components/tour/tour-provider";
import { cn } from "@/lib/utils";

interface SuccesHeaderActionsProps {
  guildId: string;
}

export function SuccesHeaderActions({ guildId }: SuccesHeaderActionsProps) {
  const { openBossOverlay, isOpen: isPipOpen } = useBossOverlay(guildId);
  const { openDoc } = useDocDrawer();

  let tourContext: ReturnType<typeof useTour> | null = null;
  try {
    tourContext = useTour();
  } catch {
    // Safe fallback si hors TourProvider
  }

  return (
    <div className="da-succes-utils flex flex-wrap items-center gap-0.5 p-0.5">
      <button
        type="button"
        onClick={() => openDoc("succes", "Succès & Avis")}
        title="Documentation"
        aria-label="Ouvrir la documentation du module"
        className="inline-flex min-h-8 min-w-8 items-center justify-center px-2 text-xs font-semibold transition-colors"
      >
        <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </button>

      {tourContext && (
        <button
          type="button"
          onClick={() => tourContext?.startTour("succes")}
          title="Tutoriel"
          aria-label="Lancer le tutoriel interactif"
          className="inline-flex min-h-8 min-w-8 items-center justify-center px-2 text-xs font-semibold transition-colors"
        >
          <CircleHelp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </button>
      )}

      <button
        type="button"
        onClick={() => openBossOverlay()}
        title="Overlay"
        aria-label="Ouvrir l'Encyclopédie Boss en fenêtre flottante (Overlay)"
        className={cn(
          "inline-flex min-h-8 min-w-8 items-center justify-center px-2 text-xs font-semibold transition-colors",
          isPipOpen && "text-[var(--da-acc-ink)]"
        )}
        aria-pressed={isPipOpen}
      >
        <PictureInPicture2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {isPipOpen && <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-[var(--da-acc)]" />}
      </button>
    </div>
  );
}
