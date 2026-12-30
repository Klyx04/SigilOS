import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Lot W-1 — carte du monde allégée :
 *  - `harvest-resources.json` minifié (1,2 Mo au lieu de 4,2 Mo) sans changement sémantique ;
 *  - le générateur écrit ce fichier en JSON compact (pas de retour au pretty-print) ;
 *  - `interactive-map-v2` charge la récolte paresseusement à l'ouverture du panneau ;
 *  - `zaaps.json` (6 Ko) reste chargé tôt.
 */
const JSON_PATH = "public/game-data/harvest-resources.json";
const SCRIPT_PATH = "scripts/compile-harvest-and-zaaps.ts";
const MAP_PATH = "src/components/worldmap/interactive-map-v2.tsx";

const raw = readFileSync(JSON_PATH, "utf8");
const data = JSON.parse(raw);

describe("worldmap — récolte allégée et chargée à la demande", () => {
    it("harvest-resources.json est minifié, valide et sous 1,5 Mo", () => {
        const size = statSync(JSON_PATH).size;
        expect(size).toBeGreaterThan(0);
        expect(size).toBeLessThan(1_500_000);
        expect(raw).not.toContain("\n");
        expect(raw).toBe(JSON.stringify(data));
    });

    it("conserve exactement les 5 métiers, 85 ressources et 7 335 spots", () => {
        expect(data).toHaveLength(5);
        expect(data.reduce((sum: number, job: any) => sum + job.resources.length, 0)).toBe(85);
        expect(
            data.reduce(
                (sum: number, job: any) =>
                    sum +
                    job.resources.reduce((acc: number, res: any) => acc + (res.spots?.length ?? 0), 0),
                0,
            ),
        ).toBe(7335);
    });

    it("le générateur écrit harvest-resources.json en JSON compact", () => {
        const script = readFileSync(SCRIPT_PATH, "utf8");
        expect(script).toMatch(
            /fs\.writeFileSync\(harvestPath,\s*JSON\.stringify\(existingData\),\s*"utf-8"\)/,
        );
        expect(script).not.toMatch(
            /fs\.writeFileSync\(harvestPath,\s*JSON\.stringify\(existingData,\s*null,\s*2\)/,
        );
    });

    it("interactive-map-v2 charge la récolte seulement à l'ouverture du panneau, une seule fois", () => {
        const src = readFileSync(MAP_PATH, "utf8");
        const harvestFetches =
            src.match(/fetch\(['"]\/game-data\/harvest-resources\.json['"]\)/g) ?? [];
        expect(harvestFetches).toHaveLength(1);
        expect(src).not.toMatch(
            /Promise\.all\(\[\s*fetch\(['"]\/game-data\/harvest-resources\.json['"]\)/,
        );
        expect(src).toMatch(
            /useEffect\(\(\) => \{\s*if \(showHarvestPanel\) loadHarvestData\(\);\s*\}, \[showHarvestPanel, loadHarvestData\]\);/,
        );
        expect(src).toContain("harvestLoadedRef");
        expect(src).toContain("isHarvestLoading");
        expect(src).toMatch(/fetch\(['"]\/game-data\/zaaps\.json['"]\)/);
    });
});
