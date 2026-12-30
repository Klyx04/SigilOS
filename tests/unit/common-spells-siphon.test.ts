/**
 * Sorts communs — normalisation pure du repli DofusDB (`/spell-variants?breedId=19`) et
 * validation du fichier généré (repli statique hors snapshot client).
 *
 * La source primaire à l'exécution est le snapshot client (Passe F → `ClassSpellbook` #0,
 * couvert par `common-spells-snapshot.test.ts` et `game-data-reconcile-pass-f.test.ts`).
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    COMMON_SPELL_DOFUSDB_BREED_ID,
    commonSpellLocalId,
    normalizeCommonSpellsFromDofusDbVariants,
    parseCommonSpellsFile,
    selectCommonSpellVariantPairs,
    type CommonSpellDamage,
} from "@/lib/common-spells-siphon";
import { COMMON_SPELLS } from "@/lib/common-spells";

const codeOf = (p: string) =>
    readFileSync(p, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function effect(overrides: Record<string, unknown>) {
    return {
        effectElement: -1,
        diceNum: 0,
        diceSide: 0,
        value: 0,
        zoneDescr: { shape: 80, param1: 1, damageDecreaseStepPercent: 10, maxDamageDecreaseApplyCount: 4 },
        ...overrides,
    };
}

function level(overrides: Record<string, unknown>) {
    return {
        grade: 1,
        minPlayerLevel: 1,
        apCost: 2,
        minRange: 1,
        range: 6,
        criticalHitProbability: 5,
        maxCastPerTurn: 2,
        maxCastPerTarget: 1,
        minCastInterval: 0,
        castInLine: false,
        castInDiagonal: false,
        castTestLos: true,
        previewZones: [],
        effects: [],
        criticalEffect: [],
        ...overrides,
    };
}

function spell(officialId: number, name: string, typeId: number, iconId: number, spellLevels: string, extra: Record<string, unknown> = {}) {
    return {
        id: officialId,
        name: { id: `name-${officialId}`, fr: name },
        description: { id: `desc-${officialId}`, fr: `Description officielle de ${name}.` },
        typeId,
        iconId,
        img: `https://api.dofusdb.fr/img/spells/sort_${iconId}.png`,
        spellLevels,
        ...extra,
    };
}

/** Fixture réaliste DofusDB : 2 paires communes + 1 paire hors communs (donjon) à filtrer. */
function buildFixtures() {
    const variants = [
        {
            id: 484,
            breedId: COMMON_SPELL_DOFUSDB_BREED_ID,
            spells: [
                spell(24006, "Flamèche", 21, 11764, "1001 1002"),
                spell(350, "Flamiche", 463, 11763, "1003", {
                    description: { id: "d-350", fr: "", en: "", de: "", es: "", pt: "" },
                }),
            ],
        },
        {
            id: 485,
            breedId: COMMON_SPELL_DOFUSDB_BREED_ID,
            spells: [
                spell(364, "Boomerang Perfide", 21, 11765, "1004"),
                spell(24007, "Boomerang de Diamantine", 463, 11766, "1005"),
            ],
        },
        {
            id: 543,
            breedId: COMMON_SPELL_DOFUSDB_BREED_ID,
            spells: [
                spell(25122, "Ankatchoum de vague", 2877, 13556, "1099"),
                spell(25201, "Ankatchoum de combat", 3731, 13530, "1100"),
            ],
        },
    ];
    const levels = [
        level({
            id: 1001,
            spellId: 24006,
            grade: 1,
            minPlayerLevel: 97,
            range: 6,
            effects: [effect({ effectId: 2832, diceNum: 6, diceSide: 8 })],
            criticalEffect: [effect({ effectId: 2832, diceNum: 9, diceSide: 11 })],
        }),
        level({
            id: 1002,
            spellId: 24006,
            grade: 2,
            minPlayerLevel: 164,
            range: 8,
            effects: [effect({ effectId: 2832, diceNum: 8, diceSide: 10 })],
            criticalEffect: [effect({ effectId: 2832, diceNum: 11, diceSide: 13 })],
        }),
        level({
            id: 1003,
            spellId: 350,
            grade: 1,
            minPlayerLevel: 97,
            range: 6,
            effects: [effect({ effectId: 2822, diceNum: 7, diceSide: 9 })],
            criticalEffect: [],
        }),
        level({
            id: 1004,
            spellId: 364,
            grade: 1,
            minPlayerLevel: 100,
            effects: [
                effect({ effectId: 92, effectElement: 1, diceNum: 21, diceSide: 23 }),
                effect({ effectId: 94, effectElement: 2, diceNum: 21, diceSide: 23 }),
                effect({ effectId: 91, effectElement: 3, diceNum: 21, diceSide: 23 }),
                effect({ effectId: 93, effectElement: 4, diceNum: 21, diceSide: 23 }),
            ],
            criticalEffect: [
                effect({ effectId: 92, effectElement: 1, diceNum: 25, diceSide: 28 }),
                effect({ effectId: 94, effectElement: 2, diceNum: 25, diceSide: 28 }),
                effect({ effectId: 91, effectElement: 3, diceNum: 25, diceSide: 28 }),
                effect({ effectId: 93, effectElement: 4, diceNum: 25, diceSide: 28 }),
            ],
        }),
        level({
            id: 1005,
            spellId: 24007,
            grade: 1,
            minPlayerLevel: 100,
            criticalHitProbability: 0,
            effects: [effect({ effectId: 6, diceNum: 3 })],
            criticalEffect: [],
        }),
        level({ id: 1099, spellId: 25122, grade: 1, effects: [], criticalEffect: [] }),
        level({ id: 1100, spellId: 25201, grade: 1, effects: [], criticalEffect: [] }),
    ];
    return { variants, levels };
}

