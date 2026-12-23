/**
 * Lot 2 ter — actions God du changelog Discord : RBAC fail-closed, validation du snapshot,
 * garde d'anomalie explicite (`allowAnomaly`), délégation à la publication.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
    mockIsSuperAdmin,
    mockCanAccessBrick,
    mockEnsure,
    mockConfigChannel,
    mockFindUnique,
    mockRevalidate,
    mockAuth,
    mockRateLimit,
} = vi.hoisted(() => ({
    mockIsSuperAdmin: vi.fn(),
    mockCanAccessBrick: vi.fn(),
    mockEnsure: vi.fn(),
    mockConfigChannel: vi.fn(),
    mockFindUnique: vi.fn(),
    mockRevalidate: vi.fn(),
    mockAuth: vi.fn(),
    mockRateLimit: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: (...args: unknown[]) => mockAuth(...args) }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: (...args: unknown[]) => mockRateLimit(...args) }));
vi.mock("@/server/actions/super-admin-actions", () => ({
    isSuperAdmin: (...args: unknown[]) => mockIsSuperAdmin(...args),
    canAccessBrick: (...args: unknown[]) => mockCanAccessBrick(...args),
}));
vi.mock("@/server/game-data-changelog", () => ({
    ensurePublishedClientChangelog: (...args: unknown[]) => mockEnsure(...args),
    getConfiguredChangelogChannelId: () => mockConfigChannel(),
}));
vi.mock("@/lib/prisma", () => ({
    db: { gameDataSnapshot: { findUnique: (...args: unknown[]) => mockFindUnique(...args) } },
}));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => mockRevalidate(...args) }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
const { mockReadSummary } = vi.hoisted(() => ({ mockReadSummary: vi.fn() }));
vi.mock("@/server/game-data-changelog-store", () => ({
    readChangelogEditionSummary: (...args: unknown[]) => mockReadSummary(...args),
}));

import {
    getGameDataChangelogConfigAction,
    publishGameDataChangelogAction,
} from "@/server/actions/game-data-changelog-actions";

const SNAPSHOT_ID = "snap_lot2ter";

beforeEach(() => {
    vi.clearAllMocks();
    mockIsSuperAdmin.mockResolvedValue(true);
    mockCanAccessBrick.mockResolvedValue(false);
    mockConfigChannel.mockReturnValue("123456789012345678");
    mockFindUnique.mockResolvedValue({ status: "COMPLETE", hasChanges: true, anomaly: false });
    mockEnsure.mockResolvedValue({
        status: "published",
        messageId: "999888777666555444",
        edition: { channelId: "123456789012345678" },
    });
    mockAuth.mockResolvedValue({ user: { id: "admin_1" } });
    mockRateLimit.mockResolvedValue({ success: true, remaining: 5, reset: Date.now() + 60_000 });
    mockReadSummary.mockResolvedValue(null);
});

describe("publishGameDataChangelogAction", () => {
    it("refuse un utilisateur sans accès game-data (fail-closed)", async () => {
        mockIsSuperAdmin.mockResolvedValue(false);
        const res = await publishGameDataChangelogAction(SNAPSHOT_ID, {});
        expect(res.success).toBe(false);
        expect(mockEnsure).not.toHaveBeenCalled();
    });

    it("refuse un identifiant de snapshot invalide", async () => {
        const res = await publishGameDataChangelogAction("../evil", {});
        expect(res.success).toBe(false);
        expect(mockFindUnique).not.toHaveBeenCalled();
    });

    it("refuse un snapshot non clôturé ou sans changement", async () => {
        mockFindUnique.mockResolvedValueOnce({ status: "RECEIVING", hasChanges: true, anomaly: false });
        expect((await publishGameDataChangelogAction(SNAPSHOT_ID, {})).success).toBe(false);
        mockFindUnique.mockResolvedValueOnce({ status: "COMPLETE", hasChanges: false, anomaly: false });
        expect((await publishGameDataChangelogAction(SNAPSHOT_ID, {})).success).toBe(false);
        expect(mockEnsure).not.toHaveBeenCalled();
    });

    it("anomalie : refuse sans confirmation explicite, accepte avec allowAnomaly", async () => {
        mockFindUnique.mockResolvedValue({ status: "COMPLETE", hasChanges: true, anomaly: true });
        const refused = await publishGameDataChangelogAction(SNAPSHOT_ID, {});
        expect(refused.success).toBe(false);
        expect(refused.error).toContain("anomalie");
        expect(mockEnsure).not.toHaveBeenCalled();

        const accepted = await publishGameDataChangelogAction(SNAPSHOT_ID, { allowAnomaly: true });
        expect(accepted.success).toBe(true);
        expect(mockEnsure).toHaveBeenCalledWith(SNAPSHOT_ID, {
            auto: false,
            refresh: false,
            allowBranchMismatch: true,
        });
        expect(mockRevalidate).toHaveBeenCalledWith("/god");
        expect(accepted.data).toEqual({
            messageId: "999888777666555444",
            channelId: "123456789012345678",
        });
    });

    it("propage une erreur bornée si la publication échoue", async () => {
        mockEnsure.mockRejectedValueOnce(new Error("Salon changelog non configuré (GAME_DATA_CHANGELOG_CHANNEL_ID)"));
        const res = await publishGameDataChangelogAction(SNAPSHOT_ID, {});
        expect(res.success).toBe(false);
        expect(res.error).toContain("GAME_DATA_CHANGELOG_CHANNEL_ID");
    });

    it("rate-limit de mutation : refuse au-delà du quota (clé par admin God)", async () => {
        mockRateLimit.mockResolvedValueOnce({ success: false, remaining: 0, reset: Date.now() + 30_000 });
        const res = await publishGameDataChangelogAction(SNAPSHOT_ID, {});
        expect(res.success).toBe(false);
        expect(res.error).toContain("Trop de publications");
        expect(mockRateLimit).toHaveBeenCalledWith("god-game-data-changelog:admin_1", 6, 60_000);
        expect(mockEnsure).not.toHaveBeenCalled();
    });

    it("changement de branche : refuse sans confirmation explicite, accepte avec allowAnomaly", async () => {
        mockReadSummary.mockResolvedValue({
            status: "DRAFT",
            publishedAt: null,
            lastError: null,
            totalCount: 5,
            branchMismatch: true,
        });
        const refused = await publishGameDataChangelogAction(SNAPSHOT_ID, {});
        expect(refused.success).toBe(false);
        expect(refused.error).toContain("Changement de branche");
        expect(mockEnsure).not.toHaveBeenCalled();
        const accepted = await publishGameDataChangelogAction(SNAPSHOT_ID, { allowAnomaly: true });
        expect(accepted.success).toBe(true);
        expect(mockEnsure).toHaveBeenCalledWith(SNAPSHOT_ID, {
            auto: false,
            refresh: false,
            allowBranchMismatch: true,
        });
    });

    it("refuse si aucune session (clé de rate-limit impossible)", async () => {
        mockAuth.mockResolvedValueOnce(null);
        const res = await publishGameDataChangelogAction(SNAPSHOT_ID, {});
        expect(res.success).toBe(false);
        expect(mockRateLimit).not.toHaveBeenCalled();
        expect(mockEnsure).not.toHaveBeenCalled();
    });

    it("autorise un sous-god porteur de la brique game-data", async () => {
        mockIsSuperAdmin.mockResolvedValue(false);
        mockCanAccessBrick.mockImplementation(async (brick: string) => brick === "game-data");
        const res = await publishGameDataChangelogAction(SNAPSHOT_ID, {});
        expect(res.success).toBe(true);
    });
});

describe("getGameDataChangelogConfigAction", () => {
    it("refuse sans accès puis renvoie l'état du salon configuré", async () => {
        mockIsSuperAdmin.mockResolvedValue(false);
        expect((await getGameDataChangelogConfigAction()).success).toBe(false);
        mockIsSuperAdmin.mockResolvedValue(true);
        const res = await getGameDataChangelogConfigAction();
        expect(res).toEqual({ success: true, data: { channelConfigured: true } });
    });
});
