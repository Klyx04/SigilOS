import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

describe("inscriptions par le créateur — branchement des trois surfaces", () => {
  it("Donjons & Quêtes : le créateur/admin voit le sélecteur et appelle l'action gardée", () => {
    const modal = read("src/components/dungeon-finder/DjPostDetailModal.tsx");
    expect(modal).toContain("QuickAddMember");
    expect(modal).toContain("addDjParticipantByCreator(");
    expect(modal).toContain("isJoinablePost && (isOwner || isAdmin)");
    const actions = read("src/server/actions/dungeon-finder-actions.ts");
    expect(actions).toContain("export async function addDjParticipantByCreator");
    expect(actions).toContain("dj-creator-add:");
    expect(actions).toContain("resolveDjJoinCapacity(");
    expect(actions).toContain("syncDjMirror(guildId, postId)");
    expect(actions).toContain("updateDjDiscordEmbed(guildId, postId)");
  });

  it("Calendrier : créateur ou gestionnaire (capitaine seul en raid) appelle l'action gardée", () => {
    const modal = read("src/components/calendar/event-detail-modal.tsx");
    expect(modal).toContain("QuickAddMember");
    expect(modal).toContain("registerMemberByOrganizer(");
    expect(modal).toContain("isRaid ? isCreator : (isCreator || isAdmin || canManage)");
    const actions = read("src/server/actions/calendar-actions.ts");
    expect(actions).toContain("export async function registerMemberByOrganizer");
    expect(actions).toContain("event-organizer-add:");
    expect(actions).toContain("processRegistration(");
    expect(actions).toContain("isReadonlyMirror(guildId, eventId)");
  });

  it("Songes : leader ou admin voit le sélecteur et appelle l'action gardée", () => {
    const card = read("src/components/songes/RunCard.tsx");
    expect(card).toContain("QuickAddMember");
    expect(card).toContain("addDreamRunMemberByLeader(");
    expect(card).toContain('run.status === "RECRUITING"');
    const actions = read("src/server/actions/songes/dream-run-actions.ts");
    expect(actions).toContain("export async function addDreamRunMemberByLeader");
    expect(actions).toContain("dream-organizer-add:");
    expect(actions).toContain("updateDiscordRunEmbed(ctx.guildId, runId)");
    expect(actions).toContain("syncSongesMirror(guildId, runId)");
  });

  it("le sélecteur partagé reste responsive (largeur fluide, cible 44 px, min-w-0)", () => {
    const source = read("src/components/shared/quick-add-member.tsx");
    expect(source).toContain("min-h-11");
    expect(source).toContain("w-full");
    expect(source).toContain("min-w-0");
    expect(source).not.toMatch(/w-\[\d+px\]/);
  });
});
