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

    it("le hero V2 : une carte unique avec l'illustration originale et l'encart Rush (sans le bloc mise en route)", () => {
        const hero = read(`${LANDING_DIR}/hero.tsx`);
        expect(hero).toContain("t.landing.heroTitle");
        expect(hero).toContain("t.landing.ctaTools");
        expect(hero).toContain("#outils");
        expect(hero).toContain("/assets/landing/hero-orage.webp");
        expect(hero).toContain("t.landing.heroRush");
        expect(hero).toContain("t.landing.heroArtAlt");
        expect(hero).toContain("t.landing.heroOpenNote");
        expect(hero).toContain("loginWithDiscord");
        // Le bloc « Mise en route » sort du hero (direction la section compte/FAQ).
        expect(hero).not.toContain("setupStepsTitle");
        expect(hero).not.toContain("joueur solo");
    });

    it("la page expose les sections clés : modules, overlays, Rush, Dofusdex, workflow, outils, preuve, compte", () => {
        const page = read(PAGE);
        for (const component of [
            "LandingHero",
            "LandingModules",
            "LandingOverlays",
            "LandingRush",
            "LandingDofusdex",
            "LandingWorkflow",
            "LandingTools",
            "LandingProof",
            "LandingSetup",
        ]) {
            expect(page, `section absente : ${component}`).toContain(component);
        }
        const rush = read(`${LANDING_DIR}/rush.tsx`);
        expect(rush).toContain('href="/guides/rush-sylvestre"');
        expect(rush).toContain("t.landing.rushSection");
        expect(rush).toContain("r.standaloneCta");
        expect(rush).toContain("r.communityCta");
        expect(rush).toContain("/assets/landing/rush-sylvestre.webp");
        const account = read(`${LANDING_DIR}/setup.tsx`);
        expect(account).toContain("t.landing.accountSection");
        expect(account).toContain("account.benefits.map");
        expect(account).toContain("/assets/landing/communaute-camp.webp");
    });
});

describe("Landing V2 — visuels Gouache par section", () => {
    const VISUALS = [
        "hero-orage.webp",
        "modules-qg.webp",
        "overlays-donjon.webp",
        "rush-sylvestre.webp",
        "dofusdex-sanctuaire.webp",
        "guides-carte.webp",
        "communaute-camp.webp",
    ];

    it("les 7 illustrations originales sont des WebP présents dans public/assets/landing", () => {
        for (const file of VISUALS) {
            const path = `public/assets/landing/${file}`;
            expect(existsSync(path), `${path} manquant`).toBe(true);
            const buf = readFileSync(path);
            expect(buf.subarray(0, 4).toString("latin1"), `${file} doit être un RIFF`).toBe("RIFF");
            expect(buf.subarray(8, 12).toString("latin1"), `${file} doit être un WebP`).toBe("WEBP");
            expect(buf.length, `${file} trop léger`).toBeGreaterThan(20_000);
        }
    });

    it("chaque section porte son grand visuel", () => {
        const expected: Record<string, string> = {
            "hero.tsx": "hero-orage.webp",
            "modules.tsx": "modules-qg.webp",
            "overlays.tsx": "overlays-donjon.webp",
            "rush.tsx": "rush-sylvestre.webp",
            "dofusdex.tsx": "dofusdex-sanctuaire.webp",
            "tools.tsx": "guides-carte.webp",
            "setup.tsx": "communaute-camp.webp",
        };
        for (const [file, visual] of Object.entries(expected)) {
            const code = read(`${LANDING_DIR}/${file}`);
            expect(code, `${file} doit porter ${visual}`).toContain(`/assets/landing/${visual}`);
        }
    });

    it("le QG expose la fenêtre produit dense (onglets accessibles) sur la scène peinte", () => {
        const modules = read(`${LANDING_DIR}/modules.tsx`);
        expect(modules).toContain("ProductWindow");
        expect(modules).toContain("/assets/landing/modules-qg.webp");
        const product = read(`${LANDING_DIR}/product-window.tsx`);
        expect(product).toContain("da-landing-mock");
        expect(product).toContain("onTabKeyDown");
    });

    it("la section Overlays : PiP Gouache, 3 portes d'entrée et aucun art Ankama", () => {
        const overlays = read(`${LANDING_DIR}/overlays.tsx`);
        expect(overlays).toContain("t.landing.guideEyebrow");
        expect(overlays).toContain("t.landing.overlays.map");
        expect(overlays).toContain("t.landing.overlayPip");
        expect(overlays).toContain('data-host="pip"');
        expect(overlays).toContain("/assets/landing/overlays-donjon.webp");
        expect(overlays).toContain('"/guides/rush-sylvestre"');
        expect(overlays).toContain('"/boss"');
        expect(overlays).toContain('"/overlay/worldmap"');
        expect(overlays).not.toContain("sigilos-landing-v5");
    });

    it("la section Dofusdex : progression de guilde, vrais œufs du dépôt et kill-switch respecté", () => {
        const dofusdex = read(`${LANDING_DIR}/dofusdex.tsx`);
        expect(dofusdex).toContain("t.landing.dofusdexSection");
        expect(dofusdex).toContain("/assets/landing/dofusdex-sanctuaire.webp");
        expect(dofusdex).toContain("/module-dofus/Dofus_Ocre.png");
        expect(dofusdex).toContain("t.landing.guildDofusMockup");
        // Même invariant que le hero et la mise en route : OFF = pas de promesse d'ouverture autonome.
        expect(dofusdex).toContain("autoOnboardingOn");
        expect(read(PAGE)).toContain("LandingDofusdex autoOnboardingOn={autoOnboardingOn}");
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
        // Une seule entrée publique « Encyclopédie » (Boss & Donjons + Bestiaire réunis).
        expect(code).toContain("t.tools.encyclopedieTitle");
        expect(code).not.toContain("t.tools.bestiaireTitle");
        expect(code).not.toContain('href: "/bestiaire"');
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
                "heroRush",
                "heroArtAlt",
                "heroOpenNote",
                "dofusdexSection",
                "overlayPip",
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
