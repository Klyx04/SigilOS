/**
 * Passe E — adaptateurs purs snapshot client → payload `MonsterStat` (MonsterStat.stats).
 * Vérifie les paliers, resistances, sorts (AP/portée/effets/dommages calculés), butin,
 * sous-zones, passif et le formatage des gabarits d'effets du client.
 */

import { describe, expect, it } from "vitest";
import {
    buildMonsterFromSnapshot,
    formatClientSpellEffect,
    type ReconcileMonsterBuildContext,
    type ReconcileMonsterSpellLevel,
} from "@/lib/game-data-reconcile";

function level(partial: Partial<ReconcileMonsterSpellLevel> & { id: number; spellId: number }): ReconcileMonsterSpellLevel {
    return {
        grade: 1,
        apCost: 2,
        minRange: 1,
        range: 6,
        criticalHitProbability: 5,
        maxCastPerTurn: 2,
        maxCastPerTarget: 1,
        maxGlobalCastPerTurn: 0,
        maxGlobalCastPerTarget: 0,
        minCastInterval: 0,
        mFlags: 580,
        effects: [],
        criticalEffect: [],
        ...partial,
    };
}

function makeContext(overrides: Partial<ReconcileMonsterBuildContext> = {}): ReconcileMonsterBuildContext {
    const spellLevels = new Map<number, ReconcileMonsterSpellLevel>();
    const addLevel = (row: ReconcileMonsterSpellLevel) => spellLevels.set(row.id, row);
    addLevel(
        level({
            id: 1256,
            spellId: 252,
            apCost: 2,
            range: 6,
            mFlags: 580,
            effects: [
                {
                    effect_id: 108,
                    dice_num: 51,
                    dice_side: 75,
                    value: 0,
                    duration: 0,
                    effect_element: 2,
                    zone_descr: { shape: 80, param1: 1, param2: 0 },
                },
            ],
        }),
    );
    addLevel(
        level({
            id: 19061,
            spellId: 2927,
            apCost: 4,
            range: 1,
            criticalHitProbability: 10,
            mFlags: 512,
            effects: [
                { effect_id: 99, dice_num: 31, dice_side: 46, value: 0, duration: 0, effect_element: 2 },
                { effect_id: 94, dice_num: 31, dice_side: 46, value: 0, duration: 0, effect_element: 2 },
            ],
            criticalEffect: [{ effect_id: 99, dice_num: 50, dice_side: 70, value: 0, duration: 0, effect_element: 2 }],
        }),
    );
    addLevel(
        level({
            id: 999,
            spellId: 500,
            grade: 1,
            apCost: 1,
            range: 0,
            mFlags: 516,
            effects: [],
        }),
    );
    const spellLevelsBySpell = new Map<number, ReconcileMonsterSpellLevel[]>();
    for (const row of spellLevels.values()) {
        const list = spellLevelsBySpell.get(row.spellId) ?? [];
        list.push(row);
        spellLevelsBySpell.set(row.spellId, list);
    }
    return {
        races: new Map([[9, { name: "Bouftous", superRaceId: 2 }]]),
        superRaceNames: new Map([[2, "Créatures d'Astrub"]]),
        subareaNames: new Map([[82, "Cour du Bouftou Royal"]]),
        effectDefinitions: new Map([
            [108, { description: "#1{{~1~2 à }}#2 soins Feu", elementId: 2 }],
            [99, { description: "#1{{~1~2 à }}#2 dommages Feu", elementId: 2 }],
            [94, { description: "#1{{~1~2 à }}#2 vol Feu", elementId: 2 }],
            [5, { description: "Repousse de #1 case{{~ps}}", elementId: -1 }],
            [950, { description: "État #3", elementId: -1 }],
            [951, { description: "Enlève l'état #3", elementId: -1 }],
            [4, { description: "Téléporte sur la case ciblée", elementId: -1 }],
        ]),
        spells: new Map([
            [252, { id: 252, name: "Guérison Bouftou", description: "", iconId: 15553 }],
            [2927, { id: 2927, name: "Morsure du Bouftou Royal", description: "Bouftou Royal", iconId: 15553 }],
            [500, { id: 500, name: "Armure", description: "Protège.", iconId: 555 }],
        ]),
        spellLevels,
        spellLevelsBySpell,
        spellStateNames: new Map([[950, "Peur"]]),
        ...overrides,
    };
}

