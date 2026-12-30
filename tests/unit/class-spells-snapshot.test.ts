/**
 * Grimoires de classe depuis le snapshot client (`spell_variants` + `spells` + `spell_levels`).
 *
 * Vérifie le mapping breed → id Dofusbook (Forgelance 20 → 19), l'exclusion des communs (breed 19)
 * et des breeds inconnus, les paires base/variante, les grades/dégâts et le fail-closed.
 */

import { describe, expect, it } from "vitest";
import {
    buildClassSpellbooksFromSnapshot,
    collectClassSpellIdsFromVariants,
} from "@/lib/class-spells-snapshot";

function effect(overrides: Record<string, unknown>) {
    return {
        effect_id: 2822,
        dice_num: 0,
        dice_side: 0,
        value: 0,
        effect_element: -1,
        zone_descr: { shape: 80, param1: 1, param2: 0 },
        ...overrides,
    };
}

const VARIANTS = [
    { id: 285, breed_id: 4, spell_ids: [12913, 12930] }, // Sram : Invisibilité / Brume
    { id: 521, breed_id: 20, spell_ids: [23432, 23720] }, // Forgelance : dofusbookId 19
    { id: 484, breed_id: 19, spell_ids: [24006, 350] }, // Communs — exclu des classes
    { id: 999, breed_id: 999, spell_ids: [1, 2] }, // breed inconnu — exclu
];

const SPELLS = [
    { id: 12913, name: "Invisibilité", description: "Rend invisible.", icon_id: 11984, type_id: 4, spell_levels: [8001, 8002] },
    { id: 12930, name: "Brume", description: "Variante.", icon_id: 11990, type_id: 589, spell_levels: [8003] },
    { id: 23432, name: "Lance du Lac", description: "Lance.", icon_id: 15000, type_id: 2374, spell_levels: [8004] },
    { id: 23720, name: "Épieu Sismique", description: "Variante.", icon_id: 15001, type_id: 2376, spell_levels: [8005] },
];

const LEVELS = [
    {
        id: 8001, spellId: 12913, grade: 1, minPlayerLevel: 1, apCost: 2, minRange: 0, range: 0,
        criticalHitProbability: 0, maxCastPerTurn: 1, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 0,
        effects: [effect({ effect_id: 5, dice_num: 2 })], critical_effect: [],
    },
    {
        id: 8002, spellId: 12913, grade: 2, minPlayerLevel: 100, apCost: 2, minRange: 0, range: 0,
        criticalHitProbability: 0, maxCastPerTurn: 1, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 0,
        effects: [effect({ effect_id: 5, dice_num: 3 })], critical_effect: [],
    },
    {
        id: 8003, spellId: 12930, grade: 1, minPlayerLevel: 1, apCost: 2, minRange: 0, range: 0,
        criticalHitProbability: 0, maxCastPerTurn: 1, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 0,
        effects: [effect({ effect_id: 5, dice_num: 2 })], critical_effect: [],
    },
    {
        id: 8004, spellId: 23432, grade: 1, minPlayerLevel: 1, apCost: 3, minRange: 1, range: 6,
        criticalHitProbability: 5, maxCastPerTurn: 2, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 580,
        effects: [effect({ dice_num: 10, dice_side: 14, effect_element: 2 })],
        critical_effect: [effect({ dice_num: 14, dice_side: 18, effect_element: 2 })],
    },
    {
        id: 8005, spellId: 23720, grade: 1, minPlayerLevel: 1, apCost: 4, minRange: 1, range: 8,
        criticalHitProbability: 5, maxCastPerTurn: 1, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 580,
        effects: [effect({ dice_num: 12, dice_side: 16, effect_element: 1 })], critical_effect: [],
    },
];

describe("collectClassSpellIdsFromVariants", () => {
    it("ne garde que les sorts des classes connues (exclut breed 19 Communs et breeds inconnus)", () => {
        expect(collectClassSpellIdsFromVariants(VARIANTS)).toEqual([12913, 12930, 23432, 23720]);
    });
});

describe("buildClassSpellbooksFromSnapshot", () => {
    it("reconstruit deux grimoires (Sram id 4, Forgelance id 19) avec paires base/variante", () => {
        const books = buildClassSpellbooksFromSnapshot({ variants: VARIANTS, spells: SPELLS, spellLevels: LEVELS });
        expect(books.map((b) => ({ classId: b.classId, className: b.className, breedId: b.breedId, count: b.spells.length }))).toEqual([
            { classId: 4, className: "Sram", breedId: 4, count: 2 },
            { classId: 19, className: "Forgelance", breedId: 20, count: 2 },
        ]);

        const sram = books.find((b) => b.classId === 4)!;
        expect(sram.spells.map((s) => s.id)).toEqual([12913, 12930]);
        expect(sram.spells.map((s) => s.isVariant)).toEqual([false, true]);
        expect(sram.spells[0]).toMatchObject({
            name: "Invisibilité",
            variantPairId: 285,
            variantSpellId: 12930,
            variantSpellName: "Brume",
            grade: 2,
            iconId: 11984,
            imageUrl: "https://api.dofusdb.fr/img/spells/sort_11984.png",
        });
        expect(sram.spells[1]).toMatchObject({ isVariant: true, variantSpellId: 12913, variantSpellName: "Invisibilité" });
        expect(sram.spells[0].grades?.map((g) => g.grade)).toEqual([1, 2]);
        expect(sram.spells[0].effectDetails?.[0]).toMatchObject({ label: "Repousse de 3", pushDistance: 3 });
        expect(sram.spells[0].grades?.[0].effectDetails?.[0]).toMatchObject({ label: "Repousse de 2", pushDistance: 2 });

        const forgelance = books.find((b) => b.classId === 19)!;
        const lance = forgelance.spells.find((s) => s.id === 23432)!;
        expect(lance.grades?.length).toBe(1);
        expect(lance.damages).toEqual([expect.objectContaining({ min: 10, max: 14, element: "feu" })]);
        expect(lance.critDamages).toEqual([expect.objectContaining({ min: 14, max: 18 })]);
    });

    it("échoue explicitement sans paire de classe, sans sort ou sans niveau", () => {
        expect(() =>
            buildClassSpellbooksFromSnapshot({
                variants: [{ id: 484, breed_id: 19, spell_ids: [24006, 350] }],
                spells: SPELLS,
                spellLevels: LEVELS,
            }),
        ).toThrow(/aucune paire de variantes de classe/);

        expect(() =>
            buildClassSpellbooksFromSnapshot({
                variants: VARIANTS,
                spells: SPELLS.filter((s) => s.id !== 12913),
                spellLevels: LEVELS,
            }),
        ).toThrow(/12913.*Sram/);

        expect(() =>
            buildClassSpellbooksFromSnapshot({ variants: VARIANTS, spells: SPELLS, spellLevels: [] }),
        ).toThrow(/aucun grade/);
    });
});
