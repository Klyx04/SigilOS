import { describe, expect, it } from "vitest";
import { resolveSongesClosureRewardProfileIds } from "@/lib/songes/closure-rewards";

describe("Songes — bénéficiaires des points de clôture", () => {
  it("leader : garde les participants validés hors-liste mais exclut toujours le leader", () => {
    expect(
      resolveSongesClosureRewardProfileIds({
        validatedProfileIds: ["leader", "p1", "p2", "p1", ""],
        leaderProfileId: "leader",
        staffClosure: false,
      })
    ).toEqual(["p1", "p2"]);
  });

  it("staff : borne aux membres réels de la run et exclut l'acteur (pas d'auto-prime)", () => {
    expect(
      resolveSongesClosureRewardProfileIds({
        validatedProfileIds: ["leader", "p1", "staff", "hors-run"],
        leaderProfileId: "leader",
        staffClosure: true,
        actorProfileId: "staff",
        runMemberProfileIds: ["leader", "p1", "staff"],
      })
    ).toEqual(["p1"]);
  });

  it("staff sans profil acteur résolu ne peut créditer que les membres de la run", () => {
    expect(
      resolveSongesClosureRewardProfileIds({
        validatedProfileIds: ["p1", "inconnu"],
        leaderProfileId: null,
        staffClosure: true,
        actorProfileId: null,
        runMemberProfileIds: ["p1"],
      })
    ).toEqual(["p1"]);
  });
});