describe("sélection des paires communes DofusDB", () => {
    it("ne garde que les paires de type 21 (Communs) + 463 (Variantes Communs)", () => {
        const { variants } = buildFixtures();
        const pairs = selectCommonSpellVariantPairs(variants);
        expect(pairs.map((p) => p.spells.map((s: any) => s.id))).toEqual([
            [364, 24007],
            [24006, 350],
        ]);
    });
});

describe("siphon des sorts communs — normalisation pure (repli DofusDB)", () => {
    it("normalise les paires (base + variante), ids locaux stables, toutes les données", () => {
        const { variants, levels } = buildFixtures();
        const normalized = normalizeCommonSpellsFromDofusDbVariants(variants, levels);

        expect(normalized.map((s) => s.name)).toEqual([
            "Boomerang Perfide",
            "Boomerang de Diamantine",
            "Flamèche",
            "Flamiche",
        ]);
        expect(normalized.map((s) => s.dofusdbId)).toEqual([364, 24007, 24006, 350]);
        expect(normalized.map((s) => s.isVariant)).toEqual([false, true, false, true]);
        expect(normalized.map((s) => s.id)).toEqual([364, 24007, 24006, 350].map((id) => commonSpellLocalId(id)));
        for (const entry of normalized) {
            expect(entry.id).toBeGreaterThanOrEqual(99000);
            expect(entry.grades?.length ?? 0).toBeGreaterThanOrEqual(1);
            expect(entry.imageUrl).toMatch(/^https:\/\/api\.dofusdb\.fr\/img\/spells\/sort_\d+\.png$/);
            expect(entry.variantPairId).toBeGreaterThan(0);
            expect(entry.variantSpellName).toBeTruthy();
        }

        const flameche = normalized.find((s) => s.dofusdbId === 24006)!;
        expect(flameche.grades).toHaveLength(2);
        expect(flameche.grade).toBe(2);
        expect(flameche.damages).toEqual([expect.objectContaining({ min: 8, max: 10 })]);
        expect(flameche.critDamages).toEqual([expect.objectContaining({ min: 11, max: 13 })]);
        expect(flameche.grades?.[0]).toMatchObject({
            grade: 1,
            minPlayerLevel: 97,
            maxRange: 6,
            damages: [expect.objectContaining({ min: 6, max: 8 })],
            critDamages: [expect.objectContaining({ min: 9, max: 11 })],
        });

        const flamiche = normalized.find((s) => s.dofusdbId === 350)!;
        expect(flamiche.description).toBeUndefined();
        expect(flamiche.variantSpellName).toBe("Flamèche");

        const boomerang = normalized.find((s) => s.dofusdbId === 364)!;
        expect(boomerang.damages.map((d) => d.element)).toEqual(["terre", "feu", "eau", "air"]);
        expect(boomerang.critDamages?.map((d) => d.element)).toEqual(["terre", "feu", "eau", "air"]);
        expect(boomerang.damages.every((d) => d.min === 21 && d.max === 23)).toBe(true);

        const diamantine = normalized.find((s) => s.dofusdbId === 24007)!;
        expect(diamantine.damages).toEqual([]);
        expect(diamantine.effectDetails?.[0]).toMatchObject({ label: "Attire de 3", pushDistance: 3 });
    });

    it("échoue explicitement sans paire commune, sans grade ou avec une icône invalide", () => {
        expect(() => normalizeCommonSpellsFromDofusDbVariants([], [])).toThrow(/aucune paire/);

        const { variants } = buildFixtures();
        expect(() => normalizeCommonSpellsFromDofusDbVariants(variants, [])).toThrow(/aucun grade/);

        const broken = buildFixtures().variants;
        (broken[0].spells[0] as any).iconId = 0;
        (broken[0].spells[0] as any).img = "";
        expect(() => normalizeCommonSpellsFromDofusDbVariants(broken, buildFixtures().levels)).toThrow(/icône/);
    });
});

