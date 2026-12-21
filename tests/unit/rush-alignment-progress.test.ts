import { describe, expect, it } from "vitest";
import {
  buildRushAlignmentIndex,
  resolveAlignmentRouteForProgress,
  summarizeAlignmentProgress,
} from "@/lib/rush-alignment-progress";
import { buildAlignmentSeries } from "@/lib/rush-alignment-series";
import type { RushMilestone, RushSequence } from "@/types/rush-guide-types";

const seq = (id: string, overrides: Partial<RushSequence> = {}): RushSequence => ({
  id,
  subGuideRef: id,
  subGuideName: id,
  isOptional: false,
  order: 0,
  ...overrides,
});

const milestone = (
  id: string,
  order: number,
  sequences: RushSequence[]
): RushMilestone => ({
  id,
  chapter: 1,
  chapterLabel: "Chapitre 1",
  title: id,
  isOptional: false,
  order,
  sequences,
});

describe("index d'alignement — cités et choix exclusifs", () => {
  it("replie un choice_group en une seule étape et exclut les variantes hors série", () => {
    const guide = [
      milestone("b1", 1, [
        seq("a", { order: 0, alignReq: "brakmarien", subGuideName: "Ali 1" }),
        seq("c1", {
          order: 1,
          alignReq: "brakmarien",
          subGuideName: "Variante 1",
          activityTags: [{ type: "choice_group", name: "55" }],
        }),
        seq("c2", {
          order: 2,
          alignReq: "brakmarien",
          subGuideName: "Variante 2",
          activityTags: [{ type: "choice_group", name: "55" }],
        }),
        seq("c3", {
          order: 3,
          alignReq: "brakmarien",
          subGuideName: "Variante 3",
          activityTags: [{ type: "choice_group", name: "55" }],
        }),
        seq("b", { order: 4, alignReq: "brakmarien", subGuideName: "Ali 3" }),
        seq("v", {
          order: 5,
          alignReq: "brakmarien",
          subGuideName: "La fatalité",
          activityTags: [{ type: "alignment_variant" }],
        }),
      ]),
    ];

    const index = buildRushAlignmentIndex(guide);
    const brak = index.camps.brakmarien;

    expect(brak.steps).toHaveLength(3);
    expect(brak.steps[1]).toMatchObject({
      rank: 2,
      label: "Ali 2",
      sequenceIds: ["c1", "c2", "c3"],
    });
    expect(brak.steps.some((step) => step.sequenceIds.includes("v"))).toBe(false);
  });

  it("mappe toutes les variantes d'un choix sur le même rang dans buildAlignmentSeries", () => {
    const guide = [
      milestone("b1", 1, [
        seq("c1", {
          order: 0,
          alignReq: "brakmarien",
          activityTags: [{ type: "choice_group", name: "55" }],
        }),
        seq("c2", {
          order: 1,
          alignReq: "brakmarien",
          activityTags: [{ type: "choice_group", name: "55" }],
        }),
        seq("next", { order: 2, alignReq: "brakmarien" }),
      ]),
    ];

    const series = buildAlignmentSeries(guide);
    expect(series.get("c1")?.rank).toBe(1);
    expect(series.get("c2")?.rank).toBe(1);
    expect(series.get("next")?.rank).toBe(2);
  });
});

describe("position d'alignement — plus haut rang validé et trous", () => {
  const guide = [
    milestone("m", 1, [
      seq("b1", { order: 0, alignReq: "bontarien", subGuideName: "Ali 1" }),
      seq("b2", { order: 1, alignReq: "bontarien", subGuideName: "Ali 2" }),
      seq("b3", { order: 2, alignReq: "bontarien", subGuideName: "Ali 3" }),
      seq("b4", { order: 3, alignReq: "bontarien", subGuideName: "Ali 4" }),
    ]),
  ];
  const index = buildRushAlignmentIndex(guide);

  it("déduit « fait jusqu'à 35, prochaine 36 » du plus haut rang validé", () => {
    const summary = summarizeAlignmentProgress(index, {
      completedSequenceIds: new Set(["b1", "b2", "b3"]),
      declaredCamp: "bontarien",
    });

    expect(summary.camp).toBe("bontarien");
    expect(summary.campSource).toBe("declared");
    expect(summary.lastDoneRank).toBe(3);
    expect(summary.current?.rank).toBe(4);
    expect(summary.current?.name).toBe("Ali 4");
    expect(summary.gaps).toEqual([]);
  });

  it("signale les trous sans bloquer la position au plus haut rang", () => {
    const summary = summarizeAlignmentProgress(index, {
      completedSequenceIds: new Set(["b1", "b3"]),
      declaredCamp: "bontarien",
    });

    expect(summary.lastDoneRank).toBe(3);
    expect(summary.current?.rank).toBe(4);
    expect(summary.gaps).toEqual([2]);
  });

  it("déduit la cité des quêtes validées quand aucune cité n'est déclarée", () => {
    const summary = summarizeAlignmentProgress(index, {
      completedSequenceIds: new Set(["b1", "b2"]),
      declaredCamp: null,
    });

    expect(summary.camp).toBe("bontarien");
    expect(summary.campSource).toBe("inferred");
  });

  it("déduit la route complète (cité + Ordre) des quêtes validées pour le multi", () => {
    const routeGuide = [
      milestone("m", 1, [
        seq("b1", { order: 0, alignReq: "bontarien", subGuideName: "Ali 1" }),
        seq("o1", {
          order: 1,
          alignReq: "bontarien",
          alignOrderCode: "coeur_vaillant",
          alignLevelReq: 20,
          subGuideName: "Rang 1",
        }),
      ]),
    ];
    const routeIndex = buildRushAlignmentIndex(routeGuide);
    const resolved = resolveAlignmentRouteForProgress(routeIndex, {
      completedSequenceIds: new Set(["b1", "o1"]),
    });
    expect(resolved.camp).toBe("bontarien");
    expect(resolved.campSource).toBe("inferred");
    expect(resolved.order).toBeTruthy();
    const declared = resolveAlignmentRouteForProgress(routeIndex, {
      completedSequenceIds: new Set(["b1"]),
      declaredCamp: "brakmarien",
      declaredOrder: "coeur_saignant",
    });
    expect(declared.camp).toBe("brakmarien");
    expect(declared.order).toBe("coeur_saignant");
  });

  it("compte une seule fois une étape à choix validée par plusieurs variantes historiques", () => {
    const choiceGuide = [
      milestone("m", 1, [
        seq("x1", {
          order: 0,
          alignReq: "bontarien",
          activityTags: [{ type: "choice_group", name: "55" }],
        }),
        seq("x2", {
          order: 1,
          alignReq: "bontarien",
          activityTags: [{ type: "choice_group", name: "55" }],
        }),
        seq("x3", { order: 2, alignReq: "bontarien" }),
      ]),
    ];
    const choiceIndex = buildRushAlignmentIndex(choiceGuide);
    const summary = summarizeAlignmentProgress(choiceIndex, {
      completedSequenceIds: new Set(["x1", "x2"]),
      declaredCamp: "bontarien",
    });

    expect(summary.lastDoneRank).toBe(1);
    expect(summary.current?.rank).toBe(2);
  });
});
