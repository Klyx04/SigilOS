import { describe, expect, it } from "vitest";
import type { RushMilestone, RushSequence } from "@/types/rush-guide-types";
import { planPublicBlockToggle } from "@/lib/rush-public-block-toggle";

function seq(
  id: string,
  name: string,
  tags: Array<Record<string, unknown>> = [],
  extra: Partial<RushSequence> = {},
): RushSequence {
  return {
    id,
    subGuideName: name,
    subGuideRef: name,
    isOptional: false,
    order: 0,
    activityTags: tags as never,
    ...extra,
  };
}

function block(id: string, type: string, sequences: RushSequence[]): RushMilestone {
  return {
    id,
    chapter: 0,
    chapterLabel: "",
    title: id,
    isOptional: false,
    order: 0,
    type,
    sequences,
  };
}

const guide = [
  block("emeraude", "DOFUS", [
    seq("e1", "Étape Émeraude 1", [{ type: "prereq_text", name: "B1" }]),
    seq("e2", "Étape Émeraude 2"),
  ]),
  block("blocB", "QUETE_SERIE", [
    seq("b1", "B1", [{ type: "prereq_text", name: "C1" }]),
  ]),
  block("blocC", "QUETE_SERIE", [seq("c1", "C1")]),
];

describe("validation d'un bloc Rush public — parité avec l'interne", () => {
  it("valide le bloc ET cascade les prérequis des autres blocs, récursivement", () => {
    const plan = planPublicBlockToggle({
      milestones: guide,
      stepsByMilestone: new Map(),
      targetMilestoneId: "emeraude",
      completeAll: true,
    });

    expect([...(plan.stepsByMilestone.get("emeraude") ?? [])].sort()).toEqual(["e1", "e2"]);
    expect([...(plan.stepsByMilestone.get("blocB") ?? [])]).toEqual(["b1"]);
    expect([...(plan.stepsByMilestone.get("blocC") ?? [])]).toEqual(["c1"]);
    expect([...plan.completedMilestoneIds].sort()).toEqual(["blocB", "blocC", "emeraude"]);
    expect(plan.resourceUpdates.map((update) => update.sequenceId).sort()).toEqual([
      "b1",
      "c1",
      "e1",
      "e2",
    ]);
  });

  it("ne marque jamais un bloc validé sans ses quêtes (fin du 0/8 avec BLOC VALIDÉ)", () => {
    const plan = planPublicBlockToggle({
      milestones: guide,
      stepsByMilestone: new Map(),
      targetMilestoneId: "emeraude",
      completeAll: true,
    });
    for (const milestone of guide) {
      if (!plan.completedMilestoneIds.has(milestone.id)) continue;
      const steps = plan.stepsByMilestone.get(milestone.id) ?? new Set<string>();
      for (const sequence of milestone.sequences) {
        expect(steps.has(sequence.id), `${milestone.id} : ${sequence.id} manquant`).toBe(true);
      }
    }
  });

  it("respecte le sous-périmètre (bloc de quête) : seuls ses prérequis sont cascadés", () => {
    const scoped = [
      block("chapitre", "DOFUS", [
        seq("a1", "A1", [{ type: "prereq_text", name: "B1" }]),
        seq("a2", "A2", [{ type: "prereq_text", name: "C1" }]),
      ]),
      block("blocB", "QUETE_SERIE", [seq("b1", "B1")]),
      block("blocC", "QUETE_SERIE", [seq("c1", "C1")]),
    ];
    const plan = planPublicBlockToggle({
      milestones: scoped,
      stepsByMilestone: new Map(),
      targetMilestoneId: "chapitre",
      completeAll: true,
      scopeSeqIds: ["a1"],
    });

    expect([...(plan.stepsByMilestone.get("chapitre") ?? [])]).toEqual(["a1"]);
    expect([...(plan.stepsByMilestone.get("blocB") ?? [])]).toEqual(["b1"]);
    expect([...(plan.stepsByMilestone.get("blocC") ?? [])]).toEqual([]);
    expect(plan.completedMilestoneIds.has("chapitre")).toBe(false);
  });

  it("coche les donjons requis des quêtes validées (comme l'interne)", () => {
    const dungeonGuide = [
      block("donjons", "QUETE_SERIE", [
        seq("q1", "Quête donjon", [], {
          dungeons: [{ id: "d1", name: "Donjon 1" }],
        }),
      ]),
    ];
    const plan = planPublicBlockToggle({
      milestones: dungeonGuide,
      stepsByMilestone: new Map(),
      targetMilestoneId: "donjons",
      completeAll: true,
    });
    expect(plan.dungeonChecks).toEqual([{ sequenceId: "q1", dungeonKey: "d1" }]);
    expect(plan.completedMilestoneIds.has("donjons")).toBe(true);
  });

  it("dévalider un bloc retire ses quêtes et son statut sans toucher les autres blocs", () => {
    const initial = new Map<string, Set<string>>([
      ["emeraude", new Set(["e1", "e2"])],
      ["blocB", new Set(["b1"])],
    ]);
    const plan = planPublicBlockToggle({
      milestones: guide,
      stepsByMilestone: initial,
      targetMilestoneId: "emeraude",
      completeAll: false,
    });
    expect([...(plan.stepsByMilestone.get("emeraude") ?? [])]).toEqual([]);
    expect([...plan.stepsByMilestone.get("blocB") ?? []]).toEqual(["b1"]);
    expect(plan.completedMilestoneIds.has("emeraude")).toBe(false);
    expect(plan.completedMilestoneIds.has("blocB")).toBe(true);
    expect(plan.resourceUpdates).toEqual([
      { sequenceId: "e1", checked: false },
      { sequenceId: "e2", checked: false },
    ]);
    expect(plan.removedSeqIds).toEqual(["e1", "e2"]);
  });

  it("dévalider un bloc entier retire les prérequis cascadés devenus inutiles (parité interne)", () => {
    const cascadeGuide = [
      block("emeraude", "DOFUS", [
        seq("e1", "Étape Émeraude 1", [{ type: "prereq_text", name: "B1" }]),
      ]),
      // Bloc prérequis non terminé (b2 reste à faire) : b1 n'avait été coché que
      // par la cascade de e1, donc il doit repartir à zéro avec le bloc dévalidé.
      block("blocB", "QUETE_SERIE", [seq("b1", "B1"), seq("b2", "B2")]),
    ];
    const initial = new Map<string, Set<string>>([
      ["emeraude", new Set(["e1"])],
      ["blocB", new Set(["b1"])],
    ]);
    const plan = planPublicBlockToggle({
      milestones: cascadeGuide,
      stepsByMilestone: initial,
      targetMilestoneId: "emeraude",
      completeAll: false,
    });
    expect([...(plan.stepsByMilestone.get("emeraude") ?? [])]).toEqual([]);
    expect([...(plan.stepsByMilestone.get("blocB") ?? [])]).toEqual([]);
    expect(plan.completedMilestoneIds.size).toBe(0);
    expect(plan.removedSeqIds).toEqual(["e1", "b1"]);
    expect(plan.resourceUpdates).toEqual([
      { sequenceId: "e1", checked: false },
      { sequenceId: "b1", checked: false },
    ]);
  });

  it("un prérequis cascadé encore utile à un autre bloc validé est conservé", () => {
    const cascadeGuide = [
      block("blocA", "QUETE_SERIE", [
        seq("a1", "A1", [{ type: "prereq_text", name: "P1" }]),
      ]),
      block("blocB", "QUETE_SERIE", [
        seq("b1", "B1", [{ type: "prereq_text", name: "P1" }]),
      ]),
      block("prereq", "QUETE_SERIE", [seq("p1", "P1")]),
    ];
    const initial = new Map<string, Set<string>>([
      ["blocA", new Set(["a1"])],
      ["blocB", new Set(["b1"])],
      ["prereq", new Set(["p1"])],
    ]);
    const plan = planPublicBlockToggle({
      milestones: cascadeGuide,
      stepsByMilestone: initial,
      targetMilestoneId: "blocA",
      completeAll: false,
    });
    expect([...plan.stepsByMilestone.get("blocB") ?? []]).toEqual(["b1"]);
    expect([...plan.stepsByMilestone.get("prereq") ?? []]).toEqual(["p1"]);
    expect(plan.removedSeqIds).toEqual(["a1"]);
  });

  it("dévalider un sous-périmètre ne retire pas les prérequis des autres branches", () => {
    const scoped = [
      block("chapitre", "DOFUS", [
        seq("a1", "A1", [{ type: "prereq_text", name: "P1" }]),
        seq("a2", "A2", [{ type: "prereq_text", name: "P2" }]),
      ]),
      block("prereq", "QUETE_SERIE", [seq("p1", "P1"), seq("p2", "P2")]),
    ];
    const initial = new Map<string, Set<string>>([
      ["chapitre", new Set(["a1"])],
      ["prereq", new Set(["p1", "p2"])],
    ]);
    const plan = planPublicBlockToggle({
      milestones: scoped,
      stepsByMilestone: initial,
      targetMilestoneId: "chapitre",
      completeAll: false,
      scopeSeqIds: ["a1"],
    });
    expect([...plan.stepsByMilestone.get("chapitre") ?? []]).toEqual([]);
    expect([...plan.stepsByMilestone.get("prereq") ?? []]).toEqual(["p1", "p2"]);
  });
});
