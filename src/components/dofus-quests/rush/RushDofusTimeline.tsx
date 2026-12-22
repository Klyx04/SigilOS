"use client";

/**
 * Chronologie des Dofus du Rush Sylvestre — déclencheur **succinct** (une ligne)
 * et modale en **arbre par paliers** (façon Ganymède, en plus clair).
 *
 * Le bandeau inline ne rend plus les 18 cartes : il affiche un résumé compact
 * cliquable qui ouvre la modale. Dans la modale, chaque palier de niveau est une
 * branche de l'arbre ; les Dofus traversés restent visibles (optionnels, bordure
 * pointillée), et chaque nœud ouvre la fiche Dofus existante.
 */

import { useState, type MouseEvent, type ReactNode } from "react";
import { ChevronRight, GitBranch } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDaTheme } from "@/components/da/da-theme";
import { daScopeProps } from "@/lib/da-scope";
import {
  RUSH_DOFUS_CHRONOLOGY_BANDS,
  dofusChronologyPosition,
  sortByDofusChronology,
} from "@/lib/rush-dofus-chronology";

export type RushDofusTimelineItem = {
  id: string;
  optional?: boolean;
  node: ReactNode;
  meta?: {
    label?: string;
    obtained?: boolean;
    done?: number;
    total?: number;
    imageUrl?: string;
  };
};

