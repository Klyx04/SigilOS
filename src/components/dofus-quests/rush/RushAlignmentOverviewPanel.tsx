"use client";

import React, { useMemo, useState } from "react";
import { ChevronRight, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { getAlignment, getClass } from "@/lib/dofus-assets";
import { RushAccountCharacters } from "@/components/dofus-quests/rush/RushAccountCharacters";
import { MemberAvatar } from "@/components/shared/member-avatar";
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
  avatar?: string | null;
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
  routeBar,
}: {
  index: RushAlignmentIndex;
  me: {
    name: string;
    classe?: string | null;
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
  /** Barre de route (cité / Ordre) fusionnée dans le panneau, sans second bloc. */
  routeBar?: React.ReactNode;
}) {
  const en = locale === "en";
  const [scope, setScope] = useState<"me" | "members">(defaultScope);
  const [openOwner, setOpenOwner] = useState<string | null>(null);
  const daScope = daScopeProps(useDaTheme());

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

  const rosterGroups = useMemo(
    () =>
      memberRows.map((group) => ({
        ownerKey: group.ownerKey,
        ownerLabel: group.ownerLabel,
        characters: group.characters.map(({ character, summary }) => {
          const nextText = alignmentSummaryText(summary);
          const campIcon = crestFor(summary.camp);
          const orderIcon = summary.order?.orderIcon ?? null;
          const detail = (
            <span className="inline-flex flex-wrap items-center gap-x-1 gap-y-0.5">
              <span className="inline-flex items-center gap-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- blason local de la DA */}
                <img src={campIcon} alt="" className="h-3 w-3 shrink-0 object-contain" />
                <span>{nextText}</span>
              </span>
              {summary.lastDoneRank != null ? (
                <span>
                  · {en ? "up to" : "jusqu'à"} Ali {summary.lastDoneRank}/{summary.target}
                </span>
              ) : null}
              {summary.gaps.length > 0 ? (
                <span>
                  · {en ? "gap" : "trou"} Ali {summary.gaps.join(", ")}
                </span>
              ) : null}
              {summary.order ? (
                <span className="inline-flex items-center gap-1">
                  ·{" "}
                  {orderIcon ? (
                    // eslint-disable-next-line @next/next/no-img-element -- icône d'Ordre locale
                    <img src={orderIcon} alt="" className="h-3 w-3 shrink-0 object-contain" />
                  ) : null}
                  {summary.order.orderName} {summary.order.doneRanks.length}/5
                </span>
              ) : null}
            </span>
          );
          return {
            key: character.key,
            name: character.name,
            avatar: character.avatar,
            classe: character.classe ?? null,
            isMain: !character.isMule,
            isViewer: character.isViewer,
            detail,
            trailing:
              summary.current && onGoToSequence ? (
                <button
                  type="button"
                  onClick={() => {
                    onGoToSequence(summary.current!.primarySequenceId);
                    setOpenOwner(null);
                  }}
                  className="rounded-[3px] border border-border px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
                  aria-label={`${en ? "Go to" : "Aller à"} ${summary.current.name}`}
                >
                  →
                </button>
              ) : null,
          };
        }),
      })),
    [memberRows, onGoToSequence, en]
  );

  const openGroup = openOwner
    ? rosterGroups.find((group) => group.ownerKey === openOwner) ?? null
    : null;
  const meClass = me.classe ? getClass(me.classe) : null;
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

      {routeBar ? <div className="mb-3">{routeBar}</div> : null}

      {scope === "me" || !showMembersTab ? (
        <div className="rounded-[6px] border border-border bg-background/40 p-3">
          <div className="flex flex-wrap items-start gap-3">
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
                  {meClass ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element -- icône de classe locale (asset Dofus) */}
                      <img
                        src={meClass.icon}
                        alt=""
                        title={meClass.name}
                        className="h-4 w-4 shrink-0 object-contain"
                      />
                      <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                        {meClass.name}
                      </span>
                    </>
                  ) : null}
                  {routeBar ? (
                    <span className="text-sm font-semibold text-foreground">{me.name}</span>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                        {viewerSummary.camp ? (
                          // eslint-disable-next-line @next/next/no-img-element -- blason local de la DA
                          <img
                            src={crestFor(viewerSummary.camp)}
                            alt=""
                            className="h-4 w-4 shrink-0 object-contain"
                          />
                        ) : null}
                        {viewerSummary.campLabel ?? (en ? "Neutral / unset" : "Neutre / non défini")}
                      </span>
                      {viewerSummary.campSource === "inferred" ? (
                        <span className="rounded-[3px] border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">
                          {en ? "deduced from quests" : "déduit des quêtes"}
                        </span>
                      ) : null}
                      {viewerSummary.order ? (
                        <span className="inline-flex items-center gap-1 rounded-[3px] border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">
                          {viewerSummary.order.orderIcon ? (
                            // eslint-disable-next-line @next/next/no-img-element -- icône d'Ordre locale
                            <img
                              src={viewerSummary.order.orderIcon}
                              alt=""
                              className="h-3 w-3 shrink-0 object-contain"
                            />
                          ) : null}
                          {viewerSummary.order.orderName}
                          {viewerSummary.order.doneRanks.length > 0
                            ? ` · Rang ${viewerSummary.order.lastDoneRank ?? 0}/5`
                            : ""}
                        </span>
                      ) : null}
                    </>
                  )}
                  {routeBar && viewerSummary.campSource === "inferred" ? (
                    <span className="rounded-[3px] border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">
                      {en ? "deduced from quests" : "déduit des quêtes"}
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
            <p className="mt-2 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
              {viewerSummary.order.orderIcon ? (
                // eslint-disable-next-line @next/next/no-img-element -- icône d'Ordre locale
                <img
                  src={viewerSummary.order.orderIcon}
                  alt=""
                  className="h-3.5 w-3.5 shrink-0 object-contain"
                />
              ) : null}
              <span>
                {en ? "Order" : "Ordre"} {viewerSummary.order.orderName} :{" "}
                {viewerSummary.order.doneRanks.length}/5{" "}
                {en ? "ranks validated" : "rangs validés"}
                {viewerSummary.order.current
                  ? ` · ${en ? "next" : "prochain"} ${viewerSummary.order.current.label} — ${viewerSummary.order.current.name}`
                  : ""}
              </span>
            </p>
          ) : null}
        </div>
      ) : rosterGroups.length === 0 ? (
        <RushAccountCharacters
          locale={locale}
          groups={rosterGroups}
          emptyLabel={
            membersLoading
              ? en
                ? "Loading community alignment…"
                : "Chargement de l'alignement communautaire…"
              : membersError
                ? membersError
                : en
                  ? "No member alignment to display."
                  : "Aucun alignement de membre à afficher."
          }
        />
      ) : (
        <>
          <div className="space-y-1">
            {rosterGroups.map((group) => (
              <button
                key={group.ownerKey}
                type="button"
                onClick={() => setOpenOwner(group.ownerKey)}
                aria-haspopup="dialog"
                aria-label={
                  en
                    ? `View characters of ${group.ownerLabel} (${group.characters.length})`
                    : `Voir les personnages de ${group.ownerLabel} (${group.characters.length})`
                }
                className="flex w-full items-center gap-2 rounded-[5px] border border-border bg-background/40 px-2.5 py-2 text-left transition-colors hover:border-success/40 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-success/50"
              >
                <span className="flex shrink-0 items-center -space-x-1.5" aria-hidden="true">
                  {group.characters.slice(0, 3).map((entry) => (
                    <span
                      key={entry.key}
                      className="grid h-6 w-6 place-items-center overflow-hidden rounded-full border border-background bg-elevated"
                    >
                      <MemberAvatar
                        src={entry.avatar}
                        name={entry.name}
                        className="h-full w-full"
                        fallbackClassName="text-[8px] font-semibold text-muted-foreground"
                      />
                    </span>
                  ))}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-semibold text-foreground">
                    {group.ownerLabel}
                  </span>
                  <span className="block truncate text-[10px] text-muted-foreground">
                    {group.characters.map((entry) => entry.name).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 rounded-[3px] border border-border bg-elevated px-1 py-0.5 text-[9px] font-semibold text-muted-foreground">
                  {group.characters.length}{" "}
                  {en
                    ? group.characters.length > 1
                      ? "characters"
                      : "character"
                    : `personnage${group.characters.length > 1 ? "s" : ""}`}
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            ))}
          </div>
          <Dialog
            open={!!openGroup}
            onOpenChange={(next) => {
              if (!next) setOpenOwner(null);
            }}
          >
            <DialogContent
              {...daScope}
              overlayClassName="da-modal-scrim"
              className="da-modal da-portal flex max-h-[min(85svh,calc(100dvh-1.5rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
            >
              <DialogHeader className="da-modal-head shrink-0">
                <DialogTitle className="da-modal-title">{openGroup?.ownerLabel ?? ""}</DialogTitle>
                <DialogDescription className="da-modal-sub">
                  {en
                    ? `${openGroup?.characters.length ?? 0} character(s) — alignment progress and next quest`
                    : `${openGroup?.characters.length ?? 0} personnage(s) — progression d'alignement et prochaine quête`}
                </DialogDescription>
              </DialogHeader>
              <div className="da-modal-body min-h-0 flex-1 overflow-y-auto">
                {openGroup ? (
                  <RushAccountCharacters
                    locale={locale}
                    defaultExpanded
                    collapsible={false}
                    groups={[openGroup]}
                  />
                ) : null}
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </section>
  );
}
