import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

/**
 * Garde du lot W-2 — DA « Gouache Wakfu » de la carte du monde.
 *
 * Le module vivait en `dark-locked` avec cinq langages visuels (glass, hex,
 * palettes Tailwind, rayons > 12 px, ombres molles). Ce verrou fixe le socle
 * commun (`da-map-*` / `da-worldmap-*`) et interdit les motifs hors DA sur
 * toutes les surfaces ciblées, `GeoguesserHUD.tsx` excepté (lot M-4).
 */

const CSS = "src/app/da-wakfu.css";
const BASE = "src/components/worldmap/map-overlay-panel.tsx";

const FILES = [
    "src/components/worldmap/archimonster-map-modal.tsx",
    "src/components/worldmap/bounty-map-panel.tsx",
    "src/components/worldmap/DungeonDetailModal.tsx",
    "src/components/worldmap/harvest-gps-controller.tsx",
    "src/components/worldmap/harvest-opti-farm-panel.tsx",
    "src/components/worldmap/harvest-route-overlay.tsx",
    "src/components/worldmap/interactive-map-v2.tsx",
    "src/components/worldmap/leaflet-map-core.tsx",
    "src/components/worldmap/map-hd-overlay.tsx",
    "src/components/worldmap/map-viewer.tsx",
    "src/components/worldmap/MapDetailsPanel.tsx",
    "src/components/worldmap/MapHelpCard.tsx",
    "src/components/worldmap/minimap-grid.tsx",
    "src/components/worldmap/MinimapWrapper.tsx",
    "src/components/worldmap/RaidStratDrawer.tsx",
    "src/components/worldmap/secret-passages-overlay.tsx",
    "src/components/worldmap/worldmap-landing.tsx",
    "src/components/worldmap/ZoneDetailModal.tsx",
    "src/components/worldmap/ZoneLocationCard.tsx",
    "src/app/carte-du-monde/page.tsx",
    "src/app/carte-du-monde/_components/WorldmapLandingPublicClient.tsx",
    "src/app/dashboard/[guildId]/worldmap/page.tsx",
    "src/app/overlay/worldmap/WorldmapPublicOverlayClient.tsx",
    "src/app/overlay/worldmap/[guildId]/WorldmapStandaloneOverlayClient.tsx",
];

/** Fichiers qui portent une surface peinte (les pages serveur et l'overlay HD pur n'en portent pas). */
const SURFACES = FILES.filter(
    (path) =>
        !path.endsWith("map-hd-overlay.tsx") &&
        !path.endsWith("carte-du-monde/page.tsx"),
);

/** Les six panneaux/modales partagés qui doivent porter le socle commun. */
const PANELS = [
    "src/components/worldmap/bounty-map-panel.tsx",
    "src/components/worldmap/archimonster-map-modal.tsx",
    "src/components/worldmap/harvest-opti-farm-panel.tsx",
    "src/components/worldmap/RaidStratDrawer.tsx",
    "src/components/worldmap/ZoneDetailModal.tsx",
    "src/components/worldmap/DungeonDetailModal.tsx",
    "src/components/worldmap/MapHelpCard.tsx",
];

const read = (path: string) => readFileSync(path, "utf8");

