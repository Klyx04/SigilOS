import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const enqueueCalls: any[] = [];
vi.mock("@/server/discord-outbox", () => ({
    enqueueDiscordWrite: vi.fn(async (job: any) => {
        enqueueCalls.push(job);
        return "job-id";
    }),
}));

import { sendChannelMessage } from "@/server/discord";

const ROLE_A = "111111111111111111";
const ROLE_B = "222222222222222222";
const USER_A = "333333333333333333";

beforeEach(() => {
    enqueueCalls.length = 0;
    process.env.DISCORD_BOT_TOKEN = "test-token";
    process.env.DISCORD_OUTBOX_ENABLED = "true";
});

afterEach(() => {
    delete process.env.DISCORD_BOT_TOKEN;
    delete process.env.DISCORD_OUTBOX_ENABLED;
});

describe("Discord allowed_mentions — payload valide (code 50035)", () => {
    it("déduplique un rôle présent à la fois dans content et mentionContent", async () => {
        const mention = `Bonjour <@&${ROLE_A}> !`;
        await sendChannelMessage("123456789012345678", mention, {
            embedTitle: "Bonus de Guilde",
            embedDescription: "Description",
            mentionContent: mention,
        });

        expect(enqueueCalls).toHaveLength(1);
        const body = enqueueCalls[0].body;
        expect(body.content).toBe(mention);
        expect(body.allowed_mentions.roles).toEqual([ROLE_A]);
        // Une liste explicite de rôles ne doit pas être doublée par le parse wildcard.
        expect(body.allowed_mentions.parse).not.toContain("roles");
        expect(body.allowed_mentions.parse).not.toContain("users");
    });

    it("conserve plusieurs rôles distincts sans doublon", async () => {
        const mention = `<@&${ROLE_A}> <@&${ROLE_B}> <@&${ROLE_A}>`;
        await sendChannelMessage("123456789012345678", "", {
            embedTitle: "Titre",
            mentionContent: mention,
        });

        const body = enqueueCalls[0].body;
        expect(body.allowed_mentions.roles).toEqual([ROLE_A, ROLE_B]);
        expect(body.allowed_mentions.parse).toEqual([]);
    });

    it("déduplique les mentions utilisateur et ne met pas users dans parse", async () => {
        const mention = `Salut <@${USER_A}> <@!${USER_A}>`;
        await sendChannelMessage("123456789012345678", mention, {
            embedTitle: "Titre",
            mentionContent: mention,
        });

        const body = enqueueCalls[0].body;
        expect(body.allowed_mentions.users).toEqual([USER_A]);
        expect(body.allowed_mentions.parse).not.toContain("users");
        expect(body.allowed_mentions.parse).not.toContain("roles");
    });

    it("garde @everyone autorisé via parse et transmet le texte brut", async () => {
        await sendChannelMessage("123456789012345678", "", {
            embedTitle: "Titre",
            mentionContent: "Bonjour @everyone !",
        });

        const body = enqueueCalls[0].body;
        expect(body.content).toBe("Bonjour @everyone !");
        expect(body.allowed_mentions.parse).toContain("everyone");
        expect(body.allowed_mentions.roles).toBeUndefined();
        expect(body.allowed_mentions.users).toBeUndefined();
    });

    it("sans mention : parse conserve le comportement historique", async () => {
        await sendChannelMessage("123456789012345678", "", {
            embedTitle: "Titre",
            embedDescription: "Description",
        });

        const body = enqueueCalls[0].body;
        expect(body.allowed_mentions.parse).toEqual(["roles", "users"]);
        expect(body.allowed_mentions.roles).toBeUndefined();
        expect(body.allowed_mentions.users).toBeUndefined();
    });
});
