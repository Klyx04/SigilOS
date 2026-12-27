"use client";

/**
 * Overlay **Encyclopédie** (fenêtre PiP / popup de secours).
 *
 * Refonte 27/12/2026 : l'overlay n'a plus son propre catalogue ni ses propres onglets
 * legacy. Il rend **les mêmes onglets et les mêmes composants que la page Encyclopédie**
 * (`EncyclopedieTabBar` + `SuccesBossGuide`, `SuccesAvisTab`, `SuccesTitanTab`,
 * `SuccesMonstresTab`) dans la coque Gouache Wakfu (`data-da="wakfu"`, `data-quality="low"`
 * car la PiP flotte au-dessus du jeu).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { resolveEncyclopedieTab, type EncyclopedieTab } from "@/lib/encyclopedie-tabs";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { OverlayPinNotice } from "@/components/overlay-pin-notice";
import { EncyclopedieTabBar } from "@/components/encyclopedie/EncyclopedieTabBar";
import { SuccesBossGuide } from "@/components/succes/SuccesBossGuide";
import { SuccesTitanTab } from "@/components/succes/SuccesTitanTab";
import { SuccesMonstresTab } from "@/components/succes/SuccesMonstresTab";
import { SuccesAvisTab } from "@/components/succes/SuccesAvisTab";
import { EncyclopedieEmbedProvider } from "@/components/succes/encyclopedie-embed";
import { PipPortalProvider } from "@/components/shared/pip-portal";

export interface BossOverlayClientProps {
  guildId?: string;
  initialMonsterName?: string;
  initialDungeonName?: string;
  initialTab?: EncyclopedieTab;
  onClose: () => void;
  /**
   * Faux quand la fenêtre est la popup `about:blank` de secours (navigateur sans
   * Document PiP, ex. Opera GX) → bandeau "fenêtre non épinglée". Vrai par défaut.
   */
  pinned?: boolean;
}

export function BossOverlayClient({
  guildId = "public",
  initialMonsterName,
  initialDungeonName,
  initialTab,
  onClose,
  pinned = true,
}: BossOverlayClientProps) {
  const { locale } = useI18n();
  const isEn = locale === "en";
  const [tab, setTab] = useState<EncyclopedieTab>(() => resolveEncyclopedieTab(initialTab));
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);

  // Fenêtre déjà ouverte : la page hôte peut demander un autre onglet (Titan, Avis…).
  useEffect(() => {
    if (initialTab) setTab(resolveEncyclopedieTab(initialTab));
  }, [initialTab]);

  // La PiP est un document `about:blank` distinct : les portails Radix (Select, Dialog)
  // doivent viser SON body, jamais celui de la page hôte. On pose aussi la portée Gouache
  // sur ce body pour que les portails (hors du div racine) héritent des jetons --da-*.
  useEffect(() => {
    const doc = rootRef.current?.ownerDocument ?? null;
    const body = doc?.body ?? null;
    if (body) {
      body.setAttribute("data-da", "wakfu");
      body.setAttribute("data-block", "emeraude");
      body.setAttribute("data-theme", "dark");
      body.setAttribute("data-quality", "low");
    }
    setPortalContainer(body);
  }, []);

  const target = initialDungeonName ?? initialMonsterName ?? null;
  const publicMode = guildId === "public";
  const embedValue = useMemo(
    () => ({ embedded: true, publicMode, scrollRootRef: scrollRef }),
    [publicMode]
  );

  return (
    <div
      ref={rootRef}
      data-da="wakfu"
      data-theme="dark"
      data-block="emeraude"
      data-quality="low"
      className="da-window da-overlay-encyclo da-encyclo-page w-full h-full max-h-screen bg-[var(--da-bg)] text-[var(--da-ink)] flex flex-col overflow-hidden isolate"
    >
      <DaWakfuFilters />
      {!pinned && <OverlayPinNotice />}

      <header className="da-chrome flex-wrap shrink-0">
        <span className="inline-flex min-w-0 items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/dofus/modules/encyclopedia_2x.png"
            alt=""
            aria-hidden="true"
            className="h-4 w-4 shrink-0 object-contain"
          />
          <span className="truncate font-[family-name:var(--da-font-title)] text-[13px] font-bold uppercase tracking-wide">
            {isEn ? "Encyclopedia" : "Encyclopédie"}
          </span>
        </span>
        {!pinned && (
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? "Close" : "Fermer"}
            className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </header>

      <div className="shrink-0 border-b border-border bg-[var(--da-panel)] px-2 py-1.5">
        <EncyclopedieTabBar active={tab} onChange={setTab} locale={locale} compact />
      </div>

      <div ref={scrollRef} className="da-overlay-scroll flex-1 min-h-0 overflow-y-auto p-2.5">
        <PipPortalProvider container={portalContainer}>
          <EncyclopedieEmbedProvider value={embedValue}>
            <div className="da-encyclo-client">
              <div className="da-encyclo-panel min-w-0">
                {tab === "boss" && (
                  <SuccesBossGuide
                    guildId={guildId}
                    scope="boss"
                    canEdit={false}
                    initialDungeon={target}
                    initialMonsterName={initialMonsterName}
                  />
                )}
                {tab === "avis" && <SuccesAvisTab guildId={guildId} initialDungeon={target} />}
                {tab === "anomalies" && (
                  <SuccesBossGuide
                    guildId={guildId}
                    scope="anomalie"
                    canEdit={false}
                    initialDungeon={target}
                    initialMonsterName={initialMonsterName}
                  />
                )}
                {tab === "titans" && (
                  <SuccesTitanTab
                    guildId={guildId}
                    canEdit={false}
                    initialTitan={initialMonsterName ?? initialDungeonName}
                  />
                )}
                {tab === "raids" && (
                  <SuccesBossGuide
                    guildId={guildId}
                    scope="raid"
                    canEdit={false}
                    initialDungeon={target}
                    initialMonsterName={initialMonsterName}
                  />
                )}
                {tab === "monstres" && <SuccesMonstresTab initialMonster={initialMonsterName} />}
              </div>
            </div>
          </EncyclopedieEmbedProvider>
        </PipPortalProvider>
      </div>
    </div>
  );
}
