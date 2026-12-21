/**
 * Boîte de validation staff — un seul périmètre entre l'affichage initial et le
 * rafraîchissement, et un polling raisonnable quand il n'y a rien en attente.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolveValidatorInboxScope, validatorInboxPollMs } from "@/lib/validator-inbox";

const base = { isAuthenticated: true, isMember: true, isAdmin: false };

describe("resolveValidatorInboxScope", () => {
    it("refuse un membre sans responsabilité de validation", () => {
        expect(resolveValidatorInboxScope(base)).toEqual({
            allowed: false,
            missions: false,
            achievements: false,
            kamas: false,
            reactivations: false,
        });
    });

    it("un officier missions voit missions, succès, kamas et retours (périmètre du Centre de Validation)", () => {
        expect(resolveValidatorInboxScope({ ...base, canManageMissions: true })).toEqual({
            allowed: true,
            missions: true,
            achievements: true,
            kamas: true,
            reactivations: true,
        });
        expect(resolveValidatorInboxScope({ ...base, canValidateMissions: true })).toMatchObject({
            allowed: true,
            missions: true,
            achievements: true,
            reactivations: true,
        });
    });

    it("un gestionnaire de membres voit succès, kamas et retours", () => {
        expect(resolveValidatorInboxScope({ ...base, canManageMembers: true })).toEqual({
            allowed: true,
            missions: false,
            achievements: true,
            kamas: true,
            reactivations: true,
        });
    });

    it("un compte non authentifié ou non membre reste fermé même avec un drapeau", () => {
        expect(resolveValidatorInboxScope({ ...base, isAuthenticated: false, canManageMembers: true }).allowed).toBe(false);
        expect(resolveValidatorInboxScope({ ...base, isMember: false, canValidateMissions: true }).allowed).toBe(false);
    });
});

describe("validatorInboxPollMs", () => {
    it("poll toutes les 5 s seulement quand il y a des éléments en attente", () => {
        expect(validatorInboxPollMs(1)).toBe(5_000);
        expect(validatorInboxPollMs(0)).toBe(30_000);
    });
});

describe("actions de validation — même règle", () => {
    it("l'action initiale et le compteur de rafraîchissement partagent le résolveur", () => {
        const validator = readFileSync("src/server/actions/validator-actions.ts", "utf8");
        const admin = readFileSync("src/server/actions/admin-actions.ts", "utf8");
        expect(validator).toContain("@/lib/validator-inbox");
        expect(validator).toContain("resolveValidatorInboxScope");
        expect(admin).toContain("@/lib/validator-inbox");
        expect(admin).toContain("resolveValidatorInboxScope");
    });

    it("le client de la boîte staff utilise l'intervalle adaptatif", () => {
        const client = readFileSync(
            "src/app/dashboard/[guildId]/_components/validator-inbox-client.tsx",
            "utf8",
        );
        expect(client).toContain("@/lib/validator-inbox");
        expect(client).toContain("validatorInboxPollMs");
    });
});
