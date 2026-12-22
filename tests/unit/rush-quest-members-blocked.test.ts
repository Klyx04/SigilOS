import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Membres sur une quête (dashboard Rush) — y compris quand la quête est bloquée par
 * un prérequis. La modale liste les personnages (principal + mules) avec leur état :
 * validée, en cours ou non validée.
 */
const DASH = readFileSync(
  "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx",
  "utf8"
);

describe("membres sur une quête — y compris une quête bloquée", () => {
  it("rend la pastille membres et la modale dans la carte verrouillée", () => {
    expect(DASH).toContain("QuestCharactersCtx");
    expect(DASH).toContain("questCharactersForSeq");
    expect(DASH).toContain("<QuestMembersDialog");
    expect(DASH).toContain("RushAccountCharacters");
    expect(DASH).toContain("Membres sur cette quête");
    expect(DASH).toContain("Non validée");
    expect(DASH.split("{membersButton}").length - 1).toBeGreaterThanOrEqual(2);

    const lockedIdx = DASH.indexOf('data-state="locked"');
    expect(lockedIdx).toBeGreaterThan(-1);
    const lockedEnd = DASH.indexOf("const daState =", lockedIdx);
    expect(lockedEnd).toBeGreaterThan(lockedIdx);
    const lockedBranch = DASH.slice(lockedIdx, lockedEnd);
    expect(lockedBranch).toContain("{membersButton}");
    expect(lockedBranch).toContain("<QuestMembersDialog");
  });

  it("s'appuie sur la règle partagée (personnages + mules, progression et repères)", () => {
    expect(DASH).toContain("buildRushQuestCharacters");
    expect(DASH).toContain("questCharactersForSequence");
    const lib = readFileSync("src/lib/rush-dofus-progress.ts", "utf8");
    expect(lib).toContain("raw.isCompleted");
    expect(lib).toContain("raw.completedSteps");
    expect(lib).toContain("excludeLegacyProfilesForViewer");
    expect(lib).toContain("doneSeqIds");
    expect(lib).toContain("currentSeqIds");
  });
});
