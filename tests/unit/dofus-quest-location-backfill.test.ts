import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Garde du backfill des localisations de quêtes (carte du monde, 30/12/2026). */
describe("backfill-dofus-quest-locations — garde ops", () => {
    const scriptPath = "scripts/backfill-dofus-quest-locations.ts";

    it("existe, est en dry-run par défaut, accepte --apply et journalise via logger", () => {
        expect(existsSync(scriptPath)).toBe(true);
        const src = readFileSync(scriptPath, "utf8");
        expect(src).toMatch(/const apply = process\.argv\.includes\("--apply"\)/);
        expect(src).toContain("if (!apply)");
        expect(src).toContain("logger.info(");
        expect(src).toContain('mode: apply ? "apply" : "dry-run"');
        expect(src).toContain('where: { entryKind: "QUEST" }');
        expect(src).not.toMatch(/\bconsole\.(?:log|info|warn|error)\s*\(/);
    });

    it("la migration est strictement additive (colonne + index, aucun DROP)", () => {
        const migrationPath =
            "prisma/migrations/20271230120000_add_dofus_quest_tile_keys/migration.sql";
        expect(existsSync(migrationPath)).toBe(true);
        const sql = readFileSync(migrationPath, "utf8");
        expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS "tileKeys" TEXT\[\] NOT NULL DEFAULT/);
        expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS "DofusQuestEntry_mapId_idx"/);
        expect(sql).toMatch(/USING GIN \("tileKeys"\)/);
        expect(sql).not.toMatch(/\bDROP\b|\bDELETE\b|\bTRUNCATE\b/i);
    });
});
