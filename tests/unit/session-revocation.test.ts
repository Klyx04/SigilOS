import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGet = vi.fn();
const mockSet = vi.fn();
const mockDel = vi.fn();
vi.mock("@/lib/redis", () => ({
    redis: {
        get: (...args: any[]) => mockGet(...args),
        set: (...args: any[]) => mockSet(...args),
        del: (...args: any[]) => mockDel(...args),
    },
}));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import {
    sessionRevocationKey,
    SESSION_REVOCATION_TTL_SECONDS,
    isUserSessionRevoked,
    revokeUserSessions,
} from "@/lib/session-revocation";

beforeEach(() => {
    vi.clearAllMocks();
});

describe("sessionRevocationKey — clé stable et bornée", () => {
    it("préfixe par utilisateur interne", () => {
        expect(sessionRevocationKey("user-1")).toBe("auth:revoked:user:user-1");
    });

    it("borne la durée à la fenêtre max du JWT (7 jours)", () => {
        expect(SESSION_REVOCATION_TTL_SECONDS).toBe(7 * 24 * 60 * 60);
    });
});

describe("isUserSessionRevoked / revokeUserSessions — comportement Redis", () => {
    it("marqueur présent → session révoquée", async () => {
        mockGet.mockResolvedValue("1");
        await expect(isUserSessionRevoked("user-1")).resolves.toBe(true);
    });

    it("marqueur absent → session active", async () => {
        mockGet.mockResolvedValue(null);
        await expect(isUserSessionRevoked("user-1")).resolves.toBe(false);
    });

    it("panne Redis → fail-closed (session refusée)", async () => {
        mockGet.mockRejectedValue(new Error("redis down"));
        await expect(isUserSessionRevoked("user-1")).resolves.toBe(true);
    });

    it("pose le marqueur avec la clé et le TTL attendus", async () => {
        mockSet.mockResolvedValue("OK");
        await revokeUserSessions("user-42");
        expect(mockSet).toHaveBeenCalledWith(
            "auth:revoked:user:user-42",
            "1",
            "EX",
            SESSION_REVOCATION_TTL_SECONDS,
        );
    });
});
