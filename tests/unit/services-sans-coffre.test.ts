/**
 * Services 5a — suppression complète du **Coffre de guilde** + fiabilisation de la config Discord.
 *
 * Décision produit (28/12/2026) : le Coffre (table `VaultEntry`, actions, uploads/preuves,
 * salon, onglet, admin, crons, recherche, activité) est retiré ; les **prêts** restent.
 * Le mapping Discord est corrigé par onglet : annonces = forum dédié, demandes/avis =
 * salon des demandes, prêts = salon des prêts. Seul l'admin voit la checklist ; le module
 * reste utilisable sans Discord côté membre.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const SERVICES = "src/app/dashboard/[guildId]/services";

describe("Services 5a — le Coffre est retiré", () => {
    it("schéma Prisma : plus de VaultEntry, VaultAction ni colonnes coffre", () => {
        const schema = read("prisma/schema.prisma");
        expect(schema).not.toContain("model VaultEntry");
        expect(schema).not.toContain("enum VaultAction");
        expect(schema).not.toContain("vaultNotifyChannelId");
        expect(schema).not.toContain("serviceVaultEnabled");
        expect(schema).not.toContain("serviceVaultMessage");
    });

    it("migration destructive dédiée (table + type + colonnes)", () => {
        const migration = "prisma/migrations/20271228160000_remove_services_vault/migration.sql";
        expect(existsSync(path.join(ROOT, migration))).toBe(true);
        const sql = read(migration);
        expect(sql).toContain('DROP TABLE IF EXISTS "VaultEntry"');
        expect(sql).toContain('DROP TYPE IF EXISTS "VaultAction"');
        expect(sql).toContain('DROP COLUMN IF EXISTS "vaultNotifyChannelId"');
        expect(sql).toContain('DROP COLUMN IF EXISTS "serviceVaultEnabled"');
        expect(sql).toContain('DROP COLUMN IF EXISTS "serviceVaultMessage"');
        expect(sql).not.toContain('DROP TABLE IF EXISTS "GuildLoan"');
        expect(sql).not.toContain('DROP COLUMN IF EXISTS "loansNotifyChannelId"');
    });

    it("les fichiers du Coffre sont supprimés", () => {
        for (const file of [
            `${SERVICES}/_components/vault-form.tsx`,
            `${SERVICES}/_components/vault-table.tsx`,
            "src/server/actions/vault-actions.ts",
        ]) {
            expect(existsSync(path.join(ROOT, file)), file).toBe(false);
        }
    });

    it("plus aucune référence VaultEntry / vault-actions / onglet Coffre dans le code", () => {
        const surfaces = [
            `${SERVICES}/page.tsx`,
            `${SERVICES}/_components/passages-client.tsx`,
            "src/server/actions/admin-actions.ts",
            "src/server/actions/storage-actions.ts",
            "src/server/actions/search-actions.ts",
            "src/app/api/cron/cleanup-proofs/route.ts",
            "src/components/layout/command-menu.tsx",
            "src/server/actions/services-constants.ts",
        ];
        for (const file of surfaces) {
            const source = read(file);
            expect(source, file).not.toContain("vaultEntry");
            expect(source, file).not.toContain("vault-actions");
            expect(source, file).not.toContain("VAULT_ACTION");
        }
        const client = read(`${SERVICES}/_components/passages-client.tsx`);
        expect(client).not.toContain("VaultTable");
        expect(client).not.toContain("VaultForm");
        expect(client).not.toContain('"coffre"');
        expect(client).not.toContain("Coffre");
    });

    it("les prêts sont conservés (page, formulaire, carte, actions)", () => {
        const page = read(`${SERVICES}/page.tsx`);
        expect(page).toContain("getLoans(guildId)");
        expect(page).not.toContain("getVaultEntries");
        expect(existsSync(path.join(ROOT, `${SERVICES}/_components/loan-form.tsx`))).toBe(true);
        expect(existsSync(path.join(ROOT, `${SERVICES}/_components/loan-card.tsx`))).toBe(true);
        const admin = read("src/server/actions/admin-actions.ts");
        expect(admin).toContain("export async function getLoansConfig");
        expect(admin).not.toContain("getVaultConfig");
        expect(admin).not.toContain("updateVaultChannel");
    });
});

describe("Services 5a — configuration Discord corrigée par onglet", () => {
    const client = read(`${SERVICES}/_components/passages-client.tsx`);

    it("annonces → forum dédié, demandes/avis → salon des demandes, prêts → salon des prêts", () => {
        expect(client).toContain("tab === \"services\" ? listingsDiscordConfigured");
        expect(client).toContain("tab === \"demandes\" || tab === \"feedbacks\" ? servicesDiscordConfigured");
        expect(client).toContain(": loansDiscordConfigured");
    });

    it("le bandeau de configuration est réservé à l'admin, et les membres ne sont plus bloqués", () => {
        expect(client).toContain("const showDiscordWarning = isAdmin && !isCurrentDiscordConfigured;");
        expect(client).toContain("{showDiscordWarning && (");
        expect(client).not.toContain("discordBlocked");
    });

    it("la page transmet les trois configurations distinctes", () => {
        const page = read(`${SERVICES}/page.tsx`);
        expect(page).toContain("servicesDiscordConfigured={servicesDiscordConfigured}");
        expect(page).toContain("listingsDiscordConfigured={listingsDiscordConfigured}");
        expect(page).toContain("loansDiscordConfigured={loansDiscordConfigured}");
    });

    it("l'admin des services ne pilote plus de salon coffre", () => {
        const adminUi = read("src/app/dashboard/[guildId]/admin/_components/loans-settings-client.tsx");
        expect(adminUi).not.toContain("getVaultConfig");
        expect(adminUi).not.toContain("updateVaultChannel");
        expect(adminUi).not.toContain("vault");
        expect(adminUi).toContain("getServicesStatusConfig");
        expect(adminUi).toContain("getLoansConfig");
    });
});
