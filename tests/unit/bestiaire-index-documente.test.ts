/**
 * Garde — bloc « Toutes les fiches documentées » de `/bestiaire` (index alphabétique compact).
 *
 * Le bloc rend toutes les familles documentées restantes (au-delà des 16 premières du hub)
 * en grille dense par lettre, avec le sprite officiel d'un monstre représentatif de chaque
 * famille. Chaque fiche indexable reste un `<a href>` visible et crawlable dans le HTML serveur.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bestiaryIndexLetter, buildBestiaryIndexGroups } from "@/lib/bestiary-index";

const read = (path: string) => readFileSync(path, "utf8");

const FAMILIES = [
    {
        raceId: 1,
        name: "Écaflips",
        monsters: [{ slug: "chat", name: "Chat", monsterId: 1542 }],
    },
    {
        raceId: 2,
        name: "123 Créatures",
        monsters: [{ slug: "sans-image", name: "Sans image", monsterId: 0 }],
    },
    {
        raceId: 3,
        name: null,
        monsters: [{ slug: "orphelin", name: "Orphelin", monsterId: 1543 }],
    },
    {
        raceId: 4,
        name: "Blops",
        monsters: [
            { slug: "blop-b", name: "Blop B", monsterId: 1544 },
            { slug: "blop-a", name: "Blop A", monsterId: 1542 },
        ],
    },
    {
        raceId: 5,
        name: "Famille vide",
        monsters: [],
    },
];

describe("index documenté du bestiaire — regroupement alphabétique pur", () => {
    it("trie par lettre, regroupe tout sans pagination et choisit le sprite officiel d'un représentant", () => {
        const index = buildBestiaryIndexGroups(FAMILIES, "Autres créatures");

        expect(index.familyCount).toBe(4);
        expect(index.monsterCount).toBe(5);
        expect(index.groups.map((group) => group.letter)).toEqual(["A", "B", "E", "#"]);
        expect(index.groups.find((group) => group.letter === "#")?.id).toBe("bestiaire-lettre-autres");

        const blob = index.groups.find((group) => group.letter === "B")?.families[0];
        expect(blob?.name).toBe("Blops");
        expect(blob?.spriteUrl).toBe("/api/assets-dofus/monsters/1542");
        expect(blob?.monsters.map((monster) => monster.slug)).toEqual(["blop-a", "blop-b"]);

        const orphan = index.groups.find((group) => group.letter === "A")?.families[0];
        expect(orphan?.name).toBe("Autres créatures");
        expect(orphan?.spriteUrl).toBe("/api/assets-dofus/monsters/1543");

        const hash = index.groups.find((group) => group.letter === "#")?.families[0];
        expect(hash?.spriteUrl).toBeNull();

        const slugs = index.groups.flatMap((group) =>
            group.families.flatMap((family) => family.monsters.map((monster) => monster.slug)),
        );
        expect(slugs.sort()).toEqual(["blop-a", "blop-b", "chat", "orphelin", "sans-image"]);
    });

    it("normalise les accents et borne les noms hors alphabet latin sur « # »", () => {
        expect(bestiaryIndexLetter("Écaflips")).toBe("E");
        expect(bestiaryIndexLetter("Œufs")).toBe("O");
        expect(bestiaryIndexLetter("  blops")).toBe("B");
        expect(bestiaryIndexLetter("123 créatures")).toBe("#");
        expect(bestiaryIndexLetter("")).toBe("#");
    });
});

describe("index documenté du bestiaire — structure serveur compacte et conforme DA", () => {
    const page = read("src/app/bestiaire/page.tsx");
    const icon = read("src/app/bestiaire/_components/bestiary-family-icon.tsx");
    const helper = read("src/lib/bestiary-index.ts");
    const css = read("src/app/da-wakfu.css");
    const section = page.slice(page.indexOf('<section aria-labelledby="bestiaire-index-documente"'));

    it("rend les images officielles de famille et garde tous les liens indexables dans le HTML serveur", () => {
        expect(page).not.toMatch(/^"use client"/m);
        expect(page).toContain("documentedFamilies");
        expect(page).toContain("documentedIndex");
        expect(page).toContain("Toutes les fiches documentées");
        expect(page).toContain("buildBestiaryIndexGroups");
        expect(section).toContain("<BestiaryFamilyIcon");
        expect(section).toContain("family.spriteUrl");
        expect(section).toContain("family.monsters.map((monster)");
        expect(section).toContain("href={`/bestiaire/${monster.slug}`}");
        expect(icon).toContain("src={src}");
        expect(icon).toContain('loading="lazy"');
        expect(icon).toContain("onError");
        expect(icon).toContain("PawPrint");
        expect(helper).toContain('from "./monster-fiche"');
        expect(helper).toContain("monsterSpriteUrl(monster.monsterId)");
        expect(helper).toContain("spriteUrl");
    });

    it("structure compacte : grille multi-colonnes par lettre, sommaire alphabétique, aucun retrait de liens", () => {
        expect(section).toContain("da-public-index-letters");
        expect(section).toContain("grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2 xl:grid-cols-3");
        expect(section).toContain("href={`#${group.id}`}");
        expect(section).toContain("documentedIndex.groups.map");
        expect(section).toContain("da-public-index-chip");
        expect(section).not.toContain(".slice(");
        expect(section).not.toContain("display: none");
        expect(section).not.toContain("display:none");
        expect(section).not.toContain("visibility: hidden");
    });

    it("aucun lien caché ni motif hors DA (tokens uniquement, pas de classes interdites)", () => {
        expect(page).not.toMatch(/\bhidden\b|sr-only|aria-hidden|display\s*:\s*none/);
        expect(section).not.toMatch(/\bhidden\b|sr-only|aria-hidden/);

        const forbidden = [
            /font-black/,
            /\buppercase\b/,
            /rounded-2xl/,
            /rounded-3xl/,
            /\bshadow(?:-|\b)/,
            /bg-gradient-to-/,
            /backdrop-blur/,
            /\b(?:zinc|emerald|amber|indigo|slate|rose|blue|green|red|gray)-\d/,
            /#[0-9a-f]{3,8}\b/i,
        ];
        for (const pattern of forbidden) {
            expect(page, `page.tsx contient ${pattern}`).not.toMatch(pattern);
            expect(icon, `bestiary-family-icon.tsx contient ${pattern}`).not.toMatch(pattern);
        }

        expect(css).toContain(".da-public-index-letters");
        expect(css).toContain(".da-public-index-family");
        expect(css).toContain(".da-public-index-chip");
        const start = css.indexOf("/* Index alphabétique documenté compact");
        const end = css.indexOf("/* ── 8. Overlay Encyclopédie", start);
        const indexCss = css.slice(start, end);
        expect(indexCss.length).toBeGreaterThan(200);
        expect(indexCss).toContain("var(--da-");
        expect(indexCss).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    });

    it("les libellés i18n FR/EN du bloc existent sans casser la parité", () => {
        const fr = read("src/lib/i18n/locales/fr.ts");
        const en = read("src/lib/i18n/locales/en.ts");
        for (const key of ["indexSubtitle", "indexAlphabet", "indexJumpToLetter", "indexFamilies", "indexSheets"]) {
            expect(fr, `fr.${key}`).toContain(`${key}:`);
            expect(en, `en.${key}`).toContain(`${key}:`);
        }
    });
});
