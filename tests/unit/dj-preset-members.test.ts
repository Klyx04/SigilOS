import { describe, expect, it } from "vitest";

import { planDjPresetParticipants } from "@/lib/dj-preset-members";

describe("planDjPresetParticipants — inscription à la création d'un post DJ", () => {
  it("post simple : remplit le groupe dans l'ordre puis met les suivants en file", () => {
    const plan = planDjPresetParticipants({
      post: { dungeonsJson: null, maxMembers: 3 },
      existingParticipants: [],
      targets: [
        { profileId: "p1", userId: "u1" },
        { profileId: "p2", userId: "u2" },
        { profileId: "p3", userId: "u3" },
      ],
      dungeonIndex: null,
    });
    expect(plan.entries.map((entry) => [entry.profileId, entry.status])).toEqual([
      ["p1", "ACCEPTED"],
      ["p2", "ACCEPTED"],
      ["p3", "PENDING"],
    ]);
    expect(plan.fullSimplePost).toBe(true);
    expect(plan.entries.every((entry) => entry.dungeonIndex === null)).toBe(true);
  });

  it("post multi : chaque donjon a sa propre capacité", () => {
    const post = {
      dungeonsJson: [
        { dungeonId: "a", name: "A", bossName: "A", level: 1, imageUrl: null, maxMembers: 2 },
        { dungeonId: "b", name: "B", bossName: "B", level: 1, imageUrl: null, maxMembers: 4 },
      ],
      maxMembers: 4,
    };
    const plan0 = planDjPresetParticipants({
      post,
      existingParticipants: [],
      targets: [
        { profileId: "p1", userId: "u1" },
        { profileId: "p2", userId: "u2" },
      ],
      dungeonIndex: 0,
    });
    expect(plan0.entries.map((entry) => entry.status)).toEqual(["ACCEPTED", "PENDING"]);
    expect(plan0.fullSimplePost).toBe(false);

    const plan1 = planDjPresetParticipants({
      post,
      existingParticipants: plan0.entries.map((entry) => ({
        profileId: entry.profileId,
        status: entry.status,
        dungeonIndex: entry.dungeonIndex,
      })),
      targets: [{ profileId: "p1", userId: "u1" }],
      dungeonIndex: 1,
    });
    expect(plan1.entries).toEqual([
      { profileId: "p1", userId: "u1", status: "ACCEPTED", dungeonIndex: 1 },
    ]);
  });

  it("ignore un membre déjà inscrit (créateur ou doublon)", () => {
    const plan = planDjPresetParticipants({
      post: { dungeonsJson: null, maxMembers: 4 },
      existingParticipants: [{ profileId: "p1", status: "ACCEPTED", dungeonIndex: null }],
      targets: [
        { profileId: "p1", userId: "u1" },
        { profileId: "p1", userId: "u1" },
        { profileId: "p2", userId: "u2" },
      ],
      dungeonIndex: null,
    });
    expect(plan.entries.map((entry) => entry.profileId)).toEqual(["p2"]);
  });
});
