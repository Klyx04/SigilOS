/**
 * Lot D (retours bêta 27/12) — surfaces publiques et overlay bestiaire :
 *  · bloc de navigation unique boss/donjons + bestiaire + carte en tête des hubs ;
 *  · perf : rendu borné par lot sur `/boss`, sprites paresseux (IntersectionObserver) sur `/bestiaire` ;
 *  · filtres alignés sur l'interne (tranche de niveau sur le bestiaire comme sur /boss) ;
 *  · overlay de raid : bestiaire branché sur `getMonsterFicheBySegment` + `MonsterFicheView`
 *    (même source et même UI que le dashboard et `/bestiaire/<slug>`).
 */
import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("Public — bloc de navigation unique et DA", () => {
  it("le composant partagé expose les 3 surfaces et est monté sur /boss et /bestiaire", () => {
    expect(existsSync("src/components/public/PublicBestiaryDirectory.tsx")).toBe(true);
    const nav = read("src/components/public/PublicBestiaryDirectory.tsx");
    expect(nav).toContain('href: "/boss"');
    expect(nav).toContain('href: "/bestiaire"');
    expect(nav).toContain('href="/carte-du-monde"');
    expect(nav).toContain('aria-current={isActive ? "page" : undefined}');
    // Tokens sémantiques uniquement (pas de hex/zinc en dur).
    expect(nav).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(nav).not.toMatch(/\b(?:zinc|emerald|amber)-\d/);

    const bossPage = read("src/app/boss/page.tsx");
    const bestiaryPage = read("src/app/bestiaire/page.tsx");
    expect(bossPage).toContain("<PublicBestiaryDirectory active=\"boss\"");
    expect(bestiaryPage).toContain("<PublicBestiaryDirectory active=\"bestiary\"");
  });
});

describe("Public — perf et filtres alignés", () => {
  it("/boss ne monte plus des centaines de cartes : pagination réelle 48 par page et sprites lazy", () => {
    // Lot A `/boss` V2 : la liste est paginée (48 cartes/page) au lieu d'un lot « Afficher plus ».
    const catalogLib = read("src/lib/boss-catalog.ts");
    expect(catalogLib).toContain("BOSS_CATALOG_PAGE_SIZE = 48");
    expect(catalogLib).toContain("paginateBossCatalog");
    const catalog = read("src/app/boss/_components/PublicBossCatalogClient.tsx");
    expect(catalog).toContain("paginateBossCatalog(filteredBosses, params.page)");
    expect(catalog).toContain("pagination.items.map((boss) => {");
    expect(catalog).toContain('loading="lazy"');
    // Les monstres normaux ne sont plus chargés depuis `/boss` (périmètre Boss & Donjons).
    expect(catalog).not.toContain("searchNormalMonsters");
    expect(catalog).not.toContain("<MonsterFamilyFilter");
  });

  it("/bestiaire V2 : pagination serveur 60, filtres URL et cartes lazy (pas de hub massif au client)", () => {
    const lib = read("src/lib/bestiary-catalog.ts");
    const page = read("src/app/bestiaire/page.tsx");
    const filters = read("src/app/bestiaire/_components/bestiary-filters.tsx");
    const card = read("src/app/bestiaire/_components/bestiary-monster-card.tsx");
    expect(lib).toContain("BESTIARY_PAGE_SIZE = 60");
    expect(lib).toContain("paginateBestiary");
    // Filtre tranche de niveau : même échelle que /boss et le dashboard.
    expect(lib).toContain("from \"@/lib/level-brackets\"");
    expect(lib).toContain("matchesLevelBracket(monster.level, bracket)");
    expect(filters).toContain("<FilterDropdown");
    expect(filters).toContain("<MonsterFamilyFilter");
    expect(page).toContain("<BestiaryFilters params={params}");
    expect(page).toContain("<BestiaryMonsterCard");
    expect(page).not.toContain("BestiaryHubClient");
    // Contrats existants préservés (SEO / hors-écran / dimensions / navigation noindex).
    expect(card).toContain("contentVisibility");
    expect(card).toContain("containIntrinsicSize");
    expect(card).toContain('loading="lazy"');
    expect(card).toContain('fetchPriority="low"');
    expect(card).toContain("width={64}");
    expect(card).toContain("router.push(`/bestiaire/${monster.slug}`)");
  });
});

describe("Overlay de raid — bestiaire câblé comme le dashboard", () => {
  const overlay = read("src/components/raid-overlay/RaidOverlayClient.tsx");

  it("utilise getMonsterFicheBySegment + MonsterFicheView (source et UI uniques)", () => {
    expect(overlay).toContain("getMonsterFicheBySegment");
    expect(overlay).toContain("MonsterFicheView");
    expect(overlay).toContain("<MonsterFicheView");
    expect(overlay).toContain("fiche={bestiaryFiche}");
    expect(overlay).not.toContain("getRaidBestiaryEntry");
    expect(overlay).not.toContain("RaidBestiaryEntryView");
    expect(overlay).not.toContain("bestiaryConditions");
    expect(overlay).not.toContain("bestiarySummons");
  });

  it("MonsterFicheView reste la source unique partagée (dashboard, public, overlay)", () => {
    const view = read("src/components/succes/MonsterFicheView.tsx");
    expect(view).toContain("buildBossFicheTabs");
    expect(view).toContain("SpellRangeGrid");
    expect(read("src/app/bestiaire/[slug]/page.tsx")).toContain("<MonsterFicheView fiche={fiche}");
    expect(read("src/components/succes/SuccesMonstresTab.tsx")).toContain("MonsterFicheView");
  });
});
