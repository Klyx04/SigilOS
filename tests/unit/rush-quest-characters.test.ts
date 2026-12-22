import { describe, expect, it } from "vitest";

import {
  buildRushQuestCharacters,
  questCharactersForSequence,
  type RushQuestCharacterRow,
} from "@/lib/rush-dofus-progress";

const MILESTONES = [
  {
    id: "ms-1",
    sequences: [{ id: "seq-a" }, { id: "seq-b" }, { id: "seq-c" }],
  },
];

const ROWS: RushQuestCharacterRow[] = [
  {
    profileId: "p1",
    milestoneId: "ms-1",
    characterSlot: "PRINCIPAL",
    userId: "u1",
    userName: "Wylan",
    isCompleted: false,
    completedSteps: ["seq-a"],
    currentStep: "seq-b",
  },
  {
    profileId: "p1",
    milestoneId: "ms-1",
    characterSlot: "MuleA",
    userId: "u1",
    userName: "Wylan",
    dofusClass: "iop",
    isCompleted: true,
    completedSteps: [],
    currentStep: "seq-c",
  },
  {
    profileId: "p2",
    milestoneId: "ms-1",
    characterSlot: "PRINCIPAL",
    userId: "u2",
    userName: "Lyphi",
    isCompleted: false,
    completedSteps: ["seq:seq-a"],
    currentStep: "seq:seq-c",
  },
];

describe("buildRushQuestCharacters — membres par personnage et mule", () => {
  it("sépare principal et mules, projette completedSteps / isCompleted / currentStep", () => {
    const characters = buildRushQuestCharacters({
      rows: ROWS,
      milestones: MILESTONES,
      viewerProfileId: "p1",
      viewerUserId: "u1",
      activeCharacterSlot: "MuleA",
    });
    expect(characters).toHaveLength(3);
    const main = characters.find((character) => character.key === "p1::PRINCIPAL");
    const mule = characters.find((character) => character.key === "p1::MuleA");
    const other = characters.find((character) => character.profileId === "p2");

    expect(main?.name).toBe("Wylan");
    expect(main?.ownerName).toBeNull();
    expect(main?.isMule).toBe(false);
    expect(main?.isViewer).toBe(false);
    expect(main?.doneSeqIds.has("seq-a")).toBe(true);
    expect(main?.currentSeqIds.has("seq-b")).toBe(true);

    expect(mule?.isMule).toBe(true);
    expect(mule?.name).toBe("MuleA");
    expect(mule?.ownerName).toBe("Wylan");
    expect(mule?.isViewer).toBe(true);
    expect(mule?.doneSeqIds.has("seq-b")).toBe(true); // bloc isCompleted = toutes ses séquences
    expect(mule?.doneSeqIds.has("seq-c")).toBe(true);

    // Préfixe `seq:` normalisé et clé d'étape legacy ignorée.
    expect(other?.doneSeqIds.has("seq-a")).toBe(true);
    expect(other?.currentSeqIds.has("seq-c")).toBe(true);
    expect(other?.isViewer).toBe(false);
  });

  it("classe les personnages en validée / en cours / non validée pour une quête", () => {
    const characters = buildRushQuestCharacters({
      rows: ROWS,
      milestones: MILESTONES,
      viewerProfileId: "p1",
      viewerUserId: "u1",
      activeCharacterSlot: "PRINCIPAL",
    });
    const forA = questCharactersForSequence(characters, "seq-a");
    expect(forA.done.map((character) => character.key).sort()).toEqual([
      "p1::MuleA",
      "p1::PRINCIPAL",
      "p2::PRINCIPAL",
    ]);
    expect(forA.here).toEqual([]);
    expect(forA.todo).toEqual([]);

    // Quête bloquée / non validée : ceux qui ne l'ont pas faite restent listés « non validée ».
    const forB = questCharactersForSequence(characters, "seq-b");
    expect(forB.done.map((character) => character.key)).toEqual(["p1::MuleA"]);
    expect(forB.here.map((character) => character.key)).toEqual(["p1::PRINCIPAL"]);
    expect(forB.todo.map((character) => character.key)).toEqual(["p2::PRINCIPAL"]);
  });

  it("ignore les clés inconnues et les profils hérités du même compte", () => {
    const characters = buildRushQuestCharacters({
      rows: [
        ...ROWS,
        {
          profileId: "legacy",
          milestoneId: "ms-1",
          userId: "u1",
          userName: "Ancien profil",
          isCompleted: false,
          completedSteps: ["seq-b"],
        },
        {
          profileId: "p3",
          milestoneId: "ms-1",
          userId: "u3",
          userName: "Zolt",
          isCompleted: false,
          completedSteps: ["GPx-1"],
          currentStep: "GPx-2",
        },
      ],
      milestones: MILESTONES,
      viewerProfileId: "p1",
      viewerUserId: "u1",
      activeCharacterSlot: "PRINCIPAL",
    });
    expect(characters.some((character) => character.profileId === "legacy")).toBe(false);
    const zolt = characters.find((character) => character.profileId === "p3");
    expect(zolt?.doneSeqIds.size).toBe(0);
    expect(zolt?.currentSeqIds.size).toBe(0);
  });

  it("nomme la mule homonyme du principal sans la confondre", () => {
    const [main, mule] = buildRushQuestCharacters({
      rows: [
        {
          profileId: "p1",
          milestoneId: "ms-1",
          characterSlot: "PRINCIPAL",
          userName: "Wylan",
          isCompleted: false,
        },
        {
          profileId: "p1",
          milestoneId: "ms-1",
          characterSlot: "Wylan",
          userName: "Wylan",
          isCompleted: false,
        },
      ],
      milestones: MILESTONES,
    });
    expect(main.name).toBe("Wylan");
    expect(mule.name).toBe("Wylan (mule)");
    expect(mule.ownerName).toBe("Wylan");
    expect(mule.key).toBe("p1::Wylan");
  });
});
