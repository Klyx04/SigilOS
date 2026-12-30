/**
 * Preview build — onglet « Build » compact et hiérarchisé façon Duffus.
 *
 * Garde de **source** (l'onglet vit dans `src/components/dofus/preview/`) : elle verrouille
 * les ajouts d'habillage (Forgemagie globale, tuiles de résistances, panoplies
 * compactes, tableau dense) et l'absence de motifs hors DA dans la zone touchée.
 * Aucune règle métier n'est testée ici : la logique (variantes, dracorunes, sorts,
 * forge) reste couverte par ses propres tests.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { readPreviewSources } from "./preview-sources";

const PREVIEW_DIR = "src/components/dofus/preview";
const previewFile = (name: string) => readFileSync(`${PREVIEW_DIR}/${name}`, "utf8");
/** Toute la preview découpée (orchestrateur + sous-composants). */
const source = readPreviewSources();
const codeOnly = (value: string) =>
    value.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function between(text: string, file: string, startNeedle: string, endNeedle: string): string {
    const start = text.indexOf(startNeedle);
    const end = text.indexOf(endNeedle, start + startNeedle.length);
    if (start < 0 || end <= start) {
        throw new Error(`Bornes introuvables dans ${file} : « ${startNeedle} » … « ${endNeedle} »`);
    }
    return text.slice(start, end);
}

/** Onglet Build uniquement : les sous-composants qui composent le rendu de l'onglet. */
const BUILD_FILES = ["build-tab.tsx", "build-stats-panel.tsx", "paperdoll.tsx", "set-bonuses.tsx", "forge-panel.tsx"];
const BUILD_ZONE = BUILD_FILES.map(previewFile).join("\n");
const BUILD_CODE = codeOnly(BUILD_ZONE);
/** Slot d'équipement rendu dans l'onglet Build (pastilles rune, variante). */
const PAPERDOLL = previewFile("paperdoll.tsx");
const GEAR_SLOT = codeOnly(
    between(PAPERDOLL, "paperdoll.tsx", "function GearSlotItem(", "export function BuildPaperdoll("),
);
/** Pastilles de runes sur les emplacements (rendues dans l'onglet Build). */
const FM_BADGES = codeOnly(previewFile("fm-badges.tsx"));

