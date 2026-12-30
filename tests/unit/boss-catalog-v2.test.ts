/**
 * Lot A — `/boss` V2 (plan public V2, §2 + §8) : verrou du catalogue.
 *
 * Ce que ce test protège :
 *  ① le périmètre `/boss` = Boss & Donjons uniquement (boss de donjon, avis, titans,
 *    anomalies, raids) — les monstres normaux vivent sur `/bestiaire` ;
 *  ② les onglets de type avec compteurs n'affichent que les catégories réellement
 *    présentes dans les données (aucune entrée inventée) ;
 *  ③ filtres (type, niveau, recherche sans accents, tri) et pagination 48/page
 *    sont des règles pures et déterministes ;
 *  ④ l'URL `?type=&niveau=&q=&tri=&page=` est stable, partageable, et les pages
 *    filtrées sont en `noindex, follow` avec canonical `/boss` ;
 *  ⑤ le SEO expose un `ItemList` JSON-LD en plus du breadcrumb ;
 *  ⑥ la DA Gouache, l'i18n FR/EN et les gardes de perf/qualité sont branchés.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fr } from "@/lib/i18n/locales/fr";
import { en } from "@/lib/i18n/locales/en";
import {
    BOSS_CATALOG_PAGE_SIZE,
    BOSS_SCOPE_TYPES,
    DEFAULT_BOSS_CATALOG_PARAMS,
    buildBossCatalogHref,
    buildBossCatalogSearchParams,
    filterBossCatalog,
    getBossTypeCounts,
    isFilteredBossCatalogParams,
    paginateBossCatalog,
    parseBossCatalogSearchParams,
    toBossCatalogItems,
    type BossCatalogItem,
    type BossCatalogParams,
} from "@/lib/boss-catalog";

const RAW_ENTRIES = [
    {
        id: "d1",
        slug: "kankreblath",
        name: "Donjon Kankreblath",
        bossName: "Kankreblath",
        level: 40,
        type: "boss",
        imageUrl: "/api/assets-dofus/monsters/1",
    },
    {
        id: "mob-1",
        slug: "bouftou",
        name: "Bouftous",
        bossName: "Bouftou",
        level: 5,
        type: "monstre",
        imageUrl: "/api/assets-dofus/monsters/2",
    },
    {
        id: "b1",
        slug: "sam-sagaz",
        name: "Plaine des Porkass",
        bossName: "Sam Sagaz",
        level: 180,
        type: "bounty",
        imageUrl: "/api/assets-dofus/monsters/3",
    },
    {
        id: "t1",
        slug: "titan-elyandre",
        name: "Île d'Éliandre",
        bossName: "Titan Éliandre",
        level: 200,
        type: "titan",
        imageUrl: "/api/assets-dofus/monsters/4",
    },
    {
        id: "a1",
        slug: "anomalie-glaciale",
        name: "Faille glaciale",
        bossName: "Anomalie glaciale",
        level: 120,
        type: "anomalie",
        imageUrl: "/api/assets-dofus/monsters/5",
    },
    {
        id: "r1",
        slug: "raid-gigalodon",
        name: "Gouffre du Gigalodon",
        bossName: "Gigalodon",
        level: 200,
        type: "raid",
        imageUrl: "/api/assets-dofus/monsters/6",
    },
] as const;

const ITEMS = toBossCatalogItems(RAW_ENTRIES);

describe("périmètre /boss V2 — Boss & Donjons uniquement", () => {
    it("les monstres normaux sont exclus du catalogue /boss", () => {
        expect(ITEMS.length).toBe(5);
        expect(ITEMS.some((item) => (item.type as string) === "monstre")).toBe(false);
        expect(ITEMS.map((item) => item.type)).toEqual([
            "boss",
            "bounty",
            "titan",
            "anomalie",
            "raid",
        ]);
    });

    it("les onglets ne listent que les catégories présentes, dans l'ordre du plan", () => {
        expect(BOSS_SCOPE_TYPES).toEqual(["boss", "bounty", "titan", "anomalie", "raid"]);
        expect(getBossTypeCounts(ITEMS)).toEqual([
            { type: "boss", count: 1 },
            { type: "bounty", count: 1 },
            { type: "titan", count: 1 },
            { type: "anomalie", count: 1 },
            { type: "raid", count: 1 },
        ]);

        // Jeu réduit : aucune catégorie vide n'est fabriquée.
        const partial = ITEMS.filter((item) => item.type === "boss" || item.type === "bounty");
        expect(getBossTypeCounts(partial)).toEqual([
            { type: "boss", count: 1 },
            { type: "bounty", count: 1 },
        ]);
        expect(getBossTypeCounts([])).toEqual([]);
    });

    it("un type filtré absent des données retombe sur « tous » (fail-open discret)", () => {
        const withoutRaid = ITEMS.filter((item) => item.type !== "raid");
        const result = filterBossCatalog(withoutRaid, {
            ...DEFAULT_BOSS_CATALOG_PARAMS,
            type: "raid",
        });
        expect(result.length).toBe(withoutRaid.length);
    });

    it("normalise les champs d'une entrée sans rien inventer", () => {
        const [item] = toBossCatalogItems([
            {
                id: "x",
                slug: null,
                name: "Donjon X",
                bossName: "  ",
                level: Number.NaN,
                type: "boss",
            },
        ]);
        expect(item.slug).toBeNull();
        expect(item.bossName).toBe("Donjon X");
        expect(item.level).toBe(0);
        expect(item.imageUrl).toBeNull();
        expect(item.dofusdbId).toBeNull();
    });
});

describe("filtres purs — type, niveau, recherche, tri", () => {
    it("filtre par type exact", () => {
        const result = filterBossCatalog(ITEMS, {
            ...DEFAULT_BOSS_CATALOG_PARAMS,
            type: "bounty",
        });
        expect(result.map((item) => item.id)).toEqual(["b1"]);
    });

    it("filtre par tranche de niveau stable (bornes incluses)", () => {
        const mid = filterBossCatalog(ITEMS, {
            ...DEFAULT_BOSS_CATALOG_PARAMS,
            niveau: "151-190",
        });
        expect(mid.map((item) => item.id)).toEqual(["b1"]);

        const low = filterBossCatalog(ITEMS, {
            ...DEFAULT_BOSS_CATALOG_PARAMS,
            niveau: "1-50",
        });
        expect(low.map((item) => item.id)).toEqual(["d1"]);
    });

    it("recherche sans tenir compte de la casse ni des accents, sur le boss ou le donjon", () => {
        const byBoss = filterBossCatalog(ITEMS, {
            ...DEFAULT_BOSS_CATALOG_PARAMS,
            q: "KANKRE",
        });
        expect(byBoss.map((item) => item.id)).toEqual(["d1"]);

        const byAccent = filterBossCatalog(ITEMS, {
            ...DEFAULT_BOSS_CATALOG_PARAMS,
            q: "eliandre",
        });
        expect(byAccent.map((item) => item.id)).toEqual(["t1"]);

        const byDungeon = filterBossCatalog(ITEMS, {
            ...DEFAULT_BOSS_CATALOG_PARAMS,
            q: "gouffre",
        });
        expect(byDungeon.map((item) => item.id)).toEqual(["r1"]);
    });

    it("trie par nom ou par niveau (asc/desc) de façon déterministe", () => {
        const byName = filterBossCatalog(ITEMS, {
            ...DEFAULT_BOSS_CATALOG_PARAMS,
            tri: "nom",
        });
        expect(byName.map((item) => item.bossName)[0]).toBe("Anomalie glaciale");

        const asc = filterBossCatalog(ITEMS, {
            ...DEFAULT_BOSS_CATALOG_PARAMS,
            tri: "niveau-asc",
        });
        expect(asc.map((item) => item.level)).toEqual([40, 120, 180, 200, 200]);

        const desc = filterBossCatalog(ITEMS, {
            ...DEFAULT_BOSS_CATALOG_PARAMS,
            tri: "niveau-desc",
        });
        expect(desc.map((item) => item.level)).toEqual([200, 200, 180, 120, 40]);
    });
});

describe("pagination réelle — 48 cartes par page", () => {
    const many = Array.from({ length: 120 }, (_, index): BossCatalogItem => ({
        id: `b-${index}`,
        slug: `boss-${index}`,
        name: `Donjon ${index}`,
        bossName: `Boss ${String(index).padStart(3, "0")}`,
        level: (index % 200) + 1,
        imageUrl: null,
        dofusdbId: null,
        type: "boss",
    }));

    it("48 par page et pages numérotées", () => {
        expect(BOSS_CATALOG_PAGE_SIZE).toBe(48);
        const page1 = paginateBossCatalog(many, 1);
        expect(page1.items.length).toBe(48);
        expect(page1.totalPages).toBe(3);
        expect(page1.total).toBe(120);

        const page2 = paginateBossCatalog(many, 2);
        expect(page2.items.length).toBe(48);
        expect(page2.page).toBe(2);
        expect(page2.items[0].id).toBe("b-48");

        const page3 = paginateBossCatalog(many, 3);
        expect(page3.items.length).toBe(24);
    });

    it("borne les numéros hors plage sans page vide ni erreur", () => {
        expect(paginateBossCatalog(many, 99).page).toBe(3);
        expect(paginateBossCatalog(many, 0).page).toBe(1);
        expect(paginateBossCatalog(many, Number.NaN).page).toBe(1);
        const empty = paginateBossCatalog([], 1);
        expect(empty.items).toEqual([]);
        expect(empty.totalPages).toBe(1);
        expect(empty.page).toBe(1);
    });
});

describe("URL partageable — parse, build et noindex", () => {
    it("lit les paramètres valides et retombe sur les défauts sinon", () => {
        expect(parseBossCatalogSearchParams({})).toEqual(DEFAULT_BOSS_CATALOG_PARAMS);
        expect(
            parseBossCatalogSearchParams({
                type: ["bounty", "boss"],
                niveau: "151-190",
                q: "  sam   sagaz ",
                tri: "niveau-desc",
                page: "2",
            })
        ).toEqual({
            type: "bounty",
            niveau: "151-190",
            q: "sam sagaz",
            tri: "niveau-desc",
            page: 2,
        });
        expect(
            parseBossCatalogSearchParams({
                type: "monstre",
                niveau: "inconnu",
                tri: "aleatoire",
                page: "pas-un-nombre",
            })
        ).toEqual(DEFAULT_BOSS_CATALOG_PARAMS);
        expect(parseBossCatalogSearchParams(new URLSearchParams("type=titan&page=3"))).toMatchObject({
            type: "titan",
            page: 3,
        });
    });

    it("construit /boss sans paramètres par défaut, et avec les autres dans un ordre stable", () => {
        expect(buildBossCatalogHref(DEFAULT_BOSS_CATALOG_PARAMS)).toBe("/boss");
        const href = buildBossCatalogHref({
            type: "bounty",
            niveau: "151-190",
            q: "sam sagaz",
            tri: "niveau-desc",
            page: 2,
        });
        expect(href).toBe(
            "/boss?type=bounty&niveau=151-190&q=sam+sagaz&tri=niveau-desc&page=2"
        );
        expect(buildBossCatalogHref({ ...DEFAULT_BOSS_CATALOG_PARAMS, page: 1 })).toBe("/boss");
    });

    it("synchronise l'URL en préservant les autres paramètres (lang)", () => {
        const current = new URLSearchParams("lang=en&page=9&foo=bar");
        const next: BossCatalogParams = {
            type: "boss",
            niveau: "51-100",
            q: "",
            tri: "nom",
            page: 3,
        };
        const synced = buildBossCatalogSearchParams(next, current);
        expect(synced.get("lang")).toBe("en");
        expect(synced.get("foo")).toBe("bar");
        expect(synced.get("type")).toBe("boss");
        expect(synced.get("niveau")).toBe("51-100");
        expect(synced.get("page")).toBe("3");
        expect(synced.get("q")).toBeNull();
        expect(synced.get("tri")).toBeNull();

        // Retour aux défauts : seuls les paramètres du catalogue disparaissent.
        const reset = buildBossCatalogSearchParams(DEFAULT_BOSS_CATALOG_PARAMS, synced);
        expect(reset.get("lang")).toBe("en");
        expect(reset.get("foo")).toBe("bar");
        expect(reset.get("type")).toBeNull();
        expect(reset.get("niveau")).toBeNull();
        expect(reset.get("page")).toBeNull();
    });

    it("détecte les pages filtrées (noindex, follow) vs la base indexable", () => {
        expect(isFilteredBossCatalogParams(DEFAULT_BOSS_CATALOG_PARAMS)).toBe(false);
        for (const patch of [
            { type: "boss" as const },
            { niveau: "1-50" },
            { q: "kankre" },
            { tri: "niveau-desc" as const },
            { page: 2 },
        ]) {
            expect(isFilteredBossCatalogParams({ ...DEFAULT_BOSS_CATALOG_PARAMS, ...patch })).toBe(true);
        }
    });
});

describe("i18n FR/EN — mêmes clés, mêmes libellés non vides", () => {
    it("les libellés du catalogue existent dans les deux langues", () => {
        const frCatalog = fr.bossPage.catalog;
        const enCatalog = en.bossPage.catalog;
        expect(Object.keys(frCatalog).sort()).toEqual(Object.keys(enCatalog).sort());
        for (const key of Object.keys(frCatalog) as Array<keyof typeof frCatalog>) {
            expect(frCatalog[key].length, `fr.${key}`).toBeGreaterThan(0);
            expect(enCatalog[key].length, `en.${key}`).toBeGreaterThan(0);
        }
        expect(frCatalog.typeBoss).toBe("Donjons");
        expect(frCatalog.typeBounty).toBe("Avis");
        expect(frCatalog.typeTitan).toBe("Titans");
        expect(frCatalog.typeAnomaly).toBe("Anomalies");
        expect(frCatalog.typeRaid).toBe("Raids");
        expect(enCatalog.typeBoss).toBe("Dungeons");
        // Les gabarits gardent leurs marqueurs dans les deux langues.
        for (const template of [frCatalog.results, enCatalog.results]) {
            expect(template).toContain("{count}");
        }
        for (const template of [frCatalog.pageOf, enCatalog.pageOf]) {
            expect(template).toContain("{page}");
            expect(template).toContain("{total}");
        }
    });
});

describe("câblage page /boss V2 et composant client", () => {
    const read = (path: string) => readFileSync(path, "utf8");
    const codeOf = (path: string) =>
        read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
    const page = read("src/app/boss/page.tsx");
    const client = codeOf("src/app/boss/_components/PublicBossCatalogClient.tsx");
    const css = read("src/app/da-wakfu.css");

    it("la page lit searchParams, filtre le périmètre boss et pagine côté serveur", () => {
        expect(page).toContain("searchParams");
        expect(page).toContain("parseBossCatalogSearchParams");
        expect(page).toContain("getBestiaireCatalog");
        expect(page).toContain("toBossCatalogItems");
        expect(page).toContain("filterBossCatalog");
        expect(page).toContain("paginateBossCatalog");
        expect(page).toContain("listSiphonedNormalMonsterSlugs");
    });

    it("SEO : canonical /boss, noindex follow sur les pages filtrées, JSON-LD ItemList", () => {
        expect(page).toContain('canonical: `${getAppBaseUrl()}/boss`');
        expect(page).toMatch(/robots:\s*filtered\s*\?\s*\{\s*index:\s*false,\s*follow:\s*true\s*\}\s*:\s*\{\s*index:\s*true,\s*follow:\s*true\s*\}/);
        expect(page).toContain('"@type": "BreadcrumbList"');
        expect(page).toContain('"@type": "ItemList"');
        expect(page).toContain("itemListElement");
        // Le JSON-LD ne liste que les cartes visibles de la page SSR.
        expect(page).toMatch(/pagination\.items\.map\(/);
        // La page ne charge plus les monstres normaux.
        expect(codeOf("src/app/boss/page.tsx")).not.toContain("searchNormalMonsters");
    });

    it("Gouache + lien croisé /bestiaire visible en HTML SSR", () => {
        expect(page).toContain('data-da="wakfu"');
        expect(page).toContain("da-public");
        expect(page).toContain("<DaWakfuFilters />");
        expect(page).toContain('surface="wakfu"');
        expect(page).toContain("<PublicEncyclopedieHero");
        expect(page).toContain("/assets/landing/overlays-donjon.webp");
        expect(page).toContain('<PublicBestiaryDirectory active="boss"');
        expect(page).toContain('href="/bestiaire"');
        expect(page).toContain("t.bossPage.bestiaryHub.linkFromBoss");
        expect(page).toContain("documentedMonsters");
        expect(page).not.toContain("sr-only");
    });

    it("client : filtres + pagination synchronisés dans l'URL sans appel serveur par frappe", () => {
        expect(client).toContain("da-boss-catalog");
        expect(client).toContain("da-public-filterbar");
        expect(client).toContain("da-public-card");
        // (le composant est déjà client : pas de directive serveur/action)
        expect(client).toContain("window.history.replaceState");
        expect(client).toContain("buildBossCatalogHref");
        expect(client).toContain("buildBossCatalogSearchParams");
        expect(client).not.toContain("searchNormalMonsters");
        expect(client).not.toContain("MonsterFamilyFilter");
        expect(client).not.toContain("useRouter");
        expect(client).not.toContain("fetch(");
        expect(client).not.toContain("setTimeout");
        expect(client).toContain("aria-pressed");
        expect(client).toContain("paginateBossCatalog");
        expect(client).toContain("BOSS_CATALOG_PAGE_SIZE");
        expect(client).toContain("getBossTypeCounts");
        expect(client).toContain("reset");
    });

    it("grille compacte 2/3/4–5 colonnes, artwork 64–80 px, noms sur 2 lignes et pas de motifs interdits", () => {
        expect(client).toContain("grid-cols-2");
        expect(client).toContain("md:grid-cols-3");
        expect(client).toContain("lg:grid-cols-4");
        expect(client).toContain("2xl:grid-cols-5");
        // Retour capture bêta : plus de 6 colonnes ni de noms tronqués sur une ligne.
        expect(client).not.toContain("grid-cols-6");
        expect(client).not.toContain(" xl:grid-cols-5");
        expect(client).toContain("line-clamp-2");
        expect(client).toContain("whitespace-nowrap");
        expect(client).not.toContain("truncate");
        expect(client).toContain('loading="lazy"');
        expect(client).toContain("width={80}");
        expect(client).toContain("height={80}");
        expect(client).toContain("h-16 w-16");
        expect(client).toContain("sm:h-20 sm:w-20");
        // Aucun motif visuel interdit dans le composant V2.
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
            expect(client, forbidden).not.toContain(forbidden);
        }
        // Les cartes ne ré-utilisent pas une icône emoji : fallback asset local.
        expect(client).toContain("/assets/dofus/icons/boss.png");
    });

    it("CSS Gouache : chips texte avec trait de pinceau actif et focus visible", () => {
        expect(css).toContain(".da-boss-chip");
        expect(css).toContain('.da-boss-chip[aria-pressed="true"]');
        expect(css).toContain("filter: url(#da-brush)");
        expect(css).toContain(".da-boss-card");
        expect(css).toContain(".da-boss-card h3");
        expect(css).toMatch(/\.da-boss-card h3\s*\{[^}]*text-transform:\s*none/);
        expect(css).toMatch(/\.da-boss-chip:focus-visible/);
        expect(css).toMatch(/\.da-boss-card:focus-visible/);
        expect(css).toMatch(/\.da-boss-page-link\[aria-current="page"\]/);
    });
});
