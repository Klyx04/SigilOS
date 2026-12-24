import { describe, expect, it } from "vitest";
import { matchesGuildOwner } from "@/lib/god-guild-owner";

/**
 * D7 a normalisé `GuildConfig.ownerId` vers `User.id`, mais des guildes portent
 * encore un snowflake transitoire. Une seule règle doit reconnaître le
 * propriétaire dans les deux formats, côté serveur comme côté UI.
 */
describe("matchesGuildOwner — formats interne et snowflake", () => {
    const USER_ID = "cmowner000000000000000001";
    const DISCORD_ID = "123456789012345678";

    it("reconnaît le propriétaire quand ownerId porte l'identifiant interne", () => {
        expect(matchesGuildOwner(USER_ID, { userId: USER_ID, discordId: DISCORD_ID })).toBe(true);
    });

    it("reconnaît le propriétaire quand ownerId porte encore le snowflake", () => {
        expect(matchesGuildOwner(DISCORD_ID, { userId: USER_ID, discordId: DISCORD_ID })).toBe(true);
    });

    it("refuse un autre membre dans les deux formats", () => {
        expect(matchesGuildOwner(USER_ID, { userId: "autre", discordId: DISCORD_ID })).toBe(false);
        expect(matchesGuildOwner(DISCORD_ID, { userId: USER_ID, discordId: "999999999999999999" })).toBe(false);
    });

    it("refuse un ownerId nul ou vide", () => {
        expect(matchesGuildOwner(null, { userId: USER_ID, discordId: DISCORD_ID })).toBe(false);
        expect(matchesGuildOwner("   ", { userId: USER_ID, discordId: DISCORD_ID })).toBe(false);
    });

    it("ne confond pas un identifiant interne avec le snowflake fourni", () => {
        expect(matchesGuildOwner(USER_ID, { userId: "autre", discordId: USER_ID })).toBe(false);
    });
});
