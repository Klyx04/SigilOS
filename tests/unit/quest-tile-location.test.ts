import { describe, expect, it } from "vitest";

import {
    MAX_TILE_KEYS,
    buildQuestTileIndex,
    buildQuestTileLookupKeys,
    canonicalMapIdForTile,
    extractObjectiveMapIds,
    extractQuestLocation,
    isValidTileCoordinate,
    mapKey,
    resolveTileMapIds,
    tileKey,
} from "@/lib/quest-tile-location";

/**
 * Règle pure de rattachement des quêtes aux tuiles HD (lot carte du monde 30/12/2026).
 * Mesure locale avant backfill : `DofusQuestEntry.mapId` non nul sur 0/921,
 * `coords` sur 431, `objectives.mapId` sur 0. La règle couvre coordonnées,
 * positions multiples, objectifs, carte de départ et repli Rush.
 */

const MAPS = [
    { id: 1001, x: 5, y: -18, worldMap: 1, subAreaId: 95, outdoor: true },
    { id: 1002, x: 5, y: -18, worldMap: 1, subAreaId: 95, outdoor: false },
    { id: 1003, x: 4, y: -19, worldMap: 1, subAreaId: 95, outdoor: true },
    { id: 2001, x: -3, y: -3, worldMap: 2, subAreaId: 2, outdoor: true },
    { id: 2002, x: 0, y: 0, worldMap: 2, subAreaId: 2, outdoor: true },
    // Intérieur -1 dont la sous-zone 95 n'appartient qu'au monde 1.
    { id: 3001, x: 5, y: -18, worldMap: -1, subAreaId: 95, outdoor: false },
    // Intérieur -1 sans sous-zone connue : se projette via l'unique monde positif aux coordonnées.
    { id: 3002, x: 4, y: -19, worldMap: -1, subAreaId: 999, outdoor: false },
    // Intérieur -1 ambigu (plusieurs mondes positifs aux mêmes coordonnées).
    { id: 3003, x: 1, y: 1, worldMap: -1, subAreaId: 999, outdoor: false },
    { id: 4001, x: 1, y: 1, worldMap: 1, subAreaId: 1, outdoor: true },
    { id: 4002, x: 1, y: 1, worldMap: 2, subAreaId: 2, outdoor: true },
];

const index = buildQuestTileIndex(MAPS);

describe("quest-tile-location — indices et validation", () => {
    it("construit l'index par tuile, carte et projection des sous-zones", () => {
        expect(resolveTileMapIds(index, 1, 5, -18)).toEqual([1001, 1002]);
        expect(canonicalMapIdForTile(index, 1, 5, -18)).toBe(1001); // extérieur préféré au monde 1
        expect(resolveTileMapIds(index, 1, 1, 1)).toEqual([4001]);
        expect(resolveTileMapIds(index, 2, 1, 1)).toEqual([4002]);
        expect(resolveTileMapIds(index, 1, 5, 5)).toEqual([]);
    });

    it("borne les coordonnées et refuse le (0,0) nu du monde 1", () => {
        expect(isValidTileCoordinate(1, 5, -18)).toBe(true);
        expect(isValidTileCoordinate(2, 0, 0)).toBe(true); // sous-monde : (0,0) peut être une vraie carte
        expect(isValidTileCoordinate(1, 0, 0)).toBe(false);
        expect(isValidTileCoordinate(1, 10_001, 0)).toBe(false);
        expect(isValidTileCoordinate(1, 0, -10_001)).toBe(false);
        expect(isValidTileCoordinate(0, 1, 1)).toBe(false);
        expect(isValidTileCoordinate(1_000, 1, 1)).toBe(false);
        expect(isValidTileCoordinate(1, 1.5, 1)).toBe(false);
    });
});

