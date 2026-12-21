"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Shield, UserRound, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { getAlignment } from "@/lib/dofus-assets";
import {
  summarizeAlignmentProgress,
  type RushAlignmentIndex,
  type RushAlignmentProgressSummary,
} from "@/lib/rush-alignment-progress";

export type AlignmentOverviewCharacter = {
  /** Clé stable (`profileId::characterSlot` ou slot public). */
  key: string;
  /** Clé du compte propriétaire (pour regrouper les mules). */
  ownerKey: string;
  ownerLabel: string;
  name: string;
  characterSlot: string;
  isMule: boolean;
  isViewer: boolean;
  classe?: string | null;
  alignment?: string | null;
  alignmentOrder?: string | null;
  completedSequenceIds: Iterable<string>;
};

function crestFor(camp: string | null | undefined): string {
  const normalized = camp === "bontarien" || camp === "brakmarien" ? camp : null;
  if (!normalized) return "/ordres/neutre.png";
  return getAlignment(normalized)?.icon ?? "/ordres/neutre.png";
}

function alignmentSummaryText(summary: RushAlignmentProgressSummary): string {
  if (!summary.camp) return "Aucune quête d'alignement";
  if (summary.cityDone) return `${summary.campLabel} · cité terminée`;
  if (summary.current) {
    return `${summary.current.label} — ${summary.current.name}`;
  }
  return `${summary.campLabel} · aucune quête validée`;
}

/**
 * Panneau « Alignement » partagé (dashboard et guide public) : détail exact du
 * personnage actif (cité, rang, prochaine quête, trous, Ordre) et vue Entre membres
 * regroupée par compte avec un personnage par ligne.
 */
