import { describe, expect, it } from "vitest";
import {
  RUSH_MULTI_MAX,
  RUSH_MULTI_MIN,
  aggregateRushMultiResources,
  buildRushMultiDeclared,
  normalizeRushMulti,
  pruneRushMulti,
  readRushMulti,
  sanitizeRushMultiSlots,
  summarizeRushMultiProgress,
  switchRushMultiActive,
} from "@/lib/rush-multi";
import type { RushMilestone, RushSequence } from "@/types/rush-guide-types";

const seq = (id: string, overrides: Partial<RushSequence> = {}): RushSequence => ({
  id,
  subGuideRef: id,
  subGuideName: id,
  isOptional: false,
  order: 0,
  activityTags: [],
  ...overrides,
});

const milestone = (id: string, order: number, sequences: RushSequence[]): RushMilestone => ({
  id,
  chapter: 1,
  chapterLabel: "Chapitre 1",
  title: id,
  isOptional: false,
  order,
  sequences,
});

const item = (name: string, quantity: number, id = "1") => ({
  type: "item" as const,
  name,
  quantity,
  id,
});

describe("état rushMulti — bornes 2 à 8", () => {
  it("expose les bornes 2 et 8", () => {
    expect(RUSH_MULTI_MIN).toBe(2);
    expect(RUSH_MULTI_MAX).toBe(8);
  });

  it("refuse moins de 2 ou plus de 8 personnages et les doublons", () => {
    expect(
      normalizeRushMulti({
        guideSlug: "rush-sylvestre",
        characterSlots: ["PRINCIPAL"],
        activeSlot: "PRINCIPAL",
      })
    ).toBeNull();
    expect(
      normalizeRushMulti({
        guideSlug: "rush-sylvestre",
        characterSlots: ["PRINCIPAL", "Mule1", "Mule2", "Mule3", "Mule4", "Mule5", "Mule6", "Mule7", "Mule8"],
        activeSlot: "PRINCIPAL",
      })
    ).toBeNull();
    expect(
      normalizeRushMulti({
        guideSlug: "rush-sylvestre",
        characterSlots: ["PRINCIPAL", "PRINCIPAL"],
        activeSlot: "PRINCIPAL",
      })
    ).toBeNull();
  });

  it("normalise 2 à 8 personnages et exige un actif dans la sélection", () => {
    const ok = normalizeRushMulti({
      guideSlug: "rush-sylvestre",
      characterSlots: ["PRINCIPAL", " Mule1 "],
      activeSlot: "Mule1",
      launchedAt: "2026-12-21T10:00:00.000Z",
    });
    expect(ok).toEqual({
      guideSlug: "rush-sylvestre",
      characterSlots: ["PRINCIPAL", "Mule1"],
      activeSlot: "Mule1",
      launchedAt: "2026-12-21T10:00:00.000Z",
    });
    expect(readRushMulti({ ...ok, activeSlot: "Absent" })).toBeNull();
  });

  it("ne garde que des personnages déclarés avec une classe", () => {
    const declared = buildRushMultiDeclared({
      main: { pseudo: "Main", classe: "iop" },
      mules: [
        { pseudo: "MuleA", classe: "cra" },
        { pseudo: "MuleSansClasse", classe: null },
      ],
    });
    expect(declared.map((c) => c.slot)).toEqual(["PRINCIPAL", "MuleA"]);
    expect(declared[0]).toMatchObject({ slot: "PRINCIPAL", name: "Main", classe: "iop", isMain: true });
  });

  it("nettoie la sélection quand une mule quitte le profil et désactive sous 2", () => {
    const declared = buildRushMultiDeclared({
      main: { pseudo: "Main", classe: "iop" },
      mules: [{ pseudo: "MuleA", classe: "cra" }],
    });
    const raw = {
      guideSlug: "rush-sylvestre",
      characterSlots: ["PRINCIPAL", "MuleA", "MuleB"],
      activeSlot: "MuleB",
      launchedAt: "2026-12-21T10:00:00.000Z",
    };
    expect(pruneRushMulti(raw, declared)).toMatchObject({
      characterSlots: ["PRINCIPAL", "MuleA"],
      activeSlot: "PRINCIPAL",
    });
    expect(
      pruneRushMulti(raw, declared.filter((c) => c.slot === "PRINCIPAL"), { min: 2 })
    ).toBeNull();
  });

  it("filtre les slots candidats sur les seuls personnages déclarés avec classe, déduplique et plafonne à 8", () => {
    const declared = buildRushMultiDeclared({
      main: { pseudo: "Main", classe: "iop" },
      mules: Array.from({ length: 10 }, (_, index) => ({
        pseudo: `Mule${index + 1}`,
        classe: "cra",
      })),
    });
    const slots = sanitizeRushMultiSlots(declared, [
      "principal",
      "Inconnu",
      "Mule1",
      "Mule1",
      "Mule2",
      "Mule3",
      "Mule4",
      "Mule5",
      "Mule6",
      "Mule7",
      "Mule8",
      "Mule9",
    ]);
    expect(slots).toHaveLength(RUSH_MULTI_MAX);
    expect(slots[0]).toBe("PRINCIPAL");
    expect(slots).not.toContain("Inconnu");
    expect(new Set(slots).size).toBe(slots.length);
  });

  it("ne bascule le personnage actif que dans la sélection", () => {
    const state = normalizeRushMulti({
      guideSlug: "rush-sylvestre",
      characterSlots: ["PRINCIPAL", "Mule1"],
      activeSlot: "PRINCIPAL",
    })!;
    expect(switchRushMultiActive(state, "Mule1")?.activeSlot).toBe("Mule1");
    expect(switchRushMultiActive(state, "Mule2")).toBeNull();
  });

  it("exige une classe sur le personnage principal comme sur les mules", () => {
    const declared = buildRushMultiDeclared({
      main: { pseudo: "Main", classe: null },
      mules: [
        { pseudo: "MuleA", classe: "cra" },
        { pseudo: "MuleB", classe: "  " },
      ],
    });
    expect(declared.map((entry) => entry.slot)).toEqual(["MuleA"]);
  });
});

