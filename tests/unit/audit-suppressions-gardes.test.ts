/**
 * Verrous de non-régression de l'audit du 24/12/2026 :
 * - protection propriétaire dans les DEUX formats (User.id / snowflake) ;
 * - suppression d'un profil ACTIVE réservée au God ;
 * - révocation des sessions JWT (marqueur Redis) et des tokens Discord ;
 * - événements de guilde réattribués avant suppression complète du User ;
 * - profil Discord mappé sans e-mail.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";

const read = (p: string) => fs.readFileSync(p, "utf8");
const codeOnly = (p: string) =>
    read(p)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

describe("gardes de suppression — protection propriétaire et rôles", () => {
    const lifecycle = codeOnly("src/server/actions/lifecycle-actions.ts");
    const godLifecycle = codeOnly("src/server/actions/god-lifecycle-actions.ts");
    const userActions = codeOnly("src/server/actions/user-actions.ts");

    it("les quatre actions de lifecycle utilisent matchesGuildOwner", () => {
        for (const name of ["archiveProfile", "deleteProfileByAdmin", "purgeMemberFromGuild", "wipeUserProfile"]) {
            const start = lifecycle.indexOf(`export async function ${name}`);
            const next = lifecycle.indexOf("export async function", start + 10);
            const body = lifecycle.slice(start, next === -1 ? lifecycle.length : next);
            expect(body, `${name} doit reconnaître les deux formats d'ownerId`).toContain("matchesGuildOwner(");
        }
    });

    it("God et le changement de statut utilisent aussi matchesGuildOwner", () => {
        expect(godLifecycle).toContain("matchesGuildOwner(");
        expect(userActions).toContain("matchesGuildOwner(");
    });

    it("deleteProfileByAdmin réserve la cible ACTIVE au God", () => {
        const start = lifecycle.indexOf("export async function deleteProfileByAdmin");
        const next = lifecycle.indexOf("export async function", start + 10);
        const body = lifecycle.slice(start, next);
        expect(body).toContain('target.status === "ACTIVE" && !ctx.isSuperAdmin');
    });

    it("l'UI reconnaît le propriétaire via le helper (couronne, protection, édition)", () => {
        expect(read("src/components/admin/member-management-table.tsx")).toContain("matchesGuildOwner(");
        expect(read("src/components/admin/members/member-detail-dialog.tsx")).toContain("matchesGuildOwner(");
        expect(read("src/server/actions/guild-owner-actions.ts")).toContain("matchesGuildOwner(");
    });

    it("getUserContext refuse une session dont le User a été supprimé", () => {
        expect(userActions).toContain("existingUser");
        expect(userActions).toContain("Échec critique de création du profil");
        // Le contrôle d'existence passe AVANT le cache Redis (sinon 60 s de contexte fantôme).
        expect(userActions.indexOf("const existingUser")).toBeLessThan(userActions.indexOf("redis.get(redisKey)"));
    });

    it("la suppression RGPD bloque aussi un propriétaire dont le profil est archivé/banni", () => {
        expect(lifecycle).toContain("ownedGuildConfigs");
        expect(godLifecycle).toMatch(/softDeleteProfile[\s\S]*matchesGuildOwner\(/);
        expect(godLifecycle).toMatch(/hardDeleteProfile[\s\S]*matchesGuildOwner\(/);
    });
});

describe("suppression complète — sessions, Discord et événements", () => {
    const lifecycle = codeOnly("src/server/actions/lifecycle-actions.ts");
    const godLifecycle = codeOnly("src/server/actions/god-lifecycle-actions.ts");

    it("révoque les sessions JWT dans les suppressions et bans", () => {
        expect(lifecycle).toContain("revokeUserSessions(");
        expect(godLifecycle).toContain("revokeUserSessions(");
        expect(codeOnly("src/lib/discord-account-hygiene.ts")).toContain("revokeUserSessions(");
    });

    it("réattribue les événements avant de supprimer un User (self, admin, God)", () => {
        expect(lifecycle).toContain("reattributeGuildEvents(");
        expect(godLifecycle).toContain("reattributeGuildEvents(");
    });

    it("révoque le token Discord uniquement lors d'une suppression définitive", () => {
        expect(lifecycle).toContain("revokeDiscordOAuthToken({");
        expect(godLifecycle).toContain("revokeDiscordOAuthToken(");
        expect(codeOnly("src/lib/discord-token-revoke.ts")).toContain("/oauth2/token/revoke");
    });

    it("APPLICATION_DEAUTHORIZED n'archive plus les profils et ne supprime plus le lien Account", () => {
        const hygiene = codeOnly("src/lib/discord-account-hygiene.ts");
        expect(hygiene).not.toContain("archiveReason: \"DEAUTHORIZED\"");
        expect(hygiene).not.toContain("account.deleteMany");
        expect(hygiene).toContain("account.updateMany");
    });
});

describe("auth — e-mail jamais mappé et session révoquée", () => {
    const authSource = codeOnly("src/auth.ts");

    it("le provider Discord passe par le mapping sans email", () => {
        expect(authSource).toContain("mapDiscordProfileToAuthUser");
        expect(authSource).toContain("isUserSessionRevoked");
        expect(authSource).not.toContain("email: profile.email");
    });
});
