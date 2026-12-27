/**
 * Filtre des arènes de Titans — un Titan n'est pas un boss de donjon.
 *
 * Les arènes des Titans (Temple de Gargandyas, Pinacle du Temple…) sont stockées
 * comme lignes `Dungeon` éditoriales historiques : sans filtre, elles fuient dans
 * l'Encyclopédie « Boss », le sélecteur de donjons des défis et le module
 * Donjons & Quêtes. La règle vit ici, pure, et les scopes Boss/Raids restent
 * étanches (un boss de raid n'apparaît plus dans « Boss »).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { filterOutTitanArenaDungeons, isTitanArenaDungeon } from "@/lib/titan-arena";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

const TITANS = [
    { name: "Zuhul, gardien de la Source", mapName: "Pinacle du Temple" },
    { name: "Gargandyas", mapName: null },
];

describe("isTitanArenaDungeon — reconnaître une arène sans liste de noms en dur", () => {
    it("reconnaît l'arène par le nom de carte du Titan (Zuhul)", () => {
        expect(
            isTitanArenaDungeon(
                { name: "Pinacle du Temple", bossName: "Zuhul le Gardien" },
                TITANS,
            ),
        ).toBe(true);
        expect(
            isTitanArenaDungeon(
                { name: "Pinacle du Temple (Aventure)", bossName: "Zuhul le Gardien" },
                TITANS,
            ),
        ).toBe(true);
    });

    it("reconnaît l'arène par le nom du Titan quand mapName est vide (Gargandyas)", () => {
        expect(
            isTitanArenaDungeon(
                { name: "Temple de Gargandyas", bossName: "Gargandyas" },
                TITANS,
            ),
        ).toBe(true);
    });

    it("ne touche jamais un donjon classique, même avec un nom proche", () => {
        expect(
            isTitanArenaDungeon(
                { name: "Temple du Grand Ougah", bossName: "Ougah" },
                TITANS,
            ),
        ).toBe(false);
        expect(
            isTitanArenaDungeon(
                { name: "Château Ensablé", bossName: "Roi Nidas" },
                TITANS,
            ),
        ).toBe(false);
        expect(isTitanArenaDungeon({ name: "", bossName: "" }, TITANS)).toBe(false);
    });

    it("filtre la liste sans muter l'entrée", () => {
        const rows = [
            { id: "1", name: "Temple de Gargandyas", bossName: "Gargandyas" },
            { id: "2", name: "Château Ensablé", bossName: "Roi Nidas" },
        ];
        const filtered = filterOutTitanArenaDungeons(rows, TITANS);
        expect(filtered.map((row) => row.id)).toEqual(["2"]);
        expect(rows).toHaveLength(2);
    });
});

describe("branché aux surfaces — Titans et raids ne polluent plus les donjons", () => {
    it("getDungeonsWithAchievements retire les arènes de Titans (source DB)", () => {
        const src = read("src/server/actions/game-data-actions.ts");
        expect(src).toContain("filterOutTitanArenaDungeons");
        expect(src).toContain("db.titan.findMany");
        expect(src).toContain("select: { name: true, mapName: true }");
    });

    it("le périmètre Boss exclut aussi les monstres de raid (ils restent dans Raids)", () => {
        const guide = read("src/components/succes/SuccesBossGuide.tsx");
        expect(guide).toMatch(/boss: \{\s*match: \(d\) => !d\.isAnomalyBoss && !d\.isRaidBoss,/);
        expect(guide).toMatch(/raid: \{\s*match: \(d\) => !!d\.isRaidBoss,/);
    });
});
