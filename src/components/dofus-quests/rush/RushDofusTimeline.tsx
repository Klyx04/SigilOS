"use client";

/**
 * Frise chronologique compacte des Dofus (bandeau « Ma progression par Dofus »).
 * Les quatre paliers de niveau sont rappelés dans une légende d'une ligne ; les
 * cartes sont triées chronologiquement dans une grille dense (aucune ligne vide
 * réservée par palier). Les Dofus traversés restent dans la frise mais sont
 * optionnels et peuvent être masqués par la bascule. Aucun graphe, aucun
 * débordement horizontal.
 */

import { Fragment, useState, type ReactNode } from "react";
import {
  RUSH_DOFUS_CHRONOLOGY_BANDS,
  dofusChronologyPosition,
  sortByDofusChronology,
} from "@/lib/rush-dofus-chronology";

export type RushDofusTimelineItem = {
  id: string;
  optional?: boolean;
  node: ReactNode;
};

export function RushDofusTimeline({
  items,
  gridClassName,
  optionalHint,
  en = false,
}: {
  items: readonly RushDofusTimelineItem[];
  /** Classes de grille des cartes (source unique : `grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))]`). */
  gridClassName: string;
  optionalHint?: string;
  en?: boolean;
}) {
  const [showOptional, setShowOptional] = useState(true);
  const optionalCount = items.filter((item) => item.optional).length;
  const visible = sortByDofusChronology(
    showOptional ? items : items.filter((item) => !item.optional)
  );
  const legendBands = [
    ...RUSH_DOFUS_CHRONOLOGY_BANDS.filter((band) =>
      visible.some((item) => dofusChronologyPosition(item.id).band.id === band.id)
    ),
  ];
  const firstOther = visible.find(
    (item) => dofusChronologyPosition(item.id).band.id === "autres"
  );
  if (firstOther) {
    const otherBand = dofusChronologyPosition(firstOther.id).band;
    if (!legendBands.some((band) => band.id === otherBand.id)) {
      legendBands.push(otherBand);
    }
  }

  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div
          role="group"
          className="flex flex-wrap items-center gap-1"
          aria-label={en ? "Dofus chronology" : "Chronologie des Dofus"}
        >
          {legendBands.map((band) => (
            <span
              key={band.id}
              title={`${band.levelLabel} — ${band.title}`}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-elevated/40 px-1.5 py-0.5 text-[9px] leading-none text-muted-foreground"
            >
              <span className="font-mono font-semibold tabular-nums text-foreground">
                {band.levelLabel}
              </span>
              {band.title}
            </span>
          ))}
        </div>
        {optionalCount > 0 ? (
          <button
            type="button"
            onClick={() => setShowOptional((value) => !value)}
            aria-pressed={showOptional}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-[4px] border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
              showOptional
                ? "border-border bg-elevated text-foreground"
                : "border-dashed border-border text-muted-foreground hover:text-foreground"
            }`}
            title={
              optionalHint
                ? `${optionalHint} — ${
                    en
                      ? "click to hide or show traversed Dofus"
                      : "cliquer pour masquer ou afficher les Dofus traversés"
                  }`
                : en
                  ? "Partial Dofus stay in the timeline as optional milestones"
                  : "Les Dofus traversés restent dans la frise comme jalons optionnels"
            }
          >
            <span aria-hidden="true">{showOptional ? "▣" : "▢"}</span>
            {en ? "Traversed Dofus (optional)" : "Dofus traversés (optionnels)"} ({optionalCount})
          </button>
        ) : null}
      </div>

      <div className={gridClassName}>
        {visible.map((entry) => (
          <Fragment key={entry.id}>{entry.node}</Fragment>
        ))}
      </div>
    </div>
  );
}
