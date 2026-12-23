/**
 * Garde DA Gouache du module Donjons & Quêtes (rang 58 `ui-dj`).
 *
 * Les modales de création/édition, la barre de filtres et le client passent
 * sous la portée DA (`data-da="wakfu"`, bloc Émeraude) et perdent les motifs
 * hors DA mesurés : palettes en dur, noir/blanc, `font-black`, majuscules et
 * interlettrage décoratifs, rayons > 8 px, ombres molles, flou d'arrière-plan.
 * On lit les sources (pas de rendu) : habillage seul, la logique reste couverte
 * par les tests DJ existants.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const CREATE = "src/components/dungeon-finder/DjPostCreateModal.tsx";
const EDIT = "src/components/dungeon-finder/DjEditModal.tsx";
const MULTI = "src/components/dungeon-finder/DjMultiDungeonModal.tsx";
const BAR = "src/components/dungeon-finder/DjFiltersBar.tsx";
const CLIENT = "src/components/dungeon-finder/DungeonFinderClient.tsx";
const SCOPE = "src/lib/da-scope.ts";

/** Retire les commentaires : on verrouille le code, pas la prose. */
function codeOnly(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

function read(path: string): string {
    return codeOnly(readFileSync(path, "utf8"));
}

const MODALS = [
    ["DjPostCreateModal", read(CREATE)],
    ["DjEditModal", read(EDIT)],
    ["DjMultiDungeonModal", read(MULTI)],
] as const;

const ALL = [
    ["DjPostCreateModal", read(CREATE)],
    ["DjEditModal", read(EDIT)],
    ["DjMultiDungeonModal", read(MULTI)],
    ["DjFiltersBar", read(BAR)],
    ["DungeonFinderClient", read(CLIENT)],
] as const;

const FORBIDDEN = [
    ["palette en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline|decoration|accent|caret)-(?:[a-z]+-)?(?:zinc|slate|emerald|amber|indigo|blue|purple|red|rose)-[0-9]{2,3}\b/],
    ["noir/blanc en dur", /\b(?:bg|text|border)-(?:black|white)\b/],
    ["font-black", /\bfont-black\b/],
    ["majuscules décoratives", /\buppercase\b/],
    ["rayon > 8 px", /\brounded-(?:xl|2xl|3xl)\b/],
    ["flou d'arrière-plan", /\bbackdrop-blur(?:-\w+)?\b/],
    ["dégradé décoratif", /\bbg-gradient-to-/],
    ["ombre molle", /\bshadow-(?!sm\b)/],
    ["interlettrage décoratif", /\btracking-(?:widest|wider|\[0\.2em\])/],
    ["classe négative orpheline", /\s-\d+\/\d+/],
] as const;

describe("DA Gouache — portée dashboard partagée", () => {
    it("expose `DA_DASHBOARD_SCOPE` (data-da wakfu, bloc Émeraude)", () => {
        const scope = read(SCOPE);
        expect(scope).toMatch(/export const DA_DASHBOARD_SCOPE/);
        expect(scope).toContain('"data-da": "wakfu"');
        expect(scope).toContain('"data-block": "emeraude"');
    });
});

describe("DA Gouache — modales de création/édition DJ", () => {
    it("reprennent l'enveloppe DA (portail, voile sans flou, en-tête/titre/corps)", () => {
        for (const [name, src] of MODALS) {
            expect(src, `${name} : portée DA`).toContain("...DA_DASHBOARD_SCOPE");
            expect(src, `${name} : enveloppe da-modal`).toContain("da-modal da-portal");
            expect(src, `${name} : voile DA`).toContain('overlayClassName="da-modal-scrim"');
            expect(src, `${name} : titre DA`).toContain("da-modal-title");
            expect(src, `${name} : corps scrollable DA`).toContain("da-modal-body");
        }
    });

    it("le popover des rôles (portail Radix hors DialogContent) reprend la portée DA", () => {
        expect(read(CREATE)).toMatch(/<PopoverContent\s+\{\.\.\.DA_DASHBOARD_SCOPE\}[\s\S]{0,120}da-portal/);
    });

    it("la fenêtre flex garde un corps défilant (pas de display:grid global sur .da-modal)", () => {
        const css = read("src/app/da-wakfu.css");
        // Mesure 23/12/2026 : `.da-modal.grid` ciblait aussi le `grid` du socle DialogContent
        // → toutes les modales DA passaient en grille, `da-modal-body` ne défilait plus.
        expect(css).not.toMatch(/\.da-modal\.grid\b/);
        expect(css).toMatch(/\.da-modal\s*\{[^}]*display:\s*flex/s);
        expect(css).toMatch(/\.da-modal-body\s*\{[^}]*overflow-y:\s*auto/s);
        expect(css).toContain(".da-modal.da-modal-grid");
        expect(read("src/components/missions/mission-editor.tsx")).toContain("da-modal-grid");
    });
});

describe("DA Gouache — barre de filtres et client DJ", () => {
    it("vivent sous la portée DA et le pont des jetons", () => {
        for (const [name, src] of [
            ["DjFiltersBar", read(BAR)],
            ["DungeonFinderClient", read(CLIENT)],
        ] as const) {
            expect(src, `${name} : portée DA`).toContain("...DA_DASHBOARD_SCOPE");
            expect(src, `${name} : pont des jetons`).toMatch(/className="[^"]*da-portal/);
        }
    });
});

describe("DA Gouache — aucun motif hors DA mesuré ne subsiste", () => {
    it("dans les cinq surfaces du lot", () => {
        for (const [name, src] of ALL) {
            for (const [label, pattern] of FORBIDDEN) {
                expect(src, `${name} : ${label}`).not.toMatch(pattern);
            }
        }
    });
});
