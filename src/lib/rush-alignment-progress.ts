/**
 * Rush Sylvestre — **progression d'alignement par personnage** (règle pure).
 *
 * Source unique pour :
 *  · les rangs « Ali N » d'une cité (les variantes exclusives `choice_group` comptent
 *    pour **une seule** étape, les `alignment_variant` sont hors série) ;
 *  · les rangs d'Ordre (palier 20/40/60/80/100) ;
 *  · la position déduite des **quêtes réellement validées** : plus haut rang validé,
 *    prochaine quête, trous éventuels.
 *
 * Aucun accès base ni DOM : l'appelant fournit le guide (brut, non filtré par la route)
 * et l'ensemble des ids de séquences validées du personnage.
 */

import { ORDERS } from "@/lib/dofus-assets";
import { getChoiceGroup, choiceGroupMetaForGroup } from "@/lib/rush-choice-groups";
import { hasRushAlignmentVariantTag } from "@/lib/rush-alignment-variant";
import { RUSH_CAMP_TARGETS, RUSH_ORDER_LEVELS } from "@/lib/rush-branches";
import { normalizeOrderCode } from "@/lib/rush-order-codes";
import { normalizeAlignmentCamp, type RushAlignmentCamp } from "@/lib/rush-route";
import type { RushMilestone, RushSequence } from "@/types/rush-guide-types";

export type RushAlignmentIndexStep = {
  /** Rang 1..N de la cité (ou 1..5 pour un Ordre). */
  rank: number;
  /** Libellé prêt à afficher : « Ali 12 » / « Rang 2 ». */
  label: string;
  /** Libellé de la quête (première variante pour une étape à choix). */
  name: string;
  /** Toutes les séquences qui satisfont l'étape (choix exclusif : 1 seule). */
  sequenceIds: string[];
  /** Séquence à ouvrir pour le saut dans le guide. */
  primarySequenceId: string;
  milestoneId: string;
  blockTitle: string;
  chapter: number;
  chapterLabel: string;
  isChoiceGroup: boolean;
  variantNames?: string[];
  choiceLabel?: string | null;
};

export type RushAlignmentOrderIndex = {
  orderId: string;
  orderName: string;
  orderIcon?: string | null;
  steps: RushAlignmentIndexStep[];
};

export type RushAlignmentCampIndex = {
  camp: RushAlignmentCamp;
  label: string;
  target: number;
  steps: RushAlignmentIndexStep[];
  orders: RushAlignmentOrderIndex[];
};

export type RushAlignmentIndex = {
  camps: Record<RushAlignmentCamp, RushAlignmentCampIndex>;
  /** Table inverse `sequenceId → étape de cité` (badges, résumés). */
  cityBySequenceId: Map<string, { camp: RushAlignmentCamp; step: RushAlignmentIndexStep }>;
};

export type RushAlignmentProgressSummary = {
  camp: RushAlignmentCamp | null;
  campSource: "declared" | "inferred" | "none";
  campLabel: string | null;
  target: number;
  lastDoneRank: number | null;
  validatedCount: number;
  gaps: number[];
  lastDoneStep: RushAlignmentIndexStep | null;
  current: RushAlignmentIndexStep | null;
  cityDone: boolean;
  order: RushAlignmentOrderProgress | null;
};

export type RushAlignmentOrderProgress = {
  orderId: string;
  orderName: string;
  orderIcon?: string | null;
  doneRanks: number[];
  lastDoneRank: number | null;
  gaps: number[];
  current: RushAlignmentIndexStep | null;
  done: boolean;
};

const CAMPS: readonly RushAlignmentCamp[] = ["bontarien", "brakmarien"];
const CAMP_LABELS: Record<RushAlignmentCamp, string> = {
  bontarien: "Bontarien",
  brakmarien: "Brâkmarien",
};

type Entry = { milestone: RushMilestone; seq: RushSequence };

