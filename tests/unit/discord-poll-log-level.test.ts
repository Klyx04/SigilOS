import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindUnique, mockUpdateChannelMessage, mockSendChannelMessage } = vi.hoisted(() => ({
    mockFindUnique: vi.fn(),
    mockUpdateChannelMessage: vi.fn(),
    mockSendChannelMessage: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    db: { discordPoll: { findUnique: (...args: any[]) => mockFindUnique(...args) } },
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/server/discord", () => ({
    updateChannelMessage: (...args: any[]) => mockUpdateChannelMessage(...args),
    sendChannelMessage: (...args: any[]) => mockSendChannelMessage(...args),
}));

import { publishDiscordPoll } from "@/server/polls/discord-poll-service";
import { DiscordApiError } from "@/lib/discord-api-errors";
import { logger } from "@/lib/logger";

const POLL = {
    id: "poll-1",
    guildId: "guild-internal",
    status: "ACTIVE",
    title: "Sondage test",
    description: null,
    expiresAt: new Date("2027-01-01T00:00:00Z"),
    allowMultipleVotes: false,
    discordChannelId: "123456789012345678",
    discordMessageId: "234567890123456789",
    creator: { pseudoDofus: "Test", discordNickname: null, user: { name: "Test", image: null } },
    guild: { discordGuildId: "999999999999999999" },
    options: [],
};

beforeEach(() => {
    vi.clearAllMocks();
    mockFindUnique.mockResolvedValue(POLL);
});

describe("publishDiscordPoll — niveau de log (Sentry JAVASCRIPT-NEXTJS-3R)", () => {
    it("message/salon introuvable (404 Discord) → warn, pas error", async () => {
        mockUpdateChannelMessage.mockRejectedValueOnce(
            new DiscordApiError("Salon ou message introuvable", 404)
        );

        const result = await publishDiscordPoll("poll-1");

        expect(result).toBe("failed");
        expect(logger.warn).toHaveBeenCalledWith(
            expect.stringContaining("publication ignorée"),
            expect.objectContaining({ error: expect.stringContaining("Salon ou message introuvable") })
        );
        expect(logger.error).not.toHaveBeenCalled();
    });

    it("erreur inattendue (non classée) → reste en error", async () => {
        mockUpdateChannelMessage.mockRejectedValueOnce(new Error("boom inconnu"));

        const result = await publishDiscordPoll("poll-1");

        expect(result).toBe("failed");
        expect(logger.error).toHaveBeenCalledWith(
            "[DiscordPoll] publication en échec",
            { error: "Error: boom inconnu" }
        );
        expect(logger.warn).not.toHaveBeenCalled();
    });
});
