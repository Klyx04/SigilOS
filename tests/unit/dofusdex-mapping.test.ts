import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
    canonicalDofusKey,
    DofusDexValidationError,
    parseDofusDexFile,
    resolveDungeonReference,
    type DofusDexDungeonRow,
} from "@/lib/dofusdex";

const readJson = (relative: string) =>
    JSON.parse(readFileSync(path.join(process.cwd(), relative), "utf8"));

describe("dofusdex — clé canonique Dofus", () => {
    it("map les 31 DofusItem (slugs + noms) vers leur slug canonique", () => {
        const items = readJson("prisma/seed-data/dofus-quests/dofus-items.json") as {
            slug: string;
            name: string;
        }[];
        expect(items).toHaveLength(31);
        expect(items.some((item) => item.slug === "source")).toBe(true);
        for (const slug of ["dofawa", "kaliptus", "dotruche", "reunification"]) {
            expect(items.some((item) => item.slug === slug), slug).toBe(true);
        }
        for (const item of items) {
            expect(canonicalDofusKey(item.slug), item.slug).toBe(item.slug);
            expect(canonicalDofusKey(item.name), item.name).toBe(item.slug);
        }
    });

    it("normalise les alias du Rush et du DofusDex", () => {
        expect(canonicalDofusKey("des_veilleurs")).toBe("veilleur");
        expect(canonicalDofusKey("dom_de_pin")).toBe("dom-de-pin");
        expect(canonicalDofusKey("argente_scintillant")).toBe("argente-scintillant");
        expect(canonicalDofusKey("du_cauchemar")).toBe("du-cauchemar");
        expect(canonicalDofusKey("cauchemar")).toBe("du-cauchemar");
        expect(canonicalDofusKey("des_glaces")).toBe("des-glaces");
        expect(canonicalDofusKey("Dofus de la Source")).toBe("source");
        expect(canonicalDofusKey("Dofus du Cauchemar")).toBe("du-cauchemar");
        expect(canonicalDofusKey("Dofus Argenté")).toBe("argente");
        expect(canonicalDofusKey("Dofus Argenté Scintillant")).toBe("argente-scintillant");
        expect(canonicalDofusKey("Dofus des Veilleurs")).toBe("veilleur");
        expect(canonicalDofusKey("Dom de Pin")).toBe("dom-de-pin");
        expect(canonicalDofusKey("Dofus Ébène")).toBe("ebene");
    });

    it("les 31 progressions du client sont toutes rattachées à un DofusItem", () => {
        const dex = parseDofusDexFile(readJson("public/game-data/dofusdex.json"));
        const items = readJson("prisma/seed-data/dofus-quests/dofus-items.json") as {
            slug: string;
            name: string;
        }[];
        const known = new Set(items.flatMap((item) => [canonicalDofusKey(item.slug), canonicalDofusKey(item.name)]));
        const unmatched = dex.dofus
            .filter((progression) => !known.has(canonicalDofusKey(progression.name)))
            .map((progression) => progression.name)
            .sort();
        expect(unmatched).toEqual([]);
    });
});

describe("dofusdex — validation du fichier client", () => {
    it("lit le fichier réel 3.8 : 31 progressions / 116 étapes / 109 prérequis / 759 objectifs", () => {
        const dex = parseDofusDexFile(readJson("public/game-data/dofusdex.json"));
        expect(dex.counts).toEqual({
            dofus: 31,
            steps: 116,
            prerequisites: 109,
            objectives: 759,
            unresolved: 0,
        });
    });

    it("résout les 27 étapes de type 4 comme des Dofus (et non des succès homonymes)", () => {
        const dex = parseDofusDexFile(readJson("public/game-data/dofusdex.json"));
        const dofusSteps = dex.dofus.flatMap((progression) =>
            [...progression.prerequisites, ...progression.steps].filter((step) => step.type === "dofus"),
        );
        expect(dofusSteps).toHaveLength(27);
        const progressionNames = new Set(dex.dofus.map((entry) => entry.name));
        expect(dofusSteps.every((step) => step.name !== null && progressionNames.has(step.name))).toBe(true);
        const reunification = dex.dofus.find((entry) => entry.name === "Réunification")!;
        expect(reunification.prerequisites.filter((step) => step.type === "dofus").map((step) => step.name)).toEqual([
            "Dofus Argenté",
            "Dofus Émeraude",
            "Dofus Pourpre",
            "Dofus Turquoise",
            "Dofus Ocre",
            "Dofus Ivoire",
            "Dofus Ébène",
        ]);
    });

    it("refuse des counts incohérents ou des éléments non résolus", () => {
        expect(() =>
            parseDofusDexFile({
                counts: { dofus: 2, steps: 0, prerequisites: 0, objectives: 0, unresolved: 0 },
                dofus: [],
            }),
        ).toThrow(DofusDexValidationError);
        expect(() =>
            parseDofusDexFile({
                unresolved: [{ reason: "x" }],
                dofus: [],
            }),
        ).toThrow(/non résolu/);
    });

    it("refuse un type d'étape inconnu", () => {
        expect(() =>
            parseDofusDexFile({
                dofus: [
                    {
                        id: 1,
                        name: "Test",
                        steps: [{ order: 0, type: "mystere", id: 1, name: "X", level: 1, objectives: [] }],
                    },
                ],
            }),
        ).toThrow(/type d'étape inconnu/);
    });
});

describe("dofusdex — résolution des donjons", () => {
    const dungeons: DofusDexDungeonRow[] = [
        {
            id: "dun-chateau",
            slug: "chateau-ensable",
            name: "Château Ensablé",
            bossName: "Mob l'Éponge",
            level: 190,
            imageUrl: "/img/chateau.webp",
            dofusdbId: 19,
        },
        {
            id: "dun-blop",
            slug: "antre-du-blop-multicolore-royal",
            name: "Antre du Blop Multicolore Royal",
            bossName: "Blop Multicolore Royal",
            level: 120,
            imageUrl: null,
            dofusdbId: null,
        },
    ];

    it("résout d'abord par dofusdbId puis par nom/boss normalisé", () => {
        expect(resolveDungeonReference({ dofusdbId: 19, name: "Peu importe" }, dungeons)).toMatchObject({
            dungeonId: "dun-chateau",
            dofusdbId: 19,
        });
        expect(resolveDungeonReference({ name: "château ensablé" }, dungeons)).toMatchObject({
            dungeonId: "dun-chateau",
        });
        expect(resolveDungeonReference({ name: "Blop Multicolore Royal" }, dungeons)).toMatchObject({
            dungeonId: "dun-blop",
        });
    });

    it("laisse non résolu un objectif qui n'est pas un donjon", () => {
        expect(resolveDungeonReference({ name: "Niveau 120" }, dungeons)).toBeNull();
    });

    it("refuse une correspondance partielle ambiguë", () => {
        const ambiguous: DofusDexDungeonRow[] = [
            ...dungeons,
            {
                id: "dun-blop-2",
                slug: "blop-2",
                name: "Blop Multicolore Royal — bis",
                bossName: "Autre Blop Multicolore Royal",
                level: 120,
                imageUrl: null,
                dofusdbId: null,
            },
        ];
        expect(resolveDungeonReference({ name: "Blop Multicolore" }, ambiguous)).toBeNull();
    });
});
