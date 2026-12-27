/**
 * Chargement serveur du catalogue de cartes client (`dungeon_maps` + `dungeons` + `subareas`) :
 * sélection du snapshot de référence, cache mémoire, single-flight, cache négatif et repli stale.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockSnapshotFindMany = vi.fn();
vi.mock("@/lib/prisma", () => ({
    db: {
        gameDataSnapshot: {
            findMany: (...args: any[]) => mockSnapshotFindMany(...args),
        },
    },
}));

vi.mock("node:fs", () => ({
    existsSync: () => true,
}));

const mockStreamNdjsonRecords = vi.fn();
vi.mock("@/server/game-data-ndjson", () => ({
    streamNdjsonRecords: (...args: any[]) => mockStreamNdjsonRecords(...args),
}));

vi.mock("@/server/game-data-snapshot-storage", () => ({
    clientSnapshotDatasetPath: (_version: string, _sha: string, dataset: string) => `/fake/${dataset}.ndjson.gz`,
}));

vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
    getClientDungeonInfoFromSnapshot,
    getClientMapDataFromSnapshot,
    loadClientDungeonCatalog,
    resetClientDungeonCatalogCache,
} from "@/server/game/client-dungeon-catalog";

const STABLE_SNAPSHOT = {
    id: "snap-stable",
    clientVersion: "3.8.4.9",
    snapshotSha256: "a".repeat(64),
    environment: "stable",
};

const FIXTURE_DATASETS: Record<string, unknown[]> = {
    dungeon_maps: [
        {
            id: 5242883,
            name: "Grotte Test - Première salle",
            dungeon_ids: [25],
            blocked: [5],
            holes: [6],
            red: [7],
            blue: [8],
            cells_count: 560,
            pos_x: -59,
            pos_y: 15,
            sub_area_id: 460,
        },
    ],
    dungeons: [
        { id: 25, name: "Grotte Test", bosses: [1027], boss_names: ["Corailleur Test"], map_ids: [5242883] },
    ],
    subareas: [{ id: 460, name: "Sous-zone Test" }],
};

let now = 1_700_000_000_000;

async function* streamFixture(filePath: string) {
    const dataset = filePath.includes("dungeon_maps")
        ? "dungeon_maps"
        : filePath.includes("dungeons")
          ? "dungeons"
          : "subareas";
    for (const row of FIXTURE_DATASETS[dataset] ?? []) yield row as Record<string, unknown>;
}

beforeEach(() => {
    vi.clearAllMocks();
    resetClientDungeonCatalogCache();
    vi.stubEnv("VITEST", "false");
    now = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    mockStreamNdjsonRecords.mockImplementation((filePath: string) => streamFixture(filePath));
    mockSnapshotFindMany.mockResolvedValue([STABLE_SNAPSHOT]);
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
});

describe("loadClientDungeonCatalog", () => {
    it("lit le snapshot stable et construit l'index (grille, sous-zone, donjon résolus)", async () => {
        const index = await loadClientDungeonCatalog();
        expect(index?.roomsById.size).toBe(1);
        const map = await getClientMapDataFromSnapshot(5242883);
        expect(map?.subarea).toEqual({ id: 460, name: "Sous-zone Test" });
        expect(map?.coordinates).toEqual({ x: -59, y: 15 });
        expect(map?.allyCells).toEqual([8]);
        const dungeon = await getClientDungeonInfoFromSnapshot("Corailleur Test", "Grotte Test");
        expect(dungeon?.dungeonId).toBe(25);
        expect(dungeon?.maps[0]).toMatchObject({ id: 5242883, fromClient: true, isBoss: true });
        // Le snapshot stable est prioritaire : une seule requête `findMany`.
        expect(mockSnapshotFindMany).toHaveBeenCalledTimes(1);
        expect(mockSnapshotFindMany.mock.calls[0][0].where).toEqual({ status: "COMPLETE", environment: { not: "beta" } });
    });

    it("single-flight + cache mémoire : deux appels concurrents ne lisent le snapshot qu'une fois", async () => {
        const [a, b] = await Promise.all([loadClientDungeonCatalog(), loadClientDungeonCatalog()]);
        expect(a).toBe(b);
        await loadClientDungeonCatalog();
        expect(mockSnapshotFindMany).toHaveBeenCalledTimes(1);
        expect(mockStreamNdjsonRecords).toHaveBeenCalledTimes(3);
    });

    it("sans snapshot : cache négatif court (pas de requête DB à chaque appel)", async () => {
        mockSnapshotFindMany.mockResolvedValue([]);
        expect(await loadClientDungeonCatalog()).toBeNull();
        expect(await loadClientDungeonCatalog()).toBeNull();
        expect(mockSnapshotFindMany).toHaveBeenCalledTimes(2); // stable + dernier = 1 passe
        now += 6 * 60 * 1000;
        await loadClientDungeonCatalog();
        expect(mockSnapshotFindMany).toHaveBeenCalledTimes(4);
    });

    it("panne au rafraîchissement : sert le dernier index en mémoire (repli stale)", async () => {
        const first = await loadClientDungeonCatalog();
        expect(first).not.toBeNull();
        now += 6 * 60 * 1000;
        mockSnapshotFindMany.mockRejectedValue(new Error("db hoquet"));
        const second = await loadClientDungeonCatalog();
        expect(second).toBe(first);
    });

    it("sans snapshot stable, prend le dernier COMPLETE (préversion bêta)", async () => {
        mockSnapshotFindMany
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ ...STABLE_SNAPSHOT, id: "snap-beta", environment: "beta" }]);
        const index = await loadClientDungeonCatalog();
        expect(index?.roomsById.size).toBe(1);
        expect(mockSnapshotFindMany).toHaveBeenCalledTimes(2);
    });
});