describe("ressources multi — somme des besoins restants par personnage", () => {
  const guide = [
    milestone("m", 1, [
      seq("q1", {
        order: 0,
        activityTags: [item("Bois", 2, "10"), item("Pierre", 1, "11")],
      }),
      seq("q2", {
        order: 1,
        alignReq: "bontarien",
        activityTags: [item("Bois", 3, "10")],
      }),
    ]),
  ];

  it("dédouble tout pour 2 personnages au même stade (×N)", () => {
    const characters = [
      { slot: "PRINCIPAL", name: "Main", classe: "iop", isMain: true, alignment: "bontarien", alignmentOrder: null, completedSequenceIds: [] },
      { slot: "Mule1", name: "Mule1", classe: "cra", isMain: false, alignment: "bontarien", alignmentOrder: null, completedSequenceIds: [] },
    ];
    const lines = aggregateRushMultiResources(guide, characters);
    const bois = lines.find((line) => line.key.includes("10") || line.name === "Bois");
    const pierre = lines.find((line) => line.name === "Pierre");
    expect(bois?.total).toBe(10); // (2 + 3) × 2
    expect(pierre?.total).toBe(2);
    expect(bois?.perCharacter.map((c) => c.count)).toEqual([5, 5]);
  });

  it("somme les besoins restants réels quand un personnage est plus avancé", () => {
    const characters = [
      { slot: "PRINCIPAL", name: "Main", classe: "iop", isMain: true, alignment: "bontarien", alignmentOrder: null, completedSequenceIds: ["q1"] },
      { slot: "Mule1", name: "Mule1", classe: "cra", isMain: false, alignment: "bontarien", alignmentOrder: null, completedSequenceIds: [] },
    ];
    const lines = aggregateRushMultiResources(guide, characters);
    const bois = lines.find((line) => line.name === "Bois");
    const pierre = lines.find((line) => line.name === "Pierre");
    expect(bois?.total).toBe(8); // Mule1 2+3, Main 3 (q1 validée)
    expect(pierre?.total).toBe(1); // seul Main a encore besoin de Pierre
  });

  it("additionne 8 personnages identiques (×8, borne haute du multi)", () => {
    const characters = Array.from({ length: RUSH_MULTI_MAX }, (_, index) => ({
      slot: index === 0 ? "PRINCIPAL" : `Mule${index}`,
      name: index === 0 ? "Main" : `Mule${index}`,
      classe: "iop",
      isMain: index === 0,
      alignment: "bontarien",
      alignmentOrder: null,
      completedSequenceIds: [],
    }));
    const lines = aggregateRushMultiResources(guide, characters);
    const pierre = lines.find((line) => line.name === "Pierre");
    expect(pierre?.total).toBe(8);
    expect(pierre?.perCharacter).toHaveLength(8);
  });

  it("suit la route propre de chaque personnage (cité)", () => {
    const multiRouteGuide = [
      milestone("m", 1, [
        seq("b", {
          order: 0,
          alignReq: "bontarien",
          activityTags: [item("Bois", 2, "10")],
        }),
        seq("k", {
          order: 1,
          alignReq: "brakmarien",
          activityTags: [item("Tissu", 3, "20")],
        }),
      ]),
    ];
    const characters = [
      {
        slot: "PRINCIPAL",
        name: "Main",
        classe: "iop",
        isMain: true,
        alignment: "bontarien",
        alignmentOrder: null,
        completedSequenceIds: [],
      },
      {
        slot: "Mule1",
        name: "Mule1",
        classe: "cra",
        isMain: false,
        alignment: "brakmarien",
        alignmentOrder: null,
        completedSequenceIds: [],
      },
    ];
    const lines = aggregateRushMultiResources(multiRouteGuide, characters);
    expect(lines.find((line) => line.name === "Bois")?.total).toBe(2);
    expect(lines.find((line) => line.name === "Tissu")?.total).toBe(3);
    expect(lines.find((line) => line.name === "Bois")?.perCharacter.map((c) => c.slot)).toEqual([
      "PRINCIPAL",
    ]);
  });

  it("agrège la progression des personnages sélectionnés", () => {
    const characters = [
      { slot: "PRINCIPAL", name: "Main", classe: "iop", isMain: true, alignment: "bontarien", alignmentOrder: null, completedSequenceIds: ["q1"] },
      { slot: "Mule1", name: "Mule1", classe: "cra", isMain: false, alignment: "bontarien", alignmentOrder: null, completedSequenceIds: [] },
    ];
    const summary = summarizeRushMultiProgress(guide, characters);
    expect(summary.totalSteps).toBeGreaterThan(0);
    expect(summary.perCharacter).toHaveLength(2);
    expect(summary.perCharacter[0].doneSteps).toBeGreaterThan(summary.perCharacter[1].doneSteps);
  });
});