describe("données générées `src/data/common-spells.json` — repli statique complet", () => {
    const rawFile = JSON.parse(readFileSync("src/data/common-spells.json", "utf8"));

    it("est valide au parseur fail-closed et couvre les 24 sorts communs (12 paires)", () => {
        const parsed = parseCommonSpellsFile(rawFile);
        expect(parsed).toHaveLength(24);
        expect(parsed.filter((s) => !s.isVariant)).toHaveLength(12);
        expect(parsed.filter((s) => s.isVariant)).toHaveLength(12);
        expect(parsed.map((s) => s.id)).toEqual(parsed.map((s) => commonSpellLocalId(s.dofusdbId)));
        expect(new Set(parsed.map((s) => s.id)).size).toBe(parsed.length);
        expect(rawFile.source).toContain("api.dofusdb.fr");
        expect(rawFile.source).toContain("breed 19");
        expect(rawFile.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);

        const names = parsed.map((s) => s.name);
        for (const expected of [
            "Flamèche",
            "Flamiche",
            "Boomerang Perfide",
            "Boomerang de Diamantine",
            "Cawotte Savouweuse",
            "Cawotte Chawnue",
            "Foudroiement de Grunob",
            "Leçon de Grunob",
            "Mantiscroc",
            "Kannibulle",
            "Invocation de l'Arakne",
            "Invocation de l'Arakne Majeure",
            "Invocation de Chaferfu",
            "Invocation de Chaferfu Lancier",
            "Libération",
            "Attraction",
            "Maîtrise d'Arme",
            "Maladresse d'Arme",
            "Maîtrise des Invocations",
            "Liberté des Invocations",
            "Marteau de Moon",
            "Marteau de Darkli Moon",
            "Dard Moklès",
            "Ebilition",
        ]) {
            expect(names).toContain(expected);
        }
        expect(names).not.toContain("Foudroiement");
        expect(names).not.toContain("Cawotte");
        expect(names).not.toContain("Nécronyx");
    });

    it("chaque sort a ≥ 1 grade, des icônes officielles et des jets cohérents avec la source", () => {
        for (const spell of COMMON_SPELLS as CommonSpellDamage[]) {
            expect(spell.grades?.length ?? 0).toBeGreaterThanOrEqual(1);
            expect(spell.dofusdbId).toBeGreaterThan(0);
            expect(spell.id).toBeGreaterThanOrEqual(99000);
            expect(spell.imageUrl).toMatch(/^https:\/\/api\.dofusdb\.fr\/img\/spells\/sort_\d+\.png$/);
            const grades = spell.grades ?? [];
            const chosen = grades.find((g) => g.grade === spell.grade);
            expect(chosen, `${spell.name} : grade par défaut absent des grades`).toBeDefined();
            expect(spell.apCost).toBe(chosen!.apCost);
            expect(spell.maxRange).toBe(chosen!.maxRange);
            expect(spell.damages).toEqual(chosen!.damages);
            for (const grade of grades) {
                for (const dmg of [...grade.damages, ...(grade.critDamages ?? [])]) {
                    expect(Number.isFinite(dmg.min)).toBe(true);
                    expect(Number.isFinite(dmg.max)).toBe(true);
                    expect(dmg.min).toBeGreaterThan(0);
                    expect(dmg.max).toBeGreaterThanOrEqual(dmg.min);
                }
            }
            if (spell.description !== undefined) {
                expect(spell.description).toMatch(/\p{L}/u);
                expect(spell.description).not.toMatch(/^\d+$/);
            }
        }
    });

    it("porte tous les grades et jets des sorts offensifs, sans fausse ligne de glyphe", () => {
        const byOfficial = new Map(COMMON_SPELLS.map((s) => [(s as CommonSpellDamage).dofusdbId, s] as const));
        const flamiche = byOfficial.get(350)!;
        expect(flamiche.grades?.map((g) => g.grade)).toEqual([1, 2]);
        expect(flamiche.grades?.[1].damages[0]).toMatchObject({ min: 8, max: 10 });
        expect(flamiche.grades?.[1].critDamages?.[0]).toMatchObject({ min: 11, max: 13 });

        const flameche = byOfficial.get(24006)!;
        expect(flameche.grades?.map((g) => g.grade)).toEqual([1, 2, 3]);
        expect(flameche.grades?.[2].damages[0]).toMatchObject({ min: 8, max: 10 });

        const boomerang = byOfficial.get(364)!;
        expect(boomerang.grades?.length).toBeGreaterThanOrEqual(2);
        expect(boomerang.damages.map((d) => d.element)).toEqual(["terre", "feu", "eau", "air"]);
        expect(boomerang.critDamages?.length).toBe(4);

        expect(byOfficial.get(368)!.grades?.map((g) => g.grade)).toEqual([1, 2, 3]);
        expect(byOfficial.get(3506)!.grades?.map((g) => g.grade)).toEqual([1, 2, 3]);

        // 🐞 Mesure 30/12/2026 : effet 401/1017 sans `formatted` = id de glyphe/piège, pas des dégâts.
        const cawotte = byOfficial.get(367)!;
        expect(cawotte.grades?.every((g) => g.damages.length === 0)).toBe(true);
        const maladresse = byOfficial.get(24030)!;
        expect(maladresse.grades?.every((g) => g.damages.length === 0)).toBe(true);
    });

    it("le loader client est pur : JSON statique, aucun fetch ni import serveur", () => {
        const src = codeOf("src/lib/common-spells.ts");
        expect(src).toContain('from "@/data/common-spells.json"');
        expect(src).toContain("parseCommonSpellsFile");
        expect(src).not.toMatch(/\bfetch\s*\(/);
        expect(src).not.toMatch(/dofusdbFetch/);
        expect(src).toMatch(/import type \{[^}]*\} from "@\/lib\/class-spells-siphon";/);
        expect(src).not.toMatch(/\nimport\s+\{[^}]*\}\s+from\s+"@\/lib\/class-spells-siphon"/);
        expect(src).not.toContain('from "@/lib/prisma"');
        expect(src).not.toContain('from "@/lib/logger"');
        const siphon = codeOf("src/lib/common-spells-siphon.ts");
        expect(siphon).not.toMatch(/\bfetch\s*\(/);
        expect(siphon).not.toContain("dofusdbFetch");
    });
});
