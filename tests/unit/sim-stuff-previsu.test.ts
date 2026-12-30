/**
 * Gardes — repère de case de la prévisu tactique + sortie de l'onglet Simulation
 * de la fiche stuff (les blocs/trous de `SpellRangeGrid` restent pour l'overlay).
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { cellToScreen } from "@/lib/dofus-grid";
import { readPreviewSources } from "./preview-sources";

/** Retire les commentaires : on verrouille le code, pas la prose. */
const codeOf = (p: string) =>
    readFileSync(p, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const GRID = codeOf("src/components/succes/SpellRangeGrid.tsx");
// Union orchestrateur + sous-composants du découpage : même fiche stuff.
const PREVIEW = readPreviewSources()
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
const FR = codeOf("src/lib/i18n/locales/fr.ts");
const EN = codeOf("src/lib/i18n/locales/en.ts");

describe("câblage — la fiche stuff n'a plus d'onglet Simulation", () => {
    it("l'onglet et son composant ne sont plus référencés", () => {
        expect(PREVIEW).not.toContain("DofusbookSimulationTab");
        expect(PREVIEW).not.toContain("dofusbook-simulation-tab");
        expect(PREVIEW).not.toMatch(/id:\s*"simulation"/);
    });

    it("le build reste mémoïsé et partagé avec l'onglet Sorts uniquement", () => {
        expect(PREVIEW).toMatch(
            /const buildForSpells = useMemo\(\(\) => spellsBuild\(\(effectiveData \?\? \{\}\) as DofusbookPreviewData\), \[effectiveData\]\);/
        );
        expect(PREVIEW.match(/build=\{buildForSpells\}/g)?.length).toBe(1);
        expect(PREVIEW).not.toMatch(/build=\{spellsBuild\(/);
        expect(PREVIEW).toContain("DofusSpellsTab");
    });
});

describe("repère de case — un seul espace de coordonnées par rendu", () => {
    it("⚠️ le repère « brique » ≠ repère de la grille libre (le bug du cercle blanc)", () => {
        // Grille libre 17×17, tuiles 40×20 (les valeurs réelles de `SpellRangeGrid`).
        const tileW = 40;
        const tileH = 20;
        const gridSize = 17;
        const freeOriginX = ((gridSize + gridSize) / 2) * (tileW / 2); // 340
        const freeOriginY = 20;
        const freeCellPos = (x: number, y: number) => ({
            sx: freeOriginX + (x - y) * (tileW / 2),
            sy: freeOriginY + (x + y) * (tileH / 2),
        });

        // Case (8,8) : losange → (340, 180) ; `cellToScreen` (brique) → (320, 80).
        expect(freeCellPos(8, 8)).toEqual({ sx: 340, sy: 180 });
        expect(cellToScreen(8, 8, tileW, tileH)).toEqual({ sx: 320, sy: 80 });
        // Mélanger les deux plaçait le repère à ~5 cases du survol : c'est ce que voyait l'utilisateur.
        expect(cellToScreen(8, 8, tileW, tileH)).not.toEqual(freeCellPos(8, 8));
    });

    it("la grille calcule la position des repères dans le repère du rendu courant", () => {
        expect(GRID).toMatch(/const cellScreenPos = useCallback\(/);
        expect(GRID).toMatch(/isRealMap\s*\?\s*cellToScreen\(x, y, tileW, tileH\)/);
        expect(GRID).toMatch(/\{ sx: freeOriginX \+ \(x - y\) \* tileHalfW, sy: freeOriginY \+ \(x \+ y\) \* tileHalfH \}/);
    });

    it("case visée ET badges passent par cette source unique", () => {
        expect(GRID).toMatch(/const \{ sx, sy \} = cellScreenPos\(zoneAnchor\.x, zoneAnchor\.y\);/);
        expect(GRID).toMatch(/const \{ sx, sy \} = cellScreenPos\(target\.x, target\.y\);/);
        // Plus aucun `cellToScreen` sur les repères flottants (le rendu des cases de map, lui, le garde).
        expect(GRID).not.toMatch(/cellToScreen\(zoneAnchor/);
        expect(GRID).not.toMatch(/cellToScreen\(target/);
        expect(GRID).toMatch(/cellToScreen\(c, r, tileW, tileH\)/);
    });

    it("le repère de case visée se nomme à l'écran (FR **et** EN) — fin du « c'est quoi ce cercle ? »", () => {
        expect(GRID).toMatch(/\{simT\.targetCellShort\}/);
        expect(GRID).toMatch(/<title>\{simT\.legend\.targetCell\}<\/title>/);
        expect(FR).toMatch(/targetCellShort: "Case visée",/);
        expect(EN).toMatch(/targetCellShort: "Target cell",/);
    });
});
