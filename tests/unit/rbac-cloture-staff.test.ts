/**
 * RBAC de clôture staff :
 *  - `GAME_MODERATE` : ferme/rouvre les posts Donjons & Quêtes et les runs Songes ;
 *  - `GAME_OPERATIONS` : organiser / participer, fermer ses propres posts et runs ;
 *  - `COMMUNITY_MOD` (`canManageCalendar`) : gère/annule/clôture les événements ;
 *  - `RAID_OFFICER` (`canManageRaid`) : crée, modifie et clôture les raids officiels.
 *
 * Les flags dérivés du contexte sont verrouillés par les modules, et les écrans
 * affichent les actions au même staff que le serveur.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolveSongesClosureRewardProfileIds } from "@/lib/songes/closure-rewards";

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

describe("contexte — flags staff dérivés de GAME_MODERATE", () => {
  it("définit canManageFinder / canManageSonges depuis GAME_MODERATE et les verrouille par module", () => {
    expect(USER_CONTEXT).toMatch(
      /const canManageSonges = permissionSet\.has\(PERMISSIONS\.GAME_MODERATE\) \|\| isAdminFinal;/
    );
    expect(USER_CONTEXT).toMatch(
      /const canManageFinder = permissionSet\.has\(PERMISSIONS\.GAME_MODERATE\) \|\| isAdminFinal;/
    );
    expect(USER_CONTEXT).not.toMatch(
      /const canManageSonges = permissionSet\.has\(PERMISSIONS\.GAME_OPERATIONS\) \|\| isAdminFinal;/
    );
    expect(USER_CONTEXT).not.toMatch(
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

describe("Donjons & Quêtes — clôture staff (GAME_MODERATE)", () => {
  const closePost = functionBody(DJ_ACTIONS, "export async function closeDjPost(", "export async function joinDjPost(");
  const closeDungeon = functionBody(DJ_ACTIONS, "export async function closeDjDungeon(", "export async function getDjGuildMembersForClose(");
  const closeWithContrib = functionBody(
    DJ_ACTIONS,
    "export async function closeDjPostWithContributions(",
    "export async function closeDjDungeon("
  );

  it("closeDjPost accepte le staff, exige un motif non vide et trace qui a fermé", () => {
    expect(closePost).toContain("if (staffClosure && !user.isAdmin && !user.canManageFinder)");
    expect(closePost).toContain("const trimmedReason = (reason ?? \"\").trim();");
    expect(closePost).toContain("Un motif est requis pour fermer le post d'un autre membre");
    expect(closePost).toContain("metadata: {");
    expect(closePost).toContain("byAdmin: Boolean(user.isAdmin)");
    expect(closePost).toContain("byStaff: !user.isAdmin");
  });

  it("la clôture unitaire d'un donjon reste réservée au créateur (pas de points staff)", () => {
    expect(closeDungeon).toContain("if (post.profileId !== user.profileId) return { success: false, error: \"Seul le créateur peut clôturer un donjon\" };");
    expect(closeDungeon).not.toContain("canManageFinder");
    // L'écran ne montre le bouton unitaire qu'au créateur.
    expect(DJ_DETAIL).toContain(') : isOwner && (post.status === "OPEN" || post.status === "FULL") ? (');
  });

  it("la distribution des points reste réservée au créateur (le staff ferme via closeDjPost)", () => {
    expect(closeWithContrib).toContain("if (post.profileId !== user.profileId)");
    expect(closeWithContrib).toContain("Seul le créateur peut valider la clôture");
  });

  it("l'écran transmet le flag staff jusqu'aux boutons de fermeture du post", () => {
    expect(DJ_PAGE).toContain("canCloseOthers={Boolean(user.canManageFinder)}");
    expect(DJ_CLIENT).toContain("canCloseOthers?: boolean;");
    expect(DJ_CLIENT).toContain("canCloseOthers={canCloseOthers}");
    expect(DJ_CARD).toContain("(isAdmin || canCloseOthers) && !isOwner");
    expect(DJ_CARD).toContain("adminMode={!isOwner && Boolean(isAdmin || canCloseOthers)}");
    expect(DJ_DETAIL).toContain("(isOwner || isAdmin || canCloseOthers) && (post.status");
    expect(DJ_DETAIL).toContain("adminMode={!isOwner && Boolean(isAdmin || canCloseOthers)}");
  });
});

describe("Songes — clôture/réouverture staff (GAME_MODERATE)", () => {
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

  it("closeRunWithContributions accepte le staff, trace byStaff et borne les points aux membres", () => {
    expect(closeContrib).toContain("const staffClosure = run.leaderId !== ctx.userId;");
    expect(closeContrib).toContain("if (staffClosure && !ctx.isAdmin && !ctx.canManageSonges)");
    expect(closeContrib).toContain("byStaff: staffClosure");
    expect(closeContrib).toContain("resolveSongesClosureRewardProfileIds({");
    expect(closeContrib).toContain("run.members.map((member) => member.userId)");
    expect(closeContrib).toContain("guildId: guildConfig.id");
    expect(closeContrib).toContain("if (run.status !== \"RECRUITING\" && run.status !== \"IN_PROGRESS\")");
    // La règle pure exclut le leader ET l'acteur staff, et borne aux membres de la run.
    expect(
      resolveSongesClosureRewardProfileIds({
        validatedProfileIds: ["leader", "staff", "membre", "hors-run"],
        leaderProfileId: "leader",
        staffClosure: true,
        actorProfileId: "staff",
        runMemberProfileIds: ["leader", "staff", "membre"],
      })
    ).toEqual(["membre"]);
  });

  it("la carte Songes montre Clôturer au staff non-leader et lui ferme le hors-liste", () => {
    expect(SONGES_PAGE).toContain("canManageSonges={Boolean(userContext.canManageSonges)}");
    expect(RUN_CARD).toContain("canManageSonges?: boolean;");
    expect(RUN_CARD).toContain(
      '!isLeader && (isAdmin || canManageSonges) && (run.status === "RECRUITING" || run.status === "IN_PROGRESS")'
    );
    expect(RUN_CARD).toContain("setCloseModalOpen(true)");
    expect(RUN_CARD).toContain("staffClosure={!isLeader && Boolean(isAdmin || canManageSonges)}");
    expect(codeOf("src/components/songes/RunCloseModal.tsx")).toContain("!staffClosure && (");
  });
});

describe("Calendrier — clôture staff (COMMUNITY_MOD / RAID_OFFICER)", () => {
  const EVENT_FORM = codeOf("src/components/calendar/event-form.tsx");
  const createEvent = functionBody(
    CALENDAR_ACTIONS,
    "export async function createCalendarEvent(",
    "export async function importKralaEvent("
  );
  const updateEvent = functionBody(
    CALENDAR_ACTIONS,
    "export async function updateCalendarEvent(",
    "export async function cancelCalendarEvent("
  );

  it("createCalendarEvent ouvre les raids à RAID_OFFICER et les autres événements à COMMUNITY_MOD", () => {
    expect(createEvent).toContain("canCreateCalendarEventType(validated.data.type");
    expect(createEvent).not.toContain('if (!ctx.canManageCalendar) return { success: false, error: "Permission requise: Gérer le calendrier" };');
    expect(createEvent).toContain("Permission requise: Gestion des Raids");
    expect(createEvent).toContain("Permission requise: Gérer le calendrier");
  });

  it("updateCalendarEvent accepte créateur / gestionnaire / officier de raid (raid) via la règle pure", () => {
    expect(updateEvent).toContain("canEditCalendarEvent(event,");
    expect(updateEvent).toContain("validated.data.type");
    expect(updateEvent).toContain("where: { id: eventId, guildId: guildConfig.id }");
    expect(updateEvent).toContain('return { success: false, error: "Permission requise: Gestion des Raids" };');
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
    expect(CALENDAR_DASHBOARD).toContain("const canCreateEvent = canManage || Boolean(canManageRaid);");
    expect(EVENT_FORM).toContain("const allowedEventTypes = EVENT_TYPES.filter((t) => canCreateCalendarEventType(t, { canManageCalendar, canManageRaid }));");
    expect(EVENT_FORM).toContain('type: validType');
    expect(EVENT_FORM).not.toContain('type: "EVENT_GUILD",');
    expect(EVENT_DETAIL).toContain("canManageRaid?: boolean;");
    expect(EVENT_DETAIL).toContain(
      "const canManageEvent = isCreator || isAdmin || canManage;"
    );
    expect(EVENT_DETAIL).toContain("canEditCalendarEvent(");
    expect(EVENT_DETAIL).toContain("const canEditEvent =");
    expect(EVENT_DETAIL).toContain("const canCloseRaid = canManageEvent || canManageRaid;");
    expect(EVENT_DETAIL).toContain("{!readOnly && !isMirror && (canManageEvent || (isRaid && canManageRaid)) && (");
    expect(EVENT_DETAIL).toContain("{onEdit && event.type !== \"KRALAMOURE\" && canEditEvent && (");
    expect(EVENT_DETAIL).toContain("canCloseRaid && (");
    expect(EVENT_DETAIL).toContain("canManageEvent && (");
    // Annuler la clôture exige le même droit que le serveur (gestionnaire calendrier).
    expect(EVENT_DETAIL).toContain("{isRaid && onUndoComplete && canManage && (");
    // Surface header en lecture seule : aucune action même pour le créateur.
    expect(EVENT_DETAIL).toContain("readOnly?: boolean;");
    expect(codeOf("src/components/layout/header-event-chip.tsx")).toContain("readOnly");
    // Pas de conteneur « Rappel Discord » vide quand aucun bouton n'est rendu.
    expect(EVENT_DETAIL).toContain('!readOnly && canManageEvent && !isMirror && !isExternal && event.status === "PUBLISHED" && onSendReminder');
    // Le verrou de statut existant (bouton rendu tant que le serveur dit PUBLISHED) reste valable.
    expect(EVENT_DETAIL).toMatch(/effectiveStatus === "PUBLISHED" && onComplete && !isKrala && \(/);
  });
});
