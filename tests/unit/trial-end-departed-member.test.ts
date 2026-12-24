import { describe, expect, it } from "vitest";
import fs from "node:fs";

/**
 * Verrou de non-régression : un membre parti (profil ARCHIVED/BANNED ou fiche
 * registre d'un discordId absent du serveur) ne doit plus déclencher les
 * embeds « fin d'essai » / « J-3 » dans le salon staff.
 */
describe("notifications de fin d'essai — membres partis exclus", () => {
    const source = fs.readFileSync("src/server/actions/trial-end-actions.ts", "utf8");

    it("ne retient que les profils ACTIVE pour les essais", () => {
        const profileQuery = source.slice(
            source.indexOf("db.userProfile.findMany"),
            source.indexOf("db.memberRegistryEntry.findMany"),
        );
        expect(profileQuery).toMatch(/status:\s*"ACTIVE"/);
    });

    it("vérifie la présence Discord avant de notifier (membres partis / registre fantôme)", () => {
        expect(source).toContain("fetchAllGuildMembers");
        expect(source).toMatch(/presentDiscordIds|discordMemberIds/);
    });

    it("retire les fiches registre quand le membre quitte (bot et synchro)", () => {
        const bot = fs.readFileSync("services/discord-bot/index.ts", "utf8");
        expect(bot).toMatch(/memberRegistryEntry\.deleteMany/);
        // Le nettoyage doit couvrir les membres SANS compte SigilOS (return plus bas)
        // et les bans Discord (return de la branche isBan).
        const cleanupAt = bot.indexOf("memberRegistryEntry.deleteMany");
        const noAccountReturnAt = bot.indexOf("if (!account) return;", cleanupAt);
        expect(cleanupAt).toBeGreaterThan(-1);
        expect(noAccountReturnAt).toBeGreaterThan(cleanupAt);
        expect(fs.readFileSync("src/server/actions/sync-actions.ts", "utf8")).toMatch(
            /memberRegistryEntry\.deleteMany/,
        );
    });
});
