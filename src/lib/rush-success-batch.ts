/**
 * **Validation batch des blocs d'un succès** — règle pure.
 *
 * « Valider les prérequis » d'un succès écrivait un `toggleMilestoneProgress` par bloc :
 * chaque appel rechargeait tout le guide, la progression et les donjons (~20 allers-retours
 * complets). Ce planificateur applique **la même sémantique** en une seule passe sur un
 * guide déjà chargé :
 *  · périmètre demandé → représentants de variantes exclusives (`choiceRepresentatives`) ;
 *  · cascade montante des prérequis (`planPrerequisiteCascade`), visible des écritures
 *    suivantes ;
 *  · coche des donjons requis (`planRequiredDungeonChecks`) ;
 *  · coche des ressources des quêtes validées (cible + cascade) ;
 *  · un seul état final par bloc touché, et les événements des blocs cibles qui viennent
 *    d'être complétés.
 *
 * Pur : aucune base, aucun réseau, aucune mutation des entrées.
 */

import { choiceRepresentatives, stepCounts } from "./rush-choice-groups";
import {
  planPrerequisiteCascade,
  type RushCascadeMilestone,
} from "./rush-prereq-cascade";
import {
  planRequiredDungeonChecks,
  type RushBlockDungeonSequence,
  type RushDungeonCheck,
} from "./rush-block-dungeons";
import { isRushSequenceBannerMarker } from "./rush-block-types";
import { resourceKeysForTags, type RushResourceTag } from "./rush-resource-checks";

export type RushBatchSequence = {
  id: string;
  subGuideName: string;
  subGuideRef: string;
  order: number;
  activityTags: unknown;
  questDbIds: number[];
  alignReq: string | null;
  alignOrderCode: string | null;
  alignLevelReq: number | null;
  dungeonId: string | null;
  dungeonIds: string[];
  dungeonOptionalIds: string[];
  dungeon: { id: string; name: string; slug: string | null; bossName: string | null } | null;
};

export type RushBatchMilestone = {
  id: string;
  title: string;
  type: string;
  sequences: RushBatchSequence[];
};

export type RushBatchGuide = {
  id: string;
  slug: string;
  milestones: RushBatchMilestone[];
};

export type RushBatchProgressEntry = {
  completedSteps: string[];
  isCompleted: boolean;
  completedAt: Date | null;
};

export type RushBatchProgress = {
  byMilestone: ReadonlyMap<
    string,
    { completedSteps: string[]; isCompleted: boolean; completedAt: Date | null }
  >;
  doneDungeonKeys: Iterable<string>;
};

export type RushBatchWrite = {
  milestoneId: string;
  scopeSequenceIds: readonly string[];
};

export type RushBatchProgressUpsert = {
  milestoneId: string;
  completedSteps: string[];
  isCompleted: boolean;
  completedAt: Date | null;
};

export type RushBatchPlan = {
  /** Un upsert par bloc touché (cible ou propriétaire d'un prérequis cascadé). */
  progressUpserts: RushBatchProgressUpsert[];
  /** Donjons requis à cocher (dédoublonnés). */
  dungeonChecks: RushDungeonCheck[];
  /** Clés de ressources à cocher (dédoublonnées). */
  resourceKeys: string[];
  /** Séquences réellement validées, rangées sous leur bloc propriétaire. */
  updates: Array<{ milestoneId: string; sequenceIds: string[] }>;
  /** Blocs cibles qui passent de non complets à complets (à annoncer). */
  completedMilestones: Array<{ milestoneId: string; title: string }>;
};

function isInfoSequence(sequence: { activityTags: unknown }): boolean {
  return (
    Array.isArray(sequence.activityTags) &&
    sequence.activityTags.some((tag) => isRushSequenceBannerMarker(tag))
  );
}

