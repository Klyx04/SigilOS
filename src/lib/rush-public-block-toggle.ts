/**
 * Validation / dévalidation d'un bloc du guide Rush PUBLIC (progression locale).
 *
 * Le guide interne a une règle serveur (`toggleMilestoneProgress`) : valider un bloc
 * est un geste de confort (aucun verrou de prérequis ni de donjon), mais il reste
 * cohérent — **cascade montante récursive des prérequis** dans les autres blocs
 * (`planPrerequisiteCascade`) + coche des donjons requis (`planRequiredDungeonChecks`).
 *
 * Le public avait sa propre boucle locale : elle filtrait les quêtes verrouillées,
 * ne cascadait rien, et marquait quand même le bloc « BLOC VALIDÉ » (0/8 quêtes).
 * Ce module est la règle pure partagée par les deux boutons publics (chapitre entier
 * et bloc de quête), pour retrouver exactement le comportement interne.
 */

import type { RushMilestone, RushSequence } from "@/types/rush-guide-types";
import { isRushNonQuestBlock } from "./rush-block-types";
import { isInfoSequence } from "./rush-guide-utils";
import {
  planPrerequisiteCascade,
  planPrerequisiteRemoval,
  type RushCascadeMilestone,
} from "./rush-prereq-cascade";
import {
  planRequiredDungeonChecks,
  type RushBlockDungeonSequence,
  type RushDungeonCheck,
} from "./rush-block-dungeons";
import { choiceRepresentatives, stepCounts } from "./rush-choice-groups";
import { doneDungeonKeysForSequence } from "./rush-dungeons";
import type { LocalDungeonStates } from "./rush-dungeon-storage";

export type PublicBlockToggleResourceUpdate = {
  sequenceId: string;
  checked: boolean;
};

export type PublicBlockTogglePlan = {
  stepsByMilestone: Map<string, Set<string>>;
  completedMilestoneIds: Set<string>;
  /** Séquences réellement basculées (pour les coches de ressources). */
  resourceUpdates: PublicBlockToggleResourceUpdate[];
  /** Donjons requis à cocher (validation de bloc uniquement). */
  dungeonChecks: RushDungeonCheck[];
  /** Quêtes retirées (dévalidation) : leurs donjons sont remis à zéro. */
  removedSeqIds: string[];
};

function toContentSequences(milestone: RushMilestone): RushSequence[] {
  return (milestone.sequences ?? []).filter((sequence) => !isInfoSequence(sequence));
}

