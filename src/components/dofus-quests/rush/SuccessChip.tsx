"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronRight, Package, ShieldCheck, X } from "lucide-react";
import { useOverlayToast } from "@/components/rush/overlay-toast";
import { useDaTheme } from "@/components/da/da-theme";
import { daScopeProps } from "@/lib/da-scope";
import { resolveRushSeqIcon, type RushGuideQuestRef, type RushSuccessRef } from "@/lib/rush-guide-utils";
import { buildSuccessQuestRows, type RushSuccessQuestRow } from "@/lib/rush-success-quests";
import {
  evaluateSuccess,
  parseRushSuccessMeta,
  type RushQuestCriteria,
  type RushQuestCriteriaMap,
  type RushSuccessCatalog,
  type RushSuccessEvaluation,
  type RushSuccessMeta,
  type RushSuccessState,
} from "@/lib/rush-success-graph";
import {
  planSuccessValidation,
  planSuccessValidationWrites,
  successPossessionItems,
  type RushSuccessPossession,
} from "@/lib/rush-success-validation";
import { cn } from "@/lib/utils";
import type { RushMilestone } from "@/types/rush-guide-types";

/**
 * Succès attaché à une quête — **pastille** dans la rangée de chips + **fiche** au clic.
 *
 * Un succès n'est jamais une case à cocher : la pastille dit quelles quêtes le valident, la
 * fiche les liste avec leur état (« nom + état »). Coût en hauteur : **zéro** (une chip de plus,
 * à côté des coordonnées et des donjons).
 *
 * Les quêtes et possessions sont lues dans `public/game-data/success-graph.json` (instantané
 * DofusDB, chargé une fois, mis en cache par le navigateur) puis nommées avec `quests` (la map
 * de la surface). L'aperçu « Valider les prérequis » est calculé avec les règles **pures** du
 * guide (`planPrerequisiteCascade`) ; l'écriture reste **serveur** (`toggleMilestoneProgress`,
 * auth + RBAC + périmètre de bloc + donjons + ressources).
 */

const ACHIEVEMENTS_URL = "/game-data/success-graph.json";
const SUCCESS_META_URL = "/game-data/rush-success-meta.json";
const QUEST_NAMES_URL = "/game-data/quest-names.json";

type QuestNames = Record<number, string>;
type ItemNames = Record<number, string>;
type ItemIcons = Record<number, number | null>;
let questNamesPromise: Promise<QuestNames> | null = null;

function loadQuestNames(): Promise<QuestNames> {
  if (!questNamesPromise) {
    questNamesPromise = fetch(QUEST_NAMES_URL)
      .then(async (response) => {
        if (!response.ok) return {};
        const data = (await response.json()) as { quests?: Record<string, string> };
        const out: QuestNames = {};
        for (const [key, value] of Object.entries(data.quests ?? {})) {
          const id = Number(key);
          if (Number.isInteger(id) && id > 0 && typeof value === "string" && value.trim()) {
            out[id] = value;
          }
        }
        return out;
      })
      .catch(() => ({}));
  }
  return questNamesPromise;
}

type AchievementCatalogRow = {
  id: number;
  name: string;
  questIds: number[];
  successIds: number[];
  itemIds: number[];
};
type AchievementCatalogIndex = {
  byId: Map<string, AchievementCatalogRow>;
  byName: Map<string, AchievementCatalogRow>;
  rows: Map<number, AchievementCatalogRow>;
  questCriteria: RushQuestCriteriaMap;
  questNames: Record<number, string>;
  itemNames: ItemNames;
  itemIcons: ItemIcons;
  generatedAt: string | null;
  meta: RushSuccessMeta;
  ok: boolean;
};
let achievementsPromise: Promise<AchievementCatalogIndex> | null = null;

