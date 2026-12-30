import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    buildDungeonMarkers,
    dungeonVariantKey,
    findDungeonMarkerAtCoords,
    groupDungeonVariants,
    indexDungeonsBySubArea,
    isAdventureDungeonName,
    isExpeditionDungeonName,
    parseDungeonName,
    pickDungeonVariant,
    stripAdventureSuffix,
    type WorldmapDungeonEntry,
} from "@/lib/worldmap-dungeons";

const WORLDMAP = JSON.parse(readFileSync("public/game-data/worldmap.json", "utf8")) as {
    maps: Array<{ id: number; x: number; y: number; worldMap: number; outdoor?: boolean; subAreaId?: number }>;
    dungeons: WorldmapDungeonEntry[];
};

describe("worldmap-dungeons — mode Aventure générique (données, pas de liste en dur)", () => {
    it("reconnaît le suffixe (Aventure) / (Adventure), casse et espaces compris", () => {
        expect(parseDungeonName("Pinacle du Temple (Aventure)")).toEqual({
            fullName: "Pinacle du Temple (Aventure)",
            baseName: "Pinacle du Temple",
            isAdventure: true,
        });
        expect(parseDungeonName("Cachette du Vent Voyageur ( adventure )")).toEqual({
            fullName: "Cachette du Vent Voyageur ( adventure )",
            baseName: "Cachette du Vent Voyageur",
            isAdventure: true,
        });
        expect(parseDungeonName("Temple de Gargandyas")).toEqual({
            fullName: "Temple de Gargandyas",
            baseName: "Temple de Gargandyas",
            isAdventure: false,
        });
        expect(isAdventureDungeonName("Boss futur (Aventure)")).toBe(true);
        expect(stripAdventureSuffix("Boss futur (Aventure)")).toBe("Boss futur");
    });

    it("fusionne un boss normal et sa variante Aventure, y compris pour un futur boss inconnu", () => {
        const groups = groupDungeonVariants([
            { id: 9002, name: "Boss Futur (Aventure)", optimalPlayerLevel: 40 },
            { id: 9001, name: "Boss Futur", optimalPlayerLevel: 200 },
        ]);
        expect(groups).toHaveLength(1);
        expect(groups[0].key).toBe(dungeonVariantKey("Boss Futur"));
        expect(groups[0].variants.map((v) => [v.mode, v.primaryId, v.level])).toEqual([
            ["normal", 9001, 200],
            ["adventure", 9002, 40],
        ]);
    });
});

describe("worldmap-dungeons — données réelles 3.8", () => {
    it("Pinacle du Temple : 1 variante normale (208) + 1 Aventure fusionnée (221–225)", () => {
        const entries = WORLDMAP.dungeons.filter((d) => {
            const id = Number(d.id);
            return id === 208 || (id >= 221 && id <= 225);
        });
        const groups = groupDungeonVariants(entries);
        expect(groups).toHaveLength(1);
        const [group] = groups;
        expect(group.baseName).toBe("Pinacle du Temple");
        const normal = group.variants.find((v) => v.mode === "normal");
        const adventure = group.variants.find((v) => v.mode === "adventure");
        expect(normal?.dungeons.map((d) => Number(d.id))).toEqual([208]);
        expect(adventure?.dungeons.map((d) => Number(d.id))).toEqual([221, 222, 223, 224, 225]);
        expect(adventure?.primaryId).toBe(221);
        expect(adventure?.level).toBe(40);
        expect(normal?.level).toBe(200);
    });

    it("les paires Aventure/Normal de la Source sont reconnues et ciblées par id", () => {
        const groups = groupDungeonVariants(WORLDMAP.dungeons);
        const cachette = groups.find((g) => g.key === dungeonVariantKey("Cachette du Vent Voyageur"));
        expect(cachette).toBeDefined();
        expect(cachette!.variants.find((v) => v.mode === "normal")?.primaryId).toBe(214);
        expect(cachette!.variants.find((v) => v.mode === "adventure")?.primaryId).toBe(213);
        expect(pickDungeonVariant(cachette!, { dungeonId: 213 })?.variant.mode).toBe("adventure");
        expect(pickDungeonVariant(cachette!, { dungeonId: 214 })?.variant.mode).toBe("normal");
        expect(pickDungeonVariant(cachette!, { mode: "adventure" })?.variant.primaryId).toBe(213);

        const puits = groups.find((g) => g.key === dungeonVariantKey("Puits des Ombrâmes"));
        expect(puits?.variants.map((v) => [v.mode, v.primaryId, v.level])).toEqual([
            ["normal", 210, 200],
            ["adventure", 209, 30],
        ]);
    });

    it("un seul marqueur par coordonnée à [21,64] (plus de marqueurs empilés)", () => {
        const mapsById = new Map(WORLDMAP.maps.map((m) => [Number(m.id), m]));
        const markers = buildDungeonMarkers(WORLDMAP.dungeons, mapsById, 1, new Set());
        const atPinacle = markers.filter((m) => m.key === "21,64");
        expect(atPinacle).toHaveLength(1);
        expect(atPinacle[0].groups.some((g) => g.baseName === "Pinacle du Temple")).toBe(true);
        const pinacle = atPinacle[0].groups.find((g) => g.baseName === "Pinacle du Temple")!;
        expect(pinacle.variants).toHaveLength(2);
        expect(findDungeonMarkerAtCoords(markers, 21, 64)?.key).toBe("21,64");
    });

    it("le marqueur Cachette du Vent Voyageur porte Normal + Aventure sur la même entrée", () => {
        const mapsById = new Map(WORLDMAP.maps.map((m) => [Number(m.id), m]));
        const markers = buildDungeonMarkers(WORLDMAP.dungeons, mapsById, 1, new Set());
        const cachette = markers
            .flatMap((m) => m.groups)
            .find((g) => g.baseName === "Cachette du Vent Voyageur");
        expect(cachette?.variants.map((v) => v.mode)).toEqual(["normal", "adventure"]);
    });

    it("les expéditions restent hors des marqueurs de la carte", () => {
        const mapsById = new Map(WORLDMAP.maps.map((m) => [Number(m.id), m]));
        const markers = buildDungeonMarkers(WORLDMAP.dungeons, mapsById, 1, new Set());
        for (const marker of markers) {
            for (const d of marker.dungeons) {
                expect(isExpeditionDungeonName(d.name)).toBe(false);
            }
        }
    });

    it("reconnaît les expéditions quelle que soit la casse ou les accents", () => {
        expect(isExpeditionDungeonName("Expédition - Tofulailler Royal")).toBe(true);
        expect(isExpeditionDungeonName("Expedition de l'Audace - Grotte du Bworker")).toBe(true);
        expect(isExpeditionDungeonName("EXPÉDITION DE LA BRAVOURE - Tour de Solar")).toBe(true);
        expect(isExpeditionDungeonName("Cour du Bouftou Royal")).toBe(false);
    });

    it("l'index sous-zone → donjons exclut les 60 expéditions du hall d'Amakna", () => {
        const index = indexDungeonsBySubArea(WORLDMAP.maps, WORLDMAP.dungeons);
        expect(index.get(10) ?? []).toEqual([]);
        const all = [...index.values()].flat();
        expect(all.some((d) => isExpeditionDungeonName(d.name))).toBe(false);
        expect(all.some((d) => d.id === 1 && d.name === "Cour du Bouftou Royal")).toBe(true);
        expect(index.get(1164)).toHaveLength(5);
    });
});
