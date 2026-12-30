import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const FR = "src/content/guides/poids-runes-forgemagie-dofus.ts";
const EN = "src/content/guides/en/poids-runes-forgemagie-dofus.ts";

const DRACORUNE_ICONS = [
    "/module-dofus/Dofus_Emeraude.png",
    "/module-dofus/Dofus_Turquoise.png",
    "/module-dofus/Dofus_Pourpre.png",
    "/module-dofus/Dofus_Ocre.png",
    "/module-dofus/Dofus_Ivoire.png",
    "/module-dofus/Dofus_Ebene.png",
] as const;

describe("Guide poids des runes — Dracorunes 3.8 (FR/EN)", () => {
    it("met à jour la fiche FR et documente les 6 Dracorunes avec leurs icônes officielles", () => {
        const src = read(FR);

        expect(src).toContain('updatedAt: "2026-12-30"');
        expect(src.toLowerCase()).toContain("dracorune");
        expect(src).toMatch(/<h2>[^<]*Dracorunes[^<]*<\/h2>/);
        for (const name of ["Émeraude", "Turquoise", "Pourpre", "Ocre", "Ivoire", "Ébène"]) {
            expect(src, name).toContain(name);
        }
        for (const icon of DRACORUNE_ICONS) {
            expect(src, icon).toContain(`src="${icon}"`);
        }
        // Icônes décoratives ou informatives : jamais d'alt vide dans ce guide.
        expect(src).not.toMatch(/alt=""/);
        for (const alt of [
            "Dracorune Émeraude",
            "Dracorune Turquoise",
            "Dracorune Pourpre",
            "Dracorune Ocre",
            "Dracorune Ivoire",
            "Dracorune Ébène",
        ]) {
            expect(src, alt).toMatch(new RegExp(`alt="${alt}[^"]*"`));
        }
    });

    it("FR : respecte les règles officielles (jet réel, 100 %, verrou, exclusions, Ébène 70 % du max, Ivoire)", () => {
        const src = read(FR);

        // Le jet actuel (pas la fourchette max) sert de base à la conversion.
        expect(src).toMatch(/jet actuel|caract[ée]ristiques r[ée]elles/i);
        expect(src).toMatch(/100\s*%/);
        expect(src).toMatch(/une seule Dracorune par objet/i);
        expect(src).toMatch(/ne peut plus (?:être )?forgemag/i);
        // Exclusions officielles (ajout du 2 décembre).
        expect(src).toMatch(/Volkorne/);
        expect(src).toMatch(/Bor[ée]ale/);
        expect(src).toMatch(/Nocturlabe/);
        expect(src).toContain("Dracorune impossible");
        // Ébène : 70 % de la valeur la plus haute, jamais la somme.
        expect(src).toMatch(/70\s*%/);
        expect(src).toMatch(/plus haute|plus haut/i);
        expect(src).toMatch(/jamais la somme|pas la somme/i);
        expect(src).toContain("70 de Puissance");
        expect(src).toContain("7 de Dommages");
        // Ivoire : résistances critiques/poussée/mêlée/distance hors périmètre.
        expect(src).toMatch(/Critique/i);
        expect(src).toMatch(/Pouss[ée]e/i);
        expect(src).toMatch(/M[êe]l[ée]e/i);
        expect(src).toMatch(/Distance/i);
        // Acquisition : Zuhul, fragments, concasseur.
        expect(src).toContain("Zuhul");
        expect(src).toMatch(/50 fragments/i);
        expect(src).toMatch(/concasseur/i);
        // Objets non éligibles.
        expect(src).toMatch(/potions/i);
        expect(src).toMatch(/gravures/i);
        expect(src).toMatch(/[ée]clats de forgemagie/i);
    });

    it("miroir EN aligné : mêmes sections, icônes, règles et vocabulaire officiel", () => {
        const src = read(EN);

        expect(src).toContain('updatedAt: "2026-12-30"');
        expect(src).toMatch(/<h2>[^<]*Dracorunes[^<]*<\/h2>/);
        for (const name of ["Emerald", "Turquoise", "Crimson", "Ochre", "Ivory", "Ebony"]) {
            expect(src, name).toContain(name);
        }
        for (const icon of DRACORUNE_ICONS) {
            expect(src, icon).toContain(`src="${icon}"`);
        }
        expect(src).not.toMatch(/alt=""/);
        expect(src).toMatch(/current roll|actual stats/i);
        expect(src).toMatch(/100\s*%/);
        expect(src).toMatch(/one Dracorune per item/i);
        expect(src).toMatch(/can no longer be (?:modified|smithmaged)/i);
        expect(src).toContain("Rhineetle");
        expect(src).toContain("Borealis");
        expect(src).toContain("Nocturnowl");
        expect(src).toContain("Dracorune not possible");
        expect(src).toMatch(/70\s*%/);
        expect(src).toContain("70 Power");
        expect(src).toContain("7 damage");
        expect(src).toMatch(/highest|maximum/i);
        expect(src).toContain("Zuhul");
        expect(src).toMatch(/50 fragments/i);
        expect(src).toMatch(/crusher/i);
    });
});
