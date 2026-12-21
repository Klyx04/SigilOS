/**
 * Rush Sylvestre — **séries d'alignement numérotées** (règle pure).
 *
 * Demande du 18/11/2026 : les quêtes de cité s'affichent « Ali 1 → Ali 100 » côté
 * Bontarien et « Ali 1 → Ali 102 » côté Brâkmarien, les deux séries **séparées** ;
 * les quêtes d'Ordre sont numérotées par **rang** (1 → 5) et regroupées par Ordre.
 *
 * ⚠️ Le rang n'est **jamais écrit dans `subGuideName`** : les prérequis sont résolus
 * **par nom** (`resolvePrereqTag`) — préfixer le nom casserait silencieusement tous
 * les verrous `prereq_text`. C'est donc une valeur **dérivée**, recalculée à
 * l'affichage, et jamais persistée.
 *
 * La série elle-même n'est pas recalculée ici : `buildRushBranches` fait autorité
 * (ordre du guide = bloc puis ordre interne, Ordres exclus de la série de cité).
 */

import { buildRushAlignmentIndex } from "@/lib/rush-alignment-progress";
import { normalizeAlignmentCamp, type RushAlignmentCamp } from "@/lib/rush-route";
import type { RushMilestone } from "@/types/rush-guide-types";

export const RUSH_ALIGNMENT_CAMP_LABELS: Record<RushAlignmentCamp, string> = {
  bontarien: "Bontarien",
  brakmarien: "Brâkmarien",
};

export type RushAlignmentSeries = {
  kind: "cite" | "ordre";
  camp: RushAlignmentCamp;
  /** Rang 1..100/102 pour une cité, 1..5 pour un Ordre. */
  rank: number;
  /** Libellé court, prêt à afficher : « Ali 12 » ou « Rang 2 ». */
  label: string;
  /** Nom de l'Ordre (`Cœur Vaillant`…), `null` pour une quête de cité. */
  orderName?: string | null;
};

export type RushAlignmentSeriesMap = Map<string, RushAlignmentSeries>;

/**
 * Nom d'Ordre **court** pour l'en-tête : le catalogue porte « Ordre du Cœur
 * Vaillant », on n'en garde que « Cœur Vaillant » (l'en-tête dit déjà la cité).
 * La clé de groupe, elle, garde le nom complet — c'est la valeur du catalogue.
 */
function shortOrderName(name: string): string {
  const short = name
    .replace(/^Ordre\s+(?:du\s+|de\s+la\s+|des\s+|de\s+|d['’])?/i, "")
    .trim();
  return short || name;
}

/**
 * Construit la table `seqId → série` de **tout** le guide.
 *
 * Le calcul se fait sur la liste complète (avant filtrage de route) : un rang est
 * une propriété du guide, pas du choix du joueur — filtrer une cité ne doit pas
 * renuméroter l'autre.
 */
export function buildAlignmentSeries(
  milestones: readonly RushMilestone[]
): RushAlignmentSeriesMap {
  const index = buildRushAlignmentIndex(milestones);
  const series: RushAlignmentSeriesMap = new Map();

  for (const camp of ["bontarien", "brakmarien"] as const) {
    const campIndex = index.camps[camp];
    // Étage 1 — cités : une étape = un rang ; une étape à choix regroupe ses variantes.
    for (const step of campIndex.steps) {
      for (const seqId of step.sequenceIds) {
        series.set(seqId, {
          kind: "cite",
          camp,
          rank: step.rank,
          label: step.label,
          orderName: null,
        });
      }
    }

    // Étage 2 — Ordres : rang = palier (20 → 1 … 100 → 5), jamais la position.
    for (const order of campIndex.orders) {
      for (const step of order.steps) {
        for (const seqId of step.sequenceIds) {
          series.set(seqId, {
            kind: "ordre",
            camp,
            rank: step.rank,
            label: step.label,
            orderName: order.orderName,
          });
        }
      }
    }
  }

  return series;
}

function sectionOf(entry: RushAlignmentSeries | undefined): {
  key: string;
  camp: RushAlignmentCamp | null;
  label: string | null;
} {
  if (!entry) return { key: "commun", camp: null, label: null };
  if (entry.kind === "cite") {
    return {
      key: `cite:${entry.camp}`,
      camp: entry.camp,
      label: RUSH_ALIGNMENT_CAMP_LABELS[entry.camp],
    };
  }
  return {
    key: `ordre:${entry.camp}:${entry.orderName ?? entry.rank}`,
    camp: entry.camp,
    label: entry.orderName
      ? `${RUSH_ALIGNMENT_CAMP_LABELS[entry.camp]} · ${shortOrderName(entry.orderName)}`
      : RUSH_ALIGNMENT_CAMP_LABELS[entry.camp],
  };
}

/**
 * Section d'un **groupe de séquences** (par exemple un bloc de quête du guide
 * public, qui peut mêler un encart info et une étape) : celle de la première
 * séquence reconnue. Aucune reconnue ⇒ tronc commun.
 */
export function alignmentSectionFor<T extends { id: string }>(
  sequences: readonly T[],
  series: RushAlignmentSeriesMap
): { key: string; camp: RushAlignmentCamp | null; label: string | null } {
  for (const seq of sequences) {
    const entry = series.get(seq.id);
    if (entry) return sectionOf(entry);
  }
  return sectionOf(undefined);
}

export type RushAlignmentGroup<T> = {
  /** Clé stable du groupe (`commun`, `cite:bontarien`, `ordre:brakmarien:Cœur Vaillant`). */
  key: string;
  camp: RushAlignmentCamp | null;
  /** En-tête à afficher ; `null` pour le tronc commun (aucun en-tête). */
  label: string | null;
  sequences: T[];
};

/**
 * Regroupe les séquences d'un bloc en **sections contiguës** : tronc commun,
 * puis une section par cité, puis une section par Ordre (cité + Ordre).
 *
 * L'ordre interne de chaque section est conservé ; l'ordre des sections suit la
 * première apparition dans le bloc. Un bloc qui ne mélange rien rend **un** groupe
 * (`groups.length === 1`) : l'appelant n'affiche alors aucun en-tête.
 */
export function groupByAlignmentSeries<T extends { id: string }>(
  sequences: readonly T[],
  series: RushAlignmentSeriesMap
): RushAlignmentGroup<T>[] {
  const groups = new Map<string, RushAlignmentGroup<T>>();

  for (const seq of sequences) {
    const section = sectionOf(series.get(seq.id));
    const group =
      groups.get(section.key) ?? { ...section, sequences: [] as T[] };
    group.sequences.push(seq);
    groups.set(section.key, group);
  }

  return [...groups.values()];
}

/** Camp normalisé d'une séquence, sans passer par la table (utile aux tests). */
export function alignmentCampOfSequence(seq: {
  alignReq?: string | null;
}): RushAlignmentCamp | null {
  return normalizeAlignmentCamp(seq.alignReq);
}
