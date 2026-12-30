/**
 * Sorts communs depuis le snapshot client — adaptateur pur (spell_types + spells + spell_levels).
 *
 * Verrouille : détection des types « Communs » / « Variantes Communs » (accents/casse),
 * conversion des niveaux client (snake/camel, m_flags, effets, zone, poussée), ids locaux
 * stables, variantes, tri déterministe et fail-closed.
 */

import { describe, expect, it } from "vitest";
import {
    buildCommonSpellsFromSnapshot,
    commonSpellLocalId,
    normalizeClientSpellLevel,
    resolveCommonSpellTypeIds,
    COMMON_SPELL_LOCAL_ID_BASE,
} from "@/lib/common-spells-snapshot";

const SPELL_TYPES = [
    { id: 21, long_name: "Communs", short_name: "Communs" },
    { id: 463, long_name: "Variantes Communs", short_name: "" },
    { id: 497, long_name: "Communs", short_name: "" }, // événementiel (Éclat Kao…) — piège mesuré
    { id: 4, long_name: "Sram", short_name: "Sort de classe Sram" },
];

function clientEffect(overrides: Record<string, unknown>) {
    return {
        effect_id: 2822,
        dice_num: 0,
        dice_side: 0,
        value: 0,
        effect_element: -1,
        zone_descr: { shape: 80, param1: 1, param2: 0, damage_decrease_step_percent: 10, max_damage_decrease_apply_count: 4 },
        ...overrides,
    };
}

const SPELLS = [
    {
        id: 24006,
        name: "Flamèche",
        description: "Occasionne des dommages dans le meilleur élément du lanceur.",
        icon_id: 11764,
        type_id: 21,
        order: 0,
        spell_levels: [7001, 7002],
    },
    {
        id: 350,
        name: "Flamiche",
        description: "Variante de Flamèche.",
        icon_id: 11763,
        type_id: 463,
        order: 0,
        spell_levels: [7003],
    },
    {
        id: 364,
        name: "Boomerang Perfide",
        description: "Quatre éléments alternatifs.",
        icon_id: 11765,
        type_id: 21,
        order: 0,
        spell_levels: [7004],
    },
    {
        id: 24007,
        name: "Boomerang de Diamantine",
        description: "Attire la cible.",
        icon_id: 11766,
        type_id: 463,
        order: 0,
        spell_levels: [7005],
    },
    {
        id: 368,
        name: "Libération",
        description: "Repousse les cibles en zone.",
        icon_id: 13847,
        type_id: 21,
        order: 0,
        spell_levels: [7006],
    },
    {
        id: 12913,
        name: "Invisibilité",
        description: "Sort de classe Sram — hors communs.",
        icon_id: 11984,
        type_id: 4,
        order: 5,
        spell_levels: [7007],
    },
    {
        id: 11991,
        name: "Éclat Kao",
        description: "Sort événementiel type 497 « Communs » — hors sorts communs.",
        icon_id: 13000,
        type_id: 497,
        order: 0,
        spell_levels: [7008],
    },
];

