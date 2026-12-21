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
    expect(modal).toContain("(isCreator || isAdmin || canManage)");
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

describe("inscriptions pendant la création — les trois surfaces", () => {
  const picker = read("src/components/shared/member-multi-picker.tsx");

  it("le sélecteur multi-membres est un combobox recherchable DA avec choix de classe icôné", () => {
    expect(picker).toContain("MemberMultiPicker");
    expect(picker).toContain("MemberCombobox");
    expect(picker).not.toContain("<select");
    expect(picker).toContain('role="radiogroup"');
    expect(picker).toContain("ClassIcon");
    expect(picker).toContain("min-h-11");
    expect(picker).toContain("min-w-0");
    expect(picker).not.toMatch(/w-\[\d+px\]/);
  });

  it("le combobox partagé offre un vrai champ de recherche dans une surface DA (pas de select natif)", () => {
    const combobox = read("src/components/shared/member-combobox.tsx");
    expect(combobox).toContain("MemberCombobox");
    expect(combobox).toContain("CommandInput");
    expect(combobox).toContain("Rechercher un pseudo");
    expect(combobox).toContain("PopoverContent");
    expect(combobox).toContain("--radix-popover-trigger-width");
    expect(combobox).toContain("bg-elevated");
    expect(combobox).toContain("min-h-11");
    expect(combobox).not.toContain("<select");
  });

  it("l'ajout sur un post existant utilise le combobox recherchable et le choix de classe icôné", () => {
    const quickAdd = read("src/components/shared/quick-add-member.tsx");
    expect(quickAdd).toContain("MemberCombobox");
    expect(quickAdd).not.toContain("<select");
    expect(quickAdd).toContain('role="radiogroup"');
    expect(quickAdd).toContain("ClassIcon");
    expect(quickAdd).toContain("selectedClasses.length > 1");
  });

  it("Donjons & Quêtes : création simple et multi-donjons pré-inscrivent les membres", () => {
    const create = read("src/components/dungeon-finder/DjPostCreateModal.tsx");
    expect(create).toContain("MemberMultiPicker");
    expect(create).toContain("presetMemberProfileIds");
    expect(create).toContain("presetMemberClasses");
    expect(create).toContain("getDjGuildMembersForClose(guildId)");
    expect(create).toContain("memberProfileIds: presetMemberProfileIds");
    expect(create).toContain("memberClasses: presetMemberClasses");
    expect(create).toContain("memberProfileIds: s.memberProfileIds ?? []");
    expect(create).toContain("memberClasses: s.memberClasses ?? {}");
    const multi = read("src/components/dungeon-finder/DjMultiDungeonModal.tsx");
    expect(multi).toContain("MemberMultiPicker");
    expect(multi).toContain("memberProfileIds");
    const actions = read("src/server/actions/dungeon-finder-actions.ts");
    expect(actions).toContain("loadDjPresetProfiles");
    expect(actions).toContain("planDjPresetParticipants(");
  });

  it("Calendrier : la création d'événement/raid propose le sélecteur", () => {
    const form = read("src/components/calendar/event-form.tsx");
    expect(form).toContain("MemberMultiPicker");
    expect(form).toContain("presetMemberProfileIds");
    expect(form).toContain("presetMemberClasses");
    expect(form).toContain("getCalendarGuildMembersForRegistration(guildId)");
    expect(form).toContain("memberProfileIds: presetMemberProfileIds, memberClasses: presetMemberClasses");
    const actions = read("src/server/actions/calendar-actions.ts");
    expect(actions).toContain("presetMembers");
    expect(actions).toContain("isReserve ? \"RESERVE\" : \"REGISTERED\"");
  });

  it("Songes : la création de run propose le sélecteur", () => {
    const create = read("src/components/songes/CreateRunButton.tsx");
    expect(create).toContain("MemberMultiPicker");
    expect(create).toContain("presetMemberProfileIds");
    expect(create).toContain("presetMemberClasses");
    expect(create).toContain("getSongesGuildMembersForClose(guildId)");
    expect(create).toContain("memberProfileIds: presetMemberProfileIds");
    expect(create).toContain("memberClasses: presetMemberClasses");
    const actions = read("src/server/actions/songes/dream-run-actions.ts");
    expect(actions).toContain("presetMembers");
    expect(actions).toContain("dreamWaitlist.create");
  });
});