describe("quest-tile-location — sources d'une quête", () => {
    it("rattache coords {x,y,worldId} à la tuile et à la carte canonique", () => {
        const res = extractQuestLocation({ coords: { x: 5, y: -18, worldId: 1 } }, index);
        expect(res.tileKeys).toContain(tileKey(1, 5, -18));
        expect(res.tileKeys).toContain(mapKey(1001));
        expect(res.primary).toEqual({ worldId: 1, x: 5, y: -18, mapId: 1001 });
    });

    it("accepte coords sans worldId comme monde 1 et refuse (0,0) monde 1", () => {
        const legacy = extractQuestLocation({ coords: { x: 4, y: -19 } }, index);
        expect(legacy.primary).toEqual({ worldId: 1, x: 4, y: -19, mapId: 1003 });

        const zero = extractQuestLocation({ coords: { x: 0, y: 0, worldId: 1 } }, index);
        expect(zero.tileKeys).toEqual([]);
        expect(zero.primary).toBeNull();

        const zeroSubworld = extractQuestLocation({ coords: { x: 0, y: 0, worldId: 2 } }, index);
        expect(zeroSubworld.primary).toEqual({ worldId: 2, x: 0, y: 0, mapId: 2002 });
    });

    it("gère positions multiples, doublons et repli du monde depuis coords", () => {
        const res = extractQuestLocation(
            {
                coords: { x: -3, y: -3, worldId: 2 },
                positions: [
                    { x: 5, y: -18, worldId: 1 },
                    { x: 5, y: -18, worldId: 1 }, // doublon
                    { x: 1, y: 1, worldId: 1 }, // déjà résolue par positions
                    { x: 0, y: 0, worldId: 2 },
                    { x: 2, y: 2 }, // monde par défaut = coords.worldId = 2 (absent de l'index)
                    { x: "x", y: -1 },
                ],
            },
            index,
        );
        expect(res.tileKeys.filter((key) => key === tileKey(1, 5, -18))).toHaveLength(1);
        expect(res.tileKeys.filter((key) => key === tileKey(1, 1, 1))).toHaveLength(1);
        expect(res.tileKeys).toContain(tileKey(2, 0, 0));
        expect(res.tileKeys).toContain(tileKey(2, -3, -3));
        // La localisation primaire reste coords (premier jet).
        expect(res.primary).toEqual({ worldId: 2, x: -3, y: -3, mapId: 2001 });
    });

    it("extrait les objectifs porteurs d'un mapId (tableau, JSON, parameters) sans doublon", () => {
        expect(
            extractObjectiveMapIds([
                { mapId: 1001 },
                { parameters: { mapId: 1003 } },
                { mapId: 1001 },
                { mapId: -4 },
                { mapId: "x" },
                "texte",
            ]),
        ).toEqual([1001, 1003]);
        expect(extractObjectiveMapIds(JSON.stringify([{ mapId: 2001 }]))).toEqual([2001]);
        expect(extractObjectiveMapIds("pas du json")).toEqual([]);
        expect(extractObjectiveMapIds(null)).toEqual([]);
    });

    it("ajoute les objectifs locaux (DofusQuestEntry + contentJson) comme tuiles", () => {
        const res = extractQuestLocation(
            {
                coords: { x: 5, y: -18, worldId: 1 },
                objectives: [{ mapId: 2001 }],
                contentObjectiveMapIds: [1003, 3001],
            },
            index,
        );
        expect(res.tileKeys).toEqual(
            expect.arrayContaining([
                tileKey(1, 5, -18),
                tileKey(2, -3, -3),
                tileKey(1, 4, -19),
            ]),
        );
        expect(res.locations.some((location) => location.source === "objective")).toBe(true);
    });

    it("projette la carte de départ (imageMapId) et les intérieurs -1 sur le bon monde", () => {
        const positive = extractQuestLocation({ imageMapId: 2001 }, index);
        expect(positive.primary).toEqual({ worldId: 2, x: -3, y: -3, mapId: 2001 });

        const viaSubarea = extractQuestLocation({ imageMapId: 3001 }, index);
        expect(viaSubarea.tileKeys).toContain(tileKey(1, 5, -18));
        expect(viaSubarea.tileKeys).toContain(mapKey(3001));
        expect(viaSubarea.primary).toEqual({ worldId: 1, x: 5, y: -18, mapId: 1001 });

        const viaCoords = extractQuestLocation({ imageMapId: 3002 }, index);
        expect(viaCoords.tileKeys).toContain(tileKey(1, 4, -19));
        expect(viaCoords.primary?.mapId).toBe(1003);
    });

    it("ne devine pas un intérieur -1 ambigu ni un mapId absent de worldmap", () => {
        const ambiguous = extractQuestLocation({ imageMapId: 3003 }, index);
        expect(ambiguous.tileKeys).toEqual([mapKey(3003)]);
        expect(ambiguous.primary).toBeNull();

        const unknown = extractQuestLocation({ imageMapId: 9_999_999 }, index);
        expect(unknown.tileKeys).toEqual([]);
        expect(unknown.primary).toBeNull();
    });

    it("n'utilise rush-quest-positions qu'en repli sans autre localisation", () => {
        const rushOnly = extractQuestLocation({}, index, {
            rushPosition: { x: 5, y: -18, worldId: 1 },
        });
        expect(rushOnly.locations).toHaveLength(1);
        expect(rushOnly.locations[0]?.source).toBe("rush");
        expect(rushOnly.primary).toEqual({ worldId: 1, x: 5, y: -18, mapId: 1001 });

        const withCoords = extractQuestLocation(
            { coords: { x: 4, y: -19, worldId: 1 } },
            index,
            { rushPosition: { x: 5, y: -18, worldId: 1 } },
        );
        expect(withCoords.locations.some((location) => location.source === "rush")).toBe(false);
        expect(withCoords.tileKeys).not.toContain(tileKey(1, 5, -18));
    });

    it("borne le nombre de clés produites (positions hostiles)", () => {
        const manyMaps = Array.from({ length: 120 }, (_, i) => ({
            id: 10_000 + i,
            x: i,
            y: 0,
            worldMap: 1,
            outdoor: true,
        }));
        const bigIndex = buildQuestTileIndex(manyMaps);
        const positions = Array.from({ length: 120 }, (_, i) => ({ x: i, y: 0, worldId: 1 }));
        const res = extractQuestLocation({ positions }, bigIndex);
        expect(res.tileKeys.length).toBeLessThanOrEqual(MAX_TILE_KEYS);
        expect(new Set(res.tileKeys).size).toBe(res.tileKeys.length);
    });

    it("construit les clés d'interrogation d'une tuile cliquée avec bornes", () => {
        expect(buildQuestTileLookupKeys({ worldId: 1, x: 5, y: -18, mapId: 1001 })).toEqual([
            tileKey(1, 5, -18),
            mapKey(1001),
        ]);
        expect(buildQuestTileLookupKeys({ worldId: 1, x: 0, y: 0, mapId: -5 })).toEqual([]);
        expect(buildQuestTileLookupKeys({ worldId: 1_000, x: 5, y: -18 })).toEqual([]);
        expect(buildQuestTileLookupKeys({})).toEqual([]);
    });
});
