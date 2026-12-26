"use client";

import { useEffect, useState } from "react";
import { Tv2, ChevronRight, Loader2, FileText } from "lucide-react";
import { useRaidOverlay } from "@/hooks/use-raid-overlay";
import { isDocumentPipSupported } from "@/hooks/use-guide-pip";
import { useI18n } from "@/lib/i18n/client";
import { raidImagePath } from "@/lib/calendar-event-images";
import type { RaidSlug } from "@/store/raid-overlay-store";

interface RaidOverlayLaunchBannerProps {
  raidSlug: RaidSlug;
  raidName: string;
  /** Conservé pour compatibilité d'appel (la teinte vient du bloc DA de la page). */
  themeColor?: string;
  /** Mode compact pour la sidebar — masque la description verbose */
  compact?: boolean;
}

/**
 * Bandeau CTA affiché en haut de page sur les guides de raid.
 * Lance l'overlay de raid (Document PiP / popup fallback) au clic.
 */
export function RaidOverlayLaunchBanner({
  raidSlug,
  raidName,
  compact = false,
}: RaidOverlayLaunchBannerProps) {
  const { openRaidOverlay, closeRaidOverlay, isOpen } = useRaidOverlay();
  const [loading, setLoading] = useState(false);
  const { locale } = useI18n();
  const isEn = locale === "en";

  // 🐛 Mesure du 16/11/2026 (`JAVASCRIPT-NEXTJS-1M`, React #418 reproduit sur
  // `/guides/raid-gigalodon-dofus-guide`) : `isDocumentPipSupported()` était lu PENDANT
  // le rendu ⇒ le serveur rendait « Mini-fenêtre flottante » alors que Chrome rendait
  // « Fenêtre PiP détachable » + badge « PiP ✓ » ⇒ hydratation en échec. La capacité est
  // une donnée **client** : on la pose après le montage, `false` au premier rendu (donc
  // identique au serveur), puis l'état bascule sans toucher à l'hydratation.
  const [pipSupported, setPipSupported] = useState(false);
  useEffect(() => {
    setPipSupported(isDocumentPipSupported());
  }, []);

  const defaultEnName = raidSlug === "jardin-eternel" ? "Eternal Gardens Sanctuary" : "The Gigalodon Abyss";
  const displayRaidName = isEn
    ? (raidName === "Sanctuaire des Jardins Éternels" || raidName === "Gouffre du Gigalodon" ? defaultEnName : raidName)
    : raidName;
  const raidArt = raidImagePath(raidSlug === "jardin-eternel" ? "jardin" : "gigalodon");

  const handleLaunch = async () => {
    if (isOpen) {
      closeRaidOverlay();
      return;
    }
    setLoading(true);
    try {
      await openRaidOverlay({ raidSlug });
    } finally {
      setLoading(false);
    }
  };

  const launchLabel = loading
    ? (isEn ? "Opening…" : "Ouverture…")
    : isOpen
    ? (isEn ? "Close Overlay" : "Fermer l'overlay")
    : (isEn ? "Launch Overlay" : "Lancer l'Overlay");

  if (compact) {
    return (
      <div className="da-landing-panel p-3.5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-[4px_10px_4px_10px] border border-border-strong bg-elevated">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={raidArt}
              alt=""
              className="h-full w-full object-cover"
              style={{ objectPosition: "center 30%" }}
              width={36}
              height={36}
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className="truncate text-xs font-semibold text-foreground">{displayRaidName}</span>
              {pipSupported && (
                <span className="da-landing-tag shrink-0 text-[var(--da-acc-ink)]">PiP ✓</span>
              )}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {pipSupported
                ? (isEn ? "Detachable PiP window" : "Fenêtre PiP détachable")
                : (isEn ? "Floating mini-window" : "Mini-fenêtre flottante")}
            </p>
          </div>
        </div>

        <button
          id={`raid-overlay-launch-compact-${raidSlug}`}
          type="button"
          onClick={handleLaunch}
          disabled={loading}
          className="da-btn w-full justify-center"
          data-variant={isOpen ? "default" : "main"}
        >
          {loading ? <Loader2 size={13} className="animate-spin" /> : <Tv2 size={13} />}
          <span>{launchLabel}</span>
          {!loading && !isOpen && <ChevronRight size={13} />}
        </button>
      </div>
    );
  }

  return (
    <div className="da-landing-panel mb-8 overflow-hidden">
      <div className="flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center">
        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-[4px_10px_4px_10px] border border-border-strong bg-elevated">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={raidArt}
            alt=""
            className="h-full w-full object-cover"
            style={{ objectPosition: "center 30%" }}
            width={48}
            height={48}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--da-acc-ink)]">
              {isEn ? "In-game overlay available" : "Overlay In-Game disponible"}
            </p>
            {pipSupported && !isOpen && (
              <span className="da-landing-tag text-[var(--da-acc-ink)]">PiP ✓</span>
            )}
          </div>
          <p className="text-sm font-semibold text-foreground">
            {isEn ? (
              <>Follow <strong>{displayRaidName}</strong> step by step, zero alt-tab</>
            ) : (
              <>Suivez le <strong>{displayRaidName}</strong> étape par étape, sans jamais alt-tab</>
            )}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {isEn
              ? `Floating mini-window ${pipSupported ? "always on top (PiP)" : "detachable"} · Strats, mechanics and coords in 1 click`
              : `Mini-fenêtre flottante ${pipSupported ? "toujours au premier plan (PiP)" : "détachable"} · Stratégies, mécaniques et coordonnées en 1 clic`}
          </p>
        </div>

        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
          <button
            id={`raid-overlay-launch-${raidSlug}`}
            type="button"
            onClick={handleLaunch}
            disabled={loading}
            className="da-btn w-full justify-center sm:w-auto"
            data-variant={isOpen ? "default" : "main"}
          >
            {loading ? <Loader2 size={15} className="animate-spin" /> : <Tv2 size={15} />}
            <span>{launchLabel}</span>
            {!loading && !isOpen && <ChevronRight size={14} />}
          </button>

          <a
            href={`/guides/${raidSlug === "gigalodon" ? "raid-gigalodon-dofus-guide" : "raid-sanctuaire-jardins-eternels-dofus-guide"}`}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-[4px_10px_4px_10px] border border-border-strong bg-surface p-2.5 text-muted-foreground transition-colors hover:border-[var(--da-acc2)] hover:text-foreground"
            title={isEn ? "View full guide" : "Voir le guide complet"}
            aria-label={isEn ? "View full guide" : "Voir le guide complet"}
          >
            <FileText size={15} />
          </a>
        </div>
      </div>
    </div>
  );
}
