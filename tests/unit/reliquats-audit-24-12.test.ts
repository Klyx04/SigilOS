/**
 * Reliquats de l'audit du 24/12/2026 :
 * - purge de guilde « zéro trace » (plus de preuve GUILD_PURGED, tickets supprimés,
 *   images de docs orphelines) ;
 * - rappels qui ne pingent plus les membres partis/exclus (staff en repli pour la
 *   clôture de raid) ;
 * - suppressions atomiques et notifications RGPD après effacement effectif.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";

const mockFindMany = vi.fn();
vi.mock("@/lib/prisma", () => ({
    db: { userProfile: { findMany: (...args: any[]) => mockFindMany(...args) } },
}));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { inactiveGuildMemberIds } from "@/server/reminder-recipients";

const read = (p: string) => fs.readFileSync(p, "utf8");
const codeOnly = (p: string) =>
    read(p)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

describe("inactiveGuildMemberIds — plus de ping des membres partis", () => {
    beforeEach(() => vi.clearAllMocks());

    it("retourne le complément des profils ACTIVE (profil parti, banni ou absent de la guilde)", async () => {
        mockFindMany.mockResolvedValue([{ userId: "u-actif" }]);
        const inactive = await inactiveGuildMemberIds("guild-1", ["u-actif", "u-parti", "u-sans-profil", "u-parti"]);
        expect([...inactive].sort()).toEqual(["u-parti", "u-sans-profil"]);
        expect(mockFindMany).toHaveBeenCalledWith({
            where: { guildId: "guild-1", userId: { in: ["u-actif", "u-parti", "u-sans-profil"] }, status: "ACTIVE" },
            select: { userId: true },
        });
    });

    it("en cas d'échec DB, considère tout le monde inactif (aucun ping risqué)", async () => {
        mockFindMany.mockRejectedValue(new Error("db down"));
        const inactive = await inactiveGuildMemberIds("guild-1", ["u-1", "u-2"]);
        expect([...inactive].sort()).toEqual(["u-1", "u-2"]);
    });
});

describe("purge de guilde — zéro trace", () => {
    const core = codeOnly("src/server/guild-purge-core.ts");

    it("n'écrit plus de preuve GUILD_PURGED et supprime les tickets support", () => {
        expect(core).not.toContain("GUILD_PURGED");
        expect(core).toContain("supportTicket.deleteMany");
        expect(core).toContain("selectUnreferencedDocImageFilenames");
    });
});

describe("rappels — membres partis filtrés (les 7 crons)", () => {
    it("event, raid, DJ, Songes, runs inactives, services et prêts utilisent le filtre", () => {
        expect(read("src/server/event-reminder-service.ts")).toContain("inactiveGuildMemberIds");
        expect(read("src/server/raid-reminder-service.ts")).toContain("inactiveGuildMemberIds");
        expect(read("src/server/dj-reminder-service.ts")).toContain("inactiveGuildMemberIds");
        expect(read("src/server/songes-reminder-service.ts")).toContain("inactiveGuildMemberIds");
        expect(read("src/server/inactive-posts.ts")).toContain("inactiveGuildMemberIds");
        expect(read("src/server/actions/service-request-cleanup-actions.ts")).toContain("inactiveGuildMemberIds");
        expect(read("src/server/actions/loan-reminder-actions.ts")).toContain("inactiveGuildMemberIds");
    });

    it("la clôture de raid bascule sur les rôles staff si le capitaine est parti", () => {
        const raid = codeOnly("src/server/raid-reminder-service.ts");
        expect(raid).toContain("resolveStaffMentions");
        expect(raid).toContain("leadInactive");
    });

    it("une run Songes dont le meneur est parti est abandonnée sans rappel, même en stand-by", () => {
        const inactive = codeOnly("src/server/inactive-posts.ts");
        expect(inactive).toContain("leaderInactiveEarly");
        expect(inactive).toMatch(/leaderInactiveEarly[\s\S]*abandonDreamRun\(/);
        expect(inactive.indexOf("leaderInactiveEarly")).toBeLessThan(inactive.indexOf("isStandByActive(run.standBy)"));
    });
});

describe("preset « Pilote de guilde »", () => {
    it("déclare un modèle déléguant le pilotage complet sans être admin Discord", async () => {
        const { PERMISSIONS, GUILD_PILOT_ROLE_PERMISSIONS } = await import("@/lib/permissions");
        expect(GUILD_PILOT_ROLE_PERMISSIONS).toEqual(
            expect.arrayContaining([PERMISSIONS.DASHBOARD_LOGIN, PERMISSIONS.SYSTEM_GOD, PERMISSIONS.SYSTEM_RBAC]),
        );
    });

    it("le modèle est proposé dans les deux matrices RBAC aux seuls admins Discord/God", () => {
        expect(read("src/app/dashboard/[guildId]/admin/permissions/page.tsx")).toContain("canGrantSensitive={!!user.isDiscordAdmin}");
        expect(read("src/app/dashboard/[guildId]/admin/pilotage/page.tsx")).toContain("canGrantSensitive={!!user.isDiscordAdmin}");
        const ui = read("src/app/dashboard/[guildId]/admin/_components/permissions-manager.tsx");
        expect(ui).toContain("Modèle « Pilote de guilde »");
        expect(ui).toContain("if (!pilotRoleId || !canGrantSensitive");
        // @everyone (id = guildId) ne doit jamais pouvoir recevoir le modèle.
        expect(ui).toContain("pilotRoleOptions = roles.filter(r => r.id !== guildId)");
        expect(ui).toContain("pilotRoleId === guildId");
    });

    it("un gestionnaire RBAC délégué (system:rbac) peut charger l'annuaire de la matrice", () => {
        const actions = codeOnly("src/server/actions/user-actions.ts");
        const start = actions.indexOf("export async function getGuildMembers(");
        expect(start).toBeGreaterThan(-1);
        const rest = actions.slice(start);
        const body = rest.slice(0, rest.indexOf("export async function", 1));
        expect(body).toContain("user.canManageRBAC");
        expect(body).toContain('throw new Error("Forbidden: Admin access required")');
    });
});

describe("suppressions atomiques et RGPD", () => {
    const lifecycle = codeOnly("src/server/actions/lifecycle-actions.ts");
    const god = codeOnly("src/server/actions/god-lifecycle-actions.ts");

    it("deleteProfileByAdmin, godPurgeMemberFromGuild et hardDeleteProfile utilisent une transaction", () => {
        const deleteAdmin = lifecycle.slice(
            lifecycle.indexOf("export async function deleteProfileByAdmin"),
            lifecycle.indexOf("export async function purgeMemberFromGuild"),
        );
        expect(deleteAdmin).toContain("db.$transaction(");
        expect(deleteAdmin).toContain("reattributeGuildEvents(targetUserId, tx");
        expect(deleteAdmin).toContain("timeout: 15000");
        const hardDelete = god.slice(
            god.indexOf("export async function hardDeleteProfile"),
            god.indexOf("export async function getSoftDeletedGuilds"),
        );
        expect(hardDelete).toContain("db.$transaction(");
        const godPurge = god.slice(
            god.indexOf("export async function godPurgeMemberFromGuild"),
            god.indexOf("export async function transferGuildOwnership"),
        );
        expect(godPurge).toContain("db.$transaction(");
        expect(godPurge).toContain("reattributeGuildEvents(target.userId, tx");
    });

    it("la suppression RGPD notifie APRÈS la suppression effective du User", () => {
        const gdpr = lifecycle.slice(
            lifecycle.indexOf("export async function handleGdprDeletionRequest"),
            lifecycle.indexOf("export async function wipeUserProfile"),
        );
        const deleteAt = gdpr.indexOf("await db.user.delete(");
        const notifyAt = gdpr.indexOf('sendLifecycleNotification(profile.guild.discordGuildId, profile, "DELETED"');
        expect(deleteAt).toBeGreaterThan(-1);
        expect(notifyAt).toBeGreaterThan(deleteAt);
    });
});
