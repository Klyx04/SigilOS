/**
 * Passe F — sorts communs depuis le snapshot client (ClassSpellbook #0).
 *
 * Verrouille : dry-run sans écriture, apply idempotent avec journal, mode secours ignoré,
 * exclusion des sorts de classe et refus explicite d'un dataset absent.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { buildSnapshotDatasetFilePath } from "@/lib/game-data-reconcile";
import { runGameDataReconciliation } from "@/server/game-data-reconcile";

const SHA = "b".repeat(64);
const VERSION = "3.8.4.9";

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        gameDataSnapshot: { findMany: vi.fn() },
        gameDataChangeLog: { createMany: vi.fn() },
        classSpellbook: {
            findUnique: vi.fn(),
            upsert: vi.fn(),
        },
    },
}));

let tmpDir = "";

function writeDataset(name: string, records: unknown[]) {
    const file = buildSnapshotDatasetFilePath(tmpDir, VERSION, SHA, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, gzipSync(Buffer.from(records.map((record) => JSON.stringify(record)).join("\n") + "\n", "utf8")));
}

function effect(overrides: Record<string, unknown>) {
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

function setupSnapshot() {
    writeDataset("spell_types", [
        { id: 21, long_name: "Communs", short_name: "Communs" },
        { id: 463, long_name: "Variantes Communs", short_name: "" },
        { id: 497, long_name: "Communs", short_name: "" },
        { id: 4, long_name: "Sram", short_name: "Sort de classe Sram" },
    ]);
    writeDataset("spells", [
        { id: 24006, name: "Flamèche", description: "Meilleur élément.", icon_id: 11764, type_id: 21, order: 0, spell_levels: [7001, 7002] },
        { id: 350, name: "Flamiche", description: "Variante.", icon_id: 11763, type_id: 463, order: 0, spell_levels: [7003] },
        { id: 368, name: "Libération", description: "Repousse.", icon_id: 13847, type_id: 21, order: 0, spell_levels: [7004] },
        { id: 24029, name: "Attraction", description: "Variante.", icon_id: 12997, type_id: 463, order: 0, spell_levels: [7005] },
        { id: 12913, name: "Invisibilité", description: "Sram.", icon_id: 11984, type_id: 4, order: 5, spell_levels: [7006] },
        { id: 11991, name: "Éclat Kao", description: "Événementiel.", icon_id: 13000, type_id: 497, order: 0, spell_levels: [7007] },
    ]);
    writeDataset("spell_levels", [
        {
            id: 7001, spellId: 24006, grade: 1, minPlayerLevel: 97, apCost: 2, minRange: 1, range: 6,
            criticalHitProbability: 5, maxCastPerTurn: 2, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 580,
            effects: [effect({ dice_num: 6, dice_side: 8 })],
            critical_effect: [effect({ dice_num: 9, dice_side: 11 })],
        },
        {
            id: 7002, spellId: 24006, grade: 2, minPlayerLevel: 164, apCost: 2, minRange: 1, range: 8,
            criticalHitProbability: 5, maxCastPerTurn: 2, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 580,
            effects: [effect({ dice_num: 8, dice_side: 10 })],
            critical_effect: [effect({ dice_num: 11, dice_side: 13 })],
        },
        {
            id: 7003, spellId: 350, grade: 1, minPlayerLevel: 97, apCost: 2, minRange: 1, range: 6,
            criticalHitProbability: 5, maxCastPerTurn: 2, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 580,
            effects: [effect({ dice_num: 7, dice_side: 9 })],
            critical_effect: [],
        },
        {
            id: 7004, spellId: 368, grade: 1, minPlayerLevel: 1, apCost: 3, minRange: 0, range: 0,
            criticalHitProbability: 0, maxCastPerTurn: 1, maxCastPerTarget: 1, minCastInterval: 2, m_flags: 0,
            effects: [effect({ effect_id: 5, dice_num: 2 })],
            critical_effect: [],
        },
        {
            id: 7005, spellId: 24029, grade: 1, minPlayerLevel: 1, apCost: 3, minRange: 0, range: 0,
            criticalHitProbability: 0, maxCastPerTurn: 1, maxCastPerTarget: 1, minCastInterval: 2, m_flags: 0,
            effects: [effect({ effect_id: 6, dice_num: 3 })],
            critical_effect: [],
        },
        { id: 7006, spellId: 12913, grade: 1, minPlayerLevel: 1, apCost: 2, effects: [], critical_effect: [] },
        { id: 7007, spellId: 11991, grade: 1, minPlayerLevel: 1, apCost: 1, effects: [], critical_effect: [] },
    ]);
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GAME_DATA_SOURCE_SPELLS", "client");
    tmpDir = mkdtempSync(`${tmpdir()}/sigilos-reconcile-f-`);
    setupSnapshot();
    mockDb.gameDataSnapshot.findMany.mockResolvedValue([
        {
            id: "snap_release",
            clientVersion: VERSION,
            environment: "release",
            snapshotSha256: SHA,
            completedAt: new Date("2026-12-30T00:00:00Z"),
        },
    ]);
    mockDb.classSpellbook.findUnique.mockResolvedValue(null);
    mockDb.classSpellbook.upsert.mockImplementation((args: unknown) => Promise.resolve(args));
    mockDb.gameDataChangeLog.createMany.mockResolvedValue({ count: 4 });
});

afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(tmpDir, { recursive: true, force: true });
});

describe("runPassF — sorts communs (ClassSpellbook #0)", () => {
    it("dry-run : annonce la création sans aucune écriture", async () => {
        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "f",
            apply: false,
        });
        expect(report.apply).toBe(false);
        expect(report.passes).toEqual([{ pass: "f", created: 1, updated: 0, skipped: 0, ignoredEffects: 0 }]);
        expect(mockDb.classSpellbook.upsert).not.toHaveBeenCalled();
        expect(mockDb.gameDataChangeLog.createMany).not.toHaveBeenCalled();
    });

    it("apply : crée le grimoire #0 avec les 4 sorts communs et journalise", async () => {
        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "f",
            apply: true,
        });
        expect(report.passes).toEqual([{ pass: "f", created: 1, updated: 0, skipped: 0, ignoredEffects: 0 }]);

        expect(mockDb.classSpellbook.upsert).toHaveBeenCalledTimes(1);
        const upsertArg = mockDb.classSpellbook.upsert.mock.calls[0][0];
        expect(upsertArg.where).toEqual({ classId: 0 });
        expect(upsertArg.create).toMatchObject({ classId: 0, className: "Communs", spellCount: 4 });
        const spells = upsertArg.create.spells as Array<{ id: number; name: string; dofusdbId: number; isVariant: boolean }>;
        expect(spells.map((s) => s.name)).toEqual(["Flamèche", "Libération", "Attraction", "Flamiche"]);
        expect(spells.map((s) => s.isVariant)).toEqual([false, false, true, true]);
        expect(spells.some((s) => s.name === "Invisibilité")).toBe(false);
        expect(spells.some((s) => s.name === "Éclat Kao")).toBe(false);
        expect(spells.find((s) => s.dofusdbId === 24006)?.id).toBe(99_000_000 + 24006);

        expect(mockDb.gameDataChangeLog.createMany).toHaveBeenCalledTimes(1);
        const entries = mockDb.gameDataChangeLog.createMany.mock.calls[0][0].data;
        expect(entries).toHaveLength(4);
        expect(entries.every((e: { dataset: string; changeType: string }) => e.dataset === "CLASS_SPELLS" && e.changeType === "NEW")).toBe(true);
    });

    it("idempotent : un second passage constate l'absence de changement", async () => {
        await runGameDataReconciliation({ db: mockDb as never, baseDir: tmpDir, pass: "f", apply: true });
        const built = mockDb.classSpellbook.upsert.mock.calls[0][0].create.spells;
        mockDb.classSpellbook.findUnique.mockResolvedValue({ classId: 0, className: "Communs", spells: built });
        mockDb.gameDataChangeLog.createMany.mockClear();
        mockDb.classSpellbook.upsert.mockClear();

        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "f",
            apply: true,
        });
        expect(report.passes).toEqual([{ pass: "f", created: 0, updated: 0, skipped: 1, ignoredEffects: 0 }]);
        expect(mockDb.classSpellbook.upsert).not.toHaveBeenCalled();
        expect(mockDb.gameDataChangeLog.createMany).not.toHaveBeenCalled();
    });

    it("mode secours : la Passe F est ignorée (un seul écrivain par famille)", async () => {
        vi.stubEnv("GAME_DATA_SOURCE_SPELLS", "secours");
        const report = await runGameDataReconciliation({
            db: mockDb as never,
            baseDir: tmpDir,
            pass: "f",
            apply: true,
        });
        expect(report.passes).toEqual([{ pass: "f", created: 0, updated: 0, skipped: 0, ignoredEffects: 0 }]);
        expect(mockDb.classSpellbook.findUnique).not.toHaveBeenCalled();
        expect(mockDb.classSpellbook.upsert).not.toHaveBeenCalled();
    });

    it("avec spell_variants : reconstruit aussi les grimoires de classe (Sram id 4) et journalise", async () => {
        writeDataset("spell_types", [
            { id: 21, long_name: "Communs", short_name: "Communs" },
            { id: 463, long_name: "Variantes Communs", short_name: "" },
        ]);
        writeDataset("spell_variants", [
            { id: 484, breed_id: 19, spell_ids: [24006, 350] },
            { id: 285, breed_id: 4, spell_ids: [12913, 12930] },
        ]);
        writeDataset("spells", [
            { id: 24006, name: "Flamèche", description: "Meilleur élément.", icon_id: 11764, type_id: 21, order: 0, spell_levels: [7001] },
            { id: 350, name: "Flamiche", description: "Variante.", icon_id: 11763, type_id: 463, order: 0, spell_levels: [7002] },
            { id: 12913, name: "Invisibilité", description: "Sram.", icon_id: 11984, type_id: 4, order: 5, spell_levels: [7003] },
            { id: 12930, name: "Brume", description: "Variante Sram.", icon_id: 11990, type_id: 589, order: 27, spell_levels: [7004] },
        ]);
        writeDataset("spell_levels", [
            { id: 7001, spellId: 24006, grade: 1, minPlayerLevel: 30, apCost: 2, minRange: 1, range: 4, criticalHitProbability: 5, maxCastPerTurn: 2, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 580, effects: [effect({ effect_id: 2832, dice_num: 5, dice_side: 7 })], critical_effect: [] },
            { id: 7002, spellId: 350, grade: 1, minPlayerLevel: 97, apCost: 2, minRange: 1, range: 6, criticalHitProbability: 5, maxCastPerTurn: 2, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 580, effects: [effect({ effect_id: 2822, dice_num: 8, dice_side: 10 })], critical_effect: [] },
            { id: 7003, spellId: 12913, grade: 1, minPlayerLevel: 1, apCost: 2, minRange: 0, range: 0, criticalHitProbability: 0, maxCastPerTurn: 1, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 0, effects: [effect({ effect_id: 5, dice_num: 2 })], critical_effect: [] },
            { id: 7004, spellId: 12930, grade: 1, minPlayerLevel: 1, apCost: 2, minRange: 0, range: 0, criticalHitProbability: 0, maxCastPerTurn: 1, maxCastPerTarget: 1, minCastInterval: 0, m_flags: 0, effects: [effect({ effect_id: 5, dice_num: 2 })], critical_effect: [] },
        ]);

        const dry = await runGameDataReconciliation({ db: mockDb as never, baseDir: tmpDir, pass: "f", apply: false });
        expect(dry.passes).toEqual([{ pass: "f", created: 2, updated: 0, skipped: 0, ignoredEffects: 0 }]);
        expect(mockDb.classSpellbook.upsert).not.toHaveBeenCalled();

        const applied = await runGameDataReconciliation({ db: mockDb as never, baseDir: tmpDir, pass: "f", apply: true });
        expect(applied.passes).toEqual([{ pass: "f", created: 2, updated: 0, skipped: 0, ignoredEffects: 0 }]);
        const classIds = mockDb.classSpellbook.upsert.mock.calls.map((call) => call[0].where.classId).sort((a, b) => a - b);
        expect(classIds).toEqual([0, 4]);
        const sramUpsert = mockDb.classSpellbook.upsert.mock.calls.find((call) => call[0].where.classId === 4)![0];
        expect(sramUpsert.create).toMatchObject({ classId: 4, className: "Sram", spellCount: 2 });
        const sramSpells = sramUpsert.create.spells as Array<{ id: number; isVariant: boolean; variantPairId: number }>;
        expect(sramSpells.map((s) => s.id)).toEqual([12913, 12930]);
        expect(sramSpells.map((s) => s.isVariant)).toEqual([false, true]);
        expect(sramSpells[0].variantPairId).toBe(285);
        const entries = mockDb.gameDataChangeLog.createMany.mock.calls.flatMap((call) => call[0].data);
        expect(entries).toHaveLength(4);
        expect(entries.every((e: { dataset: string }) => e.dataset === "CLASS_SPELLS")).toBe(true);
    });

    it("refuse explicitement un snapshot sans dataset spell_types", async () => {
        rmSync(buildSnapshotDatasetFilePath(tmpDir, VERSION, SHA, "spell_types"));
        await expect(
            runGameDataReconciliation({ db: mockDb as never, baseDir: tmpDir, pass: "f", apply: false }),
        ).rejects.toThrow(/Dataset spell_types absent du snapshot/);
    });
});