function grade(partial: Record<string, unknown> = {}) {
    return {
        grade: 1,
        level: 30,
        life_points: 610,
        action_points: 7,
        movement_points: 5,
        wisdom: 120,
        strength: 120,
        intelligence: 120,
        chance: 120,
        agility: 120,
        tackle_bonus: 10,
        tackle_evade: 10,
        pa_lost_dodge: 7,
        mp_lost_dodge: 15,
        initiative: 880,
        xp: 8600,
        reduction_neutral: 35,
        reduction_earth: 20,
        reduction_fire: 20,
        reduction_water: 25,
        reduction_air: 5,
        starting_spell_id: 0,
        ...partial,
    };
}

function monsterRecord(partial: Record<string, unknown> = {}) {
    return {
        id: 147,
        name: "Bouftou Royal",
        race: 9,
        subareas: [82],
        aggressive_zone_size: 3,
        aggressive_level_diff: 50,
        spells: [252, 2927],
        spell_grades: ["1,30;1,30", "1,30;1,30"],
        drops: [
            {
                object_id: 10917,
                object_name: "Petite caisse de cadeaux",
                percent_drops_for_grades: [100, 100, 100, 100, 100],
                min_drop_percentage: 100,
                max_drop_percentage: 100,
            },
            {
                object_id: 886,
                object_name: "Cachet",
                percent_drops_for_grades: [53, 53, 53, 53, 53],
                min_drop_percentage: 53,
                max_drop_percentage: 53,
            },
        ],
        grades: [grade(), grade({ grade: 2, life_points: 690, xp: 10000 })],
        ...partial,
    };
}

describe("formatClientSpellEffect", () => {
    it("formate les plages, les valeurs uniques, les pluriels et les états", () => {
        expect(
            formatClientSpellEffect("#1{{~1~2 à }}#2 soins Feu", { dice_num: 51, dice_side: 75, value: 0 }),
        ).toBe("51 à 75 soins Feu");
        expect(
            formatClientSpellEffect("#1{{~1~2 à }}#2 soins Feu", { dice_num: 51, dice_side: 51, value: 0 }),
        ).toBe("51 soins Feu");
        expect(formatClientSpellEffect("Repousse de #1 case{{~ps}}", { dice_num: 1, dice_side: 0, value: 0 })).toBe(
            "Repousse de 1 case",
        );
        expect(formatClientSpellEffect("Repousse de #1 case{{~ps}}", { dice_num: 2, dice_side: 0, value: 0 })).toBe(
            "Repousse de 2 cases",
        );
        expect(
            formatClientSpellEffect("-#1{{~1~2 à -}}#2 PA", { dice_num: 3, dice_side: 0, value: 0 }),
        ).toBe("-3 PA");
        expect(
            formatClientSpellEffect(
                "État #3",
                { dice_num: 0, dice_side: 0, value: 950 },
                new Map([[950, "Peur"]]),
            ),
        ).toBe("État Peur");
        expect(formatClientSpellEffect("Téléporte sur la case ciblée", {})).toBe("Téléporte sur la case ciblée");
        expect(formatClientSpellEffect("", {})).toBe("");
    });
});

