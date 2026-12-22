/**
 * Gardes — dommages subis de la cible, jets critiques et prévisu tactique partagée
 * (l'onglet Simulation de la fiche stuff et ses boosts ont été retirés).
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
    computeSpellDamage,
    damageLinesFromEffects,
    totalCritRange,
    type BuildStatsForSpells,
} from "@/lib/dofus-spells";
import {
    applyDamageTakenToLines,
    applyDamageTakenToTotal,
    damageTakenPercentFromFactor,
} from "@/lib/dofus-boosts";
import { damageRangeWithCrit } from "@/components/succes/SimulationDamageHud";
import { zoneTotalAtOffset } from "@/lib/dofus-zone-damage";

/** Retire les commentaires : on verrouille le code, pas la prose. */
const codeOf = (p: string) =>
    readFileSync(p, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const GRID = codeOf("src/components/succes/SpellRangeGrid.tsx");
const DOFENSIVE_ACTIONS = codeOf("src/lib/dofensive-api.ts");
const FR = codeOf("src/lib/i18n/locales/fr.ts");
const EN = codeOf("src/lib/i18n/locales/en.ts");

/** Build de test : Agilité 100, +10 dommages Air fixes, +20 % dommages Distance. */
const BUILD: BuildStatsForSpells = {
    elements: { fo: 0, in: 0, ch: 0, ag: 100, sa: 0, pu: 0 },
    damages: {
        neutre: 0, terre: 0, feu: 0, eau: 0, air: 10, general: 0,
        critique: 0, poussee: 0, armes: 0, sorts: 0, melee: 0, distance: 20,
    },
};

describe("malus de cible — les % dommages subis se multiplient (règle du jeu)", () => {
    it("le facteur tronque les jets normaux ET critiques, cible par cible", () => {
        const factor = 1.15;
        const total = applyDamageTakenToTotal({ min: 72, max: 79, critMin: 55, critMax: 60 }, factor);
        expect(total).toEqual({ min: 82, max: 90, critMin: 63, critMax: 69 });
        const lines = applyDamageTakenToLines(
            [{ element: "air", min: 72, max: 79, lines: 1, crit: { min: 55, max: 60 } }],
            factor
        );
        expect([lines[0].min, lines[0].max]).toEqual([82, 90]);
        expect(lines[0].crit).toEqual({ min: 63, max: 69 });
        expect(damageTakenPercentFromFactor(factor)).toBe(15);
        expect(damageTakenPercentFromFactor(1)).toBe(0);
    });
});

describe("jets critiques — publiés par la donnée, jamais déduits du jet normal", () => {
    it("l'agrégation ne cumule le critique que si CHAQUE jet en porte un", () => {
        const both = damageLinesFromEffects([
            { damage: { element: "air", min: 10, max: 12, critMin: 15, critMax: 18 } },
            { damage: { element: "air", min: 5, max: 5, critMin: 8, critMax: 8 } },
        ]);
        expect(both.lines[0]).toEqual({
            element: "air",
            min: 15,
            max: 17,
            lines: 2,
            crit: { min: 23, max: 26 },
            decrease: null,
        });
        // Un seul jet sans critique → aucun total critique (jamais une somme partielle).
        const partial = damageLinesFromEffects([
            { damage: { element: "air", min: 10, max: 12, critMin: 15, critMax: 18 } },
            { damage: { element: "air", min: 5, max: 5 } },
        ]);
        expect(partial.lines[0].crit).toBeNull();
    });

    it("la dégressivité n'est conservée que si toutes les lignes la partagent", () => {
        const shared = damageLinesFromEffects([
            { damage: { element: "feu", min: 10, max: 10, decrease: { stepPercent: 10, maxApplyCount: 4 } } },
            { damage: { element: "feu", min: 5, max: 5, decrease: { stepPercent: 10, maxApplyCount: 4 } } },
        ]);
        expect(shared.lines[0].decrease).toEqual({ stepPercent: 10, maxApplyCount: 4 });
        const mixed = damageLinesFromEffects([
            { damage: { element: "feu", min: 10, max: 10, decrease: { stepPercent: 10, maxApplyCount: 4 } } },
            { damage: { element: "feu", min: 5, max: 5, decrease: { stepPercent: 25, maxApplyCount: 2 } } },
        ]);
        expect(mixed.lines[0].decrease).toBeNull();
    });

    it("le total critique suit la dégressivité de la cible (60 % à 5 cases)", () => {
        const { lines } = damageLinesFromEffects([
            { damage: { element: "air", min: 72, max: 79, critMin: 55, critMax: 60 } },
        ]);
        expect(totalCritRange(lines)).toEqual({ min: 55, max: 60 });
        expect(zoneTotalAtOffset(lines, 5).critMax).toBe(36); // floor(60 × 0,6)
    });

    it("le serveur rattache les jets critiques Dofensive à leur ligne normale (payload v3)", () => {
        expect(DOFENSIVE_ACTIONS).toMatch(/attachCriticalDamage\(/);
        expect(DOFENSIVE_ACTIONS).toMatch(/GroupCriticalEffects/);
        // Appariement DANS L'ORDRE, par élément : chaque ligne reçoit SON jet, jamais la somme.
        expect(DOFENSIVE_ACTIONS).toMatch(/const crit = queue\[idx\];/);
        expect(DOFENSIVE_ACTIONS).toMatch(/used\.set\(element, idx \+ 1\);/);
    });

    it("la formule de base reste celle du build (stat élémentaire + fixes + %)", () => {
        const res = computeSpellDamage(
            { min: 25, max: 28, element: "air", grade: 3 },
            BUILD,
            "distance",
            1.5,
            { min: 18, max: 20 }
        );
        expect(res.theoMin).toBe(72);
        expect(res.theoMax).toBe(79);
        expect(res.critMin).toBe(55);
        expect(res.critMax).toBe(60);
    });
});

describe("câblage UI — prévisu partagée (grille) et infobulle", () => {
    it("la grille porte le facteur de dommages subis et l'applique aux cibles", () => {
        expect(GRID).toMatch(/damageTakenMultiplier\?: number;/);
        expect(GRID).toMatch(/applyDamageTakenToTotal\(zoneTotalAtOffset/);
        expect(GRID).toMatch(/damageTakenPercentFromFactor\(damageTakenMultiplier\)/);
        expect(GRID).toMatch(/damageTakenPercent=\{damageTakenPercent\}/);
    });

    it("l'infobulle d'un badge montre les deux jets, forme du jeu", () => {
        expect(damageRangeWithCrit({ min: 146, max: 158 }, { min: 248, max: 259 })).toBe("146–158 (248–259)");
        expect(damageRangeWithCrit({ min: 10, max: 10 }, null)).toBe("10");
    });
});

describe("libellés — FR et EN", () => {
    it("les clés de la prévisu tactique existent dans les deux langues", () => {
        for (const locale of [FR, EN]) {
            expect(locale).toMatch(/damageCritShort: "/);
            expect(locale).toMatch(/damageOffsetShort: "/);
            expect(locale).toMatch(/damageHudCritNote: "/);
            expect(locale).toMatch(/damageHudTaken: "/);
        }
    });

    it("la règle affichée est celle de la 3.6 (l'ancienne formule n'est plus montrée)", () => {
        expect(FR).toMatch(/Règle du jeu 3.6/);
        expect(EN).toMatch(/Game rule 3\.6/);
        for (const locale of [FR, EN]) {
            expect(locale).not.toMatch(/10 → éloignement\)\/10/);
            expect(locale).not.toMatch(/10 → distance\)\/10/);
        }
    });
});