function sortEntries(a: Entry, b: Entry): number {
  return (
    (a.milestone.order ?? 0) - (b.milestone.order ?? 0) ||
    (a.seq.order ?? 0) - (b.seq.order ?? 0) ||
    (a.seq.subGuideName || "").localeCompare(b.seq.subGuideName || "", "fr") ||
    a.seq.id.localeCompare(b.seq.id)
  );
}

function stepFromEntries(
  rank: number,
  entries: readonly Entry[],
  options: { kind: "cite" | "ordre"; choiceLabel?: string | null } = { kind: "cite" }
): RushAlignmentIndexStep {
  const first = entries[0];
  const isChoiceGroup = options.kind === "cite" && entries.length > 1;
  const variantNames = isChoiceGroup
    ? entries.map((entry) => entry.seq.subGuideName || entry.seq.subGuideRef || "Quête")
    : undefined;
  const label = options.kind === "cite" ? `Ali ${rank}` : `Rang ${rank}`;
  return {
    rank,
    label,
    name: first.seq.subGuideName || first.seq.subGuideRef || "Quête",
    sequenceIds: entries.map((entry) => entry.seq.id),
    primarySequenceId: first.seq.id,
    milestoneId: first.milestone.id,
    blockTitle: first.milestone.title,
    chapter: first.milestone.chapter,
    chapterLabel: first.milestone.chapterLabel,
    isChoiceGroup,
    ...(variantNames ? { variantNames } : {}),
    ...(options.choiceLabel ? { choiceLabel: options.choiceLabel } : {}),
  };
}

function hasKnownOrderCode(seq: RushSequence): string | null {
  const raw = (seq.alignOrderCode ?? "").trim();
  if (!raw) return null;
  return normalizeOrderCode(raw) ?? raw.toLowerCase();
}

/**
 * Construit l'index complet des cités et des Ordres depuis le guide **brut**.
 */
export function buildRushAlignmentIndex(
  milestones: readonly RushMilestone[]
): RushAlignmentIndex {
  const cityEntries: Record<RushAlignmentCamp, Entry[]> = { bontarien: [], brakmarien: [] };
  const orderEntries: Record<RushAlignmentCamp, Entry[]> = { bontarien: [], brakmarien: [] };

  for (const milestone of milestones) {
    for (const seq of milestone.sequences ?? []) {
      const rawCamp = (seq.alignReq ?? "").trim();
      if (!rawCamp) continue;
      if (hasRushAlignmentVariantTag(seq)) continue;
      const camp = normalizeAlignmentCamp(rawCamp);
      if (!camp) continue; // fail-closed : jamais rattachée d'office
      if (hasKnownOrderCode(seq)) orderEntries[camp].push({ milestone, seq });
      else cityEntries[camp].push({ milestone, seq });
    }
  }

  const camps = {} as Record<RushAlignmentCamp, RushAlignmentCampIndex>;
  const cityBySequenceId = new Map<
    string,
    { camp: RushAlignmentCamp; step: RushAlignmentIndexStep }
  >();

  for (const camp of CAMPS) {
    const sortedCity = [...cityEntries[camp]].sort(sortEntries);
    const steps: RushAlignmentIndexStep[] = [];

    for (let index = 0; index < sortedCity.length; ) {
      const entry = sortedCity[index];
      const group = getChoiceGroup(entry.seq);
      if (group) {
        const members: Entry[] = [];
        while (index < sortedCity.length) {
          const candidate = sortedCity[index];
          if (
            candidate.milestone.id !== entry.milestone.id ||
            getChoiceGroup(candidate.seq) !== group
          ) {
            break;
          }
          members.push(candidate);
          index += 1;
        }
        const meta = choiceGroupMetaForGroup(
          members.map((member) => member.seq),
          group
        );
        const step = stepFromEntries(steps.length + 1, members, {
          kind: "cite",
          choiceLabel: meta.label,
        });
        steps.push(step);
        for (const member of members) {
          cityBySequenceId.set(member.seq.id, { camp, step });
        }
        continue;
      }
      const step = stepFromEntries(steps.length + 1, [entry], { kind: "cite" });
      steps.push(step);
      cityBySequenceId.set(entry.seq.id, { camp, step });
      index += 1;
    }

    const catalog = ((ORDERS as unknown as Record<
      string,
      Array<{ id: string; name: string; icon?: string }>
    >)[camp] ?? []);
    const byOrder = new Map<string, Entry[]>();
    for (const entry of [...orderEntries[camp]].sort(sortEntries)) {
      const code = hasKnownOrderCode(entry.seq);
      if (!code) continue;
      const list = byOrder.get(code) ?? [];
      list.push(entry);
      byOrder.set(code, list);
    }

    const campaignsOrders: RushAlignmentOrderIndex[] = [];
    for (const order of catalog) {
      const canonical = normalizeOrderCode(order.id) ?? order.id.toLowerCase();
      const mine = byOrder.get(canonical) ?? [];
      const stepsByLevel = new Map<number, Entry[]>();
      for (const entry of mine) {
        const level = Number(entry.seq.alignLevelReq ?? 0);
        if (!(RUSH_ORDER_LEVELS as readonly number[]).includes(level)) continue;
        const list = stepsByLevel.get(level) ?? [];
        list.push(entry);
        stepsByLevel.set(level, list);
      }
      const orderSteps: RushAlignmentIndexStep[] = [];
      RUSH_ORDER_LEVELS.forEach((level, idx) => {
        const list = stepsByLevel.get(level) ?? [];
        if (list.length === 0) return;
        orderSteps.push(
          stepFromEntries(idx + 1, list, { kind: "ordre" })
        );
      });
      campaignsOrders.push({
        orderId: order.id,
        orderName: order.name,
        orderIcon: order.icon ?? null,
        steps: orderSteps,
      });
    }

    camps[camp] = {
      camp,
      label: CAMP_LABELS[camp],
      target: RUSH_CAMP_TARGETS[camp],
      steps,
      orders: campaignsOrders,
    };
  }

  return { camps, cityBySequenceId };
}

