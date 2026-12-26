/**
 * Passe E — réconciliation bestiaire depuis le snapshot client.
 * Vérifie le plan dry-run, l'application (MonsterStat ciblés + enrichissement des
 * Monster/MonsterFamily existants), le journal, l'absence de suppression et le refus
 * des fiches invalides / datasets absents.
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
        monsterStat: {
            findMany: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
            deleteMany: vi.fn(),
        },
        monster: {
            findMany: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            deleteMany: vi.fn(),
        },
        monsterFamily: {
            findMany: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            deleteMany: vi.fn(),
        },
        dungeon: { findMany: vi.fn() },
        titan: { findMany: vi.fn() },
        bounty: { findMany: vi.fn() },
    },
}));

let tmpDir = "";

function writeDataset(name: string, records: unknown[]) {
    const file = buildSnapshotDatasetFilePath(tmpDir, VERSION, SHA, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, gzipSync(Buffer.from(records.map((record) => JSON.stringify(record)).join("\n") + "\n", "utf8")));
}

function grade(level: number, lifePoints: number) {
    return {
        grade: 1,
        level,
        life_points: lifePoints,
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
    };
}

function monster(id: number, name: string, level: number, lifePoints: number, extra: Record<string, unknown> = {}) {
    return {
        id,
        name,
        race: 9,
        subareas: [82],
        aggressive_zone_size: 3,
        aggressive_level_diff: 50,
        spells: [252],
        spell_grades: ["1,30;1,22"],
        drops: [
            {
                object_id: 10917,
                object_name: "Petite caisse de cadeaux",
                percent_drops_for_grades: [100, 100, 100, 100, 100],
                min_drop_percentage: 100,
                max_drop_percentage: 100,
            },
        ],
        grades: [grade(level, lifePoints)],
        ...extra,
    };
}

function baseMonsters() {
    return [
        monster(147, "Bouftou Royal", 30, 610, {
            spells: [252, 2927],
            spell_grades: ["1,30", "1,30"],
        }),
        monster(1, "Bouftou", 22, 120, { spell_grades: ["1,22"] }),
        monster(3, "Titan X", 200, 9000, { spells: [], spell_grades: [], drops: [] }),
        { id: 998, name: "Sans palier", race: 9, grades: [] },
    ];
}

function setupSnapshot(extraMonsters: unknown[] = []) {
    writeDataset("monster_races", [{ id: 9, name: "Bouftous", super_race_id: 2 }]);
    writeDataset("monster_super_races", [{ id: 2, name: "Créatures d'Astrub" }]);
    writeDataset("subareas", [{ id: 82, name: "Cour du Bouftou Royal" }]);
    writeDataset("spell_states", [{ id: 950, name: "Peur" }]);
    writeDataset("effects", [
        { id: 108, description: "#1{{~1~2 à }}#2 soins Feu", element_id: 2 },
        { id: 99, description: "#1{{~1~2 à }}#2 dommages Feu", element_id: 2 },
        { id: 94, description: "#1{{~1~2 à }}#2 vol Feu", element_id: 2 },
    ]);
    writeDataset("spells", [
        { id: 252, name: "Guérison Bouftou", description: "", icon_id: 15553, spell_levels: [1256] },
        {
            id: 2927,
            name: "Morsure du Bouftou Royal",
            description: "Bouftou Royal",
            icon_id: 15553,
            spell_levels: [19061],
        },
    ]);
    writeDataset("spell_levels", [
        {
            id: 1256,
            spellId: 252,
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
            m_flags: 580,
            effects: [{ effect_id: 108, dice_num: 51, dice_side: 75, value: 0, duration: 0, effect_element: 2 }],
            critical_effect: [],
        },
        {
            id: 19061,
            spellId: 2927,
            grade: 1,
            apCost: 4,
            minRange: 1,
            range: 1,
            criticalHitProbability: 10,
            maxCastPerTurn: 2,
            maxCastPerTarget: 1,
            maxGlobalCastPerTurn: 0,
            maxGlobalCastPerTarget: 0,
            minCastInterval: 0,
            m_flags: 512,
            effects: [
                { effect_id: 99, dice_num: 31, dice_side: 46, value: 0, duration: 0, effect_element: 2 },
                { effect_id: 94, dice_num: 31, dice_side: 46, value: 0, duration: 0, effect_element: 2 },
            ],
            critical_effect: [{ effect_id: 99, dice_num: 50, dice_side: 70, value: 0, duration: 0, effect_element: 2 }],
        },
    ]);
    writeDataset("monsters", [...baseMonsters(), ...extraMonsters]);
}

function setupDatabase() {
    mockDb.gameDataSnapshot.findMany.mockResolvedValue([
        {
            id: "snap_release",
            clientVersion: VERSION,
            environment: "release",
            snapshotSha256: SHA,
            completedAt: new Date("2026-12-24T00:00:00Z"),
        },
    ]);
    mockDb.monsterStat.findMany.mockResolvedValue([
        { monsterId: 147, monsterName: "Bouftou Royal", versionHash: "old", stats: { source: "dofusdb" } },
        { monsterId: 998, monsterName: "Sans palier", versionHash: "old", stats: {} },
        { monsterId: 999, monsterName: "Hors snapshot", versionHash: "old", stats: {} },
    ]);
    mockDb.monster.findMany.mockResolvedValue([
        { id: "m1", name: "bouftou royal", familyId: "f1", level: null, imageUrl: null },
        { id: "m2", name: "Ancien monstre", familyId: "f2", level: 12, imageUrl: "/old.png" },
        { id: "m3", name: "Bouftou", familyId: "f3", level: 12, imageUrl: "/custom.png" },
    ]);
    mockDb.monsterFamily.findMany.mockResolvedValue([
        { id: "f1", name: "Bouftous", level: null, imageUrl: null },
        { id: "f2", name: "Ancienne famille", level: 10, imageUrl: "/custom.png" },
        { id: "f3", name: "Famille curée", level: 10, imageUrl: "/custom-family.png" },
    ]);
    mockDb.dungeon.findMany.mockResolvedValue([
        { name: "Donjon Bouftou", bossName: "Bouftou Royal" },
        { name: "Donjon Bouftou", bossName: "Bouftou" },
    ]);
    mockDb.titan.findMany.mockResolvedValue([{ name: "Titan X", dofusdbId: 3 }]);
    mockDb.bounty.findMany.mockResolvedValue([{ name: "Bouftou Royal", dofusdbId: 147 }]);
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "client");
    tmpDir = mkdtempSync(`${tmpdir()}/sigilos-reconcile-e-`);
    setupSnapshot();
    setupDatabase();
});

afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(tmpDir, { recursive: true, force: true });
});

describe("runPassE — bestiaire", () => {
    it("dry-run : chiffre le plan sans aucune écriture", async () => {
        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "e",
            apply: false,
        });
        expect(report.apply).toBe(false);
        expect(report.passes).toEqual([{ pass: "e", created: 2, updated: 3, skipped: 1, ignoredEffects: 0 }]);
        expect(mockDb.monsterStat.create).not.toHaveBeenCalled();
        expect(mockDb.monsterStat.update).not.toHaveBeenCalled();
        expect(mockDb.monster.update).not.toHaveBeenCalled();
        expect(mockDb.monsterFamily.update).not.toHaveBeenCalled();
        expect(mockDb.gameDataChangeLog.createMany).not.toHaveBeenCalled();
    });

    it("apply : crée les fiches cibles, met à jour les divergentes, enrichit Monster/MonsterFamily et journalise", async () => {
        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "e",
            apply: true,
        });
        expect(report.passes).toEqual([{ pass: "e", created: 2, updated: 3, skipped: 1, ignoredEffects: 0 }]);

        expect(mockDb.monsterStat.create).toHaveBeenCalledTimes(2);
        const createdIds = mockDb.monsterStat.create.mock.calls.map((call) => call[0].data.monsterId).sort((a, b) => a - b);
        expect(createdIds).toEqual([1, 3]);
        const createdBouftou = mockDb.monsterStat.create.mock.calls.find((call) => call[0].data.monsterId === 1)![0].data;
        expect(createdBouftou).toMatchObject({
            monsterId: 1,
            monsterName: "Bouftou",
            dungeonName: null,
            stats: { id: 1, name: "Bouftou", source: "client", documented: false, spellsVersion: 5 },
        });
        expect(createdBouftou.versionHash).toMatch(/^[a-f0-9]{16}$/);
        expect(createdBouftou.stats.grades[0]).toMatchObject({ level: 22, lifePoints: 120 });
        expect(createdBouftou.stats.drops[0]).toMatchObject({ objectId: 10917, percent: 100 });

        expect(mockDb.monsterStat.update).toHaveBeenCalledTimes(1);
        const updateArg = mockDb.monsterStat.update.mock.calls[0][0];
        expect(updateArg.where).toEqual({ monsterId: 147 });
        expect(updateArg.data).toMatchObject({
            monsterName: "Bouftou Royal",
            stats: { id: 147, name: "Bouftou Royal", source: "client", documented: true, spellsVersion: 5 },
        });
        expect(updateArg.data).not.toHaveProperty("dungeonName");
        expect(updateArg.data.stats.spells.map((spell: { id: number }) => spell.id)).toEqual([252, 2927]);

        expect(mockDb.monsterFamily.update).toHaveBeenCalledTimes(1);
        expect(mockDb.monsterFamily.update.mock.calls[0][0]).toEqual({
            where: { id: "f1" },
            data: { level: 22, imageUrl: "/api/assets-dofus/monsters/147" },
        });

        expect(mockDb.monster.update).toHaveBeenCalledTimes(1);
        expect(mockDb.monster.update.mock.calls[0][0]).toEqual({
            where: { id: "m1" },
            data: {
                name: "Bouftou Royal",
                level: 30,
                imageUrl: "/api/assets-dofus/monsters/147",
            },
        });
        expect(mockDb.monster.create).not.toHaveBeenCalled();
        // Curation God préservée : niveau/visuel/famille déjà renseignés ne sont jamais écrasés.
        expect(mockDb.monster.update.mock.calls.some((call) => call[0].where.id === "m3")).toBe(false);
        expect(mockDb.monsterFamily.update.mock.calls.some((call) => call[0].where.id === "f3")).toBe(false);

        expect(mockDb.gameDataChangeLog.createMany).toHaveBeenCalled();
        const journalEntries = mockDb.gameDataChangeLog.createMany.mock.calls.flatMap((call) => call[0].data);
        expect(journalEntries).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    dataset: "monsters",
                    entityType: "monster_stat",
                    entityId: "1",
                    changeType: "NEW",
                }),
                expect.objectContaining({
                    dataset: "monsters",
                    entityType: "monster_stat",
                    entityId: "3",
                    changeType: "NEW",
                }),
                expect.objectContaining({
                    dataset: "monsters",
                    entityType: "monster_stat",
                    entityId: "147",
                    changeType: "MODIFIED",
                }),
                expect.objectContaining({
                    dataset: "monsters",
                    entityType: "monster_family",
                    entityId: "f1",
                    changeType: "MODIFIED",
                }),
                expect.objectContaining({
                    dataset: "monsters",
                    entityType: "monster",
                    entityId: "m1",
                    changeType: "MODIFIED",
                }),
            ]),
        );
        expect(mockDb.monsterStat.delete).not.toHaveBeenCalled();
        expect(mockDb.monsterStat.deleteMany).not.toHaveBeenCalled();
        expect(mockDb.monster.deleteMany).not.toHaveBeenCalled();
        expect(mockDb.monsterFamily.deleteMany).not.toHaveBeenCalled();
    });

    it("idempotent : un second dry-run après apply ne planifie aucune écriture", async () => {
        await runGameDataReconciliation({ db: mockDb as never, baseDir: tmpDir, pass: "e", apply: true });
        const createdStats = mockDb.monsterStat.create.mock.calls.map((call) => call[0].data);
        const updatedStats = mockDb.monsterStat.update.mock.calls.map((call) => ({
            monsterId: call[0].where.monsterId,
            monsterName: call[0].data.monsterName,
            versionHash: call[0].data.versionHash,
            stats: call[0].data.stats,
        }));
        mockDb.monsterStat.findMany.mockResolvedValue([
            ...updatedStats,
            ...createdStats,
            { monsterId: 998, monsterName: "Sans palier", versionHash: "old", stats: {} },
            { monsterId: 999, monsterName: "Hors snapshot", versionHash: "old", stats: {} },
        ]);
        mockDb.monster.findMany.mockResolvedValue([
            {
                id: "m1",
                name: "Bouftou Royal",
                familyId: "f1",
                level: 30,
                imageUrl: "/api/assets-dofus/monsters/147",
            },
            { id: "m2", name: "Ancien monstre", familyId: "f2", level: 12, imageUrl: "/old.png" },
        ]);
        mockDb.monsterFamily.findMany.mockResolvedValue([
            { id: "f1", name: "Bouftous", level: 22, imageUrl: "/api/assets-dofus/monsters/147" },
            { id: "f2", name: "Ancienne famille", level: 10, imageUrl: "/custom.png" },
        ]);

        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "e",
            apply: false,
        });
        expect(report.passes).toEqual([{ pass: "e", created: 0, updated: 0, skipped: 1, ignoredEffects: 0 }]);
    });

    it("mode secours : la Passe E est ignorée (un seul écrivain par famille)", async () => {
        vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "secours");
        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "e",
            apply: true,
        });
        expect(report.passes).toEqual([{ pass: "e", created: 0, updated: 0, skipped: 0, ignoredEffects: 0 }]);
        expect(mockDb.monsterStat.findMany).not.toHaveBeenCalled();
        expect(mockDb.monsterStat.create).not.toHaveBeenCalled();
        expect(mockDb.monsterStat.update).not.toHaveBeenCalled();
        expect(mockDb.monster.update).not.toHaveBeenCalled();
        expect(mockDb.monsterFamily.update).not.toHaveBeenCalled();
        expect(mockDb.gameDataChangeLog.createMany).not.toHaveBeenCalled();
    });

    it("synchronise tout le bestiaire par id, y compris les homonymes (aucune résolution par nom)", async () => {
        setupSnapshot([monster(100, "Ronce", 50, 500), monster(101, "Ronce", 60, 600)]);
        mockDb.dungeon.findMany.mockResolvedValue([{ name: "Donjon Ronce", bossName: "Ronce" }]);
        mockDb.titan.findMany.mockResolvedValue([]);
        mockDb.bounty.findMany.mockResolvedValue([]);

        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "e",
            apply: true,
        });
        expect(report.passes).toEqual([{ pass: "e", created: 4, updated: 3, skipped: 1, ignoredEffects: 0 }]);
        const createdIds = mockDb.monsterStat.create.mock.calls
            .map((call) => call[0].data.monsterId)
            .sort((a, b) => a - b);
        expect(createdIds).toEqual([1, 3, 100, 101]);
        expect(mockDb.monsterStat.update.mock.calls.map((call) => call[0].where.monsterId)).toEqual([147]);
    });

    it("ignore un doublon d'id dans le snapshot sans double création", async () => {
        setupSnapshot([monster(1, "Bouftou doublon", 50, 500)]);
        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "e",
            apply: true,
        });
        expect(report.passes).toEqual([{ pass: "e", created: 2, updated: 3, skipped: 2, ignoredEffects: 0 }]);
        const createdIds = mockDb.monsterStat.create.mock.calls
            .map((call) => call[0].data.monsterId)
            .sort((a, b) => a - b);
        expect(createdIds).toEqual([1, 3]);
    });

    it("refuse explicitement un snapshot sans dataset de niveaux de sorts", async () => {
        rmSync(buildSnapshotDatasetFilePath(tmpDir, VERSION, SHA, "spell_levels"));
        await expect(
            runGameDataReconciliation({ db: mockDb as never, baseDir: tmpDir, pass: "e", apply: false }),
        ).rejects.toThrow(/Dataset spell_levels absent du snapshot/);
    });
});
