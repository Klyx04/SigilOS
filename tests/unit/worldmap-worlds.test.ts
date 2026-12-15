/**
 * Verrou sur les mondes de la carte (`worlds.json` + `worldmap.json`).
 *
 * Les sous-mondes **19 « Mappemondes »** et **29 « Ecaflip City »** ont été
 * supprimés définitivement (27/09/2026) : ce sont des cartes de mise en page,
 * sans monde jouable, qui polluaient le sélecteur de monde et le panneau de
 * récolte. Plusieurs scripts de sync (`sync-worldmap*.ts`, `siphon-*.js`,
 * `sync-maps.ts`) régénèrent ces fichiers depuis DofusDB : ce test échoue si un
 * monde exclu revient, et rappelle la suppression des tuiles (`tiles/w19`,
 * `tiles/w29`) — jamais versionnées, à retirer aussi sur le VPS.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import { DOFUS_WORLDS } from "@/lib/dofus-assets";

const EXCLUDED_WORLD_IDS = [19, 29];

const worlds = JSON.parse(readFileSync("public/game-data/worlds.json", "utf8")) as Array<{
    id: number;
    origineX?: number;
    origineY?: number;
    mapWidth?: number;
    mapHeight?: number;
    totalWidth?: number;
    totalHeight?: number;
    zoom?: number[];
    name?: { fr?: string };
}>;

const worldmap = JSON.parse(readFileSync("public/game-data/worldmap.json", "utf8")) as {
    maps: Array<{ id: number; worldMap: number; subAreaId?: number | null; x?: number; y?: number; outdoor?: boolean }>;
    subareas?: Array<{ id: number; name: string; areaId?: number | null }>;
    dungeons?: Array<{ id: number; name: string; entranceMapId?: number | null }>;
    worlds?: Array<{ id: number }>;
};

describe("mondes de la carte", () => {
    it("les sous-mondes 19 (Mappemondes) et 29 (Ecaflip City) n'existent plus", () => {
        for (const id of EXCLUDED_WORLD_IDS) {
            expect(worlds.map((w) => w.id), `monde ${id} encore déclaré dans worlds.json`).not.toContain(id);
            expect(
                worldmap.maps.filter((m) => m.worldMap === id).length,
                `maps du monde ${id} encore présentes dans worldmap.json`,
            ).toBe(0);
        }
    });

    it("aucune map ne référence un monde non déclaré (hors -1 « souterrain »)", () => {
        const declared = new Set(worlds.map((w) => w.id));
        const orphans = [...new Set(worldmap.maps.map((m) => m.worldMap))].filter(
            (id) => id !== -1 && !declared.has(id),
        );
        expect(orphans, `mondes référencés par des maps mais absents de worlds.json : ${orphans.join(",")}`).toEqual([]);
    });

    it("chaque monde déclaré est exploitable par le moteur de tuiles", () => {
        for (const world of worlds) {
            expect(Number.isFinite(world.origineX), `origineX du monde ${world.id}`).toBe(true);
            expect(Number.isFinite(world.origineY), `origineY du monde ${world.id}`).toBe(true);
            expect(world.mapWidth, `mapWidth du monde ${world.id}`).toBeGreaterThan(0);
            expect(world.mapHeight, `mapHeight du monde ${world.id}`).toBeGreaterThan(0);
            expect(world.zoom?.length, `échelles du monde ${world.id}`).toBeGreaterThan(0);
        }
    });

    it("la liste statique DOFUS_WORLDS suit worlds.json (éditeur God)", () => {
        const declared = worlds.map((world) => world.id).sort((a, b) => a - b);
        const listed = DOFUS_WORLDS.map((world) => world.id).sort((a, b) => a - b);
        expect(listed).toEqual(declared);
    });

    it("le Temple Céleste (monde 41) est déclaré avec ses 3 cartes", () => {
        const temple = worlds.find((world) => world.id === 41);
        expect(temple?.name?.fr).toBe("Temple Céleste");
        expect(temple?.totalWidth).toBeGreaterThan(0);

        const maps = worldmap.maps.filter((map) => map.worldMap === 41);
        expect(maps.map((map) => map.id).sort((a, b) => a - b)).toEqual([
            241443329, 241444353, 241445377,
        ]);
        for (const map of maps) expect(map.subAreaId).toBe(446);
    });

    it("La Source (3.8) est intégrée au Monde des Douze et non en monde 42 « plan maison »", () => {
        const monde = worlds.find((world) => world.id === 1);
        // La 3.8 a étendu la carte du Monde des Douze de 7 rangées vers le bas (La Source).
        expect(monde?.totalHeight).toBe(9664);
        expect(worlds.some((world) => world.id === 42)).toBe(false);

        const subareas = new Map((worldmap.subareas ?? []).map((subarea) => [subarea.id, subarea]));
        for (const id of [1137, 1140, 1142, 1144, 1146, 1148]) {
            expect(subareas.get(id)?.areaId, `sous-zone ${id} absente de La Source`).toBe(104);
        }
        expect(subareas.get(1137)?.name).toBe("Lac Originel");
        expect(subareas.get(1146)?.name).toBe("Nécropole Ébène");

        expect(worldmap.maps.find((map) => map.id === 241970192)).toMatchObject({
            worldMap: 1,
            subAreaId: 1146,
            x: 31,
            y: 65,
            outdoor: true,
        });
        // Zaap du Lac originel : [20,67], sous-zone 1137, monde 1.
        expect(worldmap.maps.find((map) => map.id === 243140612)).toMatchObject({
            worldMap: 1,
            subAreaId: 1137,
            x: 20,
            y: 67,
        });
    });

    it("les Profondeurs Turquoise (monde 43) sont déclarées avec leurs 41 cartes et les donjons 3.8 sont reliés", () => {
        const profondeurs = worlds.find((world) => world.id === 43);
        expect(profondeurs?.name?.fr).toBe("Profondeurs Turquoise");
        expect(profondeurs?.totalWidth).toBeGreaterThan(0);

        const maps43 = worldmap.maps.filter((map) => map.worldMap === 43);
        expect(maps43).toHaveLength(41);
        expect(new Set(maps43.map((map) => map.subAreaId))).toEqual(new Set([1138, 1139, 1161]));

        const mapIds = new Set(worldmap.maps.map((map) => map.id));
        const dungeonsById = new Map((worldmap.dungeons ?? []).map((dungeon) => [dungeon.id, dungeon]));
        for (let id = 208; id <= 225; id++) {
            const dungeon = dungeonsById.get(id);
            expect(dungeon, `donjon 3.8 ${id} absent de worldmap.json`).toBeDefined();
            expect(
                mapIds.has(Number(dungeon?.entranceMapId)),
                `carte d'entrée du donjon ${id} absente`,
            ).toBe(true);
        }
    });
});
