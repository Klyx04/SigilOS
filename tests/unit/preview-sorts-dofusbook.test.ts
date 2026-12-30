/**
 * Preview build — garde de l'onglet Sorts façon Dofusbook.
 *
 * Vérifie :
 *  - les icônes officielles (stats/assets Dofus, pas de Lucide PA/Portée/Crit) ;
 *  - la présence des sections Coup critique et Conditions de lancer ;
 *  - l'absence des motifs hors DA Gouache (palette en dur, `font-black`,
 *    `uppercase`, rayons > 12 px, ombres, dégradés, hex en dur) ;
 *  - la non-régression du câblage fonctionnel (chargement, filtres, grades,
 *    paliers, calculs de dégâts, ligne récapitulative).
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { readPreviewSources } from "./preview-sources";

const SPELLS_TAB = "src/components/dofus/dofus-spells-tab.tsx";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const OFFICIAL_ASSETS = [
    "public/assets/dofus/stats/pa.png",
    "public/assets/dofus/stats/po.png",
    "public/assets/dofus/stats/critique.png",
    "public/assets/dofus/stats/sablier.png",
    "public/assets/dofus/stats/terre.png",
    "public/assets/dofus/stats/feu.png",
    "public/assets/dofus/stats/eau.png",
    "public/assets/dofus/stats/air.png",
    "public/assets/dofus/stats/neutre.png",
    "public/assets/dofus/stats/puissance.png",
    "public/assets/dofus/stats/dmgSort.png",
    "public/assets/dofus/stats/dmgMelee.png",
    "public/assets/dofus/stats/dmgDistance.png",
    "public/assets/dofus/stats/dmgCritique.png",
    "public/assets/dofus/icons/target.png",
    "public/assets/dofus/modules/spells.png",
];

const FORBIDDEN: Array<[string, RegExp]> = [
    ["palette en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/],
    ["hex en dur", /(?:\[#[0-9a-fA-F]{3,8}\]|#[0-9a-fA-F]{3,8}\b)/],
    ["emoji-icône", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u],
    ["font-black", /\bfont-black\b/],
    ["majuscules décoratives", /\buppercase\b/],
    ["rayon > 12 px", /\brounded-(?:2xl|3xl|\[2rem\])/],
    ["ombre", /\bshadow(?:-[a-z0-9[\]]+)?\b/],
    ["flou d'arrière-plan", /\bbackdrop-blur(?:-\w+)?\b|\bblur-(?:xl|2xl|3xl|\[)/],
    ["dégradé décoratif", /\bbg-gradient-to-/],
    ["glass", /\bglass-premium\b/],
];

describe("Preview build — onglet Sorts façon Dofusbook", () => {
    it("toutes les icônes officielles référencées existent localement", () => {
        for (const asset of OFFICIAL_ASSETS) {
            expect(existsSync(asset), `${asset} manquant`).toBe(true);
        }
    });

    it("utilise les icônes officielles du jeu et non des pictos Lucide PA/Portée/Crit", () => {
        const source = codeOnly(read(SPELLS_TAB));
        const lucideImport = source.match(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/)?.[1] ?? "";
        expect(lucideImport).not.toMatch(/\b(?:Zap|Sword|Target)\b/);
        expect(source).toContain("@/lib/dofus-stats-theme");
        expect(source).toContain("resolveDofusStatTheme");
        expect(source).toContain("dofusStatAssetUrl");
        expect(source).toContain("@/lib/dofus-stat-icons");
        expect(source).toContain("STAT_ICON_URLS");
        expect(source).toContain("resolveDofusAssetImageUrl");
        expect(source).toContain("/assets/dofus/icons/target.png");
        expect(source).toMatch(/STAT_ICON_URLS\.pa\b/);
        expect(source).toMatch(/STAT_ICON_URLS\.po\b/);
        expect(source).toMatch(/STAT_ICON_URLS\.critique\b/);
        expect(source).toMatch(/STAT_ICON_URLS\.sablier\b/);
        // Icône officielle du sort (proxy interne) et repli officiel du module Sorts.
        expect(source).toMatch(/resolveDofusAssetImageUrl\("spells"/);
        expect(source).toContain("/assets/dofus/modules/spells.png");
    });

    it("porte les sections Coup critique et Conditions de lancer", () => {
        const source = codeOnly(read(SPELLS_TAB));
        expect(source).toContain("Coup critique");
        expect(source).toContain("Jet critique de base");
        expect(source).toContain("Conditions de lancer");
        expect(source).toContain("Ligne de vue requise");
        expect(source).toContain("Sans ligne de vue");
        expect(source).toContain("Lancer en ligne uniquement");
        expect(source).toContain("Lancer en diagonale uniquement");
        expect(source).toContain("Zone :");
        expect(source).toContain("Relance :");
        expect(source).toContain("Niveau requis :");
    });

    it("affiche les données réelles disponibles sans inventer d'effet", () => {
        const source = codeOnly(read(SPELLS_TAB));
        expect(source).toContain("effectDetails");
        expect(source).toContain("cleanDofusText");
        expect(source).toContain("isRenderableDofusEffectLine");
        expect(source).toContain("critDamages");
        expect(source).toContain("description");
        expect(source).toContain("statIconForLabel");
        // Repli honnête quand le jet critique de base est absent.
        expect(source).toContain("multiplicateur ×");
    });

    it("garde tout le câblage fonctionnel de l'onglet", () => {
        const source = codeOnly(read(SPELLS_TAB));
        expect(source).toContain("getClassSpells(");
        expect(source).toContain("COMMON_SPELLS");
        expect(source).toContain("computeSpellDamage(");
        expect(source).toContain("organizeSpellDamageGroups(");
        expect(source).toContain("castsPerTarget(");
        expect(source).toContain("castsPerTurn(");
        expect(source).toContain("spellZoneFromDamages(");
        expect(source).toContain("gradeSel");
        expect(source).toContain("tierSel");
        expect(source).toContain("setVariantFilter");
        expect(source).toContain("setElementFilter");
        expect(source).toContain("setSearchQuery");
        expect(source).toContain('setVariantFilter("all")');
        expect(source).toContain('setVariantFilter("base")');
        expect(source).toContain('setVariantFilter("variant")');
        expect(source).toContain('setVariantFilter("common")');
        expect(source).toContain('setElementFilter(elem)');
        expect(source).toContain('"utility"');
        expect(source).toContain("Palier :");
        expect(source).toContain("aria-pressed");
        expect(source).toContain("Dégâts théoriques calculés selon la formule Dofus 2");
    });

    it("reste dans la DA Gouache (aucun motif hors DA)", () => {
        const source = codeOnly(read(SPELLS_TAB));
        for (const [label, pattern] of FORBIDDEN) {
            expect(pattern.test(source), `${label} détecté dans ${SPELLS_TAB}`).toBe(false);
        }
    });

    it("reste branché dans DofusbookPreview", () => {
        const preview = codeOnly(readPreviewSources());
        expect(preview).toContain('import { DofusSpellsTab } from "@/components/dofus/dofus-spells-tab";');
        expect(preview).toContain("<DofusSpellsTab");
        expect(preview).toContain("build={buildForSpells}");
    });
});
