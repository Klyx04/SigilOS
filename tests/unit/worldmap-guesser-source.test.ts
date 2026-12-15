import { beforeAll, describe, expect, it } from "vitest";

import { WorldMapService } from "@/server/games/SigilGuesser/WorldMapService";

/**
 * SigilGuesser (et le moteur de cartes partagé) doit voir les cartes Dofus 3.8 :
 * les cartes de La Source sont dans le monde 1 avec des IDs >= 200 000 000.
 * Avant le correctif, `WorldMapService` lisait `worldmap.json.worlds` (3 lignes)
 * au lieu de `worlds.json` et les classait « techniques » donc invisibles.
 */
describe("SigilGuesser — cartes 3.8 (La Source / Profondeurs Turquoise)", () => {
    const service = WorldMapService.getInstance();

    beforeAll(() => {
        service.loadData();
    });

    it("connaît la carte de la Nécropole Ébène [31,65] en monde 1", () => {
        expect(service.getMap(241970192)).toMatchObject({
            id: 241970192,
            x: 31,
            y: 65,
            worldMap: 1,
            subAreaId: 1146,
            outdoor: true,
        });
    });

    it("propose au moins une carte de La Source en mode NORMAL (Monde des Douze)", () => {
        const ids = service.getRandomMaps(100000, "NORMAL");
        expect(ids.some((id) => service.getMap(id)?.subAreaId === 1146)).toBe(true);
    });

    it("inclut les cartes des Profondeurs Turquoise (monde 43) en mode SPECIAL", () => {
        const ids = service.getRandomMaps(100000, "SPECIAL");
        expect(ids.some((id) => service.getMap(id)?.worldMap === 43)).toBe(true);
    });
});