function campProgress(
  campIndex: RushAlignmentCampIndex,
  completed: ReadonlySet<string>
) {
  const doneRanks: number[] = [];
  for (const step of campIndex.steps) {
    if (step.sequenceIds.some((id) => completed.has(id))) doneRanks.push(step.rank);
  }
  const doneSet = new Set(doneRanks);
  const lastDoneRank = doneRanks.length > 0 ? Math.max(...doneRanks) : null;
  const lastDoneStep =
    lastDoneRank !== null
      ? campIndex.steps.find((step) => step.rank === lastDoneRank) ?? null
      : null;
  const gaps =
    lastDoneRank !== null
      ? campIndex.steps
          .filter((step) => step.rank <= lastDoneRank && !doneSet.has(step.rank))
          .map((step) => step.rank)
      : [];
  const current =
    lastDoneRank !== null
      ? campIndex.steps.find((step) => step.rank === lastDoneRank + 1) ?? null
      : campIndex.steps[0] ?? null;
  return { doneRanks, lastDoneRank, lastDoneStep, gaps, current };
}

function orderProgress(
  order: RushAlignmentOrderIndex,
  completed: ReadonlySet<string>
): RushAlignmentOrderProgress {
  const doneRanks: number[] = [];
  for (const step of order.steps) {
    if (step.sequenceIds.some((id) => completed.has(id))) doneRanks.push(step.rank);
  }
  const doneSet = new Set(doneRanks);
  const lastDoneRank = doneRanks.length > 0 ? Math.max(...doneRanks) : null;
  const gaps =
    lastDoneRank !== null
      ? order.steps
          .filter((step) => step.rank <= lastDoneRank && !doneSet.has(step.rank))
          .map((step) => step.rank)
      : [];
  const current =
    lastDoneRank !== null
      ? order.steps.find((step) => step.rank === lastDoneRank + 1) ?? null
      : order.steps[0] ?? null;
  return {
    orderId: order.orderId,
    orderName: order.orderName,
    orderIcon: order.orderIcon ?? null,
    doneRanks,
    lastDoneRank,
    gaps,
    current,
    done: order.steps.length > 0 && order.steps.every((step) => doneSet.has(step.rank)),
  };
}

