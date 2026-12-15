import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

import { collectLocalWorldmapZones } from "@/lib/worldmap-local-zones";

/**
 * Filet local de la synchro zones (God ▸ Données de jeu ▸ Zones) :
 * `worldmap.json` versionné (siphon client 3.8) porte les sous-zones que
 * DofusDB n'expose pas toujours / pas encore (La Source, Profondeurs Turquoise…).
 */
describe("collectLocalWorldmapZones — sous-zones locales du worldmap", () => {
    it("ignore les noms vides, fusionne les doublons (niveau max) et borne le niveau", () => {
        const zones = collectLocalWorldmapZones({
            subareas: [
                { id: 1, name: "Arène Vitrifiée", level: 10 },
                { id: 2, name: "Arène Vitrifiée", level: 200 },
                { id: 3, name: "  ", level: 10 },
                { id: 4, name: "Beta", level: 0 },
                { id: 5, name: { fr: "Lac Originel" }, level: 10 },
            ],
        });
        expect(zones).toEqual([
            { name: "Arène Vitrifiée", level: 200 },
            { name: "Beta", level: 200 },
            { name: "Lac Originel", level: 10 },
        ]);
    });

    it("tolère une forme absente ou invalide sans jeter", () => {
        expect(collectLocalWorldmapZones(null)).toEqual([]);
        expect(collectLocalWorldmapZones({})).toEqual([]);
        expect(collectLocalWorldmapZones({ subareas: "ko" })).toEqual([]);
    });

    it("le fichier réel porte les sous-zones de La Source (3.8)", () => {
        const raw = JSON.parse(readFileSync("public/game-data/worldmap.json", "utf8"));
        const names = new Set(collectLocalWorldmapZones(raw).map((zone) => zone.name));
        for (const name of [
            "Lac Originel",
            "Écailles Pourpres",
            "Mont Émeraude",
            "Jardin Ocre",
            "Nécropole Ébène",
            "Tour d'Ivoire",
            "Profondeurs Turquoise",
        ]) {
            expect(names.has(name), `sous-zone manquante : ${name}`).toBe(true);
        }
    });
});
