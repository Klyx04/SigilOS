"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { Users, X } from "lucide-react";
import { RushAccountCharacters } from "@/components/dofus-quests/rush/RushAccountCharacters";
import { questOwnerSummaries, type RushQuestCharacter } from "@/lib/rush-dofus-progress";
import type { RushSequence } from "@/types/rush-guide-types";

/**
 * Modale « Membres sur cette quête » de l'overlay (PiP comprise).
 *
 * ⚠️ PiP : **aucun portail Radix** (il rendrait dans le `document.body` de la fenêtre
 * principale, invisible dans la fenêtre épinglée). Enveloppe locale + `RushAccountCharacters`
 * déplié sans accordéon, une ligne par personnage (mules incluses) avec état
 * Validée / En cours / Non validée.
 */
export function RushOverlayQuestMembersModal({
  seq,
  characters,
  onClose,
}: {
  seq: RushSequence;
  characters: readonly RushQuestCharacter[];
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const win =
      rootRef.current?.ownerDocument.defaultView ??
      (typeof window === "undefined" ? null : window);
    if (!win) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  }, [onClose]);

  const summary = useMemo(
    () => questOwnerSummaries(characters, seq.id),
    [characters, seq.id]
  );
  const questName = seq.subGuideName || seq.subGuideRef || "Quête";

  return (
    <div ref={rootRef} className="absolute inset-0 z-50 flex items-center justify-center p-3">
      <button
        type="button"
        aria-label="Fermer les membres de cette quête"
        onClick={onClose}
        className="absolute inset-0 bg-black/60"
      />
      <div className="relative z-10 flex max-h-[min(78vh,26rem)] w-full max-w-[22rem] flex-col overflow-hidden rounded-[6px] border border-border-strong bg-elevated shadow-[var(--rush-bevel)]">
        <header className="flex shrink-0 items-start justify-between gap-2 border-b border-border px-3.5 py-2.5">
          <div className="flex min-w-0 items-start gap-2">
            <Users className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="truncate text-[13px] font-semibold text-foreground">
                Membres sur cette quête
              </h2>
              <p className="truncate text-[10px] text-muted-foreground" title={questName}>
                {questName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="shrink-0 rounded-[4px] p-1.5 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="shrink-0 border-b border-border/70 px-3.5 py-1.5 text-[10px] text-muted-foreground">
          <span className="font-semibold text-success">
            {summary.done.length} validée{summary.done.length > 1 ? "s" : ""}
          </span>
          {" · "}
          <span className="font-semibold text-warning">{summary.here.length} en cours</span>
          {" · "}
          <span className="font-semibold text-muted-foreground">
            {summary.todo.length} non validée{summary.todo.length > 1 ? "s" : ""}
          </span>
          {" · "}
          {characters.length} personnage{characters.length > 1 ? "s" : ""}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          <RushAccountCharacters
            locale="fr"
            defaultExpanded
            collapsible={false}
            emptyLabel="Aucun personnage sur cette quête."
            groups={summary.owners.map((owner) => ({
              ownerKey: owner.ownerKey,
              ownerLabel: `${owner.ownerLabel} (${owner.characters.length})`,
              characters: owner.characters.map(({ character, state }) => ({
                key: `${character.key}::${seq.id}`,
                name: character.name,
                avatar: character.avatar,
                classe: character.dofusClass ?? null,
                isMain: !character.isMule,
                isViewer: character.isViewer,
                badge:
                  state === "done"
                    ? { label: "Validée", tone: "done" as const }
                    : state === "here"
                      ? { label: "En cours", tone: "flag" as const }
                      : { label: "Non validée", tone: "muted" as const },
              })),
            }))}
          />
        </div>
      </div>
    </div>
  );
}
