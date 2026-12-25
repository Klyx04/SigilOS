/**
 * Pilote DA « carnet de guilde » — coque dashboard + Donjons & Quêtes.
 *
 * Verrouille la direction validée sur la maquette :
 *  - la barre latérale porte la portée DA, une bannière de guilde alimentée par
 *    les vraies données (`guildData`), des médaillons avec les assets Dofus du
 *    dépôt et la plaque active peinte ;
 *  - la barre du haut et la page Donjons & Quêtes reçoivent les crochets de la
 *    même matière (en-tête peint, barre d'outils, cartes, boutons) ;
 *  - le CSS du pilote reste en jetons `--da-*`, sans hex, avec des rayons ≤ 12 px
 *    et les masques `aplat.png` / `trait.png` ;
 *  - la logique existante de la sidebar (épinglage, masquage, télémétrie,
 *    recherche ⌘K) n'est pas touchée.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const SIDEBAR = "src/components/layout/app-sidebar.tsx";
const TOPNAV = "src/components/layout/top-nav.tsx";
const UNIFIED_HEADER = "src/components/layout/unified-module-header.tsx";
const DJ_PAGE = "src/app/dashboard/[guildId]/donjons-et-quetes/page.tsx";
const DJ_CLIENT = "src/components/dungeon-finder/DungeonFinderClient.tsx";
const DJ_CARD = "src/components/dungeon-finder/DjPostCard.tsx";
const DJ_FILTERS = "src/components/dungeon-finder/DjFiltersBar.tsx";
const CSS = "src/app/da-wakfu.css";
const SIDEBAR_SEARCH = "src/components/layout/sidebar-search.tsx";

describe("Pilote DA — coque dashboard", () => {
    it("la sidebar porte la portée DA et les crochets de la maquette", () => {
        const src = codeOnly(read(SIDEBAR));
        expect(src).toContain('data-da="wakfu"');
        expect(src).toContain('data-block="emeraude"');
        expect(src).toContain("da-sidebar");
        expect(src).toContain("da-side-banner");
        expect(src).toContain("da-side-medallion");
        expect(src).toContain("da-side-item");
        expect(src).toContain("da-side-section-title");
        expect(src).toContain("da-side-foot");
    });

    it("la bannière affiche les vraies données de guilde, jamais un nom de maquette", () => {
        const src = codeOnly(read(SIDEBAR));
        expect(src).toContain("guildData.name");
        expect(src).toContain("guildData.iconUrl");
        expect(src).toContain("guildData.memberCount");
        expect(src).toContain("guildData.activeCount");
        expect(src).not.toContain("Les Veilleurs du Chêne");
        expect(src).toContain("/assets/landing/modules-qg.webp");
    });

    it("conserve la logique de navigation existante (habillage seul)", () => {
        const src = codeOnly(read(SIDEBAR));
        for (const token of [
            "togglePinnedNavItem",
            "toggleHiddenNavItem",
            "data-telemetry-id",
            "navTelemetryId",
            "SidebarSearch",
            "onPin",
            "unreadCount",
        ]) {
            expect(src, token).toContain(token);
        }
        expect(codeOnly(read(SIDEBAR_SEARCH))).toContain("open-command-menu");
    });

    it("la barre du haut porte la portée DA et le crochet de la coque", () => {
        const src = codeOnly(read(TOPNAV));
        expect(src).toContain('data-da="wakfu"');
        expect(src).toContain('data-block="emeraude"');
        expect(src).toContain("da-topnav");
    });

    it("les assets d'icônes Dofus référencés par la sidebar existent sur disque", () => {
        const src = read(SIDEBAR);
        const assets = [...src.matchAll(/"(\/assets\/[^"]+\.(?:png|webp|jpg))"/g)].map((m) => m[1]);
        expect(assets.length).toBeGreaterThanOrEqual(10);
        for (const asset of assets) {
            expect(existsSync(`public${asset}`), asset).toBe(true);
        }
    });
});

describe("Pilote DA — Donjons & Quêtes", () => {
    it("la page et le composant de liste portent les crochets du pilote", () => {
        const page = codeOnly(read(DJ_PAGE));
        expect(page).toContain("da-dj-page");
        expect(page).toContain("da-dj-header");
        expect(page).toContain("sceneSrc=");
        expect(page).toContain("/assets/landing/overlays-donjon.webp");

        const client = codeOnly(read(DJ_CLIENT));
        expect(client).toContain("da-dj-toolbar");
        expect(client).toContain("da-dj-grid");
        expect(client).toContain("da-dj-primary");
    });

    it("les filtres et les cartes reçoivent les crochets de matière", () => {
        const filters = codeOnly(read(DJ_FILTERS));
        expect(filters).toContain("da-dj-search");
        expect(filters).toContain("da-dj-seg");
        expect(filters).toContain("da-dj-advanced");

        const card = codeOnly(read(DJ_CARD));
        expect(card).toContain("da-dj-card");
        expect(card).toContain("da-dj-card-icon");
        expect(card).toContain("da-dj-status");
        expect(card).toContain("da-dj-quote");
        expect(card).toContain("da-dj-btn");
        expect(card).toContain("da-dj-foot");
    });

    it("l'en-tête partagé accepte une scène peinte optionnelle sans changer les autres modules", () => {
        const header = codeOnly(read(UNIFIED_HEADER));
        expect(header).toContain("sceneSrc");
        expect(header).toContain("da-module-scene");
    });
});

describe("Pilote DA — matières et garde-fous", () => {
    const css = read(CSS);
    const marker = "PILOTE DA — CARNET DE GUILDE";
    const start = css.indexOf(marker);
    const block = start >= 0 ? css.slice(start) : "";

    it("le bloc CSS du pilote existe et utilise les masques de la DA", () => {
        expect(start, "bloc CSS du pilote absent").toBeGreaterThan(-1);
        expect(block).toContain(".da-sidebar");
        expect(block).toContain(".da-side-banner");
        expect(block).toContain(".da-dj-card");
        expect(block).toContain("aplat.png");
        expect(block).toContain("trait.png");
        expect(existsSync("public/images/da/aplat.png")).toBe(true);
        expect(existsSync("public/images/da/trait.png")).toBe(true);
    });

    it("le bloc CSS du pilote n'introduit aucune couleur en dur et garde des rayons ≤ 12 px", () => {
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].flatMap((m) =>
            [...m[1].matchAll(/(\d+(?:\.\d+)?)px/g)].map((n) => parseFloat(n[1]))
        );
        expect(Math.max(0, ...radii)).toBeLessThanOrEqual(12);
    });

    it("le bloc CSS du pilote ne pose aucun filtre sur les cartes de la liste", () => {
        const cardRules = [...block.matchAll(/\.da-dj-card[^{]*\{([^}]*)\}/g)].map((m) => m[1]).join("\n");
        expect(cardRules).not.toMatch(/filter\s*:/);
        expect(cardRules).not.toMatch(/backdrop-filter\s*:/);
    });
});