const FORBIDDEN: Array<[string, RegExp]> = [
    ["palette en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/],
    ["hex en dur", /\[#[0-9a-fA-F]{3,8}\]/],
    ["emoji-icône", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u],
    ["font-black", /\bfont-black\b/],
    ["majuscules décoratives", /\buppercase\b/],
    ["rayon > 16 px", /\brounded-(?:2xl|3xl|\[2\.5rem\])/],
    ["ombre", /\bshadow(?:-|\[)/],
    ["dégradé décoratif", /\bbg-gradient-to-/],
    ["flou d'arrière-plan", /\bbackdrop-blur(?:-\w+)?\b|\bblur-(?:xl|2xl|3xl|\[)/],
    ["glass", /\bglass-premium\b/],
];

describe("Preview build façon Duffus — Forgemagie globale", () => {
    it("synthétise toutes les forgemagies exo/over du build, ou dit qu'il n'y en a pas", () => {
        expect(BUILD_ZONE).toContain("Forgemagie globale");
        expect(BUILD_ZONE).toContain("Aucune forgemagie globale");
        // Chaque entrée de la synthèse porte la vraie rune et le libellé/valeur du build.
        expect(BUILD_ZONE).toContain("const rune = getRuneForStat(fm.stat, fm.value);");
        expect(BUILD_ZONE).toContain("src={rune.assetUrl}");
        expect(BUILD_ZONE).toContain("{fm.value > 0 ? `+${fm.value}` : fm.value} {fm.stat}");
    });

    it("conserve la liste par objet existante et ses états vides", () => {
        expect(BUILD_ZONE).toContain("Forgemagie (Exo / Over)");
        expect(BUILD_ZONE).toContain("parseDofusbookSmithmagic(data.smithmagic, data.items)");
        expect(BUILD_ZONE).toContain("Aucune forgemagie (Exo/Over) détectée.");
        expect(BUILD_ZONE).toContain("setSelected({ item: target, slotLabel: fm.slotKey })");
    });
});

describe("Preview build façon Duffus — Résistances élémentaires", () => {
    const ELEMENT_ASSETS = ["resNeutre.png", "resTerre.png", "resFeu.png", "resEau.png", "resAir.png"];
    const SECONDARY_ASSETS = ["resCritique.png", "resPoussee.png", "resMelee.png", "resDistance.png", "renvoi.png"];

    it("affiche les cinq tuiles horizontales avec les assets bouclier officiels mesurés", () => {
        for (const asset of [...ELEMENT_ASSETS, ...SECONDARY_ASSETS]) {
            expect(BUILD_ZONE, `${asset} absent de l'onglet Build`).toContain(`/assets/dofus/stats/${asset}`);
            expect(existsSync(`public/assets/dofus/stats/${asset}`), `${asset} absent du disque`).toBe(true);
        }
        expect(BUILD_ZONE).toContain("Résistances élémentaires");
        // Tuiles horizontales des 5 éléments + valeur en pourcentage, jamais inventée.
        expect(BUILD_ZONE).toMatch(/grid grid-cols-5 gap-1\.5/);
        expect(BUILD_ZONE).toContain("{r.val}%");
        expect(BUILD_ZONE).toContain("{r.val}{r.suffix}");
    });

    it("n'invente pas de résistance fixe absente du payload", () => {
        // Le payload Dofusbook exposé ne porte que les % (pas de fixe élémentaire) :
        // aucune valeur de repli « 0 » ni libellé « fixe » par élément.
        expect(BUILD_ZONE).not.toMatch(/r\.fixe|fixe\s*:\s*0|r\.val\s*\?\?/);
    });
});

describe("Preview build façon Duffus — Panoplies compactes", () => {
    it("garde les icônes d'objets, les lignes de bonus à icônes officielles et l'état actif lisible", () => {
        expect(BUILD_ZONE).toContain("Bonus de Panoplie(s)");
        expect(BUILD_ZONE).toContain("<ItemIcon item={item} size={24} />");
        expect(BUILD_ZONE).toContain("const label = statLabelMapping[stat] || stat;");
        expect(BUILD_ZONE).toContain("const theme = resolveDofusStatTheme(null, null, stat, label);");
        expect(BUILD_ZONE).toContain("src={dofusStatAssetUrl(theme.asset)}");
        // État actif explicite (point + coche + palier x/y) et état vide conservé.
        expect(BUILD_ZONE).toContain('title="Panoplie active"');
        expect(BUILD_ZONE).toContain("{cloth.count}/{cloth.total}");
        expect(BUILD_ZONE).toContain("Aucun bonus de panoplie actif.");
    });
});

describe("Preview build façon Duffus — Tableau des caractéristiques", () => {
    it("garde les colonnes Total / Base / Parcho, le détail et les plafonds PA/PM/PO", () => {
        expect(BUILD_ZONE).toContain("Statistiques Générales");
        expect(BUILD_ZONE).toContain("characteristicRows");
        expect(BUILD_ZONE).toContain("row.breakdown");
        expect(BUILD_ZONE).toContain(">Total<");
        expect(BUILD_ZONE).toContain(">Base<");
        expect(BUILD_ZONE).toContain(">Parcho<");
        expect(BUILD_ZONE).toContain("{row.power ?? \"—\"}");
        expect(BUILD_ZONE).toContain("row.base");
        expect(BUILD_ZONE).toContain("row.scroll");
        // Plafonds du jeu toujours affichés à côté de la valeur plafonnée.
        expect(BUILD_ZONE).toContain("hint: paHint");
        expect(BUILD_ZONE).toContain("hint: pmHint");
        expect(BUILD_ZONE).toContain("hint: poHint");
        expect(BUILD_ZONE).toContain("({s.hint})");
    });

    it("n'affiche pas de ligne de points restants faute de donnée dans le payload", () => {
        expect(BUILD_ZONE).not.toMatch(/points?\s+restants?/i);
    });
});

describe("Preview build façon Duffus — Hiérarchie, responsive et DA", () => {
    it("garde des titres de sections à pictos et des séparateurs fins", () => {
        expect(BUILD_ZONE).toContain("Statistiques Générales");
        expect(BUILD_ZONE).toContain("Dommages Fixes & %");
        expect(BUILD_ZONE).toContain("Résistances élémentaires");
        expect(BUILD_ZONE).toContain("Bonus de Panoplie(s)");
        expect(BUILD_ZONE).toContain("Forgemagie (Exo / Over)");
        expect(BUILD_ZONE).toMatch(/<Move className="w-3\.5 h-3\.5 text-success shrink-0" \/>/);
        expect(BUILD_ZONE).toMatch(/<Zap className="w-3\.5 h-3\.5 text-warning shrink-0" \/>/);
        expect(BUILD_ZONE).toMatch(/<Shield className="w-3\.5 h-3\.5 text-success shrink-0" \/>/);
        expect(BUILD_ZONE).toMatch(/<Sparkles className="w-3\.5 h-3\.5 text-warning shrink-0" \/>/);
        expect(BUILD_ZONE).toContain("border-b border-border/60");
    });

    it("garde une grille responsive sans largeur fixe qui déborde", () => {
        expect(BUILD_ZONE).toContain("grid grid-cols-1 lg:grid-cols-12");
        expect(BUILD_ZONE).toContain("min-w-0");
        expect(BUILD_CODE).not.toMatch(/(?<!max-)(?<!min-)\b(?:w|h)-\[[^\]]+\]/);
    });

    it("aucun motif hors DA dans la zone Build, les slots et les pastilles de runes", () => {
        for (const [zoneName, zone] of [
            ["onglet Build", BUILD_CODE],
            ["slots GearSlotItem", GEAR_SLOT],
            ["pastilles FmBadges", FM_BADGES],
        ] as const) {
            for (const [label, pattern] of FORBIDDEN) {
                expect(pattern.test(zone), `${label} détecté dans ${zoneName}`).toBe(false);
            }
        }
    });
});

describe("Preview build façon Duffus — non-régression des fonctionnalités", () => {
    it("conserve les onglets, variantes, dracorunes, sorts, arme et actions existants", () => {
        const ids = [...source.matchAll(/id: "(build|sorts|equipement|arme)"/g)].map((m) => m[1]);
        expect(ids).toEqual(["build", "sorts", "equipement", "arme"]);
        expect(source).toContain("applyDofusbookDracorune(data)");
        expect(source).toContain("applyVariantsToBuild(data, variants, resolvedItemSets)");
        expect(source).toContain("<DofusWeaponTab");
        expect(source).toContain("<DofusSpellsTab");
        expect(source).toContain("<ItemVariantModal");
        expect(source).toContain("<SpriteGround />");
        expect(source).toContain("onOpenVariant={canPersistVariant ? setVariantModalSlot : undefined}");
        expect(BUILD_ZONE).toContain('aria-label="Copier le lien du build"');
        expect(BUILD_ZONE).toContain('variant="outline"');
        expect(BUILD_ZONE).toContain("bg-surface/80");
        expect(BUILD_ZONE).toContain("Ouvrir sur Dofusbook");
    });
});