describe("buildMonsterFromSnapshot", () => {
    it("mappe identité, paliers, résistances, sorts, butins et sous-zones", () => {
        const built = buildMonsterFromSnapshot(monsterRecord(), makeContext());
        expect(built.ok).toBe(true);
        if (!built.ok) return;
        const { stat, summary } = built;
        expect(stat).toMatchObject({
            id: 147,
            name: "Bouftou Royal",
            source: "client",
            imageUrl: "/api/assets-dofus/monsters/147",
            familyId: 9,
            dropsUnavailable: false,
            spellsVersion: 5,
            encyclo: {
                raceId: 9,
                subareaIds: [82],
                aggressiveZoneSize: 3,
                aggressiveLevelDiff: 50,
                isBoss: null,
                names: {
                    raceName: "Bouftous",
                    superRaceName: "Créatures d'Astrub",
                    zoneName: "Cour du Bouftou Royal",
                },
            },
        });
        expect(summary).toEqual({
            id: 147,
            name: "Bouftou Royal",
            raceId: 9,
            raceName: "Bouftous",
            superRaceId: 2,
            superRaceName: "Créatures d'Astrub",
            level: 30,
            imageUrl: "/api/assets-dofus/monsters/147",
        });
        expect(stat.grades).toHaveLength(2);
        expect(stat.grades[0]).toMatchObject({
            grade: 1,
            level: 30,
            lifePoints: 610,
            actionPoints: 7,
            movementPoints: 5,
            resists: { neutral: 35, earth: 20, fire: 20, water: 25, air: 5 },
            carac: { wisdom: 120, strength: 120, intelligence: 120, chance: 120, agility: 120, paDodge: 19, pmDodge: 27, gradeXp: 8600 },
            tackle: 22,
            evade: 22,
            apRemoval: 12,
            mpRemoval: 12,
            apDodge: 19,
            mpDodge: 27,
            initiative: 880,
        });
        expect(stat.drops).toEqual([
            {
                objectId: 10917,
                name: "Petite caisse de cadeaux",
                nameEn: null,
                imageUrl: "/api/assets-dofus/items/10917",
                percent: 100,
                percentByGrade: [100, 100, 100, 100, 100],
            },
            {
                objectId: 886,
                name: "Cachet",
                nameEn: null,
                imageUrl: "/api/assets-dofus/items/886",
                percent: 53,
                percentByGrade: [53, 53, 53, 53, 53],
            },
        ]);
        expect(stat.spells.map((spell) => spell.id)).toEqual([252, 2927]);
        const heal = stat.spells[0];
        expect(heal).toMatchObject({
            id: 252,
            name: "Guérison Bouftou",
            apCost: 2,
            minRange: 1,
            range: 6,
            castTestLos: true,
            castInLine: false,
            castInDiagonal: false,
            criticalHitProbability: 5,
            maxCastPerTurn: 2,
            maxCastPerTarget: 1,
            effects: ["51 à 75 soins Feu"],
            criticalEffects: [],
            hasCriticalEffects: false,
            unityIconId: 15553,
            imageUrl: "/api/assets-dofus/spells/sort_15553",
            zone: { shape: "Point", size: 1, range: 0 },
        });
        expect(heal.effectDetails[0]).toMatchObject({
            label: "51 à 75 soins Feu",
            duration: null,
            damage: null,
            pushDistance: null,
        });
        const bite = stat.spells[1];
        expect(bite).toMatchObject({
            id: 2927,
            apCost: 4,
            range: 1,
            castTestLos: false,
            criticalChance: 10,
            effects: ["31 à 46 dommages Feu", "31 à 46 vol Feu"],
            criticalEffects: ["50 à 70 dommages Feu"],
            hasCriticalEffects: true,
        });
        // Dégâts du dernier palier (Intelligence 120 ⇒ ×2,2) : 31×2,2=68, 46×2,2=101.
        expect(bite.effectDetails[0].damage).toEqual({ element: "feu", min: 68, max: 101 });
        expect(bite.effectDetails[1].damage).toEqual({ element: "feu", min: 68, max: 101 });
    });

    it("résout le passif et l'ajoute en tête des sorts sans doublon", () => {
        const built = buildMonsterFromSnapshot(
            monsterRecord({
                id: 200,
                name: "Gardien",
                spells: [],
                spell_grades: [],
                starting_spell_id: undefined,
                grades: [grade({ starting_spell_id: 999 })],
                drops: [],
            }),
            makeContext(),
        );
        expect(built.ok).toBe(true);
        if (!built.ok) return;
        expect(built.stat.passive).toMatchObject({
            spellId: 500,
            name: "Armure",
            description: "Protège.",
            iconId: 555,
            effects: [],
            apCost: 1,
            range: 0,
            minRange: 1,
        });
        expect(built.stat.spells.map((spell) => spell.id)).toEqual([500]);
        expect(built.stat.dropsUnavailable).toBe(true);
    });

    it("lit les bonus camelCase, laisse Puissance à null et plafonne les butins à 120", () => {
        const drops = Array.from({ length: 130 }, (_, index) => ({
            object_id: 1000 + index,
            object_name: `Butin ${index}`,
            percent_drops_for_grades: [1, 1, 1, 1, 1],
        }));
        const built = buildMonsterFromSnapshot(
            monsterRecord({
                id: 201,
                name: "Bonus camelCase",
                spells: [],
                spell_grades: [],
                drops,
                grades: [
                    grade({
                        tackle_bonus: undefined,
                        tackle_evade: undefined,
                        pa_lost_dodge: undefined,
                        mp_lost_dodge: undefined,
                        bonus_characteristics: {
                            tackleBonus: 10,
                            tackleEvade: 8,
                            paLostDodge: 7,
                            mpLostDodge: 15,
                        },
                    }),
                ],
            }),
            makeContext(),
        );
        expect(built.ok).toBe(true);
        if (!built.ok) return;
        expect(built.stat.grades[0]).toMatchObject({
            tackle: 22,
            evade: 20,
            apDodge: 19,
            mpDodge: 27,
            power: null,
        });
        expect(built.stat.drops).toHaveLength(120);
        expect(built.stat.drops[119].objectId).toBe(1119);
    });

    it("fusionne les drops globaux (snake_case) dédupliqués par object_id, comme DofusDB", () => {
        const globalDrops = [
            {
                object_id: 26870,
                object_name: "Fragment d'anomalie",
                min_percent_drop: 5,
                max_percent_drop: 5,
                percent_drops_for_grades: [5],
            },
            {
                object_id: 26870,
                object_name: "Fragment d'anomalie (doublon)",
                min_percent_drop: 5,
                max_percent_drop: 5,
                percent_drops_for_grades: [5],
            },
            {
                object_id: 5001,
                object_name: "Griffe de Gargandyas",
                min_percent_drop: 2,
                max_percent_drop: 10,
                percent_drops_for_grades: [],
            },
        ];
        const built = buildMonsterFromSnapshot(
            monsterRecord({
                id: 8062,
                name: "Gargandyas",
                spells: [],
                spell_grades: [],
                drops: [],
                global_drops: globalDrops,
            }),
            makeContext(),
        );
        expect(built.ok).toBe(true);
        if (!built.ok) return;
        expect(built.stat.dropsUnavailable).toBe(false);
        expect(built.stat.drops.map((d) => d.objectId)).toEqual([26870, 5001]);
        // Première occurrence conservée, taux snake_case lus, grille 5 rangs complétée par le minimum.
        expect(built.stat.drops[0]).toMatchObject({
            name: "Fragment d'anomalie",
            percent: 5,
            percentByGrade: [5, 5, 5, 5, 5],
        });
        expect(built.stat.drops[1]).toMatchObject({
            name: "Griffe de Gargandyas",
            percent: 2,
            percentByGrade: [2, 2, 2, 2, 2],
        });
    });

    it("ajoute les drops globaux APRÈS les drops spécifiques, sans dédupliquer entre les deux", () => {
        const built = buildMonsterFromSnapshot(
            monsterRecord({
                id: 8427,
                name: "Zuhul le Gardien",
                spells: [],
                spell_grades: [],
                drops: [
                    {
                        object_id: 35033,
                        object_name: "Flamme sombre",
                        percent_drops_for_grades: [100],
                        min_drop_percentage: 100,
                        max_drop_percentage: 100,
                    },
                ],
                global_drops: [
                    { object_id: 35033, object_name: "Flamme sombre (globale)", min_percent_drop: 5, percent_drops_for_grades: [5] },
                    { object_id: 26870, object_name: "Fragment d'anomalie", min_percent_drop: 5, percent_drops_for_grades: [5] },
                    { object_id: 26870, object_name: "Fragment d'anomalie bis", min_percent_drop: 5, percent_drops_for_grades: [5] },
                ],
            }),
            makeContext(),
        );
        expect(built.ok).toBe(true);
        if (!built.ok) return;
        expect(built.stat.drops.map((d) => d.name)).toEqual([
            "Flamme sombre",
            "Flamme sombre (globale)",
            "Fragment d'anomalie",
        ]);
    });

    it("refuse un monstre sans id, sans nom ou sans palier", () => {
        expect(buildMonsterFromSnapshot({ id: 0, name: "X" }, makeContext())).toMatchObject({ ok: false, reason: "id invalide" });
        expect(buildMonsterFromSnapshot({ id: 1, name: " " }, makeContext())).toMatchObject({ ok: false, reason: "nom absent" });
        expect(buildMonsterFromSnapshot({ id: 1, name: "X", grades: [] }, makeContext())).toMatchObject({
            ok: false,
            reason: "grades absents",
        });
    });
});