function toCascadeMilestones(guide: RushBatchGuide): RushCascadeMilestone[] {
  return guide.milestones.map((milestone) => ({
    id: milestone.id,
    type: milestone.type,
    sequences: milestone.sequences.map((sequence) => ({
      id: sequence.id,
      subGuideName: sequence.subGuideName,
      subGuideRef: sequence.subGuideRef,
      activityTags: sequence.activityTags as never,
      questDbIds: sequence.questDbIds,
      alignReq: sequence.alignReq,
      alignOrderCode: sequence.alignOrderCode,
      alignLevelReq: sequence.alignLevelReq,
    })),
  }));
}

export function planSuccessMilestoneBatch(input: {
  guide: RushBatchGuide;
  progress: RushBatchProgress;
  writes: readonly RushBatchWrite[];
  dungeonSequences: ReadonlyMap<string, RushBlockDungeonSequence>;
  now?: Date;
}): RushBatchPlan {
  const now = input.now ?? new Date();
  const { guide } = input;

  const states = new Map<string, RushBatchProgressEntry>();
  for (const [milestoneId, row] of input.progress.byMilestone) {
    states.set(milestoneId, {
      completedSteps: [...row.completedSteps],
      isCompleted: row.isCompleted,
      completedAt: row.completedAt,
    });
  }
  const completed = new Set<string>();
  for (const state of states.values()) {
    for (const id of state.completedSteps) completed.add(id);
  }
  const doneDungeonKeys = new Set(input.progress.doneDungeonKeys);

  const touched = new Set<string>();
  const applied = new Map<string, Set<string>>();
  const addApplied = (milestoneId: string, sequenceIds: readonly string[]) => {
    if (sequenceIds.length === 0) return;
    const set = applied.get(milestoneId) ?? new Set<string>();
    for (const id of sequenceIds) set.add(id);
    applied.set(milestoneId, set);
  };

  const dungeonChecksByKey = new Map<string, RushDungeonCheck>();
  const resourceKeys = new Set<string>();
  const completedMilestones: Array<{ milestoneId: string; title: string }> = [];
  const cascadeMilestones = toCascadeMilestones(guide);

  const findOwner = (sequenceId: string) =>
    guide.milestones.find((milestone) =>
      milestone.sequences.some((sequence) => sequence.id === sequenceId)
    );

  const setState = (
    milestoneId: string,
    state: RushBatchProgressEntry
  ) => {
    states.set(milestoneId, state);
    touched.add(milestoneId);
  };

  for (const write of input.writes) {
    const targetMilestone = guide.milestones.find((milestone) => milestone.id === write.milestoneId);
    if (!targetMilestone) continue;

    const targetContentSeqs = targetMilestone.sequences.filter(
      (sequence) => !isInfoSequence(sequence)
    );
    const targetContentIds = targetContentSeqs.map((sequence) => sequence.id);
    const requestedScope = new Set(write.scopeSequenceIds);
    const targetIds = targetContentIds.filter((id) => requestedScope.has(id));

    const previous = states.get(targetMilestone.id);
    const previousSteps = previous?.completedSteps ?? [];
    const wasFullCompleted = previous?.isCompleted ?? false;

    // Une étape à variantes exclusives ne valide qu'UNE variante : le choix déjà posé
    // est conservé (même règle que `toggleMilestoneProgress`).
    const checkIds = choiceRepresentatives(targetContentSeqs, targetIds, previousSteps);
    const checkIdSet = new Set(checkIds);

    const cascade = planPrerequisiteCascade({
      milestones: cascadeMilestones,
      completed,
      targetMilestoneId: targetMilestone.id,
      targetSequenceIds: checkIds,
    });

    // La coche de donjons couvre le périmètre **et** les prérequis cascadés.
    const dungeonSequenceIds = new Set([...checkIds, ...cascade.added]);
    const dungeonSequenceList = [...dungeonSequenceIds]
      .map((sequenceId) => input.dungeonSequences.get(sequenceId))
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    const dungeonChecks = planRequiredDungeonChecks(dungeonSequenceList, doneDungeonKeys);
    for (const check of dungeonChecks) {
      doneDungeonKeys.add(check.dungeonKey);
      dungeonChecksByKey.set(`${check.sequenceId}::${check.dungeonKey}`, check);
    }

    const nextSteps = [...new Set([...previousSteps, ...checkIds])];
    const nextStepSet = new Set(nextSteps);
    const fullCounts = stepCounts(targetContentSeqs, nextStepSet);
    const fullCompleted = fullCounts.total > 0 && fullCounts.done === fullCounts.total;
    const completedAt = fullCompleted ? (previous?.completedAt ?? now) : null;
    setState(targetMilestone.id, {
      completedSteps: nextSteps,
      isCompleted: fullCompleted,
      completedAt,
    });
    for (const id of checkIds) completed.add(id);
    addApplied(targetMilestone.id, checkIds);
    if (fullCompleted && !wasFullCompleted) {
      completedMilestones.push({
        milestoneId: targetMilestone.id,
        title: targetMilestone.title || "Jalon",
      });
    }

    // Cascade inter-blocs : un prérequis ajouté appartient à son bloc propriétaire.
    const addedByOwner = new Map<string, string[]>();
    for (const sequenceId of cascade.added) {
      const owner = findOwner(sequenceId);
      if (!owner || owner.id === targetMilestone.id) continue;
      const list = addedByOwner.get(owner.id) ?? [];
      list.push(sequenceId);
      addedByOwner.set(owner.id, list);
    }
    for (const [ownerId, added] of addedByOwner) {
      const owner = guide.milestones.find((milestone) => milestone.id === ownerId);
      if (!owner) continue;
      const ownerPrevious = states.get(ownerId);
      const steps = [...new Set([...(ownerPrevious?.completedSteps ?? []), ...added])];
      const ownerContentSeqs = owner.sequences.filter((sequence) => !isInfoSequence(sequence));
      const allDone =
        ownerContentSeqs.length > 0 &&
        ownerContentSeqs.every((sequence) => steps.includes(sequence.id));
      const isCompleted = (ownerPrevious?.isCompleted ?? false) || allDone;
      const ownerCompletedAt = isCompleted ? (ownerPrevious?.completedAt ?? now) : null;
      setState(ownerId, {
        completedSteps: steps,
        isCompleted,
        completedAt: ownerCompletedAt,
      });
      for (const id of added) completed.add(id);
      addApplied(ownerId, added);
    }

    // Ressources : cibles validées + séquences ajoutées par la cascade.
    const cascadeAddedSet = new Set(cascade.added);
    const resourceSequences = [
      ...targetMilestone.sequences.filter((sequence) => checkIdSet.has(sequence.id)),
      ...guide.milestones
        .flatMap((milestone) => milestone.sequences)
        .filter((sequence) => cascadeAddedSet.has(sequence.id)),
    ];
    for (const sequence of resourceSequences) {
      for (const key of resourceKeysForTags(sequence.activityTags as RushResourceTag[] | null)) {
        resourceKeys.add(key);
      }
    }
  }

  const progressUpserts: RushBatchProgressUpsert[] = [...touched]
    .map((milestoneId) => {
      const state = states.get(milestoneId);
      if (!state) return null;
      return {
        milestoneId,
        completedSteps: state.completedSteps,
        isCompleted: state.isCompleted,
        completedAt: state.completedAt,
      };
    })
    .filter((entry): entry is RushBatchProgressUpsert => entry !== null);

  return {
    progressUpserts,
    dungeonChecks: [...dungeonChecksByKey.values()],
    resourceKeys: [...resourceKeys],
    updates: [...applied].map(([milestoneId, sequenceIds]) => ({
      milestoneId,
      sequenceIds: [...sequenceIds],
    })),
    completedMilestones,
  };
}
