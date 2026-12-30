/**
 * Lot B — `/bestiaire` V2 (plan public V2, §3 + §8) : verrou du catalogue.
 *
 * Ce que ce test protège :
 *  ① catalogue pur : familles → créatures aplaties + résumés de familles, sans rien inventer ;
 *  ② filtres (recherche sans accents, niveau, famille, documentées), tri et pagination 60 ;
 *  ③ URL `?vue=&q=&niveau=&famille=&documentees=&tri=&page=` stable et partageable ;
 *  ④ page rendue côté serveur : aucun hub de 4 400 entrées au client, vues Créatures/Familles,
 *    index documenté complet SSR, cartes indexables en `<Link>` et noindex en bouton ;
 *  ⑤ DA Gouache (tokens `--da-*`), i18n FR/EN et absence de motifs interdits.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fr } from "@/lib/i18n/locales/fr";
import { en } from "@/lib/i18n/locales/en";
import {
    BESTIARY_PAGE_SIZE,
    DEFAULT_BESTIARY_CATALOG_PARAMS,
    buildBestiaryCatalog,
    buildBestiaryCatalogHref,
    buildBestiaryCatalogSearchParams,
    filterBestiaryCreatures,
    filterBestiaryFamilies,
    isFilteredBestiaryCatalogParams,
    paginateBestiary,
    parseBestiaryCatalogSearchParams,
    type BestiaryCatalogParams,
} from "@/lib/bestiary-catalog";

const FAMILIES = [
    {
        raceId: 1,
        name: "Écaflips",
        superRaceName: "Créatures de quête",
        monsters: [
            { slug: "chat", name: "Chat noir", level: 20, monsterId: 1542, indexable: true },
            { slug: "chat-blanc", name: "Chat blanc", level: 182, monsterId: 0, indexable: false },
        ],
    },
    {
        raceId: 2,
        name: "Blops",
        superRaceName: null,
        monsters: [
            { slug: "blop-a", name: "Blop A", level: 12, monsterId: 1544, indexable: true },
            { slug: "blop-b", name: "Blop B", level: 12, monsterId: 1543, indexable: true },
        ],
    },
    { raceId: 3, name: "Famille vide", superRaceName: null, monsters: [] },
    {
        raceId: 4,
        name: null,
        superRaceName: "Archimonstres",
        monsters: [{ slug: "orphelin", name: "Orphelin", level: 0, monsterId: 1545, indexable: true }],
    },
] as const;

const CATALOG = buildBestiaryCatalog(FAMILIES, "Autres créatures");

describe("catalogue /bestiaire V2 — pur et sans donnée inventée", () => {
    it("aplatit toutes les familles, ignore les familles vides et applique le repli de nom", () => {
        expect(CATALOG.monsters).toHaveLength(5);
        expect(CATALOG.families).toHaveLength(3);
        expect(CATALOG.families.map((family) => family.name)).toEqual([
            "Autres créatures",
            "Blops",
            "Écaflips",
        ]);
        const orphan = CATALOG.families.find((family) => family.raceId === 4);
        expect(orphan?.superRaceName).toBe("Archimonstres");
        expect(orphan?.spriteUrl).toBe("/api/assets-dofus/monsters/1545");
        const ecaf = CATALOG.families.find((family) => family.raceId === 1);
        expect(ecaf?.count).toBe(2);
        expect(ecaf?.documentedCount).toBe(1);
        expect(ecaf?.spriteUrl).toBe("/api/assets-dofus/monsters/1542");
        const blop = CATALOG.monsters.find((monster) => monster.slug === "blop-b");
        expect(blop).toMatchObject({ familyRaceId: 2, familyName: "Blops", indexable: true });
    });

    it("filtre par recherche sans accents ni casse, niveau, famille et documentées", () => {
        const byName = filterBestiaryCreatures(CATALOG.monsters, {
            ...DEFAULT_BESTIARY_CATALOG_PARAMS,
            q: "chat",
        });
        expect(byName.map((monster) => monster.slug).sort()).toEqual(["chat", "chat-blanc"]);
        const bySuperRace = filterBestiaryCreatures(CATALOG.monsters, {
            ...DEFAULT_BESTIARY_CATALOG_PARAMS,
            q: "creatures de quete",
        });
        expect(bySuperRace.map((monster) => monster.slug).sort()).toEqual(["chat", "chat-blanc"]);
        const byAccent = filterBestiaryCreatures(CATALOG.monsters, {
            ...DEFAULT_BESTIARY_CATALOG_PARAMS,
            q: "ecaflips",
        });
        expect(byAccent.map((monster) => monster.slug).sort()).toEqual(["chat", "chat-blanc"]);
        const byLevel = filterBestiaryCreatures(CATALOG.monsters, {
            ...DEFAULT_BESTIARY_CATALOG_PARAMS,
            niveau: "1-50",
        });
        expect(byLevel.map((monster) => monster.slug)).toEqual(["blop-a", "blop-b", "chat"]);
        const byFamily = filterBestiaryCreatures(CATALOG.monsters, {
            ...DEFAULT_BESTIARY_CATALOG_PARAMS,
            famille: 2,
        });
        expect(byFamily.map((monster) => monster.slug)).toEqual(["blop-a", "blop-b"]);
        const documented = filterBestiaryCreatures(CATALOG.monsters, {
            ...DEFAULT_BESTIARY_CATALOG_PARAMS,
            documentees: true,
        });
        expect(documented.map((monster) => monster.slug)).not.toContain("chat-blanc");
        expect(documented).toHaveLength(4);
    });

    it("trie par nom ou par niveau et filtre les familles par recherche/documentées", () => {
        const asc = filterBestiaryCreatures(CATALOG.monsters, {
            ...DEFAULT_BESTIARY_CATALOG_PARAMS,
            tri: "niveau-asc",
        });
        expect(asc.map((monster) => monster.level)).toEqual([0, 12, 12, 20, 182]);
        const desc = filterBestiaryCreatures(CATALOG.monsters, {
            ...DEFAULT_BESTIARY_CATALOG_PARAMS,
            tri: "niveau-desc",
        });
        expect(desc.map((monster) => monster.level)).toEqual([182, 20, 12, 12, 0]);

        expect(
            filterBestiaryFamilies(CATALOG.families, {
                ...DEFAULT_BESTIARY_CATALOG_PARAMS,
                q: "archi",
            }).map((family) => family.raceId),
        ).toEqual([4]);
        expect(
            filterBestiaryFamilies(CATALOG.families, {
                ...DEFAULT_BESTIARY_CATALOG_PARAMS,
                documentees: true,
            }).map((family) => family.name),
        ).toEqual(["Autres créatures", "Blops", "Écaflips"]);
    });
});

describe("pagination 60/page et URL partageable", () => {
    const many = Array.from({ length: 145 }, (_, index) => ({
        slug: `monstre-${String(index).padStart(3, "0")}`,
        name: `Monstre ${String(index).padStart(3, "0")}`,
        level: (index % 200) + 1,
        monsterId: index + 1,
        indexable: index % 2 === 0,
        familyRaceId: 1,
        familyName: "Blops",
        superRaceName: null,
    }));

    it("60 par page, pages bornées et numérotées", () => {
        expect(BESTIARY_PAGE_SIZE).toBe(60);
        const page1 = paginateBestiary(many, 1);
        expect(page1.items).toHaveLength(60);
        expect(page1.totalPages).toBe(3);
        expect(page1.total).toBe(145);
        expect(paginateBestiary(many, 3).items).toHaveLength(25);
        expect(paginateBestiary(many, 99).page).toBe(3);
        expect(paginateBestiary(many, 0).page).toBe(1);
        expect(paginateBestiary(many, Number.NaN).page).toBe(1);
        expect(paginateBestiary([], 1).totalPages).toBe(1);
    });

    it("parse, build et synchronise l'URL en préservant les paramètres étrangers", () => {
        expect(parseBestiaryCatalogSearchParams({})).toEqual(DEFAULT_BESTIARY_CATALOG_PARAMS);
        expect(
            parseBestiaryCatalogSearchParams({
                vue: "familles",
                q: "  chat   noir ",
                niveau: "1-50",
                famille: "2",
                documentees: "1",
                tri: "niveau-desc",
                page: "3",
            }),
        ).toEqual({
            vue: "familles",
            q: "chat noir",
            niveau: "1-50",
            famille: 2,
            documentees: true,
            tri: "niveau-desc",
            page: 3,
        });
        expect(
            parseBestiaryCatalogSearchParams({
                vue: "inconnue",
                niveau: "nope",
                famille: "abc",
                documentees: "0",
                tri: "aleatoire",
                page: "0",
            }),
        ).toEqual(DEFAULT_BESTIARY_CATALOG_PARAMS);
        expect(parseBestiaryCatalogSearchParams(new URLSearchParams("vue=familles&page=2"))).toMatchObject({
            vue: "familles",
            page: 2,
        });

        expect(buildBestiaryCatalogHref(DEFAULT_BESTIARY_CATALOG_PARAMS)).toBe("/bestiaire");
        const href = buildBestiaryCatalogHref({
            vue: "creatures",
            q: "chat noir",
            niveau: "1-50",
            famille: 2,
            documentees: true,
            tri: "niveau-desc",
            page: 2,
        });
        expect(href).toBe(
            "/bestiaire?q=chat+noir&niveau=1-50&famille=2&documentees=1&tri=niveau-desc&page=2",
        );
        const current = new URLSearchParams("lang=en&page=9&foo=bar");
        const synced = buildBestiaryCatalogSearchParams(
            { ...DEFAULT_BESTIARY_CATALOG_PARAMS, vue: "familles", page: 3 },
            current,
        );
        expect(synced.get("lang")).toBe("en");
        expect(synced.get("foo")).toBe("bar");
        expect(synced.get("vue")).toBe("familles");
        expect(synced.get("page")).toBe("3");
        expect(synced.get("q")).toBeNull();

        expect(isFilteredBestiaryCatalogParams(DEFAULT_BESTIARY_CATALOG_PARAMS)).toBe(false);
        for (const patch of [
            { q: "chat" },
            { niveau: "1-50" },
            { famille: 2 },
            { documentees: true },
            { tri: "niveau-desc" as const },
            { page: 2 },
        ]) {
            expect(isFilteredBestiaryCatalogParams({ ...DEFAULT_BESTIARY_CATALOG_PARAMS, ...patch })).toBe(true);
        }
        expect(
            isFilteredBestiaryCatalogParams({ ...DEFAULT_BESTIARY_CATALOG_PARAMS, vue: "familles" }),
        ).toBe(false);
    });
});

describe("i18n FR/EN — clés du catalogue présentes et non vides", () => {
    it("les libellés `bestiaryHub.catalog` existent dans les deux langues", () => {
        const frCatalog = fr.bossPage.bestiaryHub.catalog;
        const enCatalog = en.bossPage.bestiaryHub.catalog;
        expect(Object.keys(frCatalog).sort()).toEqual(Object.keys(enCatalog).sort());
        for (const key of Object.keys(frCatalog) as Array<keyof typeof frCatalog>) {
            expect(frCatalog[key].length, `fr.${key}`).toBeGreaterThan(0);
            expect(enCatalog[key].length, `en.${key}`).toBeGreaterThan(0);
        }
        expect(frCatalog.viewCreatures).toBe("Créatures");
        expect(frCatalog.viewFamilies).toBe("Familles");
        expect(frCatalog.resultsCreatures).toContain("{count}");
        expect(enCatalog.range).toContain("{from}");
    });
});

describe("page /bestiaire V2 — rendu serveur, filtres et DA Gouache", () => {
    const read = (path: string) => readFileSync(path, "utf8");
    const codeOf = (path: string) =>
        read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
    const page = read("src/app/bestiaire/page.tsx");
    const filters = codeOf("src/app/bestiaire/_components/bestiary-filters.tsx");
    const card = codeOf("src/app/bestiaire/_components/bestiary-monster-card.tsx");
    const css = read("src/app/da-wakfu.css");

    it("page serveur : aucune liste de 4 400 entrées envoyée au client, deux vues paginées", () => {
        expect(page).not.toMatch(/^"use client"/m);
        expect(page).toContain("getBestiaryHub");
        expect(page).toContain("buildBestiaryCatalog");
        expect(page).toContain("filterBestiaryCreatures");
        expect(page).toContain("filterBestiaryFamilies");
        expect(page).toContain("paginateBestiary");
        expect(page).toContain("parseBestiaryCatalogSearchParams");
        expect(page).not.toContain("BestiaryHubClient");
        expect(page).not.toContain("hub={hub}");
        expect(page).toContain("<BestiaryFilters params={params}");
        expect(page).toContain("<BestiaryMonsterCard");
        expect(page).toContain('params.vue === "familles"');
        expect(page).toContain('vue: "creatures"');
        expect(page).toContain("BESTIARY_PAGE_SIZE");
        expect(page).toContain("isFilteredBestiaryCatalogParams");
        expect(page).toMatch(/robots:[\s\S]{0,80}index:\s*false,\s*follow:\s*true/);
    });

    it("cartes : indexables en <Link>, noindex en bouton + navigation JS, sprites lazy", () => {
        expect(card).toContain("monster.indexable === false");
        expect(card).toContain("router.push(`/bestiaire/${monster.slug}`)");
        expect(card).toContain("href={`/bestiaire/${monster.slug}`}");
        expect(card).toContain('loading="lazy"');
        expect(card).toContain('decoding="async"');
        expect(card).toContain("contentVisibility");
        expect(card).toContain("line-clamp-2");
        expect(card).not.toContain("truncate");
    });

    it("barre de filtres : famille partagée + dropdown niveau/tri + URL sans données monstres", () => {
        expect(filters).toContain("<MonsterFamilyFilter");
        expect(filters).toContain("<FilterDropdown");
        expect(filters).toContain("buildBestiaryCatalogSearchParams");
        expect(filters).toContain("router.replace");
        expect(filters).not.toContain("fetch(");
        expect(filters).not.toContain("getBestiaryHub");
        expect(filters).not.toContain("monsters");
        expect(page).toContain("da-bestiaire-page");
        expect(page).toContain('data-da="wakfu"');
        expect(page).toContain("da-public");
        expect(page).toContain("<DaWakfuFilters />");
        expect(page).toContain('activePage="boss"');
        expect(page).toContain('surface="wakfu"');
        expect(page).not.toContain("sr-only");
        expect(page).not.toMatch(/^"use client"/m);
        // Index documenté : tous les liens restent visibles et crawlables côté serveur.
        const indexSection = page.slice(page.indexOf('id="bestiaire-index-documente"'));
        expect(indexSection).toContain("documentedIndex.groups.map");
        expect(indexSection).toContain("href={`/bestiaire/${monster.slug}`}");
        expect(indexSection).not.toContain(".slice(");
        expect(indexSection).not.toMatch(/\bhidden\b|sr-only|aria-hidden|display\s*:\s*none/);
    });

    it("grille lisible 2/3/4–5 colonnes et motifs interdits absents des composants", () => {
        expect(page).toContain("grid-cols-2");
        expect(page).toContain("md:grid-cols-3");
        expect(page).toContain("lg:grid-cols-4");
        expect(page).toContain("2xl:grid-cols-5");
        expect(page).not.toContain("grid-cols-6");
        for (const forbidden of [
            "rounded-2xl",
            "rounded-3xl",
            "rounded-full",
            "backdrop-blur",
            "font-black",
            "uppercase",
            "shadow-",
            "bg-[#",
            "text-[#",
        ]) {
            expect(card, `card ${forbidden}`).not.toContain(forbidden);
            expect(filters, `filters ${forbidden}`).not.toContain(forbidden);
        }
        expect(css).toContain(".da-bestiaire-view-tab");
        expect(css).toContain(".da-bestiaire-view-tab[aria-current=\"page\"]");
        expect(css).toContain("filter: url(#da-brush)");
        expect(css).toContain(".da-bestiaire-card-art");
        expect(css).toMatch(/\.da-bestiaire-page-link:focus-visible/);
        expect(css).toContain(".da-bestiaire-card-name");
        expect(css).toContain(".da-public-index-family");
    });
});