function cascadeMilestones(milestones: readonly RushMilestone[]): RushCascadeMilestone[] {
  return milestones.map((milestone) => ({
    id: milestone.id,
    type: milestone.type ?? "QUETE_SERIE",
    sequences: (milestone.sequences ?? []).map((sequence) => ({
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

export function recomputeCompletedMilestones(
  milestones: readonly RushMilestone[],
  stepsByMilestone: ReadonlyMap<string, ReadonlySet<string>>,
): Set<string> {
  const completed = new Set<string>();
  for (const milestone of milestones) {
    if (isRushNonQuestBlock(milestone.type)) continue;
    const content = toContentSequences(milestone);
    if (content.length === 0) continue;
    const counts = stepCounts(content, stepsByMilestone.get(milestone.id) ?? new Set());
    if (counts.total > 0 && counts.done === counts.total) completed.add(milestone.id);
  }
  return completed;
}

export function planPublicBlockToggle(input: {
  milestones: readonly RushMilestone[];
  stepsByMilestone: ReadonlyMap<string, ReadonlySet<string>>;
  targetMilestoneId: string;
  completeAll: boolean;
  /** Sous-périmètre (bloc de quête) ; absent = tout le bloc. */
  scopeSeqIds?: readonly string[];
  dungeonStates?: LocalDungeonStates | null;
}): PublicBlockTogglePlan {
  const { milestones, targetMilestoneId, completeAll } = input;
  const nextSteps = new Map<string, Set<string>>();
  for (const milestone of milestones) {
    nextSteps.set(milestone.id, new Set(input.stepsByMilestone.get(milestone.id) ?? []));
  }

  const target = milestones.find((milestone) => milestone.id === targetMilestoneId);
  if (!target || isRushNonQuestBlock(target.type)) {
    return {
      stepsByMilestone: nextSteps,
      completedMilestoneIds: recomputeCompletedMilestones(milestones, nextSteps),
      resourceUpdates: [],
      dungeonChecks: [],
      removedSeqIds: [],
    };
  }

  const content = toContentSequences(target);
  const requestedScope = input.scopeSeqIds ? new Set(input.scopeSeqIds) : null;
  const scope = requestedScope ? content.filter((sequence) => requestedScope.has(sequence.id)) : content;
  const scopeIds = scope.map((sequence) => sequence.id);

  const sequenceById = new Map<string, RushSequence>();
  const ownerBySequence = new Map<string, string>();
  for (const milestone of milestones) {
    for (const sequence of milestone.sequences ?? []) {
      sequenceById.set(sequence.id, sequence);
      ownerBySequence.set(sequence.id, milestone.id);
    }
  }

  const completedBefore = new Set<string>();
  for (const steps of nextSteps.values()) {
    for (const id of steps) completedBefore.add(id);
  }

  if (completeAll) {
    // Une seule variante par groupe à choix (la déjà cochée si possible), en se
    // limitant aux étapes déjà validées DU BLOC cible — comme l'interne.
    const previousTargetSteps = nextSteps.get(targetMilestoneId) ?? new Set<string>();
    const checkIds = choiceRepresentatives(content, scopeIds, previousTargetSteps);
    const plan = planPrerequisiteCascade({
      milestones: cascadeMilestones(milestones),
      completed: completedBefore,
      targetMilestoneId,
      targetSequenceIds: checkIds,
    });
    const toCheck = [...new Set([...plan.target, ...plan.added])];

    const resourceUpdates: PublicBlockToggleResourceUpdate[] = [];
    for (const sequenceId of toCheck) {
      const ownerId = ownerBySequence.get(sequenceId);
      if (!ownerId) continue;
      const steps = nextSteps.get(ownerId) ?? new Set<string>();
      steps.add(sequenceId);
      nextSteps.set(ownerId, steps);
      resourceUpdates.push({ sequenceId, checked: true });
    }

    const dungeonEntries: RushBlockDungeonSequence[] = [];
    const doneKeys = new Set<string>();
    for (const sequenceId of toCheck) {
      const sequence = sequenceById.get(sequenceId);
      if (!sequence) continue;
      dungeonEntries.push({ id: sequenceId, sequence });
      for (const key of doneDungeonKeysForSequence(input.dungeonStates ?? {}, sequenceId)) {
        doneKeys.add(key);
      }
    }
    const dungeonChecks = planRequiredDungeonChecks(dungeonEntries, doneKeys);

    return {
      stepsByMilestone: nextSteps,
      completedMilestoneIds: recomputeCompletedMilestones(milestones, nextSteps),
      resourceUpdates,
      dungeonChecks,
      removedSeqIds: [],
    };
  }

  // Dévalidation : on retire le périmètre du bloc cible. Pour un bloc ENTIER, on
  // retire aussi les prérequis que la cascade avait ajoutés et qui ne sont plus
  // impliqués par aucun autre bloc encore validé (même règle que l'interne
  // `planPrerequisiteRemoval`). Une dévalidation de sous-périmètre (route/Ordre)
  // ne touche pas aux prérequis des autres branches.
  const completedBeforeIds = recomputeCompletedMilestones(milestones, nextSteps);
  const before = new Set(nextSteps.get(targetMilestoneId) ?? []);
  const removedSeqIds: string[] = [];
  for (const sequenceId of scopeIds) {
    if (before.has(sequenceId)) removedSeqIds.push(sequenceId);
    nextSteps.get(targetMilestoneId)?.delete(sequenceId);
  }

  if (!requestedScope) {
    const removal = planPrerequisiteRemoval({
      milestones: cascadeMilestones(milestones),
      completed: completedBefore,
      completedMilestoneIds: completedBeforeIds,
      removedMilestoneId: targetMilestoneId,
    });
    for (const sequenceId of removal.remove) {
      const ownerId = ownerBySequence.get(sequenceId);
      if (!ownerId) continue;
      const steps = nextSteps.get(ownerId);
      if (steps?.delete(sequenceId)) removedSeqIds.push(sequenceId);
    }
  }

  return {
    stepsByMilestone: nextSteps,
    completedMilestoneIds: recomputeCompletedMilestones(milestones, nextSteps),
    resourceUpdates: removedSeqIds.map((sequenceId) => ({ sequenceId, checked: false })),
    dungeonChecks: [],
    removedSeqIds,
  };
}
