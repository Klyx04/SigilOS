/**
 * Lot 2 bis — audit d'obsolescence base ↔ snapshot client (lecture seule) :
 * sélection du snapshot stable de référence, comptage manquants/orphelins/divergents par
 * famille, échantillons bornés, rapport JSON relu/validé.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { gzipSync } from "zlib";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { clientSnapshotDatasetPath } from "@/server/game-data-snapshot-storage";

const { mockDb } = vi.hoisted(() => {
    const model = () => ({
        findMany: vi.fn(),
        aggregate: vi.fn(),
        findUnique: vi.fn(),
        count: vi.fn(),
    });
    return {
        mockDb: {
            gameDataSnapshot: model(),
            gameItem: model(),
            gameItemSet: model(),
            gameEffect: model(),
            gameCharacteristic: model(),
            gameQuest: model(),
            monster: model(),
            monsterStat: model(),
            dungeon: model(),
            classSpellbook: model(),
            dofusItem: model(),
            dofusQuestEntry: model(),
        },
    };
});

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import {
    auditReportFilePath,
    readGameDataAuditReport,
    runGameDataAudit,
    writeGameDataAuditReport,
} from "@/server/game-data-audit";
import { isGameDataAuditReport } from "@/lib/game-data-audit";

const SHA_RELEASE = "a".repeat(64);
const SHA_BETA = "b".repeat(64);
const REF_DATE = new Date("2026-10-26T10:00:00Z");
const SNAP_DATE = "2026-12-23T12:00:00Z";

let tmpDir = "";
let cwdSpy: ReturnType<typeof vi.spyOn>;

function writeGz(
    snapshot: { version: string; sha: string },
    dataset: Parameters<typeof clientSnapshotDatasetPath>[2],
    records: unknown[],
) {
    const filePath = clientSnapshotDatasetPath(snapshot.version, snapshot.sha, dataset);
    mkdirSync(dirname(filePath), { recursive: true });
    const lines = records.map((record) => JSON.stringify(record));
    writeFileSync(filePath, gzipSync(Buffer.from(lines.join("\n") + "\n", "utf8")));
}

function manifest(version: string, sha: string) {
    return {
        generated_at: SNAP_DATE,
        created_at: "2026-12-23T11:55:00Z",
        snapshot_sha256: sha,
        client: { version, environment: version === "3.8.4.9" ? "release" : "beta" },
        datasets: [
            {
                name: "items",
                sha256: "c".repeat(64),
            },
        ],
    };
}

function writeSnapshots(version = "3.8.4.9", sha = SHA_RELEASE) {
    const snapshot = { version, sha };
    writeGz(snapshot, "items", [
        {
            id: 10,
            name: "Sceau",
            level: 13,
            type_id: 9,
            item_set_id: 1107,
            price: 110,
            real_weight: 1,
            effects: [{ effect_id: 125, dice_num: 11, dice_side: 15, value: 0 }],
        },
        { id: 11, name: "Nouveau", level: 1, type_id: 1, item_set_id: -1, price: 0, real_weight: 0, effects: [] },
    ]);
    writeGz(snapshot, "item_types", [
        { id: 9, name: "Anneau", super_type_id: 3 },
        { id: 1, name: "Amulette", super_type_id: 1 },
    ]);
    writeGz(snapshot, "item_sets", [{ id: 1107, name: "Panoplie", items: [10, 12] }]);
    writeGz(snapshot, "recipes", [
        {
            result_id: 10,
            result_name: "Sceau",
            result_level: 13,
            job_id: 1,
            ingredients: [{ id: 1, name: "Ingrédient", quantity: 2 }],
            quantities: [2],
        },
    ]);
    writeGz(snapshot, "effects", [
        { id: 125, description: "Vitalité" },
        { id: 126, description: "Force" },
    ]);
    writeGz(snapshot, "characteristics", [
        { id: 11, name: "Vitalité" },
        { id: 12, name: "Force" },
    ]);
    writeGz(snapshot, "quests", [
        { id: 18, name: "Quête", level_min: 70, level_max: 70 },
        { id: 19, name: "Nouvelle", level_min: 1, level_max: 10 },
    ]);
    writeGz(snapshot, "monsters", [
        { id: 1, name: "Bouftou" },
        { id: 2, name: "Nouveau monstre" },
    ]);
    writeGz(snapshot, "dungeons", [{ id: 1, name: "Cour du Bouftou Royal" }]);
    writeGz(snapshot, "spells", [{ id: 1 }, { id: 2 }]);
    writeGz(snapshot, "spell_levels", [{ id: 1 }, { id: 2 }, { id: 3 }]);
}

function setupDatabase() {
    const maxDate = { _max: { updatedAt: REF_DATE } };
    const snapshots = [
        {
            id: "snap_beta",
            clientVersion: "3.8.8.17",
            environment: "beta",
            snapshotSha256: SHA_BETA,
            completedAt: new Date("2026-12-23T18:00:00Z"),
            manifest: manifest("3.8.8.17", SHA_BETA),
        },
        {
            id: "snap_release",
            clientVersion: "3.8.4.9",
            environment: "release",
            snapshotSha256: SHA_RELEASE,
            completedAt: new Date("2026-12-23T12:05:00Z"),
            manifest: manifest("3.8.4.9", SHA_RELEASE),
        },
    ];
    mockDb.gameDataSnapshot.findMany.mockImplementation(async (args: { where?: { environment?: { not?: string } }; take?: number }) =>
        snapshots
            .filter((snapshot) => !args?.where?.environment?.not || snapshot.environment !== args.where.environment.not)
            .slice(0, args?.take ?? 10),
    );

    mockDb.gameItem.findMany.mockResolvedValue([
        {
            ankamaId: 10,
            name: "Sceau",
            level: 13,
            typeId: 9,
            superTypeId: 3,
            itemSetId: 1107,
            isDeprecated: false,
            priceNpc: 1,
            realWeight: 1,
            hasRecipe: true,
            recipe: {
                job: { id: 1 },
                resultLevel: 13,
                ingredients: [{ id: 1, name: { fr: "Ingrédient" } }],
                quantities: [2],
            },
            effects: [{ effectId: 125, diceNum: 15, diceSide: 0, value: 0 }],
        },
        {
            ankamaId: 99,
            name: "Vieux",
            level: 5,
            typeId: 9,
            typeName: "Épée",
            itemSetId: null,
            isDeprecated: true,
            priceNpc: 0,
            realWeight: 0,
            effects: [],
        },
    ]);
    mockDb.gameItem.aggregate.mockResolvedValue(maxDate);

    mockDb.gameItemSet.findMany.mockResolvedValue([
        { id: 1107, name: "Panoplie", itemCount: 2, itemsIds: [10, 12] },
        { id: 50, name: "Vieille", itemCount: 0, itemsIds: [] },
    ]);
    mockDb.gameItemSet.aggregate.mockResolvedValue(maxDate);

    mockDb.gameEffect.findMany.mockResolvedValue([{ id: 125 }]);
    mockDb.gameEffect.aggregate.mockResolvedValue(maxDate);

    mockDb.gameCharacteristic.findMany.mockResolvedValue([
        { id: 11, name: "Vitalité" },
        { id: 12, name: "Ancienne Force" },
    ]);
    mockDb.gameCharacteristic.aggregate.mockResolvedValue(maxDate);

    mockDb.gameQuest.findMany.mockResolvedValue([
        { dofusDbId: 18, name: "Quête", levelMin: 70, levelMax: 70 },
        { dofusDbId: 20, name: "Ancienne", levelMin: 1, levelMax: 2 },
    ]);
    mockDb.gameQuest.aggregate.mockResolvedValue(maxDate);

    mockDb.monster.findMany.mockResolvedValue([
        { id: "m1", name: "Bouftou" },
        { id: "m2", name: "Ancien monstre" },
    ]);
    mockDb.monster.aggregate.mockResolvedValue(maxDate);
    mockDb.monsterStat.findMany.mockResolvedValue([
        {
            monsterId: 1,
            monsterName: "Bouftou",
            stats: {
                source: "client",
                name: "Bouftou",
                familyId: null,
                grades: [],
                drops: [],
                encyclo: { subareaIds: [] },
            },
        },
    ]);

    mockDb.dungeon.findMany.mockResolvedValue([
        { id: "d1", dofusdbId: 1, name: "Cour du Bouftou Royal" },
        { id: "d2", dofusdbId: null, name: "Éditorial" },
        { id: "d3", dofusdbId: 99, name: "Ancien" },
    ]);
    mockDb.dungeon.aggregate.mockResolvedValue(maxDate);

    mockDb.classSpellbook.aggregate.mockResolvedValue({ _count: { _all: 20 }, _max: { updatedAt: REF_DATE } });

    mockDb.dofusItem.count.mockResolvedValue(31);
    mockDb.dofusItem.aggregate.mockResolvedValue(maxDate);
    mockDb.dofusQuestEntry.count.mockResolvedValue(3);
    mockDb.dofusQuestEntry.findMany.mockResolvedValue([
        { id: "e1", name: "Quête", dofusdbId: 18 },
        { id: "e2", name: "Ancienne", dofusdbId: 20 },
        { id: "e3", name: "Sans id", dofusdbId: null },
    ]);
}

beforeEach(() => {
    vi.clearAllMocks();
    tmpDir = mkdtempSync(join(tmpdir(), "sigilos-audit-test-"));
    cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    writeSnapshots();
    setupDatabase();
});

afterEach(() => {
    cwdSpy.mockRestore();
    rmSync(tmpDir, { recursive: true, force: true });
});

describe("runGameDataAudit", () => {
    it("choisit le dernier snapshot stable (release) même si un snapshot bêta est plus récent", async () => {
        const report = await runGameDataAudit();
        expect(report.snapshot.clientVersion).toBe("3.8.4.9");
        expect(report.snapshot.environment).toBe("release");
        expect(report.snapshot.id).toBe("snap_release");
        expect(report.schema).toBe(1);
        expect(isGameDataAuditReport(report)).toBe(true);
    });

    it("inventorie les écarts par famille sans aucune écriture en base", async () => {
        const report = await runGameDataAudit();
        const byDataset = new Map(report.families.map((family) => [family.dataset, family]));

        const items = byDataset.get("items");
        expect(items).toMatchObject({
            table: "GameItem",
            snapshotCount: 2,
            databaseCount: 2,
            missingInDb: 1,
            orphanInDb: 1,
            divergent: 1,
            snapshotFreshness: SNAP_DATE,
            databaseFreshness: REF_DATE.toISOString(),
            snapshotHash: "c".repeat(64),
        });
        expect(items?.missingSample).toEqual([{ id: "11", name: "Nouveau" }]);
        expect(items?.orphanSample).toEqual([{ id: "99", name: "Vieux", detail: "Épée · déprécié" }]);
        expect(items?.metrics).toContainEqual({ label: "Orphelins — types principaux", value: "Épée (1)" });
        expect(items?.divergentSample?.[0]).toMatchObject({ id: "10", detail: "price, effects" });

        const recipes = byDataset.get("recipes");
        expect(recipes).toMatchObject({
            table: "GameItem.recipe",
            snapshotCount: 1,
            databaseCount: 1,
            missingInDb: 0,
            orphanInDb: 0,
            divergent: 0,
        });

        const itemSets = byDataset.get("item_sets");
        expect(itemSets).toMatchObject({ missingInDb: 0, orphanInDb: 1, divergent: 0 });
        expect(itemSets?.orphanSample[0]?.id).toBe("50");

        const effects = byDataset.get("effects");
        expect(effects).toMatchObject({ snapshotCount: 2, databaseCount: 1, missingInDb: 1, orphanInDb: 0 });

        const characteristics = byDataset.get("characteristics");
        expect(characteristics).toMatchObject({ missingInDb: 0, orphanInDb: 0, divergent: 1 });
        expect(characteristics?.divergentSample[0]).toMatchObject({
            id: "12",
            detail: "nom base : Ancienne Force",
        });

        const quests = report.families.find((family) => family.table === "GameQuest");
        expect(quests).toMatchObject({ missingInDb: 1, orphanInDb: 1, divergent: 0 });

        const monsters = byDataset.get("monsters");
        expect(monsters).toMatchObject({ snapshotCount: 2, databaseCount: 2, missingInDb: 1, orphanInDb: 1, divergent: 0 });
        expect(monsters?.metrics?.[0]?.value).toContain("1/2");
        expect(monsters?.metrics).toContainEqual({ label: "MonsterStat — source client", value: "1/1" });
        expect(monsters?.metrics).toContainEqual({ label: "MonsterStat — documentées", value: "1/1" });

        const dungeons = byDataset.get("dungeons");
        expect(dungeons).toMatchObject({ missingInDb: 0, orphanInDb: 1, divergent: 0 });
        expect(dungeons?.metrics).toEqual([{ label: "Lignes sans dofusdbId", value: "1" }]);

        const spellbook = byDataset.get("spells + spell_levels");
        expect(spellbook).toBeDefined();
        expect(spellbook).toMatchObject({ snapshotCount: 2, databaseCount: 20, snapshotHash: null });
        expect(spellbook?.metrics).toContainEqual({ label: "Niveaux de sorts (snapshot)", value: "3" });

        const guideFamily = report.families.find((family) => family.dataset === "quests" && family.table.startsWith("Dofus"));
        expect(guideFamily?.label).toBe("Guide des Dofus (curation)");
        expect(guideFamily?.orphanInDb).toBe(1);
        expect(guideFamily?.orphanSample).toEqual([{ id: "20", name: "Ancienne" }]);

        expect(report.summary).toEqual({ missingInDb: 4, orphanInDb: 6, divergent: 2 });

        // Lecture seule : aucune méthode d'écriture Prisma n'est appelée (seulement findMany/aggregate/count).
        for (const [modelName, model] of Object.entries(mockDb)) {
            if (modelName === "gameDataSnapshot") continue;
            const methods = Object.entries(model as Record<string, ReturnType<typeof vi.fn>>)
                .filter(([, fn]) => fn.mock.calls.length > 0)
                .map(([name]) => name);
            expect(methods.every((name) => ["findMany", "aggregate", "count"].includes(name))).toBe(true);
        }
    });

    it("applique le même plafond de 120 butins que le builder (pas de faux divergent)", async () => {
        const drops = Array.from({ length: 121 }, (_, index) => ({
            object_id: 1000 + index,
            object_name: `Butin ${index}`,
        }));
        writeGz({ version: "3.8.4.9", sha: SHA_RELEASE }, "monsters", [
            { id: 1, name: "Bouftou", drops },
            { id: 2, name: "Nouveau monstre" },
        ]);
        mockDb.monsterStat.findMany.mockResolvedValue([
            {
                monsterId: 1,
                monsterName: "Bouftou",
                stats: {
                    source: "client",
                    name: "Bouftou",
                    familyId: null,
                    grades: [],
                    drops: drops.slice(0, 120).map((drop) => ({ objectId: drop.object_id, name: drop.object_name })),
                    encyclo: { subareaIds: [] },
                },
            },
        ]);
        const report = await runGameDataAudit();
        const monsters = report.families.find((family) => family.dataset === "monsters");
        expect(monsters).toMatchObject({ divergent: 0 });
    });

    it("signale une fiche MonsterStat legacy ou divergente (source, grades, butin, sous-zone)", async () => {
        mockDb.monsterStat.findMany.mockResolvedValue([
            {
                monsterId: 1,
                monsterName: "Bouftou",
                stats: {
                    source: "dofusdb",
                    name: "Bouftou",
                    familyId: 9,
                    grades: [{ level: 99, lifePoints: 1, actionPoints: 1, movementPoints: 1, resists: {} }],
                    drops: [{ objectId: 42 }],
                    encyclo: { subareaIds: [7] },
                },
            },
        ]);
        const report = await runGameDataAudit();
        const monsters = report.families.find((family) => family.dataset === "monsters");
        expect(monsters).toMatchObject({ divergent: 1 });
        expect(monsters?.divergentSample[0]).toMatchObject({
            id: "1",
            name: "Bouftou",
            detail: "source, race, grades, drops, subareas",
        });
    });

    it("audite les recettes : manquante, divergente et orpheline sans écriture", async () => {
        const release = { version: "3.8.4.9", sha: SHA_RELEASE };
        writeGz(release, "recipes", [
            {
                result_id: 10,
                result_name: "Sceau",
                result_level: 13,
                ingredients: [{ id: 1, name: "Ingrédient", quantity: 2 }],
                quantities: [2],
            },
            {
                result_id: 11,
                result_name: "Divergent",
                result_level: 20,
                ingredients: [{ id: 2, name: "Autre", quantity: 5 }],
                quantities: [5],
            },
            {
                result_id: 12,
                result_name: "Manquant",
                result_level: 1,
                ingredients: [{ id: 3, name: "Rien", quantity: 1 }],
                quantities: [1],
            },
        ]);
        mockDb.gameItem.findMany.mockResolvedValue([
            {
                ankamaId: 10,
                name: "Sceau",
                hasRecipe: true,
                recipe: {
                    job: { id: 1 },
                    resultLevel: 13,
                    ingredients: [{ id: 1, name: { fr: "Ingrédient" } }],
                    quantities: [2],
                },
            },
            {
                ankamaId: 11,
                name: "Divergent",
                hasRecipe: true,
                recipe: {
                    job: { id: 1 },
                    resultLevel: 20,
                    ingredients: [{ id: 2, name: { fr: "Autre" } }],
                    quantities: [1],
                },
            },
            {
                ankamaId: 20,
                name: "Orpheline",
                hasRecipe: true,
                recipe: {
                    job: { id: 1 },
                    resultLevel: 1,
                    ingredients: [{ id: 9, name: { fr: "Orpheline" } }],
                    quantities: [1],
                },
            },
        ]);
        const report = await runGameDataAudit();
        const recipes = report.families.find((family) => family.dataset === "recipes");
        expect(recipes).toMatchObject({
            snapshotCount: 3,
            databaseCount: 3,
            missingInDb: 1,
            orphanInDb: 1,
            divergent: 1,
        });
        expect(recipes?.missingSample).toEqual([{ id: "12", name: "Manquant" }]);
        expect(recipes?.divergentSample?.[0]).toMatchObject({ id: "11", name: "Divergent" });
        expect(recipes?.orphanSample).toEqual([{ id: "20", name: "Orpheline" }]);
    });

    it("résout le super-type d'un objet via item_types (pas depuis items)", async () => {
        writeGz({ version: "3.8.4.9", sha: SHA_RELEASE }, "item_types", [
            { id: 9, name: "Anneau", super_type_id: 3 },
        ]);
        mockDb.gameItem.findMany.mockResolvedValue([
            {
                ankamaId: 10,
                name: "Sceau",
                level: 13,
                typeId: 9,
                superTypeId: 4,
                itemSetId: 1107,
                isDeprecated: false,
                priceNpc: 1,
                realWeight: 1,
                effects: [{ effectId: 125, diceNum: 15, diceSide: 0, value: 0 }],
            },
        ]);
        const report = await runGameDataAudit();
        const items = report.families.find((family) => family.dataset === "items");
        expect(items?.divergentSample?.some((sample) => sample.detail?.includes("superType"))).toBe(true);
    });

    it("rapport borné : les échantillons sont limités à 15 éléments", async () => {
        const release = { version: "3.8.4.9", sha: SHA_RELEASE };
        writeGz(
            release,
            "effects",
            Array.from({ length: 30 }, (_, index) => ({ id: 1000 + index, description: `Effet ${index}` })),
        );
        mockDb.gameEffect.findMany.mockResolvedValue([]);
        const report = await runGameDataAudit();
        const effects = report.families.find((family) => family.dataset === "effects");
        expect(effects?.missingInDb).toBe(30);
        expect(effects?.missingSample).toHaveLength(15);
    });

    it("choisit le stable même au-delà des 10 snapshots bêta les plus récents", async () => {
        const betaRows = Array.from({ length: 10 }, (_, index) => ({
            id: `snap_beta_${index}`,
            clientVersion: "3.8.8.17",
            environment: "beta",
            snapshotSha256: SHA_BETA,
            completedAt: new Date(Date.UTC(2026, 11, 23, 18, index)),
            manifest: manifest("3.8.8.17", SHA_BETA),
        }));
        const releaseRow = {
            id: "snap_release_old",
            clientVersion: "3.8.4.9",
            environment: "release",
            snapshotSha256: SHA_RELEASE,
            completedAt: new Date("2026-12-23T10:00:00Z"),
            manifest: manifest("3.8.4.9", SHA_RELEASE),
        };
        mockDb.gameDataSnapshot.findMany.mockImplementation(
            async (args: { where?: { environment?: { not?: string } }; take?: number }) => {
                const all = [...betaRows, releaseRow];
                return all
                    .filter(
                        (snapshot) =>
                            !args?.where?.environment?.not || snapshot.environment !== args.where.environment.not,
                    )
                    .slice(0, args?.take ?? 10);
            },
        );
        const report = await runGameDataAudit();
        expect(report.snapshot).toMatchObject({
            id: "snap_release_old",
            clientVersion: "3.8.4.9",
            environment: "release",
        });
    });

    it("repli sur le dernier snapshot bêta quand aucun stable n'existe", async () => {
        writeSnapshots("3.8.8.17", SHA_BETA);
        const betaRow = {
            id: "snap_beta_only",
            clientVersion: "3.8.8.17",
            environment: "beta",
            snapshotSha256: SHA_BETA,
            completedAt: new Date("2026-12-23T18:00:00Z"),
            manifest: manifest("3.8.8.17", SHA_BETA),
        };
        mockDb.gameDataSnapshot.findMany.mockImplementation(
            async (args: { where?: { environment?: { not?: string } } }) =>
                args?.where?.environment?.not === "beta" ? [] : [betaRow],
        );
        const report = await runGameDataAudit();
        expect(report.snapshot).toMatchObject({
            clientVersion: "3.8.8.17",
            environment: "beta",
        });
    });

    it("refuse un snapshot dont un dataset est absent (pas de faux orphelins)", async () => {
        rmSync(clientSnapshotDatasetPath("3.8.4.9", SHA_RELEASE, "effects"));
        await expect(runGameDataAudit()).rejects.toThrow(/Dataset effects absent du snapshot/);
        expect(isGameDataAuditReport(await readGameDataAuditReport())).toBe(false);
    });

    it("refuse un second audit concurrent (verrou fichier)", async () => {
        const lockPath = `${auditReportFilePath()}.lock`;
        mkdirSync(dirname(lockPath), { recursive: true });
        writeFileSync(lockPath, "{}", "utf8");
        await expect(runGameDataAudit()).rejects.toMatchObject({ name: "GameDataAuditBusyError" });
    });

    it("normalise le niveau client 0 en 1 (pas de faux divergent)", async () => {
        writeGz(
            { version: "3.8.4.9", sha: SHA_RELEASE },
            "items",
            [
                {
                    id: 10,
                    name: "Sceau",
                    level: 0,
                    type_id: 9,
                    item_set_id: 1107,
                    price: 1,
                    real_weight: 1,
                    effects: [{ effect_id: 125, dice_num: 15, dice_side: 0, value: 0 }],
                },
            ],
        );
        mockDb.gameItem.findMany.mockResolvedValue([
            {
                ankamaId: 10,
                name: "Sceau",
                level: 1,
                typeId: 9,
                superTypeId: 3,
                typeName: "Arme",
                itemSetId: 1107,
                isDeprecated: false,
                priceNpc: 1,
                realWeight: 1,
                effects: [{ effectId: 125, diceNum: 15, diceSide: 0, value: 0 }],
            },
        ]);
        const report = await runGameDataAudit();
        const items = report.families.find((family) => family.dataset === "items");
        expect(items).toMatchObject({
            snapshotCount: 1,
            databaseCount: 1,
            missingInDb: 0,
            orphanInDb: 0,
            divergent: 0,
        });
    });

    it("tolère le suffixe d'homonymie (#id) du siphon sur les quêtes, mais pas un autre suffixe", async () => {
        writeGz(
            { version: "3.8.4.9", sha: SHA_RELEASE },
            "quests",
            [{ id: 496, name: "Joyeux Nowel", level_min: 20, level_max: 50 }],
        );
        mockDb.gameQuest.findMany.mockResolvedValue([
            { dofusDbId: 496, name: "Joyeux Nowel (#496)", levelMin: 20, levelMax: 50 },
        ]);
        const report = await runGameDataAudit();
        const quests = report.families.find((family) => family.table === "GameQuest");
        expect(quests).toMatchObject({ missingInDb: 0, orphanInDb: 0, divergent: 0 });

        mockDb.gameQuest.findMany.mockResolvedValue([
            { dofusDbId: 496, name: "Joyeux Nowel (#999)", levelMin: 20, levelMax: 50 },
        ]);
        const wrongSuffix = await runGameDataAudit();
        expect(wrongSuffix.families.find((family) => family.table === "GameQuest")?.divergent).toBe(1);
    });

    it("ignore les ids techniques <= 0 des référentiels (pas des effets/caractéristiques manquants)", async () => {
        writeGz(
            { version: "3.8.4.9", sha: SHA_RELEASE },
            "effects",
            [
                { id: 0, description: "Technique" },
                { id: -5, description: "Technique négative" },
            ],
        );
        writeGz(
            { version: "3.8.4.9", sha: SHA_RELEASE },
            "characteristics",
            [
                { id: -1, name: "Inconnue" },
                { id: 0, name: "Points de vie" },
            ],
        );
        mockDb.gameEffect.findMany.mockResolvedValue([]);
        mockDb.gameCharacteristic.findMany.mockResolvedValue([]);
        const report = await runGameDataAudit();
        expect(report.families.find((family) => family.dataset === "effects")).toMatchObject({
            missingInDb: 0,
            orphanInDb: 0,
        });
        expect(report.families.find((family) => family.dataset === "characteristics")).toMatchObject({
            missingInDb: 0,
            orphanInDb: 0,
        });
    });

    it("lit les objets de la base par lots (curseur) sans doublon ni omission", async () => {
        const total = 1005;
        writeGz(
            { version: "3.8.4.9", sha: SHA_RELEASE },
            "items",
            Array.from({ length: total }, (_, index) => ({
                id: index + 1,
                name: `Objet ${index + 1}`,
                level: 1,
                type_id: 1,
                item_set_id: -1,
                price: 0,
                real_weight: 0,
                effects: [],
            })),
        );
        const dbRows = Array.from({ length: total }, (_, index) => ({
            ankamaId: index + 1,
            name: index === total - 1 ? "Objet 1005 modifié" : `Objet ${index + 1}`,
            level: 1,
            typeId: 1,
            superTypeId: 1,
            itemSetId: null,
            isDeprecated: false,
            priceNpc: 0,
            realWeight: 0,
            effects: [],
        }));
        mockDb.gameItem.findMany.mockImplementation(
            async (args: { cursor?: { ankamaId?: number }; take?: number }) => {
                const cursor = args?.cursor?.ankamaId;
                const start = cursor !== undefined ? dbRows.findIndex((row) => row.ankamaId === cursor) + 1 : 0;
                return dbRows.slice(start, start + (args?.take ?? 1000));
            },
        );
        const report = await runGameDataAudit();
        const items = report.families.find((family) => family.dataset === "items");
        expect(items).toMatchObject({
            snapshotCount: total,
            databaseCount: total,
            missingInDb: 0,
            orphanInDb: 0,
            divergent: 1,
        });
        expect(items?.divergentSample).toEqual([{ id: "1005", name: "Objet 1005", detail: "name" }]);
        const itemCalls = mockDb.gameItem.findMany.mock.calls.filter(
            (call) => (call[0] as { select?: { effects?: boolean } })?.select?.effects === true,
        );
        expect(itemCalls).toHaveLength(2);
        expect(itemCalls[1]?.[0]).toMatchObject({
            skip: 1,
            cursor: { ankamaId: 1000 },
            take: 1000,
        });
    });

    it("échoue explicitement s'il n'existe aucun snapshot complet", async () => {
        mockDb.gameDataSnapshot.findMany.mockResolvedValue([]);
        await expect(runGameDataAudit()).rejects.toThrow(/Aucun snapshot COMPLETE/);
    });
});

describe("rapport JSON sur disque", () => {
    it("écrit puis relit le rapport, et refuse un fichier corrompu", async () => {
        const report = await runGameDataAudit();
        await writeGameDataAuditReport(report);
        expect(await readGameDataAuditReport()).toEqual(report);

        mkdirSync(dirname(auditReportFilePath()), { recursive: true });
        writeFileSync(auditReportFilePath(), "{pas du json", "utf8");
        expect(await readGameDataAuditReport()).toBeNull();
    });

    it("isGameDataAuditReport valide la forme complète et rejette les rapports incomplets", async () => {
        expect(isGameDataAuditReport(null)).toBe(false);
        expect(isGameDataAuditReport({ schema: 2 })).toBe(false);
        expect(isGameDataAuditReport({ schema: 1, generatedAt: "x", snapshot: {}, families: [], summary: {} })).toBe(
            false,
        );
        const report = await runGameDataAudit();
        expect(isGameDataAuditReport(report)).toBe(true);
        expect(
            isGameDataAuditReport({ ...report, summary: { ...report.summary, missingInDb: -1 } }),
        ).toBe(false);
        const badFamily = { ...report.families[0], missingSample: [{ id: 3 }] };
        expect(isGameDataAuditReport({ ...report, families: [badFamily] })).toBe(false);
        expect(isGameDataAuditReport({ ...report, families: [{ ...report.families[0], metrics: [{ label: 1 }] }] })).toBe(
            false,
        );
    });
});
