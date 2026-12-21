"use client";

import React, { useEffect, useRef } from "react";
import { ChevronRight, Flag, X } from "lucide-react";
import { useDaTheme } from "@/components/da/da-theme";
import { daScopeProps } from "@/lib/da-scope";
import { cn } from "@/lib/utils";
import type { RushResumeChoice } from "@/lib/rush-resume";

/**
 * Modale partagée « Reprendre ? » / « Reprendre où ? » (dashboard, public, overlay).
 *
 * Agrandie et détaillée : nom de la quête, bloc numéroté, chapitre, badge d'alignement
 * et progression du bloc. Un seul composant pour les trois surfaces (l'overlay la porte
 * dans `ownerDocument` via `RushOverlayResumeModal`).
 */
export function RushResumeModal({
  choices,
  onResume,
  onClose,
  compact = false,
}: {
  choices: readonly RushResumeChoice[];
  onResume: (choice: RushResumeChoice) => void;
  onClose: () => void;
  /** Mode PiP étroit (overlay) : largeur compacte, mêmes informations. */
  compact?: boolean;
}) {
  const daScope = daScopeProps(useDaTheme());
  const dialogRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const multi = choices.length > 1;
  const single = choices[0] ?? null;

  useEffect(() => {
    // Dans la PiP, la modale vit dans `ownerDocument.body` : le clavier arrive sur la
    // fenêtre de CE document, pas sur le `window` de la page hôte.
    const doc = dialogRef.current?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
    const view = doc?.defaultView ?? null;
    if (!view) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    view.addEventListener("keydown", onKey);
    return () => view.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    primaryRef.current?.focus();
  }, []);

  if (!single) return null;

  const metaLine = (choice: RushResumeChoice) =>
    [
      choice.blockNumber ? `Bloc ${choice.blockNumber}` : null,
      choice.blockTitle,
      choice.chapterLabel || (choice.chapter != null ? `Chapitre ${choice.chapter}` : null),
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal,100)] flex items-center justify-center bg-black/65 p-3 sm:p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        {...daScope}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rush-resume-title"
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "da-modal da-portal flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-hidden",
          compact
            ? "max-w-[min(360px,calc(100vw-1.5rem))]"
            : "max-w-[min(560px,calc(100vw-1.5rem))]"
        )}
      >
        <div className="da-modal-head shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[6px] border border-success/40 bg-success/10 text-success">
                <Flag className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 id="rush-resume-title" className="da-modal-title">
                  {multi ? "Reprendre où ?" : "Reprendre ?"}
                </h3>
                <p className="da-modal-sub">
                  {multi
                    ? `${choices.length} repères « Je suis ici » — choisis celui à reprendre.`
                    : "Ton repère « Je suis ici » te replace sur cette quête dans le guide."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="shrink-0 rounded-[4px] p-1.5 text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="da-modal-body min-h-0 flex-1 space-y-2 overflow-y-auto">
          {multi ? (
            <ul className="space-y-1.5">
              {choices.map((choice) => (
                <li key={`${choice.milestoneId}::${choice.seqId}`}>
                  <button
                    type="button"
                    onClick={() => onResume(choice)}
                    aria-label={`Reprendre ${choice.name} — ${choice.blockTitle}`}
                    className="flex w-full items-start gap-2.5 rounded-[6px] border border-border bg-surface px-3 py-2.5 text-left transition-colors hover:border-success/40 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-success/50"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- picto local de quête */}
                    <img
                      src="/assets/icons/icone-quete.png"
                      alt=""
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 object-contain"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-foreground">
                          {choice.name}
                        </span>
                        {choice.alignmentLabel ? (
                          <span className="shrink-0 rounded-[3px] border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[9px] font-semibold text-accent">
                            {choice.alignmentLabel}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block break-words text-[10px] leading-snug text-muted-foreground">
                        {metaLine(choice)}
                      </span>
                      {choice.totalSteps != null ? (
                        <span className="mt-0.5 block text-[10px] text-muted-foreground">
                          Bloc : {choice.doneSteps ?? 0}/{choice.totalSteps} étapes validées
                        </span>
                      ) : null}
                    </span>
                    <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-[6px] border border-border bg-surface p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-success">
                Tu reprends ici
              </p>
              <div className="mt-1.5 flex items-start gap-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element -- picto local de quête */}
                <img
                  src="/assets/icons/icone-quete.png"
                  alt=""
                  aria-hidden="true"
                  className="mt-0.5 h-5 w-5 shrink-0 object-contain"
                />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-foreground">{single.name}</p>
                  <p className="mt-1 break-words text-[11px] leading-snug text-muted-foreground">
                    {metaLine(single)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {single.alignmentLabel ? (
                      <span className="rounded-[3px] border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                        {single.alignmentLabel}
                      </span>
                    ) : null}
                    {single.totalSteps != null ? (
                      <span className="rounded-[3px] border border-border bg-elevated px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        Bloc : {single.doneSteps ?? 0}/{single.totalSteps} étapes validées
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="da-modal-foot shrink-0 flex-wrap">
          {!multi ? (
            <button
              ref={primaryRef}
              type="button"
              onClick={() => onResume(single)}
              className="rounded-[4px] border border-success/60 bg-success/20 px-4 py-2 text-xs font-semibold text-success transition-colors hover:bg-success/30 focus-visible:outline-2 focus-visible:outline-success/50"
            >
              Reprendre
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="rounded-[4px] border border-border bg-surface px-3 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-success/50"
          >
            Plus tard
          </button>
        </div>
      </div>
    </div>
  );
}