/** Le code seul : les commentaires peuvent citer les anciens motifs (ex. #126). */
function codeOf(path: string): string {
    return read(path)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

describe("Carte du monde — socle Gouache Wakfu", () => {
    it("le composant partagé d'en-tête / recherche / fermeture / vide existe", () => {
        expect(existsSync(BASE)).toBe(true);
        const src = read(BASE);
        for (const name of [
            "MapOverlayHeader",
            "MapOverlayCloseButton",
            "MapOverlaySearch",
            "MapOverlayEmpty",
            "DA_MAP_SCOPE",
        ]) {
            expect(src, `${name} manquant`).toContain(name);
        }
        // Fermeture réelle : bouton + aria-label + title.
        expect(src).toMatch(/<button[\s\S]*type="button"[\s\S]*aria-label=\{label\}/);
        expect(src).toMatch(/aria-label=\{ariaLabel \?\? placeholder\}/);
    });

    it("la feuille DA porte le langage Gouache des surfaces carte", () => {
        const css = read(CSS);
        for (const selector of [
            ".da-map-panel",
            ".da-map-head",
            ".da-map-search",
            ".da-map-row",
            ".da-map-close",
            ".da-map-empty",
            ".da-map-cta",
            ".da-map-overlay-root",
            ".da-map-overlay-head",
            ".da-worldmap-landing",
            ".da-worldmap-card",
            ".da-worldmap-cta-box",
            ".da-map-minimap-marker",
            ".da-map-passage-popup",
        ]) {
            expect(css, `sélecteur absent : ${selector}`).toContain(selector);
        }
        // Le bloc carte ne réintroduit ni flou, ni ombre molle, ni rayon > 12 px.
        const section = css.slice(css.indexOf("Carte du monde — DA Gouache Wakfu (lot W-2)"));
        const filters = [...section.matchAll(/backdrop-filter:\s*([^;]+);/g)].map((m) => m[1].trim());
        expect(filters.every((value) => value.startsWith("none")), `flou résiduel : ${filters.join(", ")}`).toBe(true);
        expect(section).not.toMatch(/border-radius:\s*[^.0-9]*1[3-9]px/);
        expect(section).toMatch(/border:\s*1\.7px solid var\(--da-ln\)/);
        // Les classes partagées ne doivent pas écraser les utilitaires de position
        // (`fixed` / `absolute`) des panneaux : le CSS non-layered gagne sur Tailwind.
        const panelRules = [...section.matchAll(/\.da-map-panel[^{]*\{([^}]*)\}/g)]
            .map((m) => m[1])
            .join(";");
        const landingRules = [...section.matchAll(/\.da-worldmap-landing[^{]*\{([^}]*)\}/g)]
            .map((m) => m[1])
            .join(";");
        expect(panelRules).not.toMatch(/position:\s*relative/);
        expect(landingRules).not.toMatch(/position:\s*relative/);
    });

    it("les sept panneaux/modales partagent le socle (en-tête + fermeture + panneau)", () => {
        for (const path of PANELS) {
            const src = read(path);
            expect(src, path).toContain("da-map-panel");
            expect(src, path).toMatch(/da-map-head|da-map-chrome|MapOverlayHeader/);
            expect(src, path).toMatch(/MapOverlay(?:CloseButton|Header)|da-map-close/);
        }
        for (const path of [
            "src/components/worldmap/bounty-map-panel.tsx",
            "src/components/worldmap/archimonster-map-modal.tsx",
            "src/components/worldmap/harvest-opti-farm-panel.tsx",
            "src/components/worldmap/RaidStratDrawer.tsx",
            "src/components/worldmap/ZoneDetailModal.tsx",
            "src/components/worldmap/DungeonDetailModal.tsx",
            "src/components/worldmap/MapHelpCard.tsx",
        ]) {
            expect(read(path), `${path} doit consommer map-overlay-panel`).toMatch(
                /from ['"]\.\/map-overlay-panel['"]/,
            );
        }
    });

    it("chaque surface est dans la portée DA ou consomme ses jetons", () => {
        for (const path of SURFACES) {
            const src = read(path);
            expect(src, `${path} : portée/data-da ou classe da-*`).toMatch(
                /data-da="wakfu"|DA_MAP_SCOPE|DA_DASHBOARD_SCOPE|da-(?:map|worldmap|portal)-|--da-|var\(--da-/,
            );
        }
        // Overlays autonomes : portée posée sur les deux états (chargement + carte).
        for (const path of [
            "src/app/overlay/worldmap/WorldmapPublicOverlayClient.tsx",
            "src/app/overlay/worldmap/[guildId]/WorldmapStandaloneOverlayClient.tsx",
        ]) {
            const src = read(path);
            expect((src.match(/data-da="wakfu"/g) ?? []).length, path).toBeGreaterThanOrEqual(2);
            expect(src, path).toContain("da-map-overlay-root");
            expect(src, path).toContain("da-map-overlay-head");
        }
    });

    it("les deux landings partagent le même en-tête, les mêmes CTA et la même portée", () => {
        for (const path of [
            "src/components/worldmap/worldmap-landing.tsx",
            "src/app/carte-du-monde/_components/WorldmapLandingPublicClient.tsx",
        ]) {
            const src = read(path);
            for (const token of [
                'data-da="wakfu"',
                "da-worldmap-landing",
                "da-worldmap-shell",
                "da-worldmap-title",
                "da-worldmap-lead",
                "da-worldmap-cta-actions",
                "da-map-cta",
            ]) {
                expect(src, `${path} : ${token}`).toContain(token);
            }
        }
    });
});

describe("Carte du monde — motifs interdits absents", () => {
    const PALETTE = /\b(?:slate|gray|zinc|emerald|amber|sky|rose|teal|indigo|red|yellow|cyan|purple|orange|green|lime|blue|violet|pink|fuchsia|neutral|stone)-\d{2,3}\b/;
    const HEX = /#[0-9a-fA-F]{3,8}\b/;
    const BLUR = /(?:backdrop-blur|(?<![\w-])blur-)/;
    const ROUNDED = /rounded-(?:2xl|3xl)|rounded-\[[^\]]*rem[^\]]*\]/;
    const SHADOW = /\bshadow-(?:sm|md|lg|xl|2xl)\b/;
    const ITALIC = /(?<![\w-])italic(?![\w-])/;
    const EMOJI = /\p{Extended_Pictographic}/u;

    for (const path of FILES) {
        it(`${path} — zéro motif hors DA`, () => {
            expect(existsSync(path), `${path} introuvable`).toBe(true);
            const code = codeOf(path);
            expect(code, "palette Tailwind en dur").not.toMatch(PALETTE);
            expect(code, "hexadécimal en dur").not.toMatch(HEX);
            expect(code, "flou d'arrière-plan").not.toMatch(BLUR);
            expect(code, "rayon > 12 px (2xl/3xl/rem)").not.toMatch(ROUNDED);
            expect(code, "ombre molle").not.toMatch(SHADOW);
            expect(code, "font-black").not.toMatch(/\bfont-black\b/);
            expect(code, "tracking-widest").not.toMatch(/\btracking-widest\b/);
            expect(code, "italique décoratif").not.toMatch(ITALIC);
            expect(code, "emoji-icône").not.toMatch(EMOJI);
        });
    }
});
