/**
 * Revue du module Pilotage — règles pures verrouillées :
 *  - grille des modules : le toggle local optimiste fait foi hors verrou ;
 *  - gouvernance : admins natifs humains, dédupliqués, propriétaire inclus ;
 *  - diagnostic : regroupement lisible par module (champ `module` ou préfixe).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolveModuleCardEnabled } from "@/lib/module-lock";
import { listNativeAdminMembers } from "@/lib/governance-admins";
import { resolveAuditModuleName } from "@/lib/discord-audit-engine";

const read = (path: string) => readFileSync(path, "utf8");

describe("Pilotage — grille des modules", () => {
    it("reflète immédiatement un toggle local non verrouillé", () => {
        const state = { enabled: true, lockedBy: null, notice: null } as const;
        expect(resolveModuleCardEnabled(state, false)).toBe(false);
        expect(resolveModuleCardEnabled({ ...state, enabled: false }, true)).toBe(true);
    });

    it("un verrou reste prioritaire sur le toggle local", () => {
        expect(resolveModuleCardEnabled({ enabled: false, lockedBy: "platform", notice: "Maintenance" }, true)).toBe(false);
        expect(resolveModuleCardEnabled({ enabled: false, lockedBy: "guild", notice: null }, true)).toBe(false);
    });

    it("retombe sur l'état serveur sans toggle local", () => {
        expect(resolveModuleCardEnabled({ enabled: true, lockedBy: null, notice: null }, undefined)).toBe(true);
        expect(resolveModuleCardEnabled(undefined, true)).toBe(true);
        expect(resolveModuleCardEnabled(undefined, false)).toBe(false);
    });
});

describe("Pilotage — gouvernance & continuité", () => {
    const adminRole = "role-admin";

    it("exclut les bots, garde le propriétaire Discord et déduplique par identifiant", () => {
        const { entries, total } = listNativeAdminMembers(
            [
                { user: { id: "u-owner", username: "Owner" }, roles: [] },
                { user: { id: "u-admin", username: "Alice" }, nick: "Alicia", roles: [adminRole] },
                { user: { id: "u-admin", username: "Alice" }, nick: "Alicia", roles: [adminRole] },
                { user: { id: "u-bot", username: "BOT", bot: true }, roles: [adminRole] },
                { user: { id: "u-member", username: "Bob" }, roles: ["role-membre"] },
            ],
            [adminRole],
            "u-owner",
        );

        expect(total).toBe(2);
        expect(entries).toEqual([
            { id: "u-owner", label: "Owner" },
            { id: "u-admin", label: "Alicia" },
        ]);
    });

    it("plafonne l'affichage mais expose le total pour le « +N autres »", () => {
        const members = Array.from({ length: 15 }, (_, i) => ({
            user: { id: `u-${i}`, username: `Admin ${i}` },
            roles: [adminRole],
        }));
        const { entries, total } = listNativeAdminMembers(members, [adminRole], null, 12);
        expect(entries).toHaveLength(12);
        expect(total).toBe(15);
    });
});

describe("Pilotage — diagnostic Discord", () => {
    it("regroupe d'abord sur le champ module, sinon sur le préfixe historique", () => {
        expect(resolveAuditModuleName({ capabilityId: "services-listings", module: "Services" })).toBe("Services");
        expect(resolveAuditModuleName({ capabilityId: "services-listings" })).toBe("Services");
        expect(resolveAuditModuleName({ capabilityId: "scheduled-polls" })).toBe("Sondages programmés");
        expect(resolveAuditModuleName({ capabilityId: "inconnu-xyz" })).toBe("Autre");
    });

    it("le diagnostic lit les modules effectifs, rate-limite côté serveur et couvre les canaux clés", () => {
        const audit = read("src/server/actions/discord-guild-audit-actions.ts");
        expect(audit).toContain("getGuildModules(guildId)");
        expect(audit).toContain("rateLimit(`discordAudit:${user.id}:${guildId}`");
        expect(audit).toContain("rateLimitResult.error");
        expect(audit).toContain("module: finding.module ?? cap.module");
        expect(audit).toContain("settings?tab=metamob");
        expect(audit).toContain("settings?tab=donjons");
        expect(audit).toContain("settings?tab=services");
        // Le serveur réutilise le moteur pur (une seule règle, testée par discord-guild-audit).
        expect(audit).toContain('from "@/lib/discord-audit-engine"');
        for (const capability of [
            "ocre-notify", "dj-notify", "services-listings", "services-requests", "scheduled-polls",
        ]) {
            expect(audit, `capacité absente : ${capability}`).toContain(`id: "${capability}"`);
        }
        expect(audit).toContain("raidGigalodonNotifyChannelId");
        expect(audit).toContain("raidSanctuaireNotifyChannelId");
    });
});

describe("Pilotage — grille Modules & gouvernance (câblage)", () => {
    it("la grille des modules utilise la règle de bascule optimiste (pas l'état serveur figé)", () => {
        const client = read("src/app/dashboard/[guildId]/admin/modules/_components/modules-client.tsx");
        expect(client).toContain("resolveModuleCardEnabled(moduleStates[m.key], modules[m.key])");
        expect(client).toContain("resolveModuleCardEnabled(state, modules[mod.key])");
        expect(client).not.toContain("const isEnabled = state ? state.enabled : modules[mod.key];");
        expect(client).not.toContain("chat, missions");
        // Un rejet réseau ne doit jamais laisser tous les switches verrouillés.
        expect(client).toContain("} finally {");
        expect(client).toContain("setPending(null);");
    });

    it("la gouvernance passe par la liste filtrée (humains, dédupliqués, plafonnés)", () => {
        const widget = read("src/components/admin/governance-widget.tsx");
        expect(widget).toContain("listNativeAdminMembers(");
        expect(widget).toContain("nativeAdminsTotal > nativeAdmins.length");
    });
});
