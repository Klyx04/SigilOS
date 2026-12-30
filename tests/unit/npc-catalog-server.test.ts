/**
 * Chargement serveur de l'annuaire PNJ (`npcs`, quêtes, cartes, marchands) depuis le snapshot
 * client de référence : sélection stable, cache mémoire, single-flight, cache négatif et repli
 * sur le référentiel statique du dépôt quand aucun snapshot n'est disponible.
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

const mockReadFileSync = vi.fn();
vi.mock("node:fs", () => ({
    existsSync: () => true,
    readFileSync: (...args: any[]) => mockReadFileSync(...args),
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
    enrichRushSequencesNpc,
    getClientNpcEntry,
    getClientNpcQuests,
    getClientNpcShops,
    getClientNpcZones,
    getClientQuestNpcs,
    loadNpcCatalog,
    resetNpcCatalogCache,
    resolveQuestNpcLocal,
    searchClientNpcEntries,
} from "@/server/game/npc-catalog";

const STABLE_SNAPSHOT = {
    id: "snap-stable",
    clientVersion: "3.8.4.9",
    snapshotSha256: "a".repeat(64),
    environment: "stable",
};

const FIXTURE_DATASETS: Record<string, Record<string, unknown>[]> = {
    npcs: [
        { id: 196, name: "Wogew l'hewmite", look: "{699||3=14189327|90}", gender: 0 },
        { id: 447, name: "Wally Elconom", look: "{5820}", gender: 0 },
        { id: 2205, name: "Mériana", look: "{2501|||80}", gender: 1 },
    ],
    quests: [
        { id: 18, name: "Wogew l'hewmite", level_min: 1, level_max: 20, type: 0, start_position: [{ map_id: 160695296, npc_id: 196 }] },
        { id: 26, name: "Manuscrit de Terra Cogita", level_min: 10, level_max: 30, type: 1, start_position: [{ map_id: 99092993, npc_id: 447 }] },
        { id: 2490, name: "Bienvenue en Osatopia", level_min: 1, level_max: 1, type: 0, start_position: [] },
    ],
    quest_steps: [
        { id: 55, quest_id: 18 },
        { id: 74, quest_id: 26 },
        { id: 3147, quest_id: 2490 },
    ],
    quest_objectives: [
        { id: 330, step_id: 74, type_id: 1, map_id: 99092993, parameters: { parameter0: 447 } },
        { id: 200, step_id: 74, type_id: 2, map_id: 99092993, parameters: { parameter0: 196 } },
        { id: 18988, step_id: 3147, type_id: 1, map_id: 153092354, parameters: { parameter0: 7123 } },
    ],
    maps: [
        { id: 160695296, sub_area_id: 1 },
        { id: 99092993, sub_area_id: 1 },
        { id: 153092354, sub_area_id: 2 },
    ],
    subareas: [
        { id: 1, area_id: 10, name: "Village d'Amakna", area_name: "Amakna" },
        { id: 2, area_id: 10, name: "Lac de Cania", area_name: "Amakna" },
    ],
    npc_shops: [
        { npc_id: 196, npc_name: "Wogew l'hewmite", map_id: 160695296, x: -32, y: -57, price: 50, items: [{ id: 100, quantity: 1 }] },
    ],
};

const STATIC_FIXTURE = [
    { id: 2205, name: "Mériana statique", look: "{2501|||80}", gender: 1 },
];

let now = 1_700_000_000_000;

async function* streamFixture(filePath: string) {
    const dataset = Object.keys(FIXTURE_DATASETS).find((name) => filePath.includes(`/${name}.ndjson`));
    for (const row of dataset ? FIXTURE_DATASETS[dataset] : []) yield row;
}

beforeEach(() => {
    vi.clearAllMocks();
    resetNpcCatalogCache();
    vi.stubEnv("VITEST", "false");
    now = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    mockStreamNdjsonRecords.mockImplementation((filePath: string) => streamFixture(filePath));
    mockReadFileSync.mockReturnValue(JSON.stringify(STATIC_FIXTURE));
    mockSnapshotFindMany.mockResolvedValue([STABLE_SNAPSHOT]);
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
});

describe("loadNpcCatalog — snapshot client", () => {
    it("lit le snapshot stable et expose quêtes, zones et marchands", async () => {
        const catalog = await loadNpcCatalog();
        expect(catalog.byId.size).toBe(3);
        expect(catalog.unknownNpcIds).toEqual([7123]);

        expect(await searchClientNpcEntries("meriana")).toMatchObject([{ id: 2205, name: "Mériana" }]);
        expect(await getClientNpcEntry(196)).toMatchObject({ id: 196, name: "Wogew l'hewmite" });
        expect((await getClientNpcQuests(196)).map((quest) => quest.questId)).toEqual([18, 26]);
        expect((await getClientQuestNpcs(26)).map((npc) => [npc.npcId, npc.roles])).toEqual([
            [196, ["show"]],
            [447, ["giver", "goto"]],
        ]);
        expect(await getClientNpcZones(196)).toEqual([
            {
                mapId: 99092993,
                subareaId: 1,
                subareaName: "Village d'Amakna",
                areaId: 10,
                areaName: "Amakna",
            },
            {
                mapId: 160695296,
                subareaId: 1,
                subareaName: "Village d'Amakna",
                areaId: 10,
                areaName: "Amakna",
            },
        ]);
        expect(await getClientNpcShops(196)).toHaveLength(1);
        expect(
            await resolveQuestNpcLocal({ steps: [{ objectives: [{ text: "Aller voir {npc,196}" }] }] }),
        ).toEqual({ id: 196, name: "Wogew l'hewmite" });
        expect(
            await resolveQuestNpcLocal({ steps: [{ objectives: [{ text: "Aller voir {npc,7123}" }] }] }),
        ).toBeNull();
        expect(await resolveQuestNpcLocal({ steps: [] })).toBeNull();

        const sequences = [
            { questDbIds: [18], activityTags: [] as unknown[] },
            { questDbIds: [], activityTags: [{ type: "npc", name: "Mériana" }] as unknown[] },
        ];
        await enrichRushSequencesNpc(sequences);
        expect(sequences[0].activityTags).toEqual([
            { type: "npc", name: "Wogew l'hewmite", npcId: 196 },
        ]);
        expect(sequences[1].activityTags).toEqual([
            { type: "npc", name: "Mériana", npcId: 2205 },
        ]);
        expect(mockSnapshotFindMany).toHaveBeenCalledTimes(1);
        expect(mockSnapshotFindMany.mock.calls[0][0].where).toEqual({
            status: "COMPLETE",
            environment: { not: "beta" },
        });
    });

    it("single-flight + cache mémoire : deux appels concurrents ne lisent le snapshot qu'une fois", async () => {
        const [a, b] = await Promise.all([loadNpcCatalog(), loadNpcCatalog()]);
        expect(a).toBe(b);
        await loadNpcCatalog();
        expect(mockSnapshotFindMany).toHaveBeenCalledTimes(1);
        expect(mockStreamNdjsonRecords).toHaveBeenCalledTimes(7);
    });

    it("sans snapshot : replie sur le référentiel statique et met en cache négatif court", async () => {
        mockSnapshotFindMany.mockResolvedValue([]);
        const catalog = await loadNpcCatalog();
        expect(catalog.byId.get(2205)?.name).toBe("Mériana statique");
        expect(catalog.questsByNpc.size).toBe(0);
        // Stable puis dernier COMPLETE : deux requêtes au premier appel, zéro au second (cache négatif).
        expect(mockSnapshotFindMany).toHaveBeenCalledTimes(2);
        await loadNpcCatalog();
        expect(mockSnapshotFindMany).toHaveBeenCalledTimes(2);
        expect(mockStreamNdjsonRecords).not.toHaveBeenCalled();
    });

    it("un snapshot incomplet (dataset npcs illisible) ne remplace pas le catalogue par du vide", async () => {
        mockStreamNdjsonRecords.mockImplementation(async function* (filePath: string) {
            if (filePath.includes("/npcs.ndjson")) return;
            yield* streamFixture(filePath);
        });
        const catalog = await loadNpcCatalog();
        expect(catalog.byId.get(2205)?.name).toBe("Mériana statique");
    });
});
