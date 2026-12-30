import { describe, it, expect } from "vitest";
import { COMMON_SPELLS } from "@/lib/common-spells";
import { commonSpellLocalId, type CommonSpellDamage } from "@/lib/common-spells-siphon";

describe("COMMON_SPELLS (repli statique)", () => {
    it("contient les 24 sorts communs mesurés (12 paires base + variante, 30/12/2026)", () => {
        const names = COMMON_SPELLS.map((s) => s.name);
        expect(COMMON_SPELLS).toHaveLength(24);
        expect(COMMON_SPELLS.filter((s) => s.isVariant)).toHaveLength(12);
        expect(COMMON_SPELLS.filter((s) => !s.isVariant)).toHaveLength(12);
        for (const expected of [
            "Flamèche",
            "Flamiche",
            "Cawotte Savouweuse",
            "Cawotte Chawnue",
            "Foudroiement de Grunob",
            "Leçon de Grunob",
            "Invocation de l'Arakne",
            "Invocation de Chaferfu",
        ]) {
            expect(names).toContain(expected);
        }
        // L'ancienne liste codée en dur (9 sorts, versions obsolètes) est remplacée.
        expect(names).not.toContain("Cawotte");
        expect(names).not.toContain("Nécronyx");
        expect(names).not.toContain("Foudroiement");
    });

    it("chaque icône pointe l'URL amont officielle `sort_<iconId>` (réécrite vers le proxy interne)", () => {
        for (const spell of COMMON_SPELLS) {
            expect(spell.imageUrl).toMatch(/^https:\/\/api\.dofusdb\.fr\/img\/spells\/sort_\d+\.png$/);
        }
    });

    it("les ids locaux restent hors de la plage des sorts de classe (clé d'état React)", () => {
        for (const spell of COMMON_SPELLS) {
            expect(spell.id).toBeGreaterThanOrEqual(99000);
            expect(spell.id).toBe(commonSpellLocalId((spell as CommonSpellDamage).dofusdbId));
        }
        expect(new Set(COMMON_SPELLS.map((s) => s.id)).size).toBe(COMMON_SPELLS.length);
    });

    it("Flamiche porte les jets officiels siphonnés (plus de jets écrits à la main)", () => {
        const flamiche = COMMON_SPELLS.find((s) => (s as CommonSpellDamage).dofusdbId === 350);
        expect(flamiche).toBeDefined();
        expect(flamiche?.name).toBe("Flamiche");
        expect(flamiche?.isVariant).toBe(true);
        expect(flamiche?.grade).toBe(2);
        expect(flamiche?.apCost).toBe(2);
        expect(flamiche?.maxRange).toBe(8);
        expect(flamiche?.damages[0]).toMatchObject({ min: 8, max: 10 });
        expect(flamiche?.critDamages?.[0]).toMatchObject({ min: 11, max: 13 });

        const grade1 = flamiche?.grades?.find((g) => g.grade === 1);
        expect(grade1).toBeDefined();
        expect(grade1?.maxRange).toBe(6);
        expect(grade1?.damages[0]).toMatchObject({ min: 6, max: 8 });
        expect(grade1?.critDamages?.[0]).toMatchObject({ min: 9, max: 11 });
        expect(flamiche?.description).toContain("meilleur élément");
    });
});
