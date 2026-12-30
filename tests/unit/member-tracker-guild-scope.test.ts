/**
 * Tracker membre — les signalements et statistiques sont scopés à la guilde demandée.
 *
 * Le trou P1 : `getMemberTrackerTickets` agrégeait tous les signalements de
 * toutes les guildes (where sans `guildId`, y compris le `groupBy` des stats).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/server/actions/super-admin-actions", () => ({ isSuperAdmin: vi.fn() }));
vi.mock("@/server/feedback-ticket-service", () => ({ ensurePublicRef: vi.fn() }));

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        userProfile: { findFirst: vi.fn() },
        supportTicket: {
            findMany: vi.fn(),
            count: vi.fn(),
            groupBy: vi.fn(),
        },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { auth } from "@/auth";
import { getMemberTrackerTickets } from "@/server/actions/god-bugs-actions";
import { buildMemberTrackerWhere } from "@/lib/feedback-ticket-mapping";

const mockedAuth = auth as unknown as ReturnType<typeof vi.fn>;

const INTERNAL_GUILD_ID = "internal-guild-1";

beforeEach(() => {
    vi.clearAllMocks();
    mockedAuth.mockResolvedValue({ user: { id: "user-1" } });
    mockDb.guildConfig.findUnique.mockResolvedValue({ id: INTERNAL_GUILD_ID });
    mockDb.userProfile.findFirst.mockResolvedValue({ id: "profile-1" });
    mockDb.supportTicket.findMany.mockResolvedValue([]);
    mockDb.supportTicket.count.mockResolvedValue(0);
    mockDb.supportTicket.groupBy.mockResolvedValue([]);
});

describe("getMemberTrackerTickets — isolation par guilde", () => {
    it("ajoute `guildId` (id interne résolu) au filtre des tickets, du count et des stats", async () => {
        const result = await getMemberTrackerTickets("discord-guild-1", { search: "bug" });

        expect(result.success).toBe(true);
        expect(mockDb.guildConfig.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({ where: { discordGuildId: "discord-guild-1" } }),
        );
        expect(mockDb.userProfile.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ guildId: INTERNAL_GUILD_ID, userId: "user-1", status: "ACTIVE" }),
            }),
        );

        const findWhere = mockDb.supportTicket.findMany.mock.calls[0][0].where;
        expect(findWhere).toMatchObject({ origin: "FEEDBACK", guildId: INTERNAL_GUILD_ID });

        const countWhere = mockDb.supportTicket.count.mock.calls[0][0].where;
        expect(countWhere.guildId).toBe(INTERNAL_GUILD_ID);

        const groupWhere = mockDb.supportTicket.groupBy.mock.calls[0][0].where;
        expect(groupWhere).toEqual({ origin: "FEEDBACK", guildId: INTERNAL_GUILD_ID });
    });

    it("la règle pure de filtre membre porte la guilde quand elle est fournie", () => {
        const where = buildMemberTrackerWhere({ search: "Pseudo" }, INTERNAL_GUILD_ID);
        expect(where.guildId).toBe(INTERNAL_GUILD_ID);
        expect(where.origin).toBe("FEEDBACK");
        // Sans guilde explicite (règle pure unitaire), pas de champ inventé.
        expect(buildMemberTrackerWhere({})).not.toHaveProperty("guildId");
    });

    it("refuse un non-membre sans interroger les tickets", async () => {
        mockDb.userProfile.findFirst.mockResolvedValue(null);

        const result = await getMemberTrackerTickets("discord-guild-1");

        expect(result.success).toBe(false);
        expect(mockDb.supportTicket.findMany).not.toHaveBeenCalled();
        expect(mockDb.supportTicket.groupBy).not.toHaveBeenCalled();
    });
});
