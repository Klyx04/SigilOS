import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth, mockGetUserContext, mockFindFirst, mockGetDetails } = vi.hoisted(() => ({
    mockAuth: vi.fn(),
    mockGetUserContext: vi.fn(),
    mockFindFirst: vi.fn(),
    mockGetDetails: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: (...args: any[]) => mockAuth(...args) }));
vi.mock("@/server/actions/user-actions", () => ({
    getUserContext: (...args: any[]) => mockGetUserContext(...args),
}));
vi.mock("@/lib/prisma", () => ({
    db: {
        userProfile: { findFirst: (...args: any[]) => mockFindFirst(...args) },
    },
}));
vi.mock("@/lib/encryption", () => ({ decrypt: () => "decrypted-key" }));
vi.mock("@/lib/redis", () => ({ redis: { get: vi.fn(), set: vi.fn() } }));
vi.mock("@/lib/logger", () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/metamob-client", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/metamob-client")>();
    return { ...actual, getKralamoureEventDetails: (...args: any[]) => mockGetDetails(...args) };
});

import { getExternalKralamoureDetails } from "@/server/actions/event-actions";
import { MetamobApiError } from "@/lib/metamob-client";
import { logger } from "@/lib/logger";

beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: "internal-user" } });
    mockGetUserContext.mockResolvedValue({ isAuthenticated: true, isMember: true, guildId: "guild-internal" });
    mockFindFirst.mockResolvedValue({ metamobApiKey: "encrypted-key" });
});

describe("getExternalKralamoureDetails — niveau de log (Sentry JAVASCRIPT-NEXTJS-3Z)", () => {
    it("404 Metamob (événement supprimé/inexistant) → warn, pas error, retour null", async () => {
        mockGetDetails.mockRejectedValueOnce(new MetamobApiError("NOT_FOUND", "Ressource introuvable"));

        const result = await getExternalKralamoureDetails(5093, "guild-internal", 0);

        expect(result).toBeNull();
        expect(logger.warn).toHaveBeenCalledWith(
            "[getExternalKralamoureDetails] Événement introuvable (404), ignoré",
            { kralaId: 5093, keySource: "user" }
        );
        expect(logger.error).not.toHaveBeenCalled();
    });

    it("panne réseau/API (non 404) → reste en error", async () => {
        mockGetDetails.mockRejectedValueOnce(new MetamobApiError("API_UNAVAILABLE", "Metamob.fr est temporairement indisponible."));

        const result = await getExternalKralamoureDetails(5093, "guild-internal", 0);

        expect(result).toBeNull();
        expect(logger.error).toHaveBeenCalledWith(
            "[getExternalKralamoureDetails] Failed:",
            expect.objectContaining({ kralaId: 5093, keySource: "user" })
        );
        expect(logger.warn).not.toHaveBeenCalled();
    });
});