export function RushDofusTimeline({
  items,
  gridClassName,
  optionalHint,
  onSelect,
  en = false,
}: {
  items: readonly RushDofusTimelineItem[];
  /** Classes de grille de la liste mobile (source unique des cartes Dofus). */
  gridClassName: string;
  optionalHint?: string;
  /** Clic sur une icône Dofus validée inline : ouvre sa fiche sans ouvrir l'arbre. */
  onSelect?: (id: string) => void;
  en?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const daScope = daScopeProps(useDaTheme());
  const ordered = sortByDofusChronology(items);
  const mainItems = ordered.filter((item) => !item.optional);
  const obtainedItems = mainItems.filter((item) => item.meta?.obtained);
  const obtainedCount = obtainedItems.length;
  const traversedCount = ordered.length - mainItems.length;
  const groups = [
    ...RUSH_DOFUS_CHRONOLOGY_BANDS.map((band) => ({
      band,
      items: ordered.filter((item) => dofusChronologyPosition(item.id).band.id === band.id),
    })),
    ...(() => {
      const other = ordered.filter((item) => dofusChronologyPosition(item.id).band.id === "autres");
      return other.length > 0
        ? [{ band: dofusChronologyPosition(other[0].id).band, items: other }]
        : [];
    })(),
  ].filter((entry) => entry.items.length > 0);
  // Ferme l'arbre APRÈS que le clic du nœud a ouvert la fiche Dofus (même événement),
  // sinon le démontage du Dialog avale le clic (mesuré le 22/12/2026).
  const closeAfterSelect = (event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement | null)?.closest("button")) {
      window.setTimeout(() => setOpen(false), 0);
    }
  };

  return (
    <>
      <div className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-[5px] border border-border bg-background/40 px-2.5 py-1.5 transition-colors hover:border-success/40">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          title={optionalHint}
          className="group flex shrink-0 items-center gap-2 rounded-[3px] text-left focus-visible:outline-2 focus-visible:outline-success/50"
        >
          <GitBranch className="h-4 w-4 shrink-0 text-success/80" aria-hidden="true" />
          <span className="min-w-0 truncate text-xs font-semibold text-foreground">
            {en ? "Open the Dofus tree" : "Voir la chronologie des Dofus"}
          </span>
          <ChevronRight
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </button>
        {obtainedItems.length > 0 ? (
          <span
            className="flex min-w-0 flex-1 flex-wrap items-center gap-1"
            aria-label={en ? "Obtained Dofus" : "Dofus obtenus"}
          >
            {obtainedItems.map((item) => {
              const label = item.meta?.label ?? item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect?.(item.id)}
                  title={en ? `Open ${label}` : `Ouvrir ${label}`}
                  aria-label={en ? `Open ${label}` : `Ouvrir ${label}`}
                  className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-full border border-success/40 bg-success/10 transition-colors hover:border-success hover:bg-success/20 focus-visible:outline-2 focus-visible:outline-success/50"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.meta?.imageUrl || "/assets/icons/icone-quete.png"}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    className="h-4 w-4 object-contain"
                  />
                </button>
              );
            })}
          </span>
        ) : (
          <span className="min-w-0 flex-1" />
        )}
        <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
          {obtainedCount}/{mainItems.length} {en ? "obtained" : "obtenus"}
          {traversedCount > 0
            ? ` · ${traversedCount} ${en ? "traversed" : "traversés"}`
            : ""}
        </span>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          {...daScope}
          overlayClassName="da-modal-scrim"
          className="da-modal da-portal flex max-h-[min(90svh,calc(100dvh-1.5rem))] w-[min(960px,calc(100vw-1.5rem))] flex-col gap-0 overflow-hidden p-0"
        >
          <DialogHeader className="da-modal-head shrink-0">
            <DialogTitle className="da-modal-title flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-success" aria-hidden="true" />
              {en ? "Dofus timeline" : "Chronologie des Dofus"}
            </DialogTitle>
            <DialogDescription className="da-modal-sub">
              {en
                ? `${obtainedCount}/${mainItems.length} Dofus obtained · ${traversedCount} traversed — click a Dofus to open its quests`
                : `${obtainedCount}/${mainItems.length} Dofus obtenus · ${traversedCount} traversés — clique un Dofus pour ouvrir ses quêtes`}
            </DialogDescription>
          </DialogHeader>

          <div className="da-modal-body min-h-0 flex-1 space-y-4 overflow-y-auto">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
                {en ? "Obtained" : "Obtenu"}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full border border-border bg-elevated" aria-hidden="true" />
                {en ? "In progress" : "En cours"}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full border border-dashed border-muted-foreground" aria-hidden="true" />
                {en ? "Traversed (optional)" : "Traversé (optionnel)"}
              </span>
            </div>

            {/* Arbre desktop : tronc vertical + branches par palier de niveau. */}
            <div className="relative hidden md:block">
              <span
                className="pointer-events-none absolute bottom-3 left-[6.75rem] top-3 w-px bg-border/70"
                aria-hidden="true"
              />
              <div className="space-y-4">
                {groups.map(({ band, items: bandItems }) => (
                  <div key={band.id} className="relative flex items-start gap-3">
                    <div className="w-24 shrink-0 pt-1 text-right">
                      <p className="font-mono text-[11px] font-semibold tabular-nums text-foreground">
                        {band.levelLabel}
                      </p>
                      <p className="text-[9px] uppercase tracking-wide text-muted-foreground">
                        {band.title}
                      </p>
                    </div>
                    <div className="relative min-w-0 flex-1 pl-8">
                      <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                        {bandItems.map((item) => (
                          <div
                            key={item.id}
                            onClickCapture={closeAfterSelect}
                            className="relative min-w-0 before:absolute before:-left-8 before:top-1/2 before:h-px before:w-8 before:bg-border/70"
                          >
                            {item.node}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Mobile : même arbre par paliers, empilé sans débordement horizontal. */}
            <div className="space-y-3 md:hidden">
              {groups.map(({ band, items: bandItems }) => (
                <div key={band.id} className="relative border-l-2 border-border/70 pl-3">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    <span className="font-mono tabular-nums text-foreground">{band.levelLabel}</span>{" "}
                    — {band.title}
                  </p>
                  <div className={gridClassName}>
                    {bandItems.map((item) => (
                      <div key={item.id} onClickCapture={closeAfterSelect}>
                        {item.node}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
