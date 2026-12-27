import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

const unity = readJson("public/game-data/unity-bestiary.json") as Record<string, any>;
const catalogue = readJson("public/game-data/dungeon-monsters.json") as {
    totalDungeons: number;
    totalMonsters: number;
    dungeons: any[];
    monsters: any[];
};
const races = readJson("public/game-data/monster-races.json") as { races: Array<{ id: number; name: string }> };
const subareas = readJson("public/game-data/subarea-monsters.json") as { subareas: Record<string, number[]> };
const achievements = readJson("public/game-data/achievements.json") as {
    achievements: Array<{ id: number; name: string }>;
};
const seed = readJson("prisma/seed-data/game-data.json") as { data: Record<string, any[]> };

function clientTopLevel(monsterId: number): number {
    const entry = unity[String(monsterId)];
    const levels = (entry?.grades ?? []).map((g: any) => Number(g?.level) || 0);
    return levels.length > 0 ? Math.max(...levels) : 0;
}

describe("données 3.8 — le client Dofus est la référence", () => {
    it("le bestiaire local et les familles couvrent les 5 205 monstres et 273 races du client", () => {
        expect(Object.keys(unity)).toHaveLength(5205);
        expect(races.races).toHaveLength(273);
        expect(races.races.find((r) => r.id === 324)?.name).toBe("Titans");
        expect(races.races.find((r) => r.id === 336)?.name).toBe("Thalassydres");
        expect(races.races.find((r) => r.id === 350)?.name).toBe("Zéphyvernes");
        expect(races.races.find((r) => r.id === 351)?.name).toBe("Invocations de classe Bellaphone");
    });

    it("les niveaux du catalogue donjons/monstres correspondent au grade max du client", () => {
        expect(catalogue.totalDungeons).toBe(207);
        expect(catalogue.totalMonsters).toBe(1170);
        for (const monster of catalogue.monsters) {
            expect(monster.level, `${monster.id} ${monster.name}`).toBe(clientTopLevel(monster.id));
        }
        // Les nouveaux boss 3.8 ne retombent plus sur le palier Aventure 10.
        for (const id of [8378, 8383, 8394, 8416, 8421, 8426]) {
            const entry = catalogue.monsters.find((m) => m.id === id);
            expect(entry?.level).toBe(220);
        }
        expect(catalogue.monsters.find((m) => m.id === 8427)?.level).toBe(1600);
    });

    it("les donjons 3.8 (207–225) et leurs boss sont présents et exacts", () => {
        const expected: Array<[number, string, number]> = [
            [207, "Temple de Gargandyas", 8062],
            [208, "Pinacle du Temple", 8427],
            [209, "Puits des Ombrâmes (Aventure)", 8394],
            [210, "Puits des Ombrâmes", 8394],
            [211, "Arène Vitrifiée (Aventure)", 8383],
            [212, "Arène Vitrifiée", 8383],
            [213, "Cachette du Vent Voyageur (Aventure)", 8426],
            [214, "Cachette du Vent Voyageur", 8426],
            [215, "Archives d'Écorce (Aventure)", 8421],
            [216, "Archives d'Écorce", 8421],
            [217, "Ordalie des Justes (Aventure)", 8416],
            [218, "Ordalie des Justes", 8416],
            [219, "Échos Hiératiques (Aventure)", 8378],
            [220, "Échos Hiératiques", 8378],
            [221, "Pinacle du Temple (Aventure)", 8427],
        ];
        for (const [id, name, bossId] of expected) {
            const dungeon = catalogue.dungeons.find((d) => d.id === id);
            expect(dungeon, `donjon ${id}`).toBeDefined();
            expect(dungeon.name).toBe(name);
            expect(dungeon.bosses.map((b: any) => b.id)).toEqual([bossId]);
        }
        for (const id of [222, 223, 224, 225]) {
            const dungeon = catalogue.dungeons.find((d) => d.id === id);
            expect(dungeon?.name).toBe("Pinacle du Temple (Aventure)");
            expect(dungeon?.bosses.map((b: any) => b.id)).toEqual([8427]);
        }
    });

    it("les familles de la Source sont les bonnes et la famille Titans ne se mélange plus", () => {
        expect(subareas.subareas["1140"]).toEqual([8379, 8380, 8381, 8382]);
        expect(subareas.subareas["1142"]).toEqual([8417, 8418, 8419, 8420]);
        expect(subareas.subareas["1144"]).toEqual([8422, 8423, 8424, 8425]);
        expect(subareas.subareas["1146"]).toEqual([8389, 8390, 8391, 8392]);
        expect(subareas.subareas["1148"]).toEqual([8409, 8411, 8413, 8415]);
        for (const subareaId of ["1140", "1142", "1144", "1146", "1148"]) {
            const names = subareas.subareas[subareaId].map((id) => unity[String(id)]?.name);
            expect(names.every(Boolean)).toBe(true);
        }
        // Gargandyas / Zuhul = même race 324, mais aucune salle ne doit ramener l'autre Titan.
        for (const id of [207, 208, 221]) {
            const dungeon = catalogue.dungeons.find((d) => d.id === id);
            expect(dungeon?.familyMonsters).toEqual([]);
        }
        const titanMonsters = catalogue.monsters.filter((m) => m.raceId === 324).map((m) => m.name).sort();
        expect(titanMonsters).toEqual(["Gargandyas", "Zuhul le Gardien"]);
    });

    it("les succès 3.8 (dont Pinacle du Temple / Zuhul) sont dans le référentiel client", () => {
        expect(achievements.achievements).toHaveLength(2857);
        const byId = new Map(achievements.achievements.map((a) => [a.id, a.name]));
        expect(byId.get(9150)).toBe("Pinacle du Temple");
        expect(byId.get(9156)).toBe("Zuhul, Gardien de la Source (forme ultime)");
        expect(byId.get(9066)).toBe("Dopeul Bellaphone");
        expect(byId.get(9110)).toBe("Arène Vitrifiée (Aventure)");
    });

    it("le seed versionné porte les donjons 3.8, les familles/monstres et le Titan Zuhul corrigé", () => {
        const seedDungeonIds = new Set(seed.data.dungeons.map((d) => d.dofusdbId).filter(Boolean));
        for (const id of [207, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221]) {
            expect(seedDungeonIds.has(id), `seed donjon ${id}`).toBe(true);
        }
        const familyNames = new Set(seed.data.families.map((f) => f.name));
        for (const name of ["Thalassydres", "Charbosaures", "Ombrâmes", "Souvenir de Tiama", "Prismantiques", "Mandragons", "Zéphyvernes", "Invocations de classe Bellaphone"]) {
            expect(familyNames.has(name), name).toBe(true);
        }
        const seedMonsterNames = new Set(seed.data.monsters.map((m) => m.name));
        expect(seedMonsterNames.has("Zuhul le Gardien")).toBe(true);
        expect(seedMonsterNames.has("Murhaine")).toBe(true);
        expect(seedMonsterNames.has("Pilier de la Terre")).toBe(true);
        const zuhul = seed.data.titans.find((t) => t.slug === "zuhul-gardien-de-la-source");
        expect(zuhul).toMatchObject({
            name: "Zuhul, gardien de la Source",
            zone: "La Source",
            mapName: "Pinacle du Temple",
            dofusdbId: 8427,
        });
    });
});

