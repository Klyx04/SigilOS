/**
 * RBAC de clôture staff — réutilise les permissions existantes :
 *  - `GAME_OPERATIONS` : ferme/rouvre les posts Donjons & Quêtes et les runs Songes ;
 *  - `COMMUNITY_MOD` (`canManageCalendar`) : gère/annule/clôture les événements ;
 *  - `RAID_OFFICER` (`canManageRaid`) : clôture les raids officiels.
 *
 * Aucune nouvelle permission RBAC : les flags dérivés du contexte sont verrouillés
 * par les modules, et les écrans affichent les actions au même staff que le serveur.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const codeOf = (rel: string) =>
  readFileSync(rel, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const USER_CONTEXT = readFileSync("src/server/actions/user-actions.ts", "utf8");
const DJ_ACTIONS = codeOf("src/server/actions/dungeon-finder-actions.ts");
const SONGES_ACTIONS = codeOf("src/server/actions/songes/dream-run-actions.ts");
const CALENDAR_ACTIONS = codeOf("src/server/actions/calendar-actions.ts");
const DJ_PAGE = codeOf("src/app/dashboard/[guildId]/donjons-et-quetes/page.tsx");
const DJ_CLIENT = codeOf("src/components/dungeon-finder/DungeonFinderClient.tsx");
const DJ_CARD = codeOf("src/components/dungeon-finder/DjPostCard.tsx");
const DJ_DETAIL = codeOf("src/components/dungeon-finder/DjPostDetailModal.tsx");
const SONGES_PAGE = codeOf("src/app/dashboard/[guildId]/songes/page.tsx");
const RUN_CARD = codeOf("src/components/songes/RunCard.tsx");
const CALENDAR_DASHBOARD = codeOf("src/components/calendar/calendar-dashboard.tsx");
const EVENT_DETAIL = codeOf("src/components/calendar/event-detail-modal.tsx");

function functionBody(source: string, startMarker: string, endMarker?: string): string {
  const start = source.indexOf(startMarker);
  expect(start, `${startMarker} introuvable`).toBeGreaterThan(-1);
  const end = endMarker ? source.indexOf(endMarker, start + startMarker.length) : -1;
  return source.slice(start, end > start ? end : start + 12_000);
}

describe("contexte — flags staff dérivés de GAME_OPERATIONS", () => {
  it("définit canManageFinder / canManageSonges depuis GAME_OPERATIONS et les verrouille par module", () => {
    expect(USER_CONTEXT).toMatch(
      /const canManageSonges = permissionSet\.has\(PERMISSIONS\.GAME_OPERATIONS\) \|\| isAdminFinal;/
    );
    expect(USER_CONTEXT).toMatch(
      /const canManageFinder = permissionSet\.has\(PERMISSIONS\.GAME_OPERATIONS\) \|\| isAdminFinal;/
    );
    expect(USER_CONTEXT).toMatch(
      /canManageSonges: !!applyModule\(!!mod\?\.songes, !!canManageSonges\)/
    );
    expect(USER_CONTEXT).toMatch(
      /canManageFinder: !!applyModule\(!!mod\?\.donjons, !!canManageFinder\)/
    );
    // Onboarding incomplet : les gestes staff sont remis à false.
    expect(USER_CONTEXT).toContain("finalContext.canManageSonges = false;");
    expect(USER_CONTEXT).toContain("finalContext.canManageFinder = false;");
  });
});

describe("Donjons & Quêtes — clôture staff (GAME_OPERATIONS)", () => {
  const closePost = functionBody(DJ_ACTIONS, "export async function closeDjPost(", "export async function joinDjPost(");
  const closeDungeon = functionBody(DJ_ACTIONS, "export async function closeDjDungeon(", "export async function getDjGuildMembersForClose(");
  const closeWithContrib = functionBody(
    DJ_ACTIONS,
    "export async function closeDjPostWithContributions(",
    "export async function closeDjDungeon("
  );

  it("closeDjPost accepte le staff, exige un motif et trace qui a fermé", () => {
    expect(closePost).toContain("if (staffClosure && !user.isAdmin && !user.canManageFinder)");
    expect(closePost).toContain("Un motif est requis pour fermer le post d'un autre membre");
    expect(closePost).toContain("metadata: {");
    expect(closePost).toContain("byAdmin: Boolean(user.isAdmin)");
    expect(closePost).toContain("byStaff: !user.isAdmin");
  });

  it("closeDjDungeon accepte le créateur, l'admin ou le staff", () => {
    expect(closeDungeon).toContain(
      "if (post.profileId !== user.profileId && !user.isAdmin && !user.canManageFinder)"
    );
  });

  it("la distribution des points reste réservée au créateur (le staff ferme via closeDjPost)", () => {
    expect(closeWithContrib).toContain("if (post.profileId !== user.profileId)");
    expect(closeWithContrib).toContain("Seul le créateur peut valider la clôture");
  });

  it("l'écran transmet le flag staff jusqu'aux boutons de fermeture", () => {
    expect(DJ_PAGE).toContain("canCloseOthers={Boolean(user.canManageFinder)}");
    expect(DJ_CLIENT).toContain("canCloseOthers?: boolean;");
    expect(DJ_CLIENT).toContain("canCloseOthers={canCloseOthers}");
    expect(DJ_CARD).toContain("(isAdmin || canCloseOthers) && !isOwner");
    expect(DJ_CARD).toContain("adminMode={!isOwner && Boolean(isAdmin || canCloseOthers)}");
    expect(DJ_DETAIL).toContain("(isOwner || isAdmin || canCloseOthers) && (post.status");
    expect(DJ_DETAIL).toContain("adminMode={!isOwner && Boolean(isAdmin || canCloseOthers)}");
  });
});

describe("Songes — clôture/réouverture staff (GAME_OPERATIONS)", () => {
  const closeRun = functionBody(SONGES_ACTIONS, "export async function closeDreamRun(", "export async function reopenDreamRun(");
  const reopenRun = functionBody(SONGES_ACTIONS, "export async function reopenDreamRun(", "export async function cancelJoinRequest(");
  const closeContrib = functionBody(
    SONGES_ACTIONS,
    "export async function closeRunWithContributions(",
    "export async function getMemberDreamRuns("
  );

  it("closeDreamRun et reopenDreamRun acceptent le staff Songes", () => {
    expect(closeRun).toContain("if (run.leaderId !== ctx.userId && !ctx.isAdmin && !ctx.canManageSonges)");
    expect(reopenRun).toContain("if (run.leaderId !== ctx.userId && !ctx.isAdmin && !ctx.canManageSonges)");
  });

  it("closeRunWithContributions accepte le staff, trace byStaff et exclut toujours le leader", () => {
    expect(closeContrib).toContain(
      "if (run.leaderId !== ctx.userId && !ctx.isAdmin && !ctx.canManageSonges)"
    );
    expect(closeContrib).toContain("byStaff: run.leaderId !== ctx.userId");
    expect(closeContrib).toContain("validatedProfileIds.filter(");
    expect(closeContrib).toContain("guildId: guildConfig.id");
  });

  it("la carte Songes montre Clôturer au staff non-leader", () => {
    expect(SONGES_PAGE).toContain("canManageSonges={Boolean(userContext.canManageSonges)}");
    expect(RUN_CARD).toContain("canManageSonges?: boolean;");
    expect(RUN_CARD).toContain(
      '!isLeader && (isAdmin || canManageSonges) && (run.status === "RECRUITING" || run.status === "IN_PROGRESS")'
    );
    expect(RUN_CARD).toContain("setCloseModalOpen(true)");
  });
});

describe("Calendrier — clôture staff (COMMUNITY_MOD / RAID_OFFICER)", () => {
  const updateEvent = functionBody(
    CALENDAR_ACTIONS,
    "export async function updateCalendarEvent(",
    "export async function cancelCalendarEvent("
  );

  it("updateCalendarEvent accepte le créateur ou le gestionnaire du calendrier", () => {
    expect(updateEvent).toContain(
      "if (event.creatorId !== ctx.id && !ctx.isAdmin && !ctx.canManageCalendar)"
    );
    expect(updateEvent).not.toContain('if (!ctx.canManageCalendar) return { success: false, error: "Permission insuffisante" };');
  });

  it("les gardes serveur existantes de clôture/annulation/raid restent intactes", () => {
    expect(CALENDAR_ACTIONS).toContain(
      "const canComplete = ctx.isAdmin || ctx.canManageCalendar || event.creatorId === ctx.id"
    );
    expect(CALENDAR_ACTIONS).toContain(
      "const canCancel = ctx.isAdmin || ctx.canManageCalendar || event.creatorId === ctx.id"
    );
    expect(CALENDAR_ACTIONS).toContain(
      "const canDelete = ctx.isAdmin || ctx.canManageCalendar || event.creatorId === ctx.id"
    );
    expect(CALENDAR_ACTIONS).toContain(
      "ctx.isAdmin || ctx.canManageCalendar || ctx.canManageRaid || event.creatorId === ctx.id || isRaidCaptain"
    );
  });

  it("la modale affiche annuler/éditer/clôturer au gestionnaire et le raid à l'officier", () => {
    expect(CALENDAR_DASHBOARD).toContain("canManageRaid={canManageRaid}");
    expect(EVENT_DETAIL).toContain("canManageRaid?: boolean;");
    expect(EVENT_DETAIL).toContain(
      "const canManageEvent = isCreator || isAdmin || canManage;"
    );
    expect(EVENT_DETAIL).toContain("const canCloseRaid = canManageEvent || canManageRaid;");
    expect(EVENT_DETAIL).toContain("{(canManage || isAdmin || (isRaid && canManageRaid)) && !isMirror && (");
    expect(EVENT_DETAIL).toContain("canCloseRaid && (");
    expect(EVENT_DETAIL).toContain("canManageEvent && (");
    // Le verrou de statut existant (bouton rendu tant que le serveur dit PUBLISHED) reste valable.
    expect(EVENT_DETAIL).toMatch(/effectiveStatus === "PUBLISHED" && onComplete && !isKrala && \(/);
  });
});
