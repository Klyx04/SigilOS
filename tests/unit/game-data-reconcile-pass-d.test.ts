/**
 * Passe D — réconciliation objets & recettes depuis le snapshot client.
 * Vérifie le plan dry-run, l'application (création/mise à jour), le journal, l'absence de
 * suppression et la préservation des champs non exposés par le client (conditions, flags).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { buildSnapshotDatasetFilePath } from "@/lib/game-data-reconcile";
import { runGameDataReconciliation } from "@/server/game-data-reconcile";

const SHA = "a".repeat(64);
const VERSION = "3.8.4.9";

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        gameDataSnapshot: { findMany: vi.fn() },
        gameDataChangeLog: { createMany: vi.fn() },
        gameItem: {
            findMany: vi.fn(),
            count: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
            deleteMany: vi.fn(),
        },
    },
}));

let tmpDir = "";

function writeDataset(name: string, records: unknown[]) {
    const file = buildSnapshotDatasetFilePath(tmpDir, VERSION, SHA, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, gzipSync(Buffer.from(records.map((record) => JSON.stringify(record)).join("\n") + "\n", "utf8")));
}

const EXISTING_ROW = {
    id: "row_10",
    ankamaId: 10,
    name: "Sceau",
    level: 13,
    description: null,
    typeId: 10,
    typeName: "Ceinture",
    category: "equipment",
    hasRecipe: false,
    recipe: null,
    realWeight: 1,
    priceNpc: 1,
    itemSetId: 1107,
    itemSetName: "Panoplie",
    superTypeId: 4,
    superTypeName: "Équipement",
    effects: [{ effectId: 125, characteristic: 11, diceNum: 15, diceSide: 0, value: 0, category: 2, elementId: null }],
    criterions: null,
    isDeprecated: false,
};

function setupSnapshot() {
    writeDataset("item_types", [{ id: 10, name: "Ceinture", super_type_id: 4 }]);
    writeDataset("item_sets", [{ id: 1107, name: "Panoplie", items: [10, 12] }]);
    writeDataset("effects", [{ id: 125, characteristic: 11, category: 2 }]);
    writeDataset("recipes", [
        {
            result_id: 10,
            result_name: "Sceau",
            result_level: 13,
            job_id: 1,
            ingredients: [{ id: 303, name: "Bois de Frêne", quantity: 3 }],
            quantities: [3],
        },
    ]);
    writeDataset("items", [
        {
            id: 10,
            name: "Sceau",
            level: 13,
            description: "Un sceau.",
            type_id: 10,
            item_set_id: 1107,
            price: 110,
            real_weight: 1,
            criterions: "",
            effects: [{ effect_id: 125, dice_num: 15, dice_side: 0, value: 0 }],
        },
        {
            id: 11,
            name: "Nouveau",
            level: 1,
            type_id: 10,
            item_set_id: -1,
            price: 0,
            real_weight: 0,
            effects: [],
        },
    ]);
}

beforeEach(() => {
    vi.clearAllMocks();
    tmpDir = mkdtempSync(`${tmpdir()}/sigilos-reconcile-d-`);
    setupSnapshot();
    mockDb.gameDataSnapshot.findMany.mockResolvedValue([
        {
            id: "snap_release",
            clientVersion: VERSION,
            environment: "release",
            snapshotSha256: SHA,
            completedAt: new Date("2026-12-24T00:00:00Z"),
        },
    ]);
    mockDb.gameItem.count.mockResolvedValue(2);
    mockDb.gameItem.findMany.mockImplementation(
        async (args: { distinct?: string[]; where?: { ankamaId?: { in?: number[] } } }) => {
            if (Array.isArray(args?.distinct) && args.distinct.includes("superTypeId")) {
                return [{ superTypeId: 4, superTypeName: "Équipement" }];
            }
            const ids: number[] = args?.where?.ankamaId?.in ?? [];
            return ids.includes(10) ? [EXISTING_ROW] : [];
        },
    );
});

afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
});

describe("runPassD — objets & recettes", () => {
    it("dry-run : chiffre le plan (1 création, 1 divergence) sans aucune écriture", async () => {
        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "d",
            apply: false,
        });
        expect(report.apply).toBe(false);
        expect(report.passes).toEqual([{ pass: "d", created: 1, updated: 1, skipped: 0, ignoredEffects: 0 }]);
        expect(mockDb.gameItem.create).not.toHaveBeenCalled();
        expect(mockDb.gameItem.update).not.toHaveBeenCalled();
        expect(mockDb.gameDataChangeLog.createMany).not.toHaveBeenCalled();
        expect(mockDb.gameItem.delete).not.toHaveBeenCalled();
        expect(mockDb.gameItem.deleteMany).not.toHaveBeenCalled();
    });

    it("apply : crée l'objet absent, met à jour le divergent, journalise et préserve conditions/flags", async () => {
        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "d",
            apply: true,
        });
        expect(report.passes).toEqual([{ pass: "d", created: 1, updated: 1, skipped: 0, ignoredEffects: 0 }]);
        expect(mockDb.gameItem.create).toHaveBeenCalledTimes(1);
        const createArg = mockDb.gameItem.create.mock.calls[0][0];
        expect(createArg.data).toMatchObject({
            ankamaId: 11,
            name: "Nouveau",
            level: 1,
            typeId: 10,
            typeName: "Ceinture",
            superTypeId: 4,
            category: "equipment",
            hasRecipe: false,
            isDeprecated: false,
        });
        expect(createArg.data).not.toHaveProperty("recipe");

        expect(mockDb.gameItem.update).toHaveBeenCalledTimes(1);
        const updateArg = mockDb.gameItem.update.mock.calls[0][0];
        expect(updateArg.where).toEqual({ ankamaId: 10 });
        expect(updateArg.data).toMatchObject({
            name: "Sceau",
            description: "Un sceau.",
            priceNpc: 110,
            hasRecipe: true,
            recipe: {
                job: { id: 1 },
                resultLevel: 13,
                ingredients: [{ id: 303, name: { fr: "Bois de Frêne" } }],
                quantities: [3],
            },
            effects: [{ effectId: 125, characteristic: 11, diceNum: 15, diceSide: 0, value: 0, category: 2, elementId: null }],
        });
        // Champs non exposés par le client : jamais écrasés.
        expect(updateArg.data).not.toHaveProperty("conditions");
        expect(updateArg.data).not.toHaveProperty("twoHanded");
        expect(updateArg.data).not.toHaveProperty("isLegendary");
        expect(updateArg.data).not.toHaveProperty("isSaleable");
        expect(updateArg.data).not.toHaveProperty("iconUrl");

        expect(mockDb.gameDataChangeLog.createMany).toHaveBeenCalled();
        const journalEntries = mockDb.gameDataChangeLog.createMany.mock.calls.flatMap((call) => call[0].data);
        expect(journalEntries).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ dataset: "items", entityType: "item", entityId: "11", changeType: "NEW" }),
                expect.objectContaining({ dataset: "items", entityType: "item", entityId: "10", changeType: "MODIFIED" }),
            ]),
        );
        expect(mockDb.gameItem.delete).not.toHaveBeenCalled();
        expect(mockDb.gameItem.deleteMany).not.toHaveBeenCalled();
    });

    it("préserve criterions (champ absent du snapshot) et itemSetName non résolu", async () => {
        writeDataset("item_types", [{ id: 10, name: "Ceinture", super_type_id: 4 }]);
        writeDataset("item_sets", []); // nom de panoplie introuvable
        writeDataset("recipes", []);
        writeDataset("items", [
            {
                id: 10,
                name: "Sceau",
                level: 13,
                description: "Un sceau.",
                type_id: 10,
                item_set_id: 1107,
                price: 2,
                real_weight: 1,
                effects: [{ effect_id: 125, dice_num: 15, dice_side: 0, value: 0 }],
            },
        ]);
        const existing = {
            ...EXISTING_ROW,
            description: "Un sceau.",
            criterions: "CI>10",
            recipe: null,
            hasRecipe: false,
        };
        mockDb.gameItem.count.mockResolvedValue(1);
        mockDb.gameItem.findMany.mockImplementation(
            async (args: { distinct?: string[]; where?: { ankamaId?: { in?: number[] } } }) => {
                if (Array.isArray(args?.distinct) && args.distinct.includes("superTypeId")) {
                    return [{ superTypeId: 4, superTypeName: "Équipement" }];
                }
                const ids: number[] = args?.where?.ankamaId?.in ?? [];
                return ids.includes(10) ? [existing] : [];
            },
        );

        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "d",
            apply: true,
        });
        expect(report.passes[0]).toMatchObject({ updated: 1 });
        const updateArg = mockDb.gameItem.update.mock.calls[0][0];
        expect(updateArg.data).not.toHaveProperty("criterions");
        expect(updateArg.data).not.toHaveProperty("itemSetName");
        expect(updateArg.data).toMatchObject({ itemSetId: 1107, hasRecipe: false });
    });

    it("refuse explicitement un snapshot sans dataset recettes", async () => {
        rmSync(buildSnapshotDatasetFilePath(tmpDir, VERSION, SHA, "recipes"));
        await expect(
            runGameDataReconciliation({ db: mockDb as never, baseDir: tmpDir, pass: "d", apply: false }),
        ).rejects.toThrow(/Dataset recipes absent du snapshot/);
    });
});