describe("câblage de la carte interne / externe", () => {
    const read = (path: string) => readFileSync(path, "utf8");

    it("la modale résout la fiche exacte par id et regroupe les variantes", () => {
        const modal = read("src/components/worldmap/DungeonDetailModal.tsx");
        expect(modal).toContain("getWorldmapDungeonFiche({");
        expect(modal).toContain("groupDungeonVariants(");
        expect(modal).toContain("RushMonsterFicheModal");
        expect(modal).toContain("payload?.publicHref");
        expect(modal).toContain("payload?.internalHref");
        expect(modal).toContain("payload?.modes");
        expect(modal).toContain("setTargetDungeonId(");
    });

    it("la carte regroupe les marqueurs par coordonnées et ouvre la fiche ciblée depuis la zone", () => {
        const map = read("src/components/worldmap/interactive-map-v2.tsx");
        expect(map).toContain("buildDungeonMarkers(");
        expect(map).toContain("onOpenDungeon=");
        const zone = read("src/components/worldmap/ZoneDetailModal.tsx");
        expect(zone).toContain("onOpenDungeon");
        expect(zone).toContain("RushMonsterFicheModal");
        expect(zone).toContain("slugifyBossName(");
    });

    it("le Titan Zuhul est résolu par son id monstre et son deep-link ?titan=", () => {
        const page = read("src/app/boss/[dungeonId]/page.tsx");
        expect(page).toContain("const bossMonsterId = titan?.dofusdbId ?? undefined;");
        expect(page).toContain("getMonsterStats(focusMonsterName, dungeonName, false, bossMonsterId, locale)");
        const titanTab = read("src/components/succes/SuccesTitanTab.tsx");
        expect(titanTab).toContain('searchParams.get("titan")');
        expect(titanTab).toContain("selected.dofusdbId ?? undefined");
        expect(titanTab).not.toContain("decodeURIComponent(titanParam)");
        const guide = read("src/components/succes/SuccesBossGuide.tsx");
        expect(guide).toContain("slug: d.slug ?? null");
        // Résolution deep-link déléguée à la règle pure partagée (id / slug / dofusdbId exacts).
        const match = read("src/lib/encyclopedie-match.ts");
        expect(match).toContain("(entry.slug ?? \"\").toLowerCase() === key");
        expect(match).toContain("entry.id === rawKey");
    });
});