const SPELL_LEVELS = [
    {
        id: 7001,
        spellId: 24006,
        grade: 1,
        minPlayerLevel: 97,
        apCost: 2,
        minRange: 1,
        range: 6,
        criticalHitProbability: 5,
        maxCastPerTurn: 2,
        maxCastPerTarget: 1,
        minCastInterval: 0,
        m_flags: 580,
        effects: [clientEffect({ dice_num: 6, dice_side: 8 })],
        critical_effect: [clientEffect({ dice_num: 9, dice_side: 11 })],
    },
    {
        id: 7002,
        spellId: 24006,
        grade: 2,
        minPlayerLevel: 164,
        apCost: 2,
        minRange: 1,
        range: 8,
        criticalHitProbability: 5,
        maxCastPerTurn: 2,
        maxCastPerTarget: 1,
        minCastInterval: 0,
        m_flags: 580,
        effects: [clientEffect({ dice_num: 8, dice_side: 10 })],
        critical_effect: [clientEffect({ dice_num: 11, dice_side: 13 })],
    },
    {
        id: 7003,
        spellId: 350,
        grade: 1,
        minPlayerLevel: 97,
        apCost: 2,
        minRange: 1,
        range: 6,
        criticalHitProbability: 5,
        maxCastPerTurn: 2,
        maxCastPerTarget: 1,
        minCastInterval: 0,
        m_flags: 580,
        effects: [clientEffect({ dice_num: 7, dice_side: 9 })],
        critical_effect: [],
    },
    {
        id: 7004,
        spellId: 364,
        grade: 1,
        minPlayerLevel: 100,
        apCost: 3,
        minRange: 1,
        range: 6,
        criticalHitProbability: 5,
        maxCastPerTurn: 2,
        maxCastPerTarget: 1,
        minCastInterval: 0,
        m_flags: 580,
        effects: [
            clientEffect({ effect_id: 92, effect_element: 1, dice_num: 21, dice_side: 23 }),
            clientEffect({ effect_id: 94, effect_element: 2, dice_num: 21, dice_side: 23 }),
            clientEffect({ effect_id: 91, effect_element: 3, dice_num: 21, dice_side: 23 }),
            clientEffect({ effect_id: 93, effect_element: 4, dice_num: 21, dice_side: 23 }),
        ],
        critical_effect: [
            clientEffect({ effect_id: 92, effect_element: 1, dice_num: 25, dice_side: 28 }),
            clientEffect({ effect_id: 94, effect_element: 2, dice_num: 25, dice_side: 28 }),
            clientEffect({ effect_id: 91, effect_element: 3, dice_num: 25, dice_side: 28 }),
            clientEffect({ effect_id: 93, effect_element: 4, dice_num: 25, dice_side: 28 }),
        ],
    },
    {
        id: 7005,
        spellId: 24007,
        grade: 1,
        minPlayerLevel: 100,
        apCost: 3,
        minRange: 1,
        range: 6,
        criticalHitProbability: 0,
        maxCastPerTurn: 1,
        maxCastPerTarget: 1,
        minCastInterval: 0,
        m_flags: 580,
        effects: [clientEffect({ effect_id: 6, dice_num: 3 })],
        critical_effect: [],
    },
    {
        id: 7006,
        spellId: 368,
        grade: 1,
        minPlayerLevel: 1,
        apCost: 3,
        minRange: 0,
        range: 0,
        criticalHitProbability: 0,
        maxCastPerTurn: 1,
        maxCastPerTarget: 1,
        minCastInterval: 2,
        m_flags: 0,
        effects: [clientEffect({ effect_id: 5, dice_num: 2 })],
        critical_effect: [],
    },
    {
        id: 7007,
        spellId: 12913,
        grade: 1,
        minPlayerLevel: 1,
        apCost: 2,
        effects: [],
        critical_effect: [],
    },
    {
        id: 7008,
        spellId: 11991,
        grade: 1,
        minPlayerLevel: 1,
        apCost: 1,
        effects: [],
        critical_effect: [],
    },
];

describe("resolveCommonSpellTypeIds", () => {
    it("détecte « Communs » (#21) et « Variantes Communs » (#463) sans dépendre de la casse/des accents", () => {
        const ids = resolveCommonSpellTypeIds([
            { id: 21, long_name: "communs" },
            { id: 463, long_name: "Variantes Communs" },
            { id: 4, long_name: "Sram" },
        ]);
        expect(ids.baseTypeIds).toEqual([21]);
        expect(ids.variantTypeIds).toEqual([463]);
    });

    it("ignore les autres types libellés « Communs » (événementiel #497, 8 sorts)", () => {
        const ids = resolveCommonSpellTypeIds(SPELL_TYPES);
        expect(ids.baseTypeIds).toEqual([21]);
        expect(ids.variantTypeIds).toEqual([463]);
    });

    it("échoue explicitement si le type Communs ou Variantes Communs est absent du snapshot", () => {
        expect(() => resolveCommonSpellTypeIds([{ id: 4, long_name: "Sram" }])).toThrow(/Communs/);
        expect(() => resolveCommonSpellTypeIds([{ id: 21, long_name: "Communs" }])).toThrow(/Variantes Communs/);
    });
});

describe("normalizeClientSpellLevel", () => {
    it("convertit les champs client (camel/snake, m_flags, effets) vers la forme DofusDB", () => {
        const level = normalizeClientSpellLevel({
            id: 1,
            spell_id: 24006,
            grade: 2,
            min_player_level: 164,
            ap_cost: 2,
            min_range: 1,
            range: 8,
            critical_hit_probability: 5,
            max_cast_per_turn: 2,
            max_cast_per_target: 1,
            min_cast_interval: 0,
            m_flags: 1 | 4,
            effects: [clientEffect({ dice_num: 8, dice_side: 10 })],
            critical_effect: [clientEffect({ dice_num: 11, dice_side: 13 })],
        });
        expect(level).toMatchObject({
            grade: 2,
            minPlayerLevel: 164,
            apCost: 2,
            minRange: 1,
            range: 8,
            maxRange: 8,
            criticalHitProbability: 5,
            maxCastPerTurn: 2,
            maxCastPerTarget: 1,
            castInLine: true,
            castInDiagonal: false,
            castTestLos: true,
        });
        expect((level.effects as unknown[])[0]).toMatchObject({
            effectId: 2822,
            diceNum: 8,
            diceSide: 10,
            zoneDescr: { shape: 80, param1: 1 },
        });
        expect((level.criticalEffect as unknown[])[0]).toMatchObject({ diceNum: 11, diceSide: 13 });
    });

    it("respecte les drapeaux explicites castInLine/castInDiagonal/castTestLos quand ils existent", () => {
        const level = normalizeClientSpellLevel({
            grade: 1,
            castInLine: false,
            castInDiagonal: true,
            castTestLos: false,
            effects: [],
            critical_effect: [],
        });
        expect(level).toMatchObject({ castInLine: false, castInDiagonal: true, castTestLos: false });
    });
});

