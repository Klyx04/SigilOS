/**
 * Landing publique — refonte « Gouache Wakfu » (chantier landing 20/12/2026).
 *
 * Ce que ce verrou protège (décisions user du 20/12/2026) :
 *  - la page d'accueil vit dans la portée `[data-da="wakfu"]` avec les filtres montés et le grain ;
 *  - les composants vivent dans `src/components/landing/wakfu/` et n'utilisent ni l'ancien
 *    style `.registre` ni de palette Tailwind en dur (la DA passe par `--da-*`) ;
 *  - le discours est **guilde d'abord**, avec le Rush en accès sans compte et le compte Discord
 *    comme porte d'entrée de la progression sauvegardée — jamais « joueur solo », jamais la démo ;
 *  - la barre publique simplifiée : Tableau de bord · Outils · Guides · Guildes (+ Visiteurs
 *    connecté, + Discord), sans « Modules » ni « Explorer » ;
 *  - la passerelle de tokens Gouache couvre la coque publique `.da-public` (clair ET sombre) ;
 *  - les nouvelles clés existent en FR et EN.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const PAGE = "src/app/page.tsx";
const HEADER = "src/components/layout/public-header.tsx";
const GLOBALS = "src/app/globals.css";
const LANDING_DIR = "src/components/landing/wakfu";

describe("Landing Gouache Wakfu — portée et composants", () => {
    it("la page d'accueil vit dans la portée Wakfu avec filtres et grain", () => {
        const page = read(PAGE);
        expect(page).toContain('data-da="wakfu"');
        expect(page).toContain('data-block="emeraude"');
        expect(page).toContain("da-public");
        expect(page).toContain("da-grain");
        expect(page).toContain("<DaWakfuFilters />");
        expect(page).not.toContain("landing/registre");
    });

    it("les composants de la landing sont dans le dossier wakfu, sans ancien style ni couleurs en dur", () => {
        expect(existsSync(LANDING_DIR)).toBe(true);
        const files = readdirSync(LANDING_DIR).filter((file) => file.endsWith(".tsx"));
        expect(files.length).toBeGreaterThanOrEqual(6);
        for (const file of files) {
            const code = read(`${LANDING_DIR}/${file}`);
            expect(code, `${file} ne doit plus porter .registre`).not.toMatch(/className="[^"]*\bregistre\b/);
            expect(code, `${file} ne doit pas utiliser de palette Tailwind en dur`).not.toMatch(
                /\b(?:bg|text|border|from|to|via)-(?:emerald|zinc|slate|indigo|rose|amber|cyan|blue|violet|purple|green|red|yellow|gray|stone|neutral)-\d{2,3}\b/
            );
            expect(code, `${file} ne doit pas contenir de couleur hexadécimale en dur`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
            expect(code, `${file} ne doit pas pointer vers /demo`).not.toContain('href="/demo');
        }
    });

    it("la DA est portée par la passerelle publique, en clair comme en sombre", () => {
        const css = read(GLOBALS);
        expect(css).toMatch(/\[data-da="wakfu"\]\.da-public/);
        expect(css).toMatch(/html\.light \[data-da="wakfu"\]\.da-public/);
    });

    it("le hero porte la nouvelle promesse guilde et le Rush sans compte", () => {
        const hero = read(`${LANDING_DIR}/hero.tsx`);
        expect(hero).toContain("t.landing.heroTitle");
        expect(hero).toContain("t.landing.ctaTools");
        expect(hero).toContain("#outils");
        expect(hero).toContain("ProductWindow");
        expect(hero).not.toContain("joueur solo");
    });

    it("la page expose les sections clés : modules, Rush, outils, compte Discord", () => {
        const page = read(PAGE);
        for (const component of ["LandingHero", "LandingModules", "LandingWorkflow", "LandingRush", "LandingTools", "LandingProof", "LandingSetup"]) {
            expect(page, `section absente : ${component}`).toContain(component);
        }
        const rush = read(`${LANDING_DIR}/rush.tsx`);
        expect(rush).toContain('href="/guides/rush-sylvestre"');
        expect(rush).toContain("t.landing.rushSection");
        expect(rush).toContain("r.standaloneCta");
        expect(rush).toContain("r.communityCta");
        const account = read(`${LANDING_DIR}/setup.tsx`);
        expect(account).toContain("t.landing.accountSection");
        expect(account).toContain("account.benefits.map");
    });
});

describe("Landing Gouache Wakfu — barre publique simplifiée", () => {
    it("ni Modules ni Explorer dans la barre ; Guides et Guildes deviennent des liens directs", () => {
        const code = read(HEADER);
        expect(code).not.toContain("explorerOpen");
        expect(code).not.toContain("{t.nav.explore}");
        expect(code).not.toContain('id: "modules"');
        expect(code).toContain("t.nav.tools");
        expect(code).toContain("t.nav.guides");
        expect(code).toContain("t.nav.guilds");
        expect(code).toContain("t.tools.bestiaireTitle");
    });

    it("la page passe la surface Wakfu au header pour thémer les portails", () => {
        const page = read(PAGE);
        expect(page).toContain("surface=\"wakfu\"");
    });

    it("les entrées de navigation restent des liens indexables et le menu Outils reste natif", () => {
        const code = read(HEADER);
        expect(code).toContain("href={item.href}");
        expect(code).toContain("directItems.map");
        expect(code).toContain("<summary");
        expect(code).toContain("useDismissOnOutside(toolsOpen");
    });
});

describe("Landing Gouache Wakfu — copy et traductions", () => {
    it("les nouvelles clés existent en FR et EN", () => {
        for (const locale of ["fr", "en"] as const) {
            const code = read(`src/lib/i18n/locales/${locale}.ts`);
            for (const key of [
                "ctaTools",
                "productMockup",
                "modulesSection",
                "rushSection",
                "accountSection",
                "proofLive",
                "proofRegisteredGuilds",
                "accessModal",
            ]) {
                expect(code, `${locale} : clé landing.${key} manquante`).toContain(`${key}:`);
            }
            expect(code, `${locale} : outils sans compte sans bestiaire`).toContain("bestiaireTitle");
            expect(code, `${locale} : outil bestiaire sans hint`).toContain("bestiaireHint");
        }
    });

    it("aucune mention de « joueur solo » dans la landing ni dans les deux locales", () => {
        for (const path of [
            "src/lib/i18n/locales/fr.ts",
            "src/lib/i18n/locales/en.ts",
            "src/components/landing/wakfu/hero.tsx",
            "src/components/landing/wakfu/tools.tsx",
            "src/components/landing/wakfu/rush.tsx",
        ]) {
            expect(read(path).toLowerCase(), path).not.toContain("joueur solo");
            expect(read(path).toLowerCase(), path).not.toContain("solo player");
        }
    });
});
