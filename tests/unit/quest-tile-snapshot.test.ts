import { describe, expect, it } from "vitest";
import { buildQuestTileIndex } from "@/lib/quest-tile-location";
import {
    buildQuestTileSnapshotIndex,
    getSnapshotQuestIdsForKeys,
} from "@/lib/quest-tile-snapshot";

const WORLD_MAPS = [
    { id: 100, x: 5, y: -18, worldMap: 1, subAreaId: 1 },
    { id: 101, x: 7, y: -19, worldMap: 1, subAreaId: 1 },
    { id: 102, x: 5, y: -18, worldMap: -1, subAreaId: 1 },
];

const DATASETS = {
    quests: [
        {
            id: 1,
            name: "Quête départ",
            level_min: 20,
            level_max: 30,
            type: 2,
            repeat_type: 0,
            start_position: { map_id: 101, npc_id: 5 },
        },
        {
            id: 2,
            name: "Quête objectif",
            level_min: 10,
            level_max: 20,
            type: 0,
            repeat_type: 1,
            is_event: false,
            start_position: [],
        },
        {
            id: 3,
            name: "Quête sans carte",
            start_position: [{ map_id: 404 }],
        },
        { id: 2, name: "Doublon id ignoré" },
        { id: 0, name: "Id invalide" },
    ],
    quest_steps: [
        { id: 10, quest_id: 2 },
        { id: 11, quest_id: 777 },
        { id: 12, quest_id: 1 },
    ],
    quest_objectives: [
        { step_id: 10, map_id: 102, type_id: 1 },
        { step_id: 10, map_id: 500 },
        { step_id: 11, map_id: 100 },
        { step_id: 12, map_id: 100, type_id: 2 },
        { step_id: 10, map_id: 0 },
    ],
};

describe("buildQuestTileSnapshotIndex", () => {
    const tileIndex = buildQuestTileIndex(WORLD_MAPS);
    const snapshot = buildQuestTileSnapshotIndex(DATASETS, tileIndex);

    it("résout carte de départ et objectifs (intérieurs projetés) vers les clés de tuile", () => {
        expect(getSnapshotQuestIdsForKeys(snapshot, ["1:5:-18"])).toEqual([1, 2]);
        expect(getSnapshotQuestIdsForKeys(snapshot, ["1:7:-19"])).toEqual([1]);
        expect(getSnapshotQuestIdsForKeys(snapshot, ["map:102"])).toEqual([2]);
        expect(getSnapshotQuestIdsForKeys(snapshot, ["map:100"])).toEqual([1, 2]);
        expect(getSnapshotQuestIdsForKeys(snapshot, ["map:101"])).toEqual([1]);
        expect(getSnapshotQuestIdsForKeys(snapshot, ["map:500"])).toEqual([]);
        expect(getSnapshotQuestIdsForKeys(snapshot, ["1:0:0"])).toEqual([]);
    });

    it("expose les métadonnées de quête et ignore les lignes sans carte ou malformées", () => {
        expect(snapshot.quests.size).toBe(3);
        expect(snapshot.quests.get(1)).toEqual({
            id: 1,
            name: "Quête départ",
            levelMin: 20,
            levelMax: 30,
            type: 2,
            repeatType: 0,
            isEvent: false,
        });
        expect(snapshot.quests.get(2)).toMatchObject({
            name: "Quête objectif",
            type: 0,
            repeatType: 1,
            isEvent: false,
        });
        expect(snapshot.byKey.get("map:404")).toBeUndefined();
    });

    it("tolère un index absent", () => {
        expect(getSnapshotQuestIdsForKeys(null, ["1:5:-18"])).toEqual([]);
    });
});