/** Cle de repli par NOM (casse, accents, ponctuation) : l id du tag peut être un id Dofus. */
function normalizeAchievementName(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function loadAchievementQuests(): Promise<AchievementCatalogIndex> {
  if (!achievementsPromise) {
    achievementsPromise = Promise.all([
      fetch(ACHIEVEMENTS_URL),
      fetch(SUCCESS_META_URL).catch(() => null),
    ])
      .then(async ([response, metaResponse]) => {
        const ok = response.ok;
        const data: {
          generatedAt?: string;
          achievements?: Array<{
            id?: number;
            name?: string;
            questIds?: number[];
            successIds?: number[];
            itemIds?: number[];
          }>;
          quests?: Array<{
            id?: number;
            name?: string;
            level?: number | null;
            questIds?: number[];
            successIds?: number[];
            itemIds?: number[];
            criterion?: string;
          }>;
          items?: Array<{ id?: number; name?: string; iconId?: number | null }>;
        } = ok ? await response.json() : { achievements: [], quests: [], items: [] };
        const metaRaw = metaResponse?.ok ? await metaResponse.json().catch(() => null) : null;
        const meta = parseRushSuccessMeta(metaRaw);

        const byId = new Map<string, AchievementCatalogRow>();
        const byName = new Map<string, AchievementCatalogRow>();
        const rows = new Map<number, AchievementCatalogRow>();
        for (const row of data.achievements ?? []) {
          if (row?.id == null) continue;
          const entry: AchievementCatalogRow = {
            id: row.id,
            name: row.name ?? `Succès ${row.id}`,
            questIds: Array.isArray(row.questIds) ? row.questIds : [],
            successIds: Array.isArray(row.successIds) ? row.successIds : [],
            itemIds: Array.isArray(row.itemIds) ? row.itemIds : [],
          };
          byId.set(String(row.id), entry);
          rows.set(row.id, entry);
          const name = normalizeAchievementName(entry.name);
          if (name) byName.set(name, entry);
        }

        const questCriteria = new Map<number, RushQuestCriteria>();
        const questNames: Record<number, string> = {};
        for (const row of data.quests ?? []) {
          if (row?.id == null) continue;
          const entry: RushQuestCriteria = {
            id: row.id,
            name: row.name ?? undefined,
            level: Number.isFinite(Number(row.level)) ? Number(row.level) : null,
            questIds: Array.isArray(row.questIds) ? row.questIds : [],
            successIds: Array.isArray(row.successIds) ? row.successIds : [],
            itemIds: Array.isArray(row.itemIds) ? row.itemIds : [],
            criterion: typeof row.criterion === "string" ? row.criterion : "",
          };
          questCriteria.set(row.id, entry);
          if (entry.name) questNames[row.id] = entry.name;
        }

        const itemNames: ItemNames = {};
        const itemIcons: ItemIcons = {};
        for (const row of data.items ?? []) {
          if (row?.id == null) continue;
          if (typeof row.name === "string" && row.name.trim()) {
            itemNames[row.id] = row.name.trim();
          }
          const iconId = Number(row.iconId);
          if (Number.isFinite(iconId) && iconId > 0) itemIcons[row.id] = iconId;
        }

        return {
          byId,
          byName,
          rows,
          questCriteria,
          questNames,
          itemNames,
          itemIcons,
          generatedAt: typeof data.generatedAt === "string" ? data.generatedAt : null,
          meta,
          ok,
        };
      })
      .catch(
        () => ({
          byId: new Map<string, AchievementCatalogRow>(),
          byName: new Map<string, AchievementCatalogRow>(),
          rows: new Map<number, AchievementCatalogRow>(),
          questCriteria: new Map<number, RushQuestCriteria>(),
          questNames: {} as Record<number, string>,
          itemNames: {} as ItemNames,
          itemIcons: {} as ItemIcons,
          generatedAt: null,
          meta: { overrides: {}, notes: {} },
          ok: false,
        })
      );
  }
  return achievementsPromise;
}

/** Mise à jour locale après une validation réussie (une entrée par bloc). */
export type SuccessValidationUpdate = {
  milestoneId: string;
  sequenceIds: string[];
};

/**
 * Contexte d'écriture : absent ⇒ la fiche reste en **lecture seule** (guide public,
 * invité). Le serveur re-vérifie tout ; ce contexte ne fait que rendre le bouton visible.
 */
export type SuccessValidationContext = {
  guildId: string;
  altPseudo?: string;
  onValidated?: (updates: SuccessValidationUpdate[]) => void;
};

/** Icône officielle DofusDB (`iconId` siphonné), repli picto neutre si absente. */
function ItemIcon({ iconId, className }: { iconId?: number | null; className?: string }) {
  if (!iconId) {
    return (
      <span
        className={cn("grid shrink-0 place-items-center text-muted-foreground", className)}
        aria-hidden="true"
      >
        <Package className="h-4 w-4" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/assets-dofus/items/${iconId}?icon=1`}
      alt=""
      aria-hidden="true"
      loading="lazy"
      className={cn("shrink-0 object-contain", className)}
    />
  );
}

type SequenceIconMap = Map<string, string>;
type SuccessPossessionSummary = ReturnType<typeof successPossessionItems>;

function successBadgeTone(state: RushSuccessState): string {
  return state === "done"
    ? "border-success/40 bg-success/10 text-success"
    : state === "pending"
      ? "border-warning/40 bg-warning/10 text-warning"
      : "border-dashed border-border text-muted-foreground";
}

function successStateLabel(state: RushSuccessState): string {
  return state === "done" ? "Validé" : state === "pending" ? "À faire" : "Hors guide";
}

/**
 * Lignes de quêtes d'un succès (direct ou imbriqué) : icône réelle de la quête du
 * guide (jamais un picto générique), état lisible et saut vers la quête.
 */
function SuccessQuestRowList({
  rows,
  sequenceIcons,
  onGoToQuest,
  onClose,
  dense = false,
}: {
  rows: RushSuccessQuestRow[];
  sequenceIcons: SequenceIconMap;
  onGoToQuest?: (sequenceId: string) => void;
  onClose?: () => void;
  dense?: boolean;
}) {
  if (rows.length === 0) {
    return (
      <p className="m-0 rounded-[4px] border border-dashed border-border px-2.5 py-2 text-[11px] text-muted-foreground">
        Aucune quête directe listée pour ce succès.
      </p>
    );
  }
  return (
    <ul className="m-0 space-y-1 p-0">
      {rows.map((row) => {
        const canJump = !!row.sequenceId && !!onGoToQuest;
        const icon =
          (row.sequenceId ? sequenceIcons.get(row.sequenceId) : null) ??
          "/assets/icons/icone-quete.png";
        const inner = (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={icon}
              alt=""
              aria-hidden="true"
              loading="lazy"
              className="h-4 w-4 shrink-0 object-contain"
            />
            <span
              className={cn(
                "grid h-4 w-4 shrink-0 place-items-center rounded-[3px] border",
                row.done ? "border-success/60 bg-success/15 text-success" : "border-border"
              )}
              aria-hidden="true"
            >
              {row.done ? <Check className="h-3 w-3 stroke-[3]" /> : null}
            </span>
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                dense ? "text-[11.5px]" : "text-[12px]",
                row.done ? "text-muted-foreground" : "text-foreground"
              )}
            >
              {row.name}
            </span>
            <span
              className={cn(
                "shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[9px] font-semibold",
                row.done
                  ? "border-success/40 bg-success/10 text-success"
                  : row.inGuide
                    ? "border-warning/40 bg-warning/10 text-warning"
                    : "border-dashed border-border text-muted-foreground"
              )}
            >
              {row.done ? "Validée" : row.inGuide ? "À faire" : "Hors guide"}
            </span>
            {canJump ? (
              <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : null}
          </>
        );
        return (
          <li key={row.id}>
            {canJump ? (
              <button
                type="button"
                onClick={() => {
                  onClose?.();
                  onGoToQuest?.(row.sequenceId!);
                }}
                title={`Aller à la quête ${row.name}`}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2 rounded-[4px] border border-border bg-surface px-2 py-1.5 text-left transition-colors hover:border-accent/50 hover:bg-elevated",
                  dense && "px-2 py-1"
                )}
              >
                {inner}
              </button>
            ) : (
              <div
                className={cn(
                  "flex items-center gap-2 rounded-[4px] border border-border bg-surface px-2 py-1.5",
                  row.inGuide ? "" : "border-dashed",
                  dense && "px-2 py-1"
                )}
              >
                {inner}
              </div>
            )}
            <span className="sr-only">
              {row.done ? "Validée" : row.inGuide ? "À faire" : "Hors guide"}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const MAX_PREREQ_DEPTH = 5;

/**
 * Succès prérequis **imbriqué** : chaque carte montre les quêtes directes du succès
 * et, repliés, ses propres succès prérequis avec leurs quêtes.
 */
function SuccessPrerequisiteTree({
  evaluation,
  evaluations,
  possessionsBySuccess,
  sequenceIcons,
  iconSrc,
  onGoToQuest,
  onClose,
  ancestors,
  depth = 0,
}: {
  evaluation: RushSuccessEvaluation;
  evaluations: ReadonlyMap<number, RushSuccessEvaluation>;
  possessionsBySuccess: ReadonlyMap<number, SuccessPossessionSummary>;
  sequenceIcons: SequenceIconMap;
  iconSrc: string;
  onGoToQuest?: (sequenceId: string) => void;
  onClose?: () => void;
  ancestors: ReadonlySet<number>;
  depth?: number;
}) {
  const directDone = evaluation.questRows.filter((row) => row.done).length;
  const directTotal = evaluation.questRows.length;
  const possessions = possessionsBySuccess.get(evaluation.id);
  const extras = possessions?.extras ?? [];
  const coveredCount = possessions?.coveredCount ?? 0;
  const children = evaluation.prerequisites
    .map((prereq) => evaluations.get(prereq.id))
    .filter((ev): ev is RushSuccessEvaluation => !!ev && !ancestors.has(ev.id));
  const insideLabel =
    directTotal > 0
      ? `${directDone}/${directTotal} quête${directTotal > 1 ? "s" : ""}`
      : "Aucune quête directe";
  const nestedAncestors = new Set([...ancestors, evaluation.id]);
  const canNest = depth < MAX_PREREQ_DEPTH;
  return (
    <details open={depth === 0} className="group rounded-[5px] border border-border bg-surface">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-2.5 py-2 transition-colors hover:bg-elevated [&::-webkit-details-marker]:hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={iconSrc}
          alt=""
          aria-hidden="true"
          loading="lazy"
          className="h-4 w-4 shrink-0 object-contain"
        />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[12px] font-semibold text-foreground">
            {evaluation.name}
          </span>
          <span className="block text-[10px] text-muted-foreground">
            {insideLabel}
            {children.length > 0
              ? ` · ${children.length} succès imbriqué${children.length > 1 ? "s" : ""}`
              : ""}
          </span>
        </span>
        <span
          className={cn(
            "shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[9px] font-semibold",
            successBadgeTone(evaluation.state)
          )}
        >
          {successStateLabel(evaluation.state)}
        </span>
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="space-y-2 border-t border-border/70 px-2.5 py-2.5">
        {directTotal > 0 ? (
          <div>
            <p className="m-0 mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Quêtes de ce succès
            </p>
            <SuccessQuestRowList
              rows={evaluation.questRows}
              sequenceIcons={sequenceIcons}
              onGoToQuest={onGoToQuest}
              onClose={onClose}
              dense
            />
          </div>
        ) : (
          <p className="m-0 text-[11px] text-muted-foreground">
            {children.length > 0
              ? "Ce succès n'a pas de quête directe : il dépend des succès imbriqués ci-dessous."
              : "Aucune quête connue pour ce succès."}
          </p>
        )}
        {extras.length > 0 || coveredCount > 0 ? (
          <div className="rounded-[4px] border border-border/70 bg-elevated/50 px-2 py-1.5 text-[10px] leading-snug text-muted-foreground">
            {extras.length > 0 ? (
              <p className="m-0">
                <span className="font-semibold text-gold">À posséder :</span>{" "}
                <span className="break-words text-foreground">
                  {extras.map((item) => item.name).join(", ")}
                </span>
              </p>
            ) : null}
            {coveredCount > 0 ? (
              <p className={cn("m-0", extras.length > 0 && "mt-0.5")}>
                {coveredCount} objet{coveredCount > 1 ? "s" : ""} déjà compris dans les
                ressources de quête.
              </p>
            ) : null}
          </div>
        ) : null}
        {children.length > 0 && canNest ? (
          <div className="space-y-1.5 border-l border-border/70 pl-2.5">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Succès imbriqués ({children.length})
            </p>
            {children.map((child) => (
              <SuccessPrerequisiteTree
                key={child.id}
                evaluation={child}
                evaluations={evaluations}
                possessionsBySuccess={possessionsBySuccess}
                sequenceIcons={sequenceIcons}
                iconSrc={iconSrc}
                onGoToQuest={onGoToQuest}
                onClose={onClose}
                ancestors={nestedAncestors}
                depth={depth + 1}
              />
            ))}
          </div>
        ) : children.length > 0 ? (
          <p className="m-0 text-[10px] text-muted-foreground">
            {children.length} succès imbriqué{children.length > 1 ? "s" : ""} supplémentaire
            {children.length > 1 ? "s" : ""} (niveau maximal affiché).
          </p>
        ) : null}
      </div>
    </details>
  );
}

/**
 * Modale « Objets requis » : distingue clairement les objets **à posséder en plus**
 * des quêtes de ceux **déjà suivis dans les ressources de quête** du guide.
 */
function ItemsModal({
  successName,
  items,
  onClose,
}: {
  successName: string;
  items: RushSuccessPossession[];
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      previous?.focus?.();
    };
  }, []);
  /** Piège Tab DANS la modale : le fond de la fiche ne doit pas reprendre le focus. */
  const trapTab = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    event.stopPropagation();
    const doc = event.currentTarget.ownerDocument;
    const focusables = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((element) => element.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && doc.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && doc.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  const extras = items.filter((item) => !item.inGuideResources);
  const covered = items.filter((item) => item.inGuideResources);
  const renderItems = (list: RushSuccessPossession[], tone: "extra" | "covered") => (
    <ul className="m-0 mt-2 grid gap-1.5 p-0 sm:grid-cols-2">
      {list.map((item) => (
        <li
          key={item.id}
          className={cn(
            "flex min-w-0 items-center gap-2.5 rounded-[5px] border border-border bg-elevated px-2.5 py-2",
            tone === "covered" && "border-dashed"
          )}
        >
          <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-[4px] border border-border bg-surface">
            <ItemIcon iconId={item.iconId} className="h-10 w-10" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-foreground">
              {item.name}
            </span>
            <span className="block text-[10px] leading-snug text-muted-foreground">
              {tone === "extra"
                ? "À posséder en jeu — le guide ne le coche pas"
                : "Déjà listé dans les ressources d'une quête du guide"}
            </span>
          </span>
          <span
            className={cn(
              "shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[9px] font-semibold",
              tone === "extra"
                ? "border-gold/40 bg-gold/10 text-gold"
                : "border-border text-muted-foreground"
            )}
          >
            {tone === "extra" ? "À posséder" : "Ressource de quête"}
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-3"
      role="dialog"
      aria-modal="true"
      aria-label={`Objets requis pour ${successName}`}
      onKeyDown={trapTab}
    >
      <button
        type="button"
        aria-label="Fermer la liste des objets"
        onClick={onClose}
        className="absolute inset-0 bg-black/60"
      />
      <div className="relative z-10 flex max-h-[min(84dvh,44rem)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-elevated">
        <header className="flex shrink-0 items-center gap-2.5 border-b border-border px-4 py-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[5px] border border-border bg-surface">
            <Package className="h-4 w-4 text-gold" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Objets requis par le succès
            </p>
            <h4 className="m-0 truncate text-base font-semibold text-foreground">{successName}</h4>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Fermer la liste des objets"
            className="shrink-0 rounded-[3px] p-1.5 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          <p className="m-0 text-[12px] leading-relaxed text-muted-foreground">
            Ce succès demande <strong className="text-foreground">{items.length} objet{items.length > 1 ? "s" : ""}</strong>.
            Deux cas différents :
          </p>
          {extras.length > 0 ? (
            <section className="rounded-[6px] border border-gold/40 bg-gold/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="m-0 text-[12px] font-semibold text-foreground">
                  À posséder en plus des quêtes ({extras.length})
                </h5>
                <span className="shrink-0 rounded-[3px] border border-gold/40 bg-gold/10 px-1.5 py-0.5 text-[9px] font-semibold text-gold">
                  À posséder
                </span>
              </div>
              <p className="m-0 mt-1 text-[11px] leading-snug text-muted-foreground">
                Ces objets ne sont pas des ressources d&apos;une quête du guide : il faut les avoir en poche
                pour valider le succès. Le guide ne les coche pas.
              </p>
              {renderItems(extras, "extra")}
            </section>
          ) : null}
          {covered.length > 0 ? (
            <section className="rounded-[6px] border border-border bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="m-0 text-[12px] font-semibold text-foreground">
                  Déjà suivis dans les ressources de quête ({covered.length})
                </h5>
                <span className="shrink-0 rounded-[3px] border border-border px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground">
                  Dans les quêtes
                </span>
              </div>
              <p className="m-0 mt-1 text-[11px] leading-snug text-muted-foreground">
                Ces objets sont aussi demandés comme ressources par une quête du guide : ils sont déjà
                dans le détail de cette quête et ne sont pas comptés une deuxième fois.
              </p>
              {renderItems(covered, "covered")}
            </section>
          ) : null}
        </div>
        <footer className="flex shrink-0 justify-end border-t border-border px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex cursor-pointer items-center rounded-[4px] border border-border px-3 py-1.5 text-[12px] font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
          >
            Fermer
          </button>
        </footer>
      </div>
    </div>
  );
}

function SuccessSheet({
  success,
  quests,
  milestones,
  validation,
  onGoToQuest,
  iconSrc,
  onClose,
}: {
  success: RushSuccessRef;
  quests: RushGuideQuestRef[];
  milestones: RushMilestone[];
  validation?: SuccessValidationContext;
  onGoToQuest?: (sequenceId: string) => void;
  iconSrc: string;
  onClose: () => void;
}) {
  // Overlay ⇒ toaster de la PiP ; dashboard/public ⇒ toaster global.
  const toast = useOverlayToast();
  const [entry, setEntry] = useState<AchievementCatalogRow | null>(null);
  const [catalog, setCatalog] = useState<RushSuccessCatalog | null>(null);
  const [questCriteria, setQuestCriteria] = useState<RushQuestCriteriaMap | null>(null);
  const [overrides, setOverrides] = useState<Record<string, readonly number[]>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [catalogOk, setCatalogOk] = useState<boolean | null>(null);
  const [names, setNames] = useState<QuestNames>({});
  const [itemNames, setItemNames] = useState<ItemNames>({});
  const [itemIcons, setItemIcons] = useState<ItemIcons>({});
  const [confirming, setConfirming] = useState(false);
  const [validating, setValidating] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const itemsOpenRef = useRef(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    itemsOpenRef.current = itemsOpen;
  }, [itemsOpen]);

  useEffect(() => {
    const close = closeRef.current;
    const doc = close?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
    const previous = doc?.activeElement as HTMLElement | null;
    close?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      // La petite modale des objets passe AVANT la fiche : Échap la ferme seule.
      if (itemsOpenRef.current) {
        setItemsOpen(false);
        return;
      }
      onClose();
    };
    doc?.addEventListener("keydown", handleKeyDown, true);
    return () => {
      doc?.removeEventListener("keydown", handleKeyDown, true);
      previous?.focus?.();
    };
  }, [onClose]);

  const trapTab = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const doc = event.currentTarget.ownerDocument;
    const focusables = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((element) => element.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && doc.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && doc.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  useEffect(() => {
    let alive = true;
    Promise.all([loadAchievementQuests(), loadQuestNames()]).then(([map, questNames]) => {
      if (alive) {
        setCatalogOk(map.ok);
        // Les noms du guide priment ; DofusDB nomme les quêtes hors guide.
        setNames({ ...map.questNames, ...questNames });
        setCatalog(map.rows);
        setQuestCriteria(map.questCriteria);
        setOverrides(map.meta.overrides);
        setNotes(map.meta.notes);
        setItemNames(map.itemNames);
        setItemIcons(map.itemIcons);
        setGeneratedAt(map.generatedAt);
        setEntry(
          map.byId.get(String(success.id)) ??
            map.byName.get(normalizeAchievementName(success.name)) ??
            null
        );
      }
    });
    return () => {
      alive = false;
    };
  }, [success.id, success.name]);

  const rows = useMemo(
    () => buildSuccessQuestRows(entry?.questIds ?? [], quests, names),
    [entry, quests, names]
  );

  /**
   * Icône réelle de chaque quête du guide (celle configurée en God, repli
   * `icone-quete.png`) : jamais le sprite générique « secondaire ».
   */
  const sequenceIcons = useMemo<SequenceIconMap>(() => {
    const map = new Map<string, string>();
    for (const milestone of milestones) {
      for (const sequence of milestone.sequences ?? []) {
        map.set(
          sequence.id,
          resolveRushSeqIcon(sequence.icon) ?? "/assets/icons/icone-quete.png"
        );
      }
    }
    return map;
  }, [milestones]);

  /** Évaluations du succès et de tous ses succès imbriqués (mémo partagé). */
  const evaluations = useMemo(() => {
    const map = new Map<number, RushSuccessEvaluation>();
    if (!catalog || !entry) return map;
    const input = {
      catalog,
      guideQuests: quests,
      questNames: names,
      questCriteria: questCriteria ?? undefined,
      overrides,
    };
    const seen = new Set<number>();
    const visit = (id: number, depth: number) => {
      if (seen.has(id) || depth > 8) return;
      seen.add(id);
      const evaluation = evaluateSuccess(id, input);
      map.set(id, evaluation);
      for (const prereq of evaluation.prerequisites) visit(prereq.id, depth + 1);
    };
    visit(entry.id, 0);
    return map;
  }, [catalog, entry, quests, names, questCriteria, overrides]);

  const evaluation = entry ? (evaluations.get(entry.id) ?? null) : null;

  const done = rows.filter((row) => row.done).length;
  const prerequisites = evaluation?.prerequisites ?? [];
  const prerequisitesDone = prerequisites.filter((row) => row.state === "done").length;

  /**
   * Possessions du succès et de sa fermeture, vérifiées contre les ressources de
   * quête : « Chanvre », « Sauge »… sont déjà dans le détail de leur quête, pas répétés.
   * Seuls les objets qui ne sont **pas** des ressources du guide restent ici
   * (Dofus, Dom de Pin…).
   */
  const possessionsBySuccess = useMemo<
    Map<number, SuccessPossessionSummary>
  >(() => {
    const map = new Map<number, SuccessPossessionSummary>();
    if (!catalog) return map;
    for (const id of evaluations.keys()) {
      map.set(
        id,
        successPossessionItems({
          successId: id,
          catalog,
          milestones,
          guideQuests: quests,
          questCriteria: questCriteria ?? undefined,
          itemNames,
          itemIcons,
        })
      );
    }
    return map;
  }, [catalog, evaluations, milestones, quests, questCriteria, itemNames, itemIcons]);
  const possessions = entry ? (possessionsBySuccess.get(entry.id) ?? null) : null;

  /** Aperçu pur : blocs, quêtes cibles, cascade de route, hors guide, possessions. */
  const validationPlan = useMemo(() => {
    if (!entry || !catalog || !validation) return null;
    return planSuccessValidation({
      successId: entry.id,
      catalog,
      questCriteria: questCriteria ?? undefined,
      overrides,
      guideQuests: quests,
      milestones,
      questNames: names,
      itemNames,
      itemIcons,
    });
  }, [entry, catalog, validation, questCriteria, overrides, quests, milestones, names, itemNames, itemIcons]);

  /** Écritures serveur : périmètre par bloc + séquences rangées sous leur propriétaire. */
  const validationWrites = useMemo(
    () => (validationPlan ? planSuccessValidationWrites(validationPlan, milestones) : []),
    [validationPlan, milestones]
  );

  const runValidation = useCallback(async () => {
    if (!validation || validationWrites.length === 0 || validating) return;
    setValidating(true);
    const applied: SuccessValidationUpdate[] = [];
    const failures: string[] = [];
    try {
      const { validateSuccessMilestones } = await import(
        "@/server/actions/optimized-guide-actions"
      );
      try {
        const result = await validateSuccessMilestones(
          validation.guildId,
          validationWrites.map((write) => ({
            milestoneId: write.milestoneId,
            scopeSequenceIds: write.scopeSequenceIds,
          })),
          validation.altPseudo
        );
        if (!result || !("success" in result) || !result.success) {
          failures.push(
            result && "error" in result ? result.error : "refus serveur"
          );
        } else {
          applied.push(...result.updates);
        }
      } catch {
        failures.push("erreur réseau");
      }
    } finally {
      setValidating(false);
    }

    if (applied.length > 0) {
      // Un même bloc peut être écrit par sa propre cible ET par la cascade d'un autre :
      // on fusionne avant de rendre la main à la surface (pas de doublon de compteur).
      const merged = new Map<string, string[]>();
      for (const update of applied) {
        const set = new Set(merged.get(update.milestoneId) ?? []);
        for (const id of update.sequenceIds) set.add(id);
        merged.set(update.milestoneId, [...set]);
      }
      const updates = [...merged].map(([milestoneId, sequenceIds]) => ({
        milestoneId,
        sequenceIds,
      }));
      const count = updates.reduce((sum, update) => sum + update.sequenceIds.length, 0);
      validation.onValidated?.(updates);
      toast.success(
        `${count} quête${count > 1 ? "s" : ""} validée${count > 1 ? "s" : ""} dans ${updates.length} bloc${updates.length > 1 ? "s" : ""}`,
        { duration: 2200 }
      );
    }
    if (failures.length > 0) {
      toast.error(`Validation partielle : ${failures[0]}`, { duration: 4000 });
      return;
    }
    setConfirming(false);
    onClose();
  }, [validation, validationWrites, validating, onClose, toast]);

  const editorialNote = entry ? notes[String(entry.id)] : "";
  const dataDate = generatedAt ? generatedAt.slice(0, 10) : null;
  const canValidate =
    !!validation &&
    !!entry &&
    evaluation?.state !== "done" &&
    (validationPlan?.targetCount ?? 0) > 0;
  const nestedQuestCount = validationPlan?.targetCount ?? 0;
  const extrasCount = possessions?.extras.length ?? 0;
  const coveredCount = possessions?.coveredCount ?? 0;
  const hasPrerequisites = prerequisites.length > 0;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-3"
      role="dialog"
      aria-modal="true"
      aria-label={`Succès ${success.name}`}
      onKeyDown={trapTab}
    >
      <button type="button" aria-label="Fermer" onClick={onClose} className="absolute inset-0 bg-black/60" />
      <div
        className={cn(
          "relative z-10 flex max-h-[min(88dvh,56rem)] w-full flex-col overflow-hidden rounded-xl border border-border bg-elevated",
          hasPrerequisites ? "max-w-3xl" : "max-w-2xl"
        )}
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[6px] border border-border bg-surface">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={iconSrc} alt="" className="h-6 w-6 object-contain" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Succès
            </p>
            <h3 className="m-0 truncate text-base font-semibold text-foreground">{success.name}</h3>
          </div>
          {rows.length > 0 ? (
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
              {done} / {rows.length} quêtes
            </span>
          ) : null}
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Fermer la fiche du succès"
            className="shrink-0 rounded-[3px] p-1.5 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {!entry ? (
            <p className="px-2 py-8 text-center text-[12px] text-muted-foreground">Chargement…</p>
          ) : rows.length === 0 &&
            prerequisites.length === 0 &&
            !(possessions && possessions.items.length > 0) ? (
            <p className="px-2 py-8 text-center text-[12px] text-muted-foreground">
              {catalogOk === false
                ? "Catalogue des succès indisponible."
                : "Aucune quête connue pour ce succès."}
            </p>
          ) : (
            <div
              className={cn(
                "grid gap-4",
                hasPrerequisites
                  ? "md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
                  : "grid-cols-1"
              )}
            >
              <div className="min-w-0 space-y-3">
                {evaluation ? (
                  <section className="rounded-[6px] border border-border bg-surface px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "rounded-[3px] border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide",
                          evaluation.state === "done"
                            ? "border-success/40 bg-success/10 text-success"
                            : evaluation.state === "pending"
                              ? "border-warning/40 bg-warning/10 text-warning"
                              : "border-dashed border-border text-muted-foreground"
                        )}
                      >
                        {evaluation.state === "done"
                          ? "Succès validé"
                          : evaluation.state === "pending"
                            ? "En attente"
                            : "Hors guide"}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        Quêtes du succès {done}/{rows.length}
                        {hasPrerequisites
                          ? ` · Succès prérequis ${prerequisitesDone}/${prerequisites.length}`
                          : ""}
                      </span>
                    </div>
                    <p className="m-0 mt-1.5 text-[11px] leading-snug text-muted-foreground">
                      Un succès se valide quand toutes ses quêtes et tous ses succès prérequis sont
                      validés. Une quête hors guide n&apos;est pas suivie ici.
                    </p>
                  </section>
                ) : null}

                {possessions && possessions.items.length > 0 ? (
                  <section className="rounded-[6px] border border-border bg-surface px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          Objets requis
                        </p>
                        <p className="m-0 text-[12px] font-semibold text-foreground">
                          {extrasCount > 0
                            ? `${extrasCount} objet${extrasCount > 1 ? "s" : ""} à posséder en plus des quêtes`
                            : "Aucun objet à posséder en plus des quêtes"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setItemsOpen(true)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-[3px] border border-border bg-elevated px-2 py-1 text-[11px] font-semibold text-foreground transition-colors hover:border-accent/50 hover:text-accent"
                      >
                        Voir les {possessions.items.length} objets
                        <ChevronRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                    <p className="m-0 mt-1 text-[11px] leading-snug text-muted-foreground">
                      {extrasCount > 0
                        ? "Les objets « à posséder » ne sont pas des ressources d'une quête du guide : ils ne se cochent pas ici, il faut les avoir en jeu."
                        : "Tous les objets demandés par ce succès sont déjà des ressources de quête suivies dans le détail des quêtes."}
                      {coveredCount > 0
                        ? ` ${coveredCount} objet${coveredCount > 1 ? "s" : ""} ${coveredCount > 1 ? "sont déjà compris" : "est déjà compris"} dans les ressources de quête (pas redemandé${coveredCount > 1 ? "s" : ""} en plus).`
                        : ""}
                    </p>
                    {possessions.extras.length > 0 ? (
                      <ul className="m-0 mt-2 flex flex-wrap gap-1.5 p-0">
                        {possessions.extras.slice(0, 8).map((item) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => setItemsOpen(true)}
                              title={`${item.name} — voir la liste complète`}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] border border-gold/35 bg-gold/5 px-1.5 py-1 text-[11px] text-foreground transition-colors hover:border-gold/60"
                            >
                              <ItemIcon iconId={item.iconId} className="h-5 w-5" />
                              <span className="max-w-[8.5rem] truncate">{item.name}</span>
                            </button>
                          </li>
                        ))}
                        {possessions.extras.length > 8 ? (
                          <li className="inline-flex items-center rounded-[4px] border border-dashed border-border px-2 py-1 text-[11px] text-muted-foreground">
                            +{possessions.extras.length - 8}
                          </li>
                        ) : null}
                      </ul>
                    ) : null}
                    <p className="m-0 mt-1.5 text-[10px] leading-snug text-muted-foreground">
                      Uniquement les objets directement demandés par ce succès — les objets des succès
                      prérequis sont indiqués dans leur propre carte.
                    </p>
                  </section>
                ) : null}

                {editorialNote ? (
                  <p className="m-0 px-1 text-[11px] italic text-muted-foreground">
                    Règle du guide : {editorialNote}
                  </p>
                ) : null}

                {canValidate ? (
                  <section className="rounded-[6px] border border-gold/40 bg-gold/5 px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                      <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-foreground">
                        Valider les prérequis
                      </p>
                    </div>
                    <p className="m-0 mt-1 text-[11px] leading-snug text-muted-foreground">
                      {nestedQuestCount} quête{nestedQuestCount > 1 ? "s" : ""} du guide encore à
                      faire. L&apos;aperçu montre les blocs et les quêtes avant toute écriture.
                    </p>
                    {!confirming ? (
                      <button
                        type="button"
                        onClick={() => setConfirming(true)}
                        className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-[4px] border border-gold/50 bg-gold/10 px-2.5 py-1.5 text-[12px] font-semibold text-foreground transition-colors hover:bg-gold/20"
                      >
                        Aperçu et validation
                        <ChevronRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : !validationPlan ? (
                      <p className="mt-2 text-[11px] text-muted-foreground">Calcul de l&apos;aperçu…</p>
                    ) : (
                      <div className="mt-2 space-y-2">
                        <div className="max-h-40 space-y-1.5 overflow-y-auto overscroll-contain pr-0.5">
                          {validationPlan.blocks.map((block) => (
                            <div
                              key={block.milestoneId}
                              className="rounded-[4px] border border-border bg-surface px-2.5 py-2"
                            >
                              <p className="m-0 text-[11px] font-semibold text-foreground">
                                {block.title} · {block.targetSequenceIds.length} quête
                                {block.targetSequenceIds.length > 1 ? "s" : ""}
                              </p>
                              <ul className="m-0 mt-1 list-inside list-disc text-[11px] text-muted-foreground">
                                {block.targetNames.slice(0, 6).map((name) => (
                                  <li key={name} className="truncate">
                                    {name}
                                  </li>
                                ))}
                                {block.targetNames.length > 6 ? (
                                  <li>+{block.targetNames.length - 6} autre(s)</li>
                                ) : null}
                              </ul>
                              {block.cascadedSequenceIds.length > 0 ? (
                                <p className="m-0 mt-1 text-[10px] text-muted-foreground">
                                  Prérequis de route :{" "}
                                  {block.cascadedNames.slice(0, 4).join(", ")}
                                  {block.cascadedNames.length > 4
                                    ? ` +${block.cascadedNames.length - 4}`
                                    : ""}
                                </p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                        {validationPlan.outsideQuestNames.length > 0 ? (
                          <p className="m-0 text-[10px] text-muted-foreground">
                            {validationPlan.outsideQuestNames.length} quête
                            {validationPlan.outsideQuestNames.length > 1 ? "s" : ""} hors guide ne
                            peu{validationPlan.outsideQuestNames.length > 1 ? "vent" : "t"} pas être
                            validée{validationPlan.outsideQuestNames.length > 1 ? "s" : ""} ici :{" "}
                            {validationPlan.outsideQuestNames.slice(0, 5).join(", ")}
                            {validationPlan.outsideQuestNames.length > 5 ? "…" : ""}
                          </p>
                        ) : null}
                        {validationPlan.outsideQuestNames.length > 5 ? (
                          <details className="mt-1 text-[10px] text-muted-foreground">
                            <summary className="cursor-pointer font-semibold text-foreground/80 hover:text-foreground">
                              Voir les {validationPlan.outsideQuestNames.length} quêtes hors guide
                            </summary>
                            <p className="m-0 mt-1">{validationPlan.outsideQuestNames.join(", ")}</p>
                          </details>
                        ) : null}
                        {validationPlan.possessionNames.length > 0 ? (
                          <p className="m-0 text-[10px] text-muted-foreground">
                            Les {validationPlan.possessionNames.length} objet
                            {validationPlan.possessionNames.length > 1 ? "s" : ""} à posséder
                            (hors ressources de quête) restent à obtenir : le guide ne les valide
                            pas. Les objets des succès prérequis sont dans leur propre carte.
                          </p>
                        ) : null}
                        {validationPlan.coveredPossessionCount > 0 ? (
                          <p className="m-0 text-[10px] text-muted-foreground">
                            {validationPlan.coveredPossessionCount} objet
                            {validationPlan.coveredPossessionCount > 1 ? "s" : ""} requis{" "}
                            {validationPlan.coveredPossessionCount > 1
                              ? "sont déjà des ressources"
                              : "est déjà une ressource"}{" "}
                            de quête : pas de doublon,{" "}
                            {validationPlan.coveredPossessionCount > 1 ? "ils restent" : "il reste"}{" "}
                            dans le détail de{" "}
                            {validationPlan.coveredPossessionCount > 1 ? "leur quête" : "sa quête"}.
                          </p>
                        ) : null}
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => void runValidation()}
                            disabled={validating || validationPlan.targetCount === 0}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-[4px] border border-success/50 bg-success/15 px-2.5 py-1.5 text-[12px] font-semibold text-success transition-colors hover:bg-success/25 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {validating ? "Validation…" : "Confirmer"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirming(false)}
                            disabled={validating}
                            className="inline-flex cursor-pointer items-center rounded-[4px] border border-border px-2.5 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-surface hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                ) : null}

                {rows.length > 0 ? (
                  <section>
                    <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                      <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Quêtes du succès
                      </p>
                      <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                        {done} / {rows.length}
                      </span>
                    </div>
                    <p className="m-0 mb-1.5 px-1 text-[11px] leading-snug text-muted-foreground">
                      Quêtes qui composent directement ce succès. Clique une quête du guide pour y
                      aller ; une quête « Hors guide » n&apos;est pas suivie dans ce guide.
                    </p>
                    <SuccessQuestRowList
                      rows={rows}
                      sequenceIcons={sequenceIcons}
                      onGoToQuest={onGoToQuest}
                      onClose={onClose}
                    />
                  </section>
                ) : null}

                {dataDate ? (
                  <p className="m-0 px-1 text-[10px] text-muted-foreground">
                    Données DofusDB · {dataDate}
                  </p>
                ) : null}
              </div>

              {hasPrerequisites ? (
                <div className="min-w-0 space-y-3">
                  <section>
                    <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                      <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Succès prérequis
                      </p>
                      <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                        {prerequisitesDone} / {prerequisites.length}
                      </span>
                    </div>
                    <p className="m-0 mb-1.5 px-1 text-[11px] leading-snug text-muted-foreground">
                      Succès du jeu à débloquer avant celui-ci — ce ne sont pas des quêtes du guide.
                      Chaque carte montre les quêtes qu&apos;il contient ; déplie les succès imbriqués
                      pour voir leurs quêtes.
                    </p>
                    <ul className="space-y-1.5">
                      {prerequisites.map((prereq) => {
                        const prereqEvaluation = evaluations.get(prereq.id);
                        if (!prereqEvaluation) {
                          return (
                            <li
                              key={prereq.id}
                              className="flex items-center gap-2 rounded-[5px] border border-border bg-surface px-2.5 py-2 text-[12px]"
                            >
                              <span className="min-w-0 flex-1 truncate">{prereq.name}</span>
                              <span
                                className={cn(
                                  "shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[9px] font-semibold",
                                  successBadgeTone(prereq.state)
                                )}
                              >
                                {successStateLabel(prereq.state)}
                              </span>
                            </li>
                          );
                        }
                        return (
                          <li key={prereq.id}>
                            <SuccessPrerequisiteTree
                              evaluation={prereqEvaluation}
                              evaluations={evaluations}
                              possessionsBySuccess={possessionsBySuccess}
                              sequenceIcons={sequenceIcons}
                              iconSrc={iconSrc}
                              onGoToQuest={onGoToQuest}
                              onClose={onClose}
                              ancestors={new Set([entry.id])}
                              depth={0}
                            />
                          </li>
                        );
                      })}
                    </ul>
                    {evaluation &&
                    (evaluation.outsideGuideQuestIds.length > 0 ||
                      evaluation.outsideGuideSuccessIds.length > 0) ? (
                      <p className="m-0 mt-1.5 px-1 text-[10px] text-muted-foreground">
                        Certains prérequis sont hors guide : le succès reste non vérifiable.
                      </p>
                    ) : null}
                  </section>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
      {itemsOpen && possessions && possessions.items.length > 0 ? (
        <ItemsModal
          successName={success.name}
          items={possessions.items}
          onClose={() => setItemsOpen(false)}
        />
      ) : null}
    </div>
  );
}

export function SuccessChip({
  successes,
  quests,
  milestones = [],
  validation,
  onGoToQuest,
  className,
  compact = false,
  iconSrc = "/assets/icons/icone-succes.png",
}: {
  successes: RushSuccessRef[];
  quests: RushGuideQuestRef[];
  /** Blocs du guide : indispensables à l'aperçu de la cascade. */
  milestones?: RushMilestone[];
  /** Contexte d'écriture ; absent ⇒ lecture seule (guide public, invité). */
  validation?: SuccessValidationContext;
  /** Saut + surbrillance fournis par la surface (dashboard, overlay, public). */
  onGoToQuest?: (sequenceId: string) => void;
  className?: string;
  /** Dashboard : icône seule, le nom complet reste en infobulle. */
  compact?: boolean;
  /** Icône de succès partagée par la pastille et la fiche (trophée). */
  iconSrc?: string;
}) {
  const [open, setOpen] = useState<RushSuccessRef | null>(null);
  const anchorRef = useRef<HTMLButtonElement | null>(null);
  const closeSheet = useCallback(() => setOpen(null), []);
  const daScope = daScopeProps(useDaTheme());

  if (successes.length === 0) return null;

  const first = successes[0];
  const label = successes.length > 1 ? `${successes.length} succès` : first.name;
  // ⚠️ La fiche doit sortir du contexte d'empilement de `.da-card` (`isolation:
  // isolate`) : sinon les cartes suivantes passent au-dessus et le `line-through`
  // d'une quête validée tombe sur son titre. On vise le document du bouton pour
  // que la PiP ouvre la fiche dans SA fenêtre, pas dans la page parente.
  const portalRoot =
    anchorRef.current?.ownerDocument.body ??
    (typeof document !== "undefined" ? document.body : null);

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setOpen(first);
        }}
        title={successes.map((success) => success.name).join(" · ")}
        aria-label={
          compact
            ? `Succès : ${successes.map((success) => success.name).join(", ")}`
            : undefined
        }
        className={cn(
          "inline-flex max-w-[16rem] items-center gap-1 rounded-[3px] border border-border bg-surface text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground",
          compact
            ? "border-0 bg-transparent px-1 py-0.5 hover:bg-elevated"
            : "px-1.5 py-0.5",
          className
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={iconSrc} alt="" className="h-3 w-3 shrink-0 object-contain" />
        {!compact && <span className="truncate">{label}</span>}
      </button>
      {open && portalRoot
        ? createPortal(
            <div className="da-portal" {...daScope}>
              <SuccessSheet
                success={open}
                quests={quests}
                milestones={milestones}
                validation={validation}
                onGoToQuest={onGoToQuest}
                iconSrc={iconSrc}
                onClose={closeSheet}
              />
            </div>,
            portalRoot
          )
        : null}
    </>
  );
}
