/**
 * Calque PNJ de la carte du monde : règles pures (`worldmap-npcs.ts`) et actions
 * serveur (`worldmap-npc-actions.ts`).
 *
 * Ce que ce test protège :
 *  - une carte intérieure n'est projetée que si sa sous-zone désigne un monde unique ;
 *  - un PNJ inconnu du référentiel (`byId`) n'est jamais affiché ;
 *  - rôles et marchand sont calculés **par carte** (pas globalement au PNJ) ;
 *  - les réponses sont bornées (tuiles / PNJ par tuile) et les entrées validées Zod ;
 *  - un `guildId` hors mode public est contrôlé (fail-closed), sans donnée de guilde.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockLoadNpcCatalog, mockGetWorldmapData, mockAccess } = vi.hoisted(() => ({
    mockLoadNpcCatalog: vi.fn(),
    mockGetWorldmapData: vi.fn(),
    mockAccess: vi.fn(),
}));

vi.mock("@/server/game/npc-catalog", () => ({
    loadNpcCatalog: (...args: any[]) => mockLoadNpcCatalog(...args),
}));
vi.mock("@/server/game/worldmap-data", () => ({
    getWorldmapData: (...args: any[]) => mockGetWorldmapData(...args),
}));
vi.mock("@/server/guild-access", () => ({
    assertGuildMemberAccess: (...args: any[]) => mockAccess(...args),
}));
vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { buildNpcCatalog } from "@/lib/npc-catalog";
import { buildQuestTileIndex } from "@/lib/quest-tile-location";
import {
    buildWorldNpcTiles,
    findNpcMapTile,
    findNpcMapTileForMap,
    toNpcMapMarkers,
} from "@/lib/worldmap-npcs";
import { getMapTileNpcs, getWorldNpcMarkers } from "@/server/actions/worldmap-npc-actions";

const WORLDMAP = {
    maps: [
        { id: 100, x: 5, y: -2, worldMap: 1, subAreaId: 10, outdoor: true },
        { id: 101, x: 5, y: -2, worldMap: -1, subAreaId: 10, outdoor: false },
        { id: 102, x: 1, y: 1, worldMap: 2, subAreaId: 20, outdoor: true },
        { id: 103, x: 3, y: 4, worldMap: -1, subAreaId: 99, outdoor: false },
    ],
    subareas: [],
    dungeons: [],
    worlds: [],
};

const INDEX = buildNpcCatalog({
    npcs: [
        { id: 1, name: "Alice", look: "{1}", gender: 1 },
        { id: 2, name: "Bob", look: "{2}", gender: 0 },
        { id: 3, name: "Chloé", look: "{3}", gender: 1 },
    ],
    quests: [
        // Alice donneuse sur 100, Chloé donneuse sur 100.
        { id: 500, name: "Q1", start_position: [{ map_id: 100, npc_id: 1 }] },
        // Alice donneuse sur la carte intérieure 101 (même tuile que 100).
        { id: 502, name: "Q2", start_position: [{ map_id: 101, npc_id: 1 }] },
        // Bob sur le monde 2.
        { id: 501, name: "Q3", start_position: [{ map_id: 102, npc_id: 2 }] },
        // Chloé sur le monde 1.
        { id: 504, name: "Q4", start_position: [{ map_id: 100, npc_id: 3 }] },
        // PNJ inconnu du référentiel : ignoré par le calque.
        { id: 505, name: "Q5", start_position: [{ map_id: 100, npc_id: 999 }] },
        // Carte non projetable (sous-zone 99 sans carte positive) : ignorée.
        { id: 506, name: "Q6", start_position: [{ map_id: 103, npc_id: 3 }] },
    ],
    quest_steps: [
        { id: 1, quest_id: 500 },
    ],
    quest_objectives: [
        // « Aller voir #1 » sur la carte 101 : Alice obtient le rôle goto sur la tuile.
        { id: 10, step_id: 1, type_id: 1, map_id: 101, parameters: { parameter0: 1 } },
    ],
    maps: [
        { id: 100, sub_area_id: 10 },
        { id: 101, sub_area_id: 10 },
        { id: 102, sub_area_id: 20 },
        { id: 103, sub_area_id: 99 },
    ],
    subareas: [
        { id: 10, name: "Astrub", area_id: 1, area_name: "Amakna" },
        { id: 20, name: "Île", area_id: 2, area_name: "Îles" },
        { id: 99, name: "Sans monde", area_id: 1, area_name: "Amakna" },
    ],
    npc_shops: [
        { npc_id: 1, npc_name: "Alice", map_id: 100, x: 1, y: 2, price: 10, items: [{ id: 1, quantity: 1 }] },
        { npc_id: 2, npc_name: "Bob", map_id: 102, x: 3, y: 4, price: 10, items: [{ id: 2, quantity: 1 }] },
        // Marchande sans quête sur cette carte (PNJ visible via sa boutique uniquement).
        { npc_id: 3, npc_name: "Chloé", map_id: 102, x: 3, y: 4, price: 10, items: [{ id: 3, quantity: 1 }] },
    ],
});

const MAP_INDEX = buildQuestTileIndex(WORLDMAP.maps);

beforeEach(() => {
    vi.clearAllMocks();
    mockLoadNpcCatalog.mockResolvedValue(INDEX);
    mockGetWorldmapData.mockReturnValue(WORLDMAP);
    mockAccess.mockResolvedValue({ ok: true });
});

describe("buildWorldNpcTiles — règles pures", () => {
    it("regroupe les PNJ par tuile, projette les intérieurs et calcule rôles/marchand par carte", () => {
        const tiles = buildWorldNpcTiles(INDEX, MAP_INDEX, 1);
        expect(tiles).toHaveLength(1);
        const tile = tiles[0];
        expect(tile.key).toBe("1:5:-2");
        expect(tile.mapId).toBe(100); // carte extérieure canonique
        expect(tile.subAreaId).toBe(10);
        expect(tile.subAreaName).toBe("Astrub");
        expect(tile.npcs.map((npc) => npc.name)).toEqual(["Alice", "Chloé"]);
        expect(tile.npcs[0]).toEqual({
            id: 1,
            name: "Alice",
            roles: ["giver", "goto"],
            hasShop: true,
            questCount: 2,
        });
        // Chloé n'est pas marchande sur cette carte ; le PNJ inconnu 999 est ignoré.
        expect(tile.npcs[1]).toEqual({
            id: 3,
            name: "Chloé",
            roles: ["giver"],
            hasShop: false,
            questCount: 1,
        });
        expect(tile.npcs.some((npc) => npc.id === 999)).toBe(false);
    });

    it("isole chaque monde et ne devine aucune tuile pour une carte non projetable", () => {
        const world2 = buildWorldNpcTiles(INDEX, MAP_INDEX, 2);
        expect(world2).toHaveLength(1);
        expect(world2[0].key).toBe("2:1:1");
        expect(world2[0].mapId).toBe(102);
        expect(world2[0].npcs).toEqual([
            { id: 2, name: "Bob", roles: ["giver"], hasShop: true, questCount: 1 },
            { id: 3, name: "Chloé", roles: [], hasShop: true, questCount: 0 },
        ]);
        expect(buildWorldNpcTiles(INDEX, MAP_INDEX, 3)).toEqual([]);
        expect(buildWorldNpcTiles(INDEX, null, 1)).toEqual([]);
        expect(buildWorldNpcTiles(INDEX, MAP_INDEX, 0)).toEqual([]);
        expect(buildWorldNpcTiles(INDEX, MAP_INDEX, Number.NaN)).toEqual([]);
    });

    it("borne le nombre de tuiles et de PNJ par tuile", () => {
        const oneTile = buildWorldNpcTiles(INDEX, MAP_INDEX, 1, { maxTiles: 1, maxNpcsPerTile: 1 });
        expect(oneTile).toHaveLength(1);
        expect(oneTile[0].npcs).toHaveLength(1);
        // Le monde 1 reste prioritaire au tri (2 PNJ, y plus petit).
        expect(buildWorldNpcTiles(INDEX, MAP_INDEX, 2, { maxNpcsPerTile: 1 })[0].npcs).toHaveLength(1);
    });

    it("produit des marqueurs compacts et retrouve une tuile par coordonnées ou par carte intérieure", () => {
        const tiles = buildWorldNpcTiles(INDEX, MAP_INDEX, 1);
        expect(toNpcMapMarkers(tiles)).toEqual([
            {
                key: "1:5:-2",
                x: 5,
                y: -2,
                mapId: 100,
                subAreaId: 10,
                subAreaName: "Astrub",
                count: 2,
                previewNpcId: 1,
                previewName: "Alice",
            },
        ]);
        expect(findNpcMapTile(tiles, 1, 5, -2)?.key).toBe("1:5:-2");
        expect(findNpcMapTile(tiles, 2, 5, -2)).toBeNull();
        expect(findNpcMapTileForMap(tiles, MAP_INDEX, 101)?.key).toBe("1:5:-2");
        expect(findNpcMapTileForMap(tiles, MAP_INDEX, 103)).toBeNull();
    });
});

describe("getWorldNpcMarkers / getMapTileNpcs — actions serveur", () => {
    it("renvoie les marqueurs d'un monde et la liste complète d'une tuile", async () => {
        const markers = await getWorldNpcMarkers({ worldId: 1, isPublic: true });
        expect(markers.success).toBe(true);
        expect(markers.data).toMatchObject({ totalTiles: 1, totalNpcs: 2, truncated: false });
        expect(markers.data?.markers[0].previewName).toBe("Alice");

        const tile = await getMapTileNpcs({ worldId: 1, posX: 5, posY: -2, isPublic: true });
        expect(tile.success).toBe(true);
        expect(tile.data?.tile).toEqual({ x: 5, y: -2, worldId: 1, mapId: 100 });
        expect(tile.data?.total).toBe(2);
        expect(tile.data?.npcs.map((npc) => npc.id)).toEqual([1, 3]);

        // Carte intérieure résolue vers sa tuile même sans coordonnées.
        const byMap = await getMapTileNpcs({ mapId: 101, isPublic: true });
        expect(byMap.success).toBe(true);
        expect(byMap.data?.tile).toEqual({ x: 5, y: -2, worldId: 1, mapId: 100 });
        expect(byMap.data?.total).toBe(2);
    });

    it("répond vide sans inventer de tuile si la coordonnée ou la carte n'est pas référencée", async () => {
        const empty = await getMapTileNpcs({ worldId: 1, posX: 0, posY: 0, isPublic: true });
        expect(empty.success).toBe(true);
        expect(empty.data).toEqual({
            tile: { x: 0, y: 0, worldId: 1, mapId: null },
            npcs: [],
            total: 0,
        });

        const unknownMap = await getMapTileNpcs({ mapId: 103, isPublic: true });
        expect(unknownMap.success).toBe(true);
        expect(unknownMap.data).toEqual({ tile: null, npcs: [], total: 0 });

        mockGetWorldmapData.mockReturnValueOnce(null);
        const noMap = await getWorldNpcMarkers({ worldId: 1, isPublic: true });
        expect(noMap).toEqual({
            success: true,
            data: { markers: [], totalTiles: 0, totalNpcs: 0, truncated: false },
        });
    });

    it("valide les entrées et contrôle le membre pour un guildId non public (lien interne)", async () => {
        expect((await getWorldNpcMarkers({ worldId: 0 })).success).toBe(false);
        expect((await getWorldNpcMarkers({ worldId: 1000 })).success).toBe(false);
        expect((await getWorldNpcMarkers({ worldId: "x" as unknown as number })).success).toBe(false);
        expect((await getMapTileNpcs({ isPublic: true })).success).toBe(false);
        expect((await getMapTileNpcs({ posX: 5, posY: -2, isPublic: true })).success).toBe(false);

        mockAccess.mockResolvedValueOnce({ ok: false, error: "Accès refusé." });
        const refused = await getWorldNpcMarkers({ worldId: 1, guildId: "guild-1" });
        expect(refused).toEqual({ success: false, error: "Accès refusé." });
        expect(mockAccess).toHaveBeenCalledWith("guild-1");

        mockAccess.mockRejectedValueOnce(new Error("boom"));
        expect(await getMapTileNpcs({ worldId: 1, posX: 5, posY: -2, guildId: "guild-1" }))
            .toEqual({ success: false, error: "Accès refusé." });
    });
});

describe("câblage écrans — calque PNJ et Rush", () => {
    const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");

    it("la carte du monde expose le bouton PNJ, les marqueurs et le panneau à portraits", () => {
        const map = read("src/components/worldmap/interactive-map-v2.tsx");
        expect(map).toContain("getWorldNpcMarkers(");
        expect(map).toContain("setShowNpcs(!showNpcs)");
        expect(map).toContain("npcMarkers={showNpcs ? npcMarkers : []}");
        expect(map).toContain("<NpcTileModal");
        expect(map).toContain("PNJ ({npcMarkerAtPosition.count})");

        const core = read("src/components/worldmap/leaflet-map-core.tsx");
        expect(core).toContain("npcMarkers?: NpcMapMarker[]");
        expect(core).toContain("getNpcMarkerIcon(marker.count)");
        expect(core).toContain("onSelectNpcTile?.(marker)");

        const modal = read("src/components/worldmap/NpcTileModal.tsx");
        expect(modal).toContain("getMapTileNpcs(");
        expect(modal).toContain("<NpcBadge");
        expect(modal).toContain("NPC_QUEST_ROLE_LABEL");
    });

    it("les trois surfaces Rush (public, dashboard, overlay) enrichissent les tags PNJ en lecture", () => {
        const actions = read("src/server/actions/optimized-guide-actions.ts");
        expect(actions).toContain("enrichRushSequencesNpc(guide.milestones");
        // getPublicGuideDetail + getOptimizedGuideDetail (2 occurrences avant le retour).
        const matches = actions.match(/await enrichRushSequencesNpc\(/g) ?? [];
        expect(matches).toHaveLength(2);
    });
});