export function RushAlignmentOverviewPanel({
  index,
  me,
  members,
  onGoToSequence,
  onChangeAlignment,
  locale = "fr",
  defaultScope = "me",
  canSeeMembers,
  onLoadMembers,
  membersLoading = false,
  membersError = null,
}: {
  index: RushAlignmentIndex;
  me: {
    name: string;
    alignment?: string | null;
    alignmentOrder?: string | null;
    completedSequenceIds: Iterable<string>;
  };
  /** Personnages visibles (interne = guilde ; public connecté = communauté consentante). */
  members?: readonly AlignmentOverviewCharacter[] | null;
  onGoToSequence?: (sequenceId: string) => void;
  onChangeAlignment?: () => void;
  locale?: "fr" | "en";
  defaultScope?: "me" | "members";
  /** Forcer l'onglet « Entre membres » même sans données encore chargées. */
  canSeeMembers?: boolean;
  onLoadMembers?: () => void;
  membersLoading?: boolean;
  membersError?: string | null;
}) {
  const en = locale === "en";
  const [scope, setScope] = useState<"me" | "members">(defaultScope);
  const [expandedOwners, setExpandedOwners] = useState<Set<string>>(new Set());

  const membersList = useMemo(() => members ?? [], [members]);
  const showMembersTab = canSeeMembers ?? membersList.length > 0;

  const viewerSummary = useMemo(
    () =>
      summarizeAlignmentProgress(index, {
        completedSequenceIds: me.completedSequenceIds,
        declaredCamp: me.alignment ?? null,
        declaredOrder: me.alignmentOrder ?? null,
      }),
    [index, me.completedSequenceIds, me.alignment, me.alignmentOrder]
  );

  const memberRows = useMemo(() => {
    const rows = membersList.map((character) => ({
      character,
      summary: summarizeAlignmentProgress(index, {
        completedSequenceIds: character.completedSequenceIds,
        declaredCamp: character.alignment ?? null,
        declaredOrder: character.alignmentOrder ?? null,
      }),
    }));
    const grouped = new Map<
      string,
      { ownerKey: string; ownerLabel: string; characters: typeof rows }
    >();
    for (const row of rows) {
      const entry = grouped.get(row.character.ownerKey) ?? {
        ownerKey: row.character.ownerKey,
        ownerLabel: row.character.ownerLabel,
        characters: [],
      };
      entry.characters.push(row);
      grouped.set(row.character.ownerKey, entry);
    }
    for (const entry of grouped.values()) {
      entry.characters.sort(
        (a, b) =>
          Number(b.character.isViewer) - Number(a.character.isViewer) ||
          Number(b.summary.lastDoneRank ?? -1) - Number(a.summary.lastDoneRank ?? -1) ||
          a.character.name.localeCompare(b.character.name, "fr")
      );
    }
    return [...grouped.values()].sort((a, b) => {
      const selfA = a.characters.some((c) => c.character.isViewer) ? 1 : 0;
      const selfB = b.characters.some((c) => c.character.isViewer) ? 1 : 0;
      const bestA = Math.max(...a.characters.map((c) => c.summary.lastDoneRank ?? -1));
      const bestB = Math.max(...b.characters.map((c) => c.summary.lastDoneRank ?? -1));
      return selfB - selfA || bestB - bestA || a.ownerLabel.localeCompare(b.ownerLabel, "fr");
    });
  }, [index, membersList]);

  const toggleOwner = (ownerKey: string) => {
    setExpandedOwners((prev) => {
      const next = new Set(prev);
      if (next.has(ownerKey)) next.delete(ownerKey);
      else next.add(ownerKey);
      return next;
    });
  };

  const progressValue = Math.min(viewerSummary.lastDoneRank ?? 0, viewerSummary.target || 100);
  const progressPct =
    viewerSummary.target > 0 ? Math.round((progressValue / viewerSummary.target) * 100) : 0;

  return (
    <section
      className="rounded-[6px] border border-border bg-surface p-4"
      data-testid="rush-alignment-overview"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <Shield className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-xs font-medium text-foreground">
            {en ? "Alignment" : "Alignement"}
          </h2>
          <span className="text-[10px] text-muted-foreground">
            {en
              ? "city quests • deduced from validated quests • per character"
              : "quêtes de cité · déduit des quêtes validées · par personnage"}
          </span>
        </div>
        {showMembersTab ? (
          <div
            className="flex gap-1"
            role="group"
            aria-label={en ? "Alignment scope" : "Périmètre d'alignement"}
          >
            {(["me", "members"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setScope(value);
                  if (value === "members" && membersList.length === 0) onLoadMembers?.();
                }}
                aria-pressed={scope === value}
                className={cn(
                  "rounded-[3px] border px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
                  scope === value
                    ? "border-success/40 bg-success/10 text-success"
                    : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {value === "me"
                  ? en
                    ? "My character"
                    : "Mon personnage"
                  : en
                    ? "Between members"
                    : "Entre membres"}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {scope === "me" || !showMembersTab ? (
        <div className="rounded-[6px] border border-border bg-background/40 p-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- blason local de la DA */}
              <img
                src={crestFor(viewerSummary.camp)}
                alt=""
                aria-hidden="true"
                className="mt-0.5 h-8 w-8 shrink-0 object-contain"
              />
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold text-foreground">
                    {viewerSummary.campLabel ?? (en ? "Neutral / unset" : "Neutre / non défini")}
                  </span>
                  {viewerSummary.campSource === "inferred" ? (
                    <span className="rounded-[3px] border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">
                      {en ? "deduced from quests" : "déduit des quêtes"}
                    </span>
                  ) : null}
                  {viewerSummary.order ? (
                    <span className="rounded-[3px] border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">
                      {viewerSummary.order.orderName}
                      {viewerSummary.order.doneRanks.length > 0
                        ? ` · Rang ${viewerSummary.order.lastDoneRank ?? 0}/5`
                        : ""}
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 break-words text-xs text-foreground">
                  {viewerSummary.camp ? (
                    viewerSummary.cityDone ? (
                      <span className="font-semibold text-success">
                        {en ? "City complete" : "Cité terminée"} · {viewerSummary.target}/{viewerSummary.target}
                      </span>
                    ) : viewerSummary.current ? (
                      <>
                        <span className="text-muted-foreground">
                          {en ? "Next: " : "Prochaine : "}
                        </span>
                        <span className="font-semibold">
                          {viewerSummary.current.label} — {viewerSummary.current.name}
                        </span>
                        {viewerSummary.current.isChoiceGroup && viewerSummary.current.variantNames?.length ? (
                          <span className="ml-1 text-[10px] text-muted-foreground">
                            ({viewerSummary.current.variantNames.length}{" "}
                            {en ? "variants" : "variantes"})
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        {en ? "No alignment quest validated yet" : "Aucune quête d'alignement validée"}
                      </span>
                    )
                  ) : (
                    <span className="text-muted-foreground">
                      {en
                        ? "Pick your city to display the series."
                        : "Choisis ta cité pour afficher la série."}
                    </span>
                  )}
                </p>
                {viewerSummary.lastDoneRank != null ? (
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    {en ? "Validated up to" : "Validé jusqu'à"} Ali {viewerSummary.lastDoneRank}
                    {viewerSummary.lastDoneStep
                      ? ` — ${viewerSummary.lastDoneStep.name}`
                      : ""}
                    {viewerSummary.gaps.length > 0
                      ? ` · ${en ? "gap" : "trou"} Ali ${viewerSummary.gaps.join(", ")}`
                      : ""}
                  </p>
                ) : null}
                {viewerSummary.gaps.length > 0 ? (
                  <p className="mt-1 rounded-[4px] border border-warning/40 bg-warning/10 px-2 py-1 text-[10px] text-warning">
                    {en
                      ? `Missing quest(s) before the highest validated rank: Ali ${viewerSummary.gaps.join(", ")}.`
                      : `Quête(s) manquante(s) avant le plus haut rang validé : Ali ${viewerSummary.gaps.join(", ")}.`}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {viewerSummary.current && onGoToSequence ? (
                <button
                  type="button"
                  onClick={() => onGoToSequence(viewerSummary.current!.primarySequenceId)}
                  className="rounded-[4px] border border-success/40 bg-success/10 px-2 py-1 text-[10px] font-semibold text-success transition-colors hover:bg-success/15"
                >
                  {en ? "Go to quest" : "Aller à la quête"}
                </button>
              ) : null}
              {onChangeAlignment ? (
                <button
                  type="button"
                  onClick={onChangeAlignment}
                  className="rounded-[4px] border border-border bg-surface px-2 py-1 text-[10px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                  {en ? "Change city" : "Changer ma cité"}
                </button>
              ) : null}
            </div>
          </div>
          {viewerSummary.target > 0 ? (
            <div className="mt-3 flex items-center gap-2">
              <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-[2px] bg-elevated">
                <div
                  className="h-full rounded-[2px] bg-success transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                {progressValue}/{viewerSummary.target}
              </span>
            </div>
          ) : null}
          {viewerSummary.order ? (
            <p className="mt-2 text-[10px] text-muted-foreground">
              {en ? "Order" : "Ordre"} {viewerSummary.order.orderName} :{" "}
              {viewerSummary.order.doneRanks.length}/5{" "}
              {en ? "ranks validated" : "rangs validés"}
              {viewerSummary.order.current
                ? ` · ${en ? "next" : "prochain"} ${viewerSummary.order.current.label} — ${viewerSummary.order.current.name}`
                : ""}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-1.5">
          {memberRows.map((group) => {
            const multi = group.characters.length > 1;
            const expanded = expandedOwners.has(group.ownerKey) || group.characters.length === 1;
            const visible = expanded ? group.characters : group.characters.slice(0, 1);
            return (
              <div
                key={group.ownerKey}
                className="overflow-hidden rounded-[6px] border border-border bg-background/30"
              >
                <button
                  type="button"
                  onClick={() => multi && toggleOwner(group.ownerKey)}
                  aria-expanded={expanded}
                  className={cn(
                    "flex w-full items-center gap-2 px-2.5 py-2 text-left transition-colors",
                    multi && "hover:bg-elevated"
                  )}
                >
                  {multi ? (
                    expanded ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    )
                  ) : (
                    <UserRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                    {group.ownerLabel}
                  </span>
                  {multi ? (
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {group.characters.length} {en ? "characters" : "personnages"}
                    </span>
                  ) : null}
                </button>
                <ul className={cn("border-t border-border/70 p-1", expanded ? "" : "hidden")}>
                  {(multi ? visible : group.characters).map(({ character, summary }) => (
                    <li
                      key={character.key}
                      className="flex items-start gap-2 rounded-[4px] px-1.5 py-1.5"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- blason local de la DA */}
                      <img
                        src={crestFor(summary.camp)}
                        alt=""
                        aria-hidden="true"
                        className="mt-0.5 h-5 w-5 shrink-0 object-contain"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[11px] font-semibold text-foreground">
                            {character.name}
                          </span>
                          {character.isMule ? (
                            <span className="rounded-[3px] border border-info/30 bg-info/10 px-1 text-[9px] font-semibold text-info">
                              {en ? "mule" : "mule"}
                            </span>
                          ) : null}
                          {character.isViewer ? (
                            <span className="rounded-[3px] border border-accent/40 bg-accent/10 px-1 text-[9px] font-semibold text-accent">
                              {en ? "you" : "toi"}
                            </span>
                          ) : null}
                        </p>
                        <p className="break-words text-[10px] text-muted-foreground">
                          {alignmentSummaryText(summary)}
                          {summary.lastDoneRank != null
                            ? ` · ${en ? "up to" : "jusqu'à"} Ali ${summary.lastDoneRank}/${summary.target}`
                            : ""}
                          {summary.gaps.length > 0
                            ? ` · ${en ? "gap" : "trou"} Ali ${summary.gaps.join(", ")}`
                            : ""}
                          {summary.order
                            ? ` · ${summary.order.orderName} ${summary.order.doneRanks.length}/5`
                            : ""}
                        </p>
                      </div>
                      {summary.current && onGoToSequence ? (
                        <button
                          type="button"
                          onClick={() => onGoToSequence(summary.current!.primarySequenceId)}
                          className="shrink-0 rounded-[3px] border border-border px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
                          aria-label={`${en ? "Go to" : "Aller à"} ${summary.current.name}`}
                        >
                          →
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {!expanded && multi ? (
                  <p className="px-2.5 pb-1.5 text-[10px] text-muted-foreground">
                    +{group.characters.length - 1} {en ? "other character(s)" : "autre(s) personnage(s)"}
                  </p>
                ) : null}
              </div>
            );
          })}
          {memberRows.length === 0 ? (
            <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              {membersLoading
                ? en
                  ? "Loading community alignment…"
                  : "Chargement de l'alignement communautaire…"
                : membersError
                  ? membersError
                  : en
                    ? "No member alignment to display."
                    : "Aucun alignement de membre à afficher."}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
