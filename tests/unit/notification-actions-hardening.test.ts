/**
 * Actions notifications de guilde — bornes et rate limit des mutations.
 *
 * Le trou P1 : `getAllNotifications` acceptait un `limit` arbitraire sans
 * plafond serveur, et les mutations (`markAsRead`, `markAllAsRead`,
 * `deleteNotification`) n'étaient ni validées par Zod ni limitées.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/redis", () => ({
    redis: {
        del: vi.fn().mockResolvedValue(1),
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn().mockResolvedValue("OK"),
    },
}));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: vi.fn() }));

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        notification: {
            findMany: vi.fn(),
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
        },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { auth } from "@/auth";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { getUserContext } from "@/server/actions/user-actions";
import {
    deleteNotification,
    getAllNotifications,
    markAllAsRead,
    markAsRead,
} from "@/server/actions/notification-actions";

const mockedAuth = auth as unknown as ReturnType<typeof vi.fn>;
const mockedCtx = getUserContext as unknown as ReturnType<typeof vi.fn>;
const mockedRateLimit = rateLimit as unknown as ReturnType<typeof vi.fn>;
const mockedWarn = logger.warn as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
    vi.clearAllMocks();
    mockedAuth.mockResolvedValue({ user: { id: "user-1" } });
    mockedCtx.mockResolvedValue({ isMember: true, isAdmin: false });
    mockedRateLimit.mockResolvedValue({ success: true, remaining: 58, reset: Date.now() + 60_000 });
    mockDb.guildConfig.findUnique.mockResolvedValue(null);
    mockDb.notification.findMany.mockResolvedValue([]);
    mockDb.notification.updateMany.mockResolvedValue({ count: 1 });
    mockDb.notification.deleteMany.mockResolvedValue({ count: 1 });
});

describe("getAllNotifications — limite clampée côté serveur (1..100)", () => {
    it("plafonne une limite excessive à 100", async () => {
        await getAllNotifications("guild-1", 9999);

        expect(mockDb.notification.findMany.mock.calls[0][0].take).toBe(100);
    });

    it("ramène une limite nulle ou négative à 1", async () => {
        await getAllNotifications("guild-1", 0);
        await getAllNotifications("guild-1", -5);

        expect(mockDb.notification.findMany.mock.calls[0][0].take).toBe(1);
        expect(mockDb.notification.findMany.mock.calls[1][0].take).toBe(1);
    });

    it("retombe sur 100 si la limite n'est pas finie", async () => {
        await getAllNotifications("guild-1", Number.NaN);

        expect(mockDb.notification.findMany.mock.calls[0][0].take).toBe(100);
    });
});

describe("mutations notifications de guilde — Zod + rate limit", () => {
    it("markAsRead refuse un identifiant hors bornes sans requête", async () => {
        await markAsRead("x".repeat(65), "guild-1");

        expect(mockDb.notification.updateMany).not.toHaveBeenCalled();
        expect(mockedWarn).toHaveBeenCalled();
    });

    it("markAsRead refuse quand le rate limit est atteint", async () => {
        mockedRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() + 60_000 });

        await markAsRead("n1", "guild-1");

        expect(mockedRateLimit).toHaveBeenCalledTimes(1);
        expect(mockDb.notification.updateMany).not.toHaveBeenCalled();
    });

    it("markAsRead valide passe le rate limit puis écrit", async () => {
        await markAsRead("n1", "guild-1");

        expect(mockedRateLimit).toHaveBeenCalledTimes(1);
        expect(mockDb.notification.updateMany).toHaveBeenCalledTimes(1);
    });

    it("markAllAsRead refuse quand le rate limit est atteint", async () => {
        mockedRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() + 60_000 });

        await markAllAsRead("guild-1");

        expect(mockedRateLimit).toHaveBeenCalledTimes(1);
        expect(mockDb.notification.updateMany).not.toHaveBeenCalled();
    });

    it("deleteNotification refuse un identifiant vide sans requête", async () => {
        const result = await deleteNotification("   ", "guild-1");

        expect(result.success).toBe(false);
        expect(mockDb.notification.deleteMany).not.toHaveBeenCalled();
    });

    it("deleteNotification refuse quand le rate limit est atteint", async () => {
        mockedRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() + 60_000 });

        const result = await deleteNotification("n1", "guild-1");

        expect(result.success).toBe(false);
        expect(result.error).toContain("Trop");
        expect(mockDb.notification.deleteMany).not.toHaveBeenCalled();
    });
});
