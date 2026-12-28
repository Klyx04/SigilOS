/**
 * Lot 2 — action serveur God des snapshots client : RBAC fail-closed (super-admin OU brique
 * `game-data`), lecture seule.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockIsSuperAdmin = vi.fn();
const mockCanAccessBrick = vi.fn();
const mockList = vi.fn();
const mockIconStatus = vi.fn();

vi.mock("@/server/actions/super-admin-actions", () => ({
    isSuperAdmin: (...args: unknown[]) => mockIsSuperAdmin(...args),
    canAccessBrick: (...args: unknown[]) => mockCanAccessBrick(...args),
}));
vi.mock("@/server/game-data-snapshots", () => ({
    listClientSnapshotsForGod: (...args: unknown[]) => mockList(...args),
}));
vi.mock("@/server/game-data-icon-pack", () => ({
    readGameDataIconPackStatus: (...args: unknown[]) => mockIconStatus(...args),
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import {
    getGameDataClientSnapshotsAction,
    getGameDataIconPackStatusAction,
} from "@/server/actions/game-data-snapshot-actions";

beforeEach(() => {
    vi.clearAllMocks();
    mockIsSuperAdmin.mockResolvedValue(false);
    mockCanAccessBrick.mockResolvedValue(false);
    mockList.mockResolvedValue([]);
    mockIconStatus.mockResolvedValue(null);
});

describe("getGameDataClientSnapshotsAction", () => {
    it("refuse un utilisateur sans accès game-data (fail-closed)", async () => {
        const res = await getGameDataClientSnapshotsAction();
        expect(res.success).toBe(false);
        expect(mockList).not.toHaveBeenCalled();
    });

    it("autorise un super-admin", async () => {
        mockIsSuperAdmin.mockResolvedValue(true);
        mockList.mockResolvedValue([{ id: "snap_1", clientVersion: "3.8.8.17" }]);
        const res = await getGameDataClientSnapshotsAction(5);
        expect(res.success).toBe(true);
        expect(res.data).toHaveLength(1);
        expect(mockList).toHaveBeenCalledWith(5);
    });

    it("autorise un sous-god porteur de la brique game-data", async () => {
        mockCanAccessBrick.mockImplementation(async (brick: string) => brick === "game-data");
        const res = await getGameDataClientSnapshotsAction();
        expect(res.success).toBe(true);
        expect(mockCanAccessBrick).toHaveBeenCalledWith("game-data");
    });

    it("renvoie une erreur propre si la lecture échoue", async () => {
        mockIsSuperAdmin.mockResolvedValue(true);
        mockList.mockRejectedValue(new Error("db down"));
        const res = await getGameDataClientSnapshotsAction();
        expect(res.success).toBe(false);
        expect(res.error).toBeTruthy();
    });
});

describe("getGameDataIconPackStatusAction", () => {
    it("refuse sans accès game-data (fail-closed)", async () => {
        const res = await getGameDataIconPackStatusAction();
        expect(res.success).toBe(false);
        expect(mockIconStatus).not.toHaveBeenCalled();
    });

    it("renvoie l'état du pack pour un super-admin", async () => {
        mockIsSuperAdmin.mockResolvedValue(true);
        mockIconStatus.mockResolvedValue({ packId: "a".repeat(64), clientVersion: "3.8.4.9", totalEntries: 2 });
        const res = await getGameDataIconPackStatusAction();
        expect(res.success).toBe(true);
        expect(res.data).toMatchObject({ clientVersion: "3.8.4.9", totalEntries: 2 });
    });

    it("renvoie une erreur propre si la lecture échoue", async () => {
        mockIsSuperAdmin.mockResolvedValue(true);
        mockIconStatus.mockRejectedValue(new Error("disk"));
        const res = await getGameDataIconPackStatusAction();
        expect(res.success).toBe(false);
        expect(res.error).toBeTruthy();
    });
});
