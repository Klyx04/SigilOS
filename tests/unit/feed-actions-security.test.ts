/**
 * Feed agrégé — appartenance obligatoire et rafraîchissement forcé rate-limé.
 *
 * Le trou P1 : `getAggregatedFeed`, `getLiveStreamers` et `markFeedAsRead` ne
 * vérifiaient que `isAuthenticated` (pas `isMember`), et `forceRefresh`
 * déclenchait 4 appels externes sans aucune limite.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: vi.fn() }));
vi.mock("@/lib/redis", () => ({
    redis: {
        status: "ready",
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn(),
        smembers: vi.fn().mockResolvedValue([]),
        sadd: vi.fn().mockResolvedValue(1),
        expire: vi.fn().mockResolvedValue(1),
        del: vi.fn().mockResolvedValue(1),
    },
}));
vi.mock("@/lib/feed-aggregators", () => ({
    fetchDofusNews: vi.fn().mockResolvedValue([]),
    fetchTwitchLiveStreams: vi.fn().mockResolvedValue([]),
    fetchYouTubeLatestVideos: vi.fn().mockResolvedValue([]),
    fetchDPLNNews: vi.fn().mockResolvedValue([]),
}));

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        contentCreator: { findMany: vi.fn() },
        contentCache: {
            findFirst: vi.fn(),
            findMany: vi.fn(),
            deleteMany: vi.fn(),
            createMany: vi.fn(),
        },
        user: { findUnique: vi.fn(), update: vi.fn() },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { getUserContext } from "@/server/actions/user-actions";
import { rateLimit } from "@/lib/ratelimit";
import { redis } from "@/lib/redis";
import {
    fetchDofusNews,
    fetchDPLNNews,
    fetchTwitchLiveStreams,
    fetchYouTubeLatestVideos,
} from "@/lib/feed-aggregators";
import { getAggregatedFeed, getLiveStreamers, markFeedAsRead } from "@/server/actions/feed-actions";

const mockedCtx = getUserContext as unknown as ReturnType<typeof vi.fn>;
const mockedRateLimit = rateLimit as unknown as ReturnType<typeof vi.fn>;
const mockedRedisGet = redis.get as unknown as ReturnType<typeof vi.fn>;
const mockedFetchNews = fetchDofusNews as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
    vi.clearAllMocks();
    mockedCtx.mockResolvedValue({ isAuthenticated: true, isMember: true, id: "user-1" });
    mockedRateLimit.mockResolvedValue({ success: true, remaining: 4, reset: Date.now() + 60_000 });
    mockDb.guildConfig.findUnique.mockResolvedValue(null);
    mockDb.contentCreator.findMany.mockResolvedValue([]);
    mockDb.contentCache.findFirst.mockResolvedValue(null);
    mockDb.contentCache.findMany.mockResolvedValue([]);
    mockDb.contentCache.deleteMany.mockResolvedValue({ count: 0 });
    mockDb.contentCache.createMany.mockResolvedValue({ count: 0 });
    mockedRedisGet.mockResolvedValue(null);
});

describe("appartenance requise (pas seulement authentifié)", () => {
    beforeEach(() => {
        mockedCtx.mockResolvedValue({ isAuthenticated: true, isMember: false, id: "user-1" });
    });

    it("getAggregatedFeed refuse un non-membre sans requête ni appel externe", async () => {
        const result = await getAggregatedFeed("guild-1");

        expect(result.success).toBe(false);
        expect(mockDb.contentCreator.findMany).not.toHaveBeenCalled();
        expect(mockedFetchNews).not.toHaveBeenCalled();
    });

    it("getLiveStreamers refuse un non-membre", async () => {
        const result = await getLiveStreamers("guild-1");

        expect(result.success).toBe(false);
        expect(mockedRedisGet).not.toHaveBeenCalled();
    });

    it("markFeedAsRead refuse un non-membre sans écrire", async () => {
        const result = await markFeedAsRead("guild-1");

        expect(result.success).toBe(false);
        expect(mockDb.contentCache.findMany).not.toHaveBeenCalled();
        expect(redis.sadd).not.toHaveBeenCalled();
    });
});

describe("forceRefresh — rate limit avant les appels externes", () => {
    it("refuse quand la limite est atteinte (aucun fetch externe)", async () => {
        mockedRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() + 60_000 });

        const result = await getAggregatedFeed("guild-1", true);

        expect(result.success).toBe(false);
        expect(mockedRateLimit).toHaveBeenCalledTimes(1);
        expect(mockedRateLimit.mock.calls[0][0]).toContain("feed");
        expect(mockedFetchNews).not.toHaveBeenCalled();
        expect(fetchTwitchLiveStreams).not.toHaveBeenCalled();
        expect(fetchYouTubeLatestVideos).not.toHaveBeenCalled();
        expect(fetchDPLNNews).not.toHaveBeenCalled();
    });

    it("autorise un membre sous la limite et déclenche le rafraîchissement", async () => {
        const result = await getAggregatedFeed("guild-1", true);

        expect(result.success).toBe(true);
        expect(mockedRateLimit).toHaveBeenCalledTimes(1);
        expect(mockedFetchNews).toHaveBeenCalledTimes(1);
    });

    it("ne consomme pas le rate limit sur une lecture normale en cache", async () => {
        mockDb.contentCache.findFirst.mockResolvedValue({ fetchedAt: new Date() });

        const result = await getAggregatedFeed("guild-1", false);

        expect(result.success).toBe(true);
        expect(mockedRateLimit).not.toHaveBeenCalled();
        expect(mockedFetchNews).not.toHaveBeenCalled();
    });
});