describe("buildCommonSpellsFromSnapshot", () => {
    it("construit les sorts communs (base + variantes) et ignore les sorts de classe", () => {
        const built = buildCommonSpellsFromSnapshot({
            spellTypes: SPELL_TYPES,
            spells: SPELLS,
            spellLevels: SPELL_LEVELS,
        });

        expect(built.map((s) => s.name)).toEqual([
            "Boomerang Perfide",
            "Flamèche",
            "Libération",
            "Boomerang de Diamantine",
            "Flamiche",
        ]);
        expect(built.map((s) => s.dofusdbId)).toEqual([364, 24006, 368, 24007, 350]);
        expect(built.map((s) => s.isVariant)).toEqual([false, false, false, true, true]);
        expect(built.some((s) => s.name === "Invisibilité")).toBe(false);
        expect(built.some((s) => s.name === "Éclat Kao")).toBe(false);

        for (const spell of built) {
            expect(spell.id).toBe(commonSpellLocalId(spell.dofusdbId));
            expect(spell.id).toBeGreaterThanOrEqual(COMMON_SPELL_LOCAL_ID_BASE);
            expect(spell.id).toBeGreaterThanOrEqual(99000);
            expect(spell.imageUrl).toBe(`https://api.dofusdb.fr/img/spells/sort_${String(spell.imageUrl?.match(/\d+/)?.[0])}.png`);
            expect(spell.grades?.length ?? 0).toBeGreaterThanOrEqual(1);
        }
    });

    it("résout grades, dégâts, critiques, zone et poussée depuis les niveaux client", () => {
        const built = buildCommonSpellsFromSnapshot({
            spellTypes: SPELL_TYPES,
            spells: SPELLS,
            spellLevels: SPELL_LEVELS,
        });

        const flameche = built.find((s) => s.dofusdbId === 24006)!;
        expect(flameche.grade).toBe(2);
        expect(flameche.minPlayerLevel).toBe(164);
        expect(flameche.damages).toEqual([expect.objectContaining({ min: 8, max: 10, zone: { shape: "P", size: 1 } })]);
        expect(flameche.critDamages).toEqual([expect.objectContaining({ min: 11, max: 13 })]);
        expect(flameche.grades?.map((g) => g.grade)).toEqual([1, 2]);
        expect(flameche.grades?.[0]).toMatchObject({
            grade: 1,
            minPlayerLevel: 97,
            maxRange: 6,
            damages: [expect.objectContaining({ min: 6, max: 8 })],
            critDamages: [expect.objectContaining({ min: 9, max: 11 })],
        });
        expect(flameche.description).toContain("meilleur élément");

        const boomerang = built.find((s) => s.dofusdbId === 364)!;
        expect(boomerang.damages.map((d) => d.element)).toEqual(["terre", "feu", "eau", "air"]);
        expect(boomerang.critDamages?.map((d) => d.element)).toEqual(["terre", "feu", "eau", "air"]);

        const liberation = built.find((s) => s.dofusdbId === 368)!;
        expect(liberation.damages).toEqual([]);
        expect(liberation.effectDetails?.[0]).toMatchObject({ label: "Repousse de 2", pushDistance: 2 });

        const diamantine = built.find((s) => s.dofusdbId === 24007)!;
        expect(diamantine.effectDetails?.[0]).toMatchObject({ label: "Attire de 3", pushDistance: 3 });
    });

    it("échoue explicitement si aucun sort commun n'est présent", () => {
        expect(() =>
            buildCommonSpellsFromSnapshot({
                spellTypes: SPELL_TYPES,
                spells: SPELLS.filter((s) => s.type_id === 4),
                spellLevels: SPELL_LEVELS,
            }),
        ).toThrow(/aucun sort commun/);
    });

    it("échoue explicitement si un sort commun n'a aucun grade résolu", () => {
        expect(() =>
            buildCommonSpellsFromSnapshot({
                spellTypes: SPELL_TYPES,
                spells: SPELLS.filter((s) => s.type_id === 21 || s.type_id === 463),
                spellLevels: [],
            }),
        ).toThrow(/aucun grade/);
    });
});
