/**
 * Accueil du dashboard — statistiques de guilde allégées et croissance honnête.
 *
 * Le dashboard ne consomme que quatre informations de `getGuildStats` :
 * membres actifs, taux de complétion Dofus, meilleur record et évolution des
 * membres. `retention.growth` restait vide : le badge affichait « stable » en
 * permanence. Ce verrou protège :
 * ① l'évolution réelle du mois (arrivées − départs) ;
 * ② la moyenne Dofus calculée sur le même top 10 qu'avant ;
 * ③ le mode vitrine qui ne lit pas le meilleur XP ;
 * ④ l'autorisation vérifiée avant le cache.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb, mockRedis, mockGetUserContext } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        userProfile: { count: vi.fn(), findFirst: vi.fn() },
        playerDofusProgress: { groupBy: vi.fn() },
    },
    mockRedis: { get: vi.fn(), set: vi.fn() },
    mockGetUserContext: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/lib/redis", () => ({ redis: mockRedis }));
vi.mock("@/lib/logger", () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));

import { getGuildStats } from "@/server/actions/guild-stats-actions";

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    mockGetUserContext.mockResolvedValue({ isAuthenticated: true, isMember: true });
    mockRedis.get.mockResolvedValue(null);
    mockRedis.set.mockResolvedValue("OK");
    mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-internal", missionVitrineMode: false });
    mockDb.userProfile.count.mockImplementation(async ({ where }: { where?: Record<string, unknown> }) => {
        if (where?.status === "ACTIVE") return 12;
        if (where?.createdAt) return 4;
        if (where?.archivedAt) return 1;
        return 0;
    });
    mockDb.userProfile.findFirst.mockImplementation(async ({ orderBy }: { orderBy?: Record<string, unknown> }) => {
        if (orderBy?.xp) {
            return {
                discordNickname: "Wylan",
                pseudoDofus: null,
                xp: 1234,
                user: { name: null },
            };
        }
        if (orderBy?.discordJoinedAt) {
            return {
                discordNickname: "Zachte",
                pseudoDofus: null,
                discordJoinedAt: new Date("2020-01-01T00:00:00.000Z"),
                user: { name: null },
            };
        }
        return null;
    });
    mockDb.playerDofusProgress.groupBy.mockResolvedValue([
        { profileId: "p1", _avg: { completionPercent: 80 } },
        { profileId: "p2", _avg: { completionPercent: 40 } },
    ]);
});

describe("getGuildStats — synthèse d'accueil", () => {
    it("calcule l'évolution réelle du mois et la moyenne Dofus du top 10", async () => {
        const res = await getGuildStats("discord-g1");

        expect(res.success).toBe(true);
        expect(res.stats?.activeMembers).toBe(12);
        expect(res.stats?.quests.guildCompletionRate).toBe(60);
        expect(res.stats?.retention.growth.at(-1)).toMatchObject({ joins: 4, leaves: 1 });
        expect(res.stats?.records[0]?.label).toBe("Plus d'XP");
        expect(res.stats?.records[0]?.value).toContain("Wylan");
        expect(mockDb.playerDofusProgress.groupBy).toHaveBeenCalledWith(
            expect.objectContaining({ take: 10 }),
        );
        expect(mockRedis.set).toHaveBeenCalledWith(
            "guild:stats:discord-g1",
            expect.any(String),
            "EX",
            180,
        );
    });

    it("en mode vitrine, ne lit pas le meilleur XP et garde le doyen comme record", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-internal", missionVitrineMode: true });

        const res = await getGuildStats("discord-g1");

        expect(res.success).toBe(true);
        const xpQuery = mockDb.userProfile.findFirst.mock.calls.find(
            ([args]) => Boolean((args as { orderBy?: { xp?: unknown } })?.orderBy?.xp),
        );
        expect(xpQuery).toBeUndefined();
        expect(res.stats?.records[0]?.label).toBe("Doyen de la guilde");
    });

    it("refuse avant même de lire le cache quand le membre n'est pas autorisé", async () => {
        mockGetUserContext.mockResolvedValue({ isAuthenticated: false, isMember: false });

        const res = await getGuildStats("discord-g2");

        expect(res.success).toBe(false);
        expect(mockRedis.get).not.toHaveBeenCalled();
    });

    it("une erreur de configuration ne fait pas éclater la section stats", async () => {
        mockDb.guildConfig.findUnique.mockRejectedValue(new Error("db down"));

        await expect(getGuildStats("discord-g1")).resolves.toMatchObject({ success: false });
    });
});
