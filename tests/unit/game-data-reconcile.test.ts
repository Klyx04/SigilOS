/**
 * Lot 2 bis phase 2 — adaptateurs purs snapshot client → base (réconciliation) :
 * caractéristiques, effets, panoplies (paliers normalisés), quêtes, chemins bornés.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    buildCharacteristicFromSnapshot,
    buildEffectFromSnapshot,
    buildItemFromSnapshot,
    buildItemSetFromSnapshot,
    buildQuestFromSnapshot,
    buildRecipeFromSnapshot,
    buildSnapshotDatasetFilePath,
    itemSetTiersEqual,
    storedRecipeComparable,
} from "@/lib/game-data-reconcile";

const SHA = "a".repeat(64);

describe("buildCharacteristicFromSnapshot", () => {
    it("mappe id, nom, keyword et asset ; ignore les ids techniques <= 0", () => {
        expect(
            buildCharacteristicFromSnapshot({ id: 11, name: "Vitalité", keyword: "vitality", asset: "tx_vitality" }),
        ).toEqual({ id: 11, name: "Vitalité", keyword: "vitality", iconKey: "tx_vitality" });
        expect(buildCharacteristicFromSnapshot({ id: 0, name: "Points de vie" })).toBeNull();
        expect(buildCharacteristicFromSnapshot({ id: -1, name: "Inconnue" })).toBeNull();
        expect(buildCharacteristicFromSnapshot({ id: 99 })).toEqual({
            id: 99,
            name: "Caractéristique 99",
            keyword: null,
            iconKey: null,
        });
    });
});

describe("buildEffectFromSnapshot", () => {
    const names = new Map<number, string>([
        [10, "Force"],
        [11, "Vitalité"],
    ]);

    it("prend le nom de la caractéristique puis du gabarit nettoyé, avec signe et pourcentage", () => {
        expect(
            buildEffectFromSnapshot(
                {
                    id: 125,
                    description: "#1{{~1~2 à }}#2 Vitalité",
                    characteristic: 11,
                    is_in_percent: 0,
                    category: 2,
                    characteristic_operator: "+",
                    icon_id: 12,
                },
                names,
            ),
        ).toEqual({
            id: 125,
            name: "Vitalité",
            characteristic: 11,
            isInPercent: false,
            category: 2,
            iconKey: "12",
            characteristicOperator: "+",
            isNegativeValue: false,
        });
        const fallback = buildEffectFromSnapshot(
            {
                id: 500,
                description: "-#1{{~1~2 à }}#2 Esquive PA",
                characteristic: 0,
                is_in_percent: 1,
                characteristic_operator: "-",
            },
            names,
        );
        expect(fallback).toMatchObject({
            name: "Esquive PA",
            isInPercent: true,
            characteristicOperator: "-",
            isNegativeValue: true,
            iconKey: null,
        });
        expect(buildEffectFromSnapshot({ id: 0 }, names)).toBeNull();
    });
});

describe("buildItemSetFromSnapshot", () => {
    const effectCharacteristics = new Map<number, number | null>([
        [125, 11],
        [724, 0],
    ]);

    it("normalise les paliers client (index+1), filtre les métadonnées et calcule un hash stable", () => {
        const record = {
            id: 1107,
            name: "Panoplie des Charbosaures",
            items: [34719, 34720, 34720, 34721],
            effects: [
                [],
                [
                    { effect_id: 125, dice_num: 15, dice_side: 0, value: 0 },
                    { effect_id: 724, dice_num: 5, dice_side: 0, value: 0 },
                ],
                [{ effect_id: 125, dice_num: 25, dice_side: 0, value: 0 }],
            ],
        };
        const built = buildItemSetFromSnapshot(record, effectCharacteristics);
        expect(built.ok).toBe(true);
        if (!built.ok) return;
        expect(built.set).toMatchObject({
            id: 1107,
            name: "Panoplie des Charbosaures",
            itemCount: 3,
            itemsIds: [34719, 34720, 34721],
            tiers: [
                { count: 2, effects: [{ code: "vi", value: 15, effectId: 125 }] },
                { count: 3, effects: [{ code: "vi", value: 25, effectId: 125 }] },
            ],
        });
        expect(built.set.dataHash).toMatch(/^[a-f0-9]{32}$/);
        expect(itemSetTiersEqual(built.set.tiers, built.set.tiers)).toBe(true);
    });

    it("refuse une panoplie sans pièce mais ignore et signale un effet non mappable", () => {
        expect(
            buildItemSetFromSnapshot({ id: 1, name: "Vide", items: [], effects: [] }, effectCharacteristics),
        ).toMatchObject({ ok: false, reason: "aucune pièce" });
        const unknown = buildItemSetFromSnapshot(
            {
                id: 2,
                name: "Inconnue",
                items: [10],
                effects: [
                    [],
                    [
                        { effect_id: 125, dice_num: 15, dice_side: 0, value: 0 },
                        { effect_id: 9999, dice_num: 3, dice_side: 0, value: 0 },
                    ],
                ],
            },
            effectCharacteristics,
        );
        expect(unknown.ok).toBe(true);
        if (!unknown.ok) return;
        expect(unknown.set.tiers).toEqual([
            { count: 2, effects: [{ code: "vi", value: 15, effectId: 125 }] },
        ]);
        expect(unknown.ignored).toEqual([{ effectId: 9999, characteristic: null }]);
    });
});

describe("buildQuestFromSnapshot", () => {
    it("mappe id, nom, niveaux et catégorie depuis le référentiel client", () => {
        const categories = new Map<number, string>([[7, "Île des Wabbits"]]);
        expect(
            buildQuestFromSnapshot(
                { id: 18, name: "Wogew l'hewmite", level_min: 70, level_max: 70, category_id: 7 },
                categories,
            ),
        ).toEqual({
            dofusDbId: 18,
            name: "Wogew l'hewmite",
            levelMin: 70,
            levelMax: 70,
            category: "Île des Wabbits",
        });
        expect(buildQuestFromSnapshot({ id: 19, name: " ", level_min: 1 }, categories)).toBeNull();
        expect(buildQuestFromSnapshot({ id: 0, name: "Zéro" }, categories)).toBeNull();
    });
});

describe("buildRecipeFromSnapshot", () => {
    it("mappe une recette client vers la forme persistée attendue par l'encyclopédie", () => {
        const recipe = buildRecipeFromSnapshot({
            result_id: 34737,
            result_name: "Sari de Guira",
            result_level: 200,
            job_id: 15,
            ingredients: [
                { id: 34719, name: "Sari des Charbosaures", quantity: 20 },
                { id: 34878, name: "Queue de Charbosaure", quantity: 80 },
            ],
            quantities: [20, 80],
        });
        expect(recipe).not.toBeNull();
        if (!recipe) return;
        expect(recipe).toMatchObject({
            resultId: 34737,
            resultName: "Sari de Guira",
            resultLevel: 200,
            stored: {
                job: { id: 15 },
                resultLevel: 200,
                ingredients: [
                    { id: 34719, name: { fr: "Sari des Charbosaures" } },
                    { id: 34878, name: { fr: "Queue de Charbosaure" } },
                ],
                quantities: [20, 80],
            },
        });
        // Signature neutre sur l'ordre des ingrédients et le job.
        const reordered = buildRecipeFromSnapshot({
            result_id: 34737,
            result_level: 200,
            ingredients: [
                { id: 34878, name: "Queue de Charbosaure", quantity: 80 },
                { id: 34719, name: "Sari des Charbosaures", quantity: 20 },
            ],
        });
        expect(reordered).not.toBeNull();
        if (!reordered) return;
        expect(storedRecipeComparable(recipe.stored)).toBe(storedRecipeComparable(reordered.stored));
    });

    it("refuse une recette sans résultat ou sans ingrédient valide", () => {
        expect(buildRecipeFromSnapshot({ result_id: 0, ingredients: [{ id: 1, quantity: 1 }] })).toBeNull();
        expect(buildRecipeFromSnapshot({ result_id: 10, ingredients: [] })).toBeNull();
        expect(buildRecipeFromSnapshot({ result_id: 10, ingredients: [{ id: 0, quantity: 1 }] })).toBeNull();
    });
});

describe("buildItemFromSnapshot", () => {
    const context = {
        types: new Map([[10, { name: "Ceinture", superTypeId: 4 }]]),
        setNames: new Map([[1107, "Panoplie des Charbosaures"]]),
        effectDefinitions: new Map<number, { characteristic: number | null; category: number | null }>([
            [125, { characteristic: 11, category: 2 }],
            [213, { characteristic: 33, category: 2 }],
        ]),
        superTypeNames: new Map([[4, "Équipement"]]),
        recipe: buildRecipeFromSnapshot({
            result_id: 34719,
            result_level: 11,
            job_id: 1,
            ingredients: [{ id: 303, name: "Bois de Frêne", quantity: 3 }],
            quantities: [3],
        }),
    };

    it("mappe un objet client complet (effets enrichis, nativeEffects, panoplie, recette, hash)", () => {
        const built = buildItemFromSnapshot(
            {
                id: 34719,
                name: "Sari des Charbosaures",
                level: 11,
                description: "  Les Charbosaures sont des créatures…  ",
                type_id: 10,
                item_set_id: 1107,
                price: 1,
                real_weight: 1,
                criterions: "  ",
                effects: [
                    { effect_id: 125, dice_num: 11, dice_side: 15, value: 0 },
                    { effect_id: 213, dice_num: 3, dice_side: 0, value: 0 },
                ],
            },
            context,
        );
        expect(built.ok).toBe(true);
        if (!built.ok) return;
        expect(built.item).toMatchObject({
            ankamaId: 34719,
            name: "Sari des Charbosaures",
            level: 11,
            description: "Les Charbosaures sont des créatures…",
            typeId: 10,
            typeName: "Ceinture",
            superTypeId: 4,
            superTypeName: "Équipement",
            category: "equipment",
            itemSetId: 1107,
            itemSetName: "Panoplie des Charbosaures",
            realWeight: 1,
            priceNpc: 1,
            hasRecipe: true,
            criterions: null,
            effects: [
                { effectId: 125, characteristic: 11, diceNum: 11, diceSide: 15, value: 0, category: 2, elementId: null },
                { effectId: 213, characteristic: 33, diceNum: 3, diceSide: 0, value: 0, category: 2, elementId: null },
            ],
            recipe: {
                job: { id: 1 },
                resultLevel: 11,
                ingredients: [{ id: 303, name: { fr: "Bois de Frêne" } }],
                quantities: [3],
            },
        });
        expect(built.item.nativeEffects).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ effectId: 125, characteristic: 11, from: 11, to: 15 }),
            ]),
        );
        expect(built.item.dataHash).toMatch(/^[a-f0-9]{32}$/);
    });

    it("normalise niveau 0 → 1, déduit les catégories et refuse id/nom invalides", () => {
        const built = buildItemFromSnapshot(
            {
                id: 20,
                name: "Bois de Frêne",
                level: 0,
                type_id: 999,
                item_set_id: -1,
                effects: [],
            },
            { ...context, recipe: null },
        );
        expect(built.ok).toBe(true);
        if (!built.ok) return;
        expect(built.item).toMatchObject({
            level: 1,
            typeName: "Item",
            superTypeId: null,
            category: "resources",
            itemSetId: null,
            itemSetName: null,
            hasRecipe: false,
            recipe: null,
            effects: [],
            nativeEffects: null,
        });
        expect(buildItemFromSnapshot({ id: 0, name: "Zéro" }, context)).toMatchObject({ ok: false, reason: "id invalide" });
        expect(buildItemFromSnapshot({ id: 5, name: " " }, context)).toMatchObject({ ok: false, reason: "nom absent" });
    });
});

describe("scripts/reconcile-game-data.ts + cœur serveur — garde-fous", () => {
    const script = readFileSync("scripts/reconcile-game-data.ts", "utf8");
    const runner = readFileSync("src/server/game-data-reconcile.ts", "utf8");

    it("le script est dry-run par défaut et délègue au cœur partagé", () => {
        expect(script).toContain('const APPLY = ARGS.includes("--apply")');
        expect(script).toContain("runGameDataReconciliation");
        expect(script).not.toMatch(/\.delete(?:Many)?\(/);
        expect(script).not.toMatch(/\bTRUNCATE\b/i);
    });

    it("le cœur journalise dans GameDataChangeLog, utilise un verrou et ne supprime jamais", () => {
        expect(runner).toContain("gameDataChangeLog.createMany");
        expect(runner).toContain("acquireReconcileLock");
        expect(runner).not.toMatch(/\.delete(?:Many)?\(/);
        expect(runner).not.toMatch(/\bTRUNCATE\b/i);
        expect(runner).toContain("skipDuplicates: true");
    });
});

describe("buildSnapshotDatasetFilePath", () => {
    it("construit un chemin borné et refuse les entrées hors allowlist", () => {
        const file = buildSnapshotDatasetFilePath("/app", "3.8.4.9", SHA, "items");
        expect(file).toContain("private_uploads");
        expect(file).toContain("3.8.4.9");
        expect(file).toContain(SHA.slice(0, 12));
        expect(file).toContain("items.ndjson.gz");
        expect(file.replace(/\\/g, "/")).toContain("/datasets/items.ndjson.gz");
        expect(() => buildSnapshotDatasetFilePath("/app", "../3.8.4.9", SHA, "items")).toThrow();
        expect(() => buildSnapshotDatasetFilePath("/app", "3.8.4.9", "abc", "items")).toThrow();
        expect(() => buildSnapshotDatasetFilePath("/app", "3.8.4.9", SHA, "../items")).toThrow();
    });
});