/**
 * Résume la position d'un personnage.
 *
 * `declaredCamp` prioritaire ; sinon la cité est déduite de la progression validée.
 * La position est le **plus haut rang validé** (les trous sont listés, jamais masqués).
 */
/**
 * Route d'alignement d'un personnage pour le filtrage des ressources multi :
 * cité/Ordre déclarés s'ils existent, sinon **déduits** des quêtes validées (cité et
 * Ordre), avec repli éventuel fourni par l'appelant (profil principal).
 */
export function resolveAlignmentRouteForProgress(
  index: RushAlignmentIndex,
  input: {
    completedSequenceIds: Iterable<string>;
    declaredCamp?: string | null;
    declaredOrder?: string | null;
  }
): { camp: RushAlignmentCamp | null; campSource: "declared" | "inferred" | "none"; order: string | null } {
  const summary = summarizeAlignmentProgress(index, input);
  const completed =
    input.completedSequenceIds instanceof Set
      ? (input.completedSequenceIds as ReadonlySet<string>)
      : new Set(input.completedSequenceIds);
  let order: string | null = normalizeOrderCode(input.declaredOrder) ? input.declaredOrder ?? null : null;
  if (!order && summary.camp) {
    const inferredOrder = index.camps[summary.camp].orders.find((candidate) =>
      candidate.steps.some((step) => step.sequenceIds.some((id) => completed.has(id)))
    );
    if (inferredOrder) order = inferredOrder.orderId;
  }
  return { camp: summary.camp, campSource: summary.campSource, order };
}

export function summarizeAlignmentProgress(
  index: RushAlignmentIndex,
  input: {
    completedSequenceIds: Iterable<string>;
    declaredCamp?: string | null;
    declaredOrder?: string | null;
  }
): RushAlignmentProgressSummary {
  const completed =
    input.completedSequenceIds instanceof Set
      ? (input.completedSequenceIds as ReadonlySet<string>)
      : new Set(input.completedSequenceIds);

  const perCamp = CAMPS.map((camp) => ({
    camp,
    stats: campProgress(index.camps[camp], completed),
  }));
  const declared = normalizeAlignmentCamp(input.declaredCamp);
  let inferred: RushAlignmentCamp | null = null;
  let bestScore = -1;
  for (const entry of perCamp) {
    const rank = entry.stats.lastDoneRank ?? 0;
    const score = rank * 1000 + entry.stats.doneRanks.length;
    if (rank > 0 && score > bestScore) {
      bestScore = score;
      inferred = entry.camp;
    }
  }
  const camp = declared ?? inferred;
  const source: RushAlignmentProgressSummary["campSource"] = declared
    ? "declared"
    : inferred
      ? "inferred"
      : "none";
  if (!camp) {
    return {
      camp: null,
      campSource: "none",
      campLabel: null,
      target: 0,
      lastDoneRank: null,
      validatedCount: 0,
      gaps: [],
      lastDoneStep: null,
      current: null,
      cityDone: false,
      order: null,
    };
  }

  const campIndex = index.camps[camp];
  const stats = campProgress(campIndex, completed);
  const wantedOrder = normalizeOrderCode(input.declaredOrder);
  const orderIndex = wantedOrder
    ? campIndex.orders.find(
        (order) => (normalizeOrderCode(order.orderId) ?? order.orderId.toLowerCase()) === wantedOrder
      ) ?? null
    : null;

  return {
    camp,
    campSource: source,
    campLabel: campIndex.label,
    target: campIndex.target,
    lastDoneRank: stats.lastDoneRank,
    validatedCount: stats.doneRanks.length,
    gaps: stats.gaps,
    lastDoneStep: stats.lastDoneStep,
    current: stats.current,
    cityDone: campIndex.target > 0 && (stats.lastDoneRank ?? 0) >= campIndex.target,
    order: orderIndex ? orderProgress(orderIndex, completed) : null,
  };
}
