/**
 * RBAC — clarté de la matrice :
 *  - « Modération des Activités » séparée de « Organisateur d'Activités » ;
 *  - libellés clarifiés sans renommer les IDs en base ;
 *  - permissions sensibles centralisées (source unique `PERMISSION_DETAILS`) ;
 *  - modèles de rôles (presets) + statut effectif par rôle ;
 *  - officier de raid autonome côté règles calendrier ;
 *  - fiche `admin-permissions` exhaustive (toutes les permissions documentées).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    PERMISSIONS,
    PERMISSION_DETAILS,
    PERMISSION_GUILD_MODULES,
    SENSITIVE_PERMISSION_IDS,
    getPermissionsHiddenByModules,
    type PermissionId,
} from "@/lib/permissions";
import {
    ROLE_PRESETS,
    applyRolePresetToState,
    getPermissionStatusForTarget,
} from "@/lib/rbac-presets";
import { canCreateCalendarEventType, canEditCalendarEvent } from "@/lib/calendar-permissions";
import { OFFICIAL_DOCS } from "@/lib/docs-catalog";

const read = (rel: string) => readFileSync(rel, "utf8");

const emptyPermState = () =>
    Object.fromEntries(Object.values(PERMISSIONS).map((p) => [p, [] as string[]])) as Record<PermissionId, string[]>;

describe("RBAC — modération des activités séparée", () => {
    it("déclare game:moderate, verrouillé par les modules Songes / Donjons", () => {
        expect(PERMISSIONS.GAME_MODERATE).toBe("game:moderate");
        const details = PERMISSION_DETAILS[PERMISSIONS.GAME_MODERATE];
        expect(details.label).toBe("Modération des Activités");
        expect(details.module).toBe("game");
        expect(details.modules.join(" ")).toMatch(/posts/i);
        expect(details.modules.join(" ")).toMatch(/Songes/i);
        expect(PERMISSION_GUILD_MODULES[PERMISSIONS.GAME_MODERATE]).toEqual(["songes", "donjons"]);
        expect(getPermissionsHiddenByModules({ songes: false, donjons: false })).toContain(PERMISSIONS.GAME_MODERATE);
        expect(getPermissionsHiddenByModules({ songes: true, donjons: false })).not.toContain(PERMISSIONS.GAME_MODERATE);
    });

    it("Organisateur d'Activités ne promet plus la clôture des autres ; les libellés trompeurs sont clarifiés", () => {
        const organizer = PERMISSION_DETAILS[PERMISSIONS.GAME_OPERATIONS];
        expect(organizer.label).toBe("Organisateur d'Activités");
        expect(organizer.description).toMatch(/propres/i);
        expect(organizer.description).not.toMatch(/des autres/i);
        expect(PERMISSION_DETAILS[PERMISSIONS.COMMUNITY_MOD].label).toBe("Gestion du Calendrier");
        expect(PERMISSION_DETAILS[PERMISSIONS.STAFF_AUDIT].label).toBe("Journal d'Audit");
        expect(PERMISSION_DETAILS[PERMISSIONS.STAFF_MEMBER_MGMT].label).toBe("Gestion des Membres");
        expect(PERMISSION_DETAILS[PERMISSIONS.STAFF_CONTENT].label).toBe("Édition du Contenu Staff");
    });

    it("centralise les 4 permissions marquées sensibles", () => {
        expect(SENSITIVE_PERMISSION_IDS).toHaveLength(4);
        expect(SENSITIVE_PERMISSION_IDS).toEqual(expect.arrayContaining([
            PERMISSIONS.SYSTEM_GOD,
            PERMISSIONS.SYSTEM_RBAC,
            PERMISSIONS.STAFF_MEMBER_DELETE,
            PERMISSIONS.MARKET_MODERATE,
        ]));
        expect(SENSITIVE_PERMISSION_IDS).not.toContain(PERMISSIONS.GAME_MODERATE);
    });

    it("le serveur applique la liste sensible centralisée (pas seulement god/rbac)", () => {
        const adminActions = read("src/server/actions/admin-actions.ts");
        expect(adminActions).toContain("SENSITIVE_PERMISSION_IDS");
        expect(adminActions).not.toContain("new Set<string>([PERMISSIONS.SYSTEM_GOD, PERMISSIONS.SYSTEM_RBAC])");
    });
});

describe("modèles de rôles (presets)", () => {
    it("chaque modèle inclut l'accès dashboard", () => {
        expect(ROLE_PRESETS.length).toBeGreaterThanOrEqual(6);
        for (const preset of ROLE_PRESETS) {
            expect(preset.permissions, preset.id).toContain(PERMISSIONS.DASHBOARD_LOGIN);
        }
    });

    it("Modérateur d'activités = organiser + modérer ; le modèle Marché est sensible", () => {
        const moderator = ROLE_PRESETS.find((p) => p.id === "activity-moderator");
        expect(moderator).toBeDefined();
        expect(moderator!.permissions).toEqual(
            expect.arrayContaining([PERMISSIONS.GAME_OPERATIONS, PERMISSIONS.GAME_MODERATE]),
        );
        const organizer = ROLE_PRESETS.find((p) => p.id === "activity-organizer");
        expect(organizer!.permissions).not.toContain(PERMISSIONS.GAME_MODERATE);
        const market = ROLE_PRESETS.find((p) => p.id === "market-moderator");
        expect(market!.requiresSensitive).toBe(true);
        expect(market!.permissions).toContain(PERMISSIONS.MARKET_MODERATE);
        expect(ROLE_PRESETS.filter((p) => p.requiresSensitive).map((p) => p.id)).toEqual(["market-moderator"]);
    });

    it("aucun modèle ne contient une permission sensible sans être marqué `requiresSensitive` (et inversement)", () => {
        for (const preset of ROLE_PRESETS) {
            const hasSensitive = preset.permissions.some((permissionId) => SENSITIVE_PERMISSION_IDS.includes(permissionId));
            expect(Boolean(preset.requiresSensitive), preset.id).toBe(hasSensitive);
        }
    });

    it("appliquer un modèle ajoute les permissions au rôle sans toucher aux autres rôles", () => {
        const state = emptyPermState();
        state[PERMISSIONS.DASHBOARD_LOGIN] = ["role-autre"];
        state[PERMISSIONS.STAFF_AUDIT] = ["role-cible"];

        const next = applyRolePresetToState(state, "role-cible", "member");

        expect(next[PERMISSIONS.DASHBOARD_LOGIN]).toEqual(expect.arrayContaining(["role-autre", "role-cible"]));
        expect(next[PERMISSIONS.COMMUNITY_ACCESS]).toEqual(["role-cible"]);
        expect(next[PERMISSIONS.STAFF_AUDIT]).toEqual(["role-cible"]);
        // Immutabilité : l'état précédent n'est pas modifié.
        expect(state[PERMISSIONS.DASHBOARD_LOGIN]).toEqual(["role-autre"]);
        expect(state[PERMISSIONS.COMMUNITY_ACCESS]).toEqual([]);
    });

    it("le statut par rôle sépare les permissions effectives des permissions inopérantes", () => {
        const state = emptyPermState();
        state[PERMISSIONS.DASHBOARD_LOGIN] = ["role-1"];
        state[PERMISSIONS.GAME_MODERATE] = ["role-1"];
        state[PERMISSIONS.STAFF_AUDIT] = ["role-1"];

        const status = getPermissionStatusForTarget(state, "role-1", [PERMISSIONS.STAFF_AUDIT]);

        expect(status.assigned).toEqual(expect.arrayContaining([
            PERMISSIONS.DASHBOARD_LOGIN,
            PERMISSIONS.GAME_MODERATE,
            PERMISSIONS.STAFF_AUDIT,
        ]));
        expect(status.effective).toEqual(expect.arrayContaining([
            PERMISSIONS.DASHBOARD_LOGIN,
            PERMISSIONS.GAME_MODERATE,
        ]));
        expect(status.inactive).toEqual([PERMISSIONS.STAFF_AUDIT]);

        // Même règle pour une exception individuelle (cible membre).
        const memberState = emptyPermState();
        memberState[PERMISSIONS.DASHBOARD_LOGIN] = ["discord-user-1"];
        memberState[PERMISSIONS.MARKET_TRADE] = ["discord-user-1"];
        const memberStatus = getPermissionStatusForTarget(memberState, "discord-user-1");
        expect(memberStatus.assigned).toEqual([PERMISSIONS.DASHBOARD_LOGIN, PERMISSIONS.MARKET_TRADE]);
        expect(memberStatus.effective).toHaveLength(2);
    });
});

describe("écrans RBAC — un seul parcours « Qui ? → Quoi ? »", () => {
    const ui = read("src/app/dashboard/[guildId]/admin/_components/permissions-manager.tsx");
    const targetView = read("src/app/dashboard/[guildId]/admin/_components/permission-target-view.tsx");

    it("la matrice n'a plus deux vues concurrentes : rôle OU membre, même liste de droits", () => {
        expect(ui).toContain("PermissionTargetView");
        expect(ui).not.toContain("Par permission (avancé)");
        expect(ui).not.toContain("RolePermissionsView");
        expect(targetView).toContain("Un rôle Discord");
        expect(targetView).toContain("Un membre précis");
        expect(targetView).toContain("Exception individuelle");
        expect(targetView).toContain("getPermissionStatusForTarget");
        expect(ui).toContain("applyRolePresetToState");
    });

    it("la vue unique verrouille les permissions sensibles hors admin Discord", () => {
        expect(targetView).toContain("sensitiveLocked");
        expect(targetView).toContain("canGrantSensitive");
        expect(targetView).toContain("ROLE_PRESETS");
        expect(targetView).toContain("details.sensitive && !canGrantSensitive");
    });

    it("une exception individuelle peut porter l'Accès Dashboard (même règle que usersMapping côté serveur)", () => {
        expect(targetView).not.toContain('targetType === "member" && permissionId === PERMISSIONS.DASHBOARD_LOGIN');
        expect(targetView).toContain("PERMISSIONS.DASHBOARD_LOGIN");
        expect(targetView).toContain("Cochez <strong>Accès Dashboard</strong>");
    });
});

describe("calendrier — officier de raid autonome", () => {
    it("créer : un raid exige RAID_OFFICER, un événement normal exige la gestion du calendrier", () => {
        expect(canCreateCalendarEventType("RAID_OFFICIAL", { canManageRaid: true })).toBe(true);
        expect(canCreateCalendarEventType("RAID_OFFICIAL", { canManageCalendar: true })).toBe(false);
        expect(canCreateCalendarEventType("EVENT_GUILD", { canManageCalendar: true })).toBe(true);
        expect(canCreateCalendarEventType("EVENT_GUILD", { canManageRaid: true })).toBe(false);
        expect(canCreateCalendarEventType("RAID_OFFICIAL", { isAdmin: true })).toBe(true);
        expect(canCreateCalendarEventType("EVENT_GUILD", {})).toBe(false);
    });

    it("modifier : l'officier de raid gère les raids des autres, pas les événements normaux", () => {
        const raid = { creatorId: "createur", type: "RAID_OFFICIAL" };
        expect(canEditCalendarEvent(raid, { id: "officier", canManageRaid: true }, "RAID_OFFICIAL")).toBe(true);
        expect(canEditCalendarEvent(raid, { id: "officier", canManageCalendar: true }, "RAID_OFFICIAL")).toBe(false);
        expect(canEditCalendarEvent(
            { creatorId: "createur", type: "EVENT_GUILD" },
            { id: "officier", canManageRaid: true },
            "EVENT_GUILD",
        )).toBe(false);
        expect(canEditCalendarEvent(
            { creatorId: "createur", type: "EVENT_GUILD" },
            { id: "officier", canManageRaid: true },
            "RAID_OFFICIAL",
        )).toBe(false);
    });

    it("conserve les gardes existantes : créateur sur son événement, admin partout, raid sans officier refusé", () => {
        // Le créateur garde la main sur son propre événement même sans COMMUNITY_MOD.
        expect(canEditCalendarEvent(
            { creatorId: "createur", type: "EVENT_GUILD" },
            { id: "createur" },
            "EVENT_GUILD",
        )).toBe(true);
        expect(canEditCalendarEvent(
            { creatorId: "createur", type: "EVENT_GUILD" },
            { id: "createur", canManageCalendar: true },
            "EVENT_GUILD",
        )).toBe(true);
        expect(canEditCalendarEvent(
            { creatorId: "createur", type: "RAID_OFFICIAL" },
            { id: "createur" },
            "RAID_OFFICIAL",
        )).toBe(false);
        expect(canEditCalendarEvent(
            { creatorId: "createur", type: "RAID_OFFICIAL" },
            { id: "admin", isAdmin: true },
            "RAID_OFFICIAL",
        )).toBe(true);
    });

    it("les actions serveur et les écrans branchent ces règles uniques", () => {
        const actions = read("src/server/actions/calendar-actions.ts");
        expect(actions).toContain("canCreateCalendarEventType(validated.data.type");
        expect(actions).toContain("canEditCalendarEvent(event,");
        const form = read("src/components/calendar/event-form.tsx");
        expect(form).toContain("canCreateCalendarEventType(t");
        const detail = read("src/components/calendar/event-detail-modal.tsx");
        expect(detail).toContain("canEditCalendarEvent(");
        // Les rôles Discord raid ne sont lisibles par un officier que dans le contexte raid.
        expect(actions).toContain("isRaid === true && ctx.canManageRaid");
    });
});

describe("fiche admin-permissions", () => {
    it("documente les 28 permissions réelles", () => {
        const doc = OFFICIAL_DOCS.find((d) => d.slug === "admin-permissions");
        expect(doc).toBeDefined();
        expect(doc!.content).toContain("28 permissions");
        for (const permissionId of Object.values(PERMISSIONS)) {
            expect(doc!.content, `permission non documentée : ${permissionId}`).toContain(permissionId);
        }
    });
});
