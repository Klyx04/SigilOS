/**
 * Lot 2 bis phase 2 — adaptateurs purs snapshot client → base (réconciliation) :
 * caractéristiques, effets, panoplies (paliers normalisés), quêtes, chemins bornés.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    buildCharacteristicFromSnapshot,
    buildEffectFromSnapshot,
    buildItemSetFromSnapshot,
    buildQuestFromSnapshot,
    buildSnapshotDatasetFilePath,
    itemSetTiersEqual,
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
