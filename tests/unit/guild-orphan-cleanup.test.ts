/**
 * Lot 2 — nettoyage des orphelins déjà présents (stockage VPS + lignes en base).
 *
 * Ce que ce verrou protège :
 * 1. l'analyse ne liste QUE des dossiers d'identifiants de guilde valides (CUID / snowflake)
 *    absents de `GuildConfig` ; un dossier tiers (ex. `assets`) ou une guilde vivante reste intact ;
 * 2. le nettoyage supprime ces dossiers, laisse les voisins vivants, et purge les lignes
 *    `guildId NOT IN (ids internes ∪ snowflakes connus)` dans les tables cloisonnées ;
 * 3. un échec sur une table n'empêche pas les autres nettoyages ;
 * 4. les actions God sont gardées super-admin + rate-limitées ;
 * 5. les preuves de succès sont écrites dans `guilds/{id}/achievements` (comptage « Succès »).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, writeFile, access, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("@/lib/prisma", () => {
    const delegate = () => ({ count: vi.fn(), deleteMany: vi.fn() });
    const db: any = {
        guildConfig: { findMany: vi.fn() },
    };
    for (const key of [
        "dreamRun",
        "raidLiveSession",
        "imageHash",
        "timedRoleGrant",
        "guildRecoveryClaim",
        "rushPresence",
        "bombRank",
        "bombScore",
        "geoguesserRank",
        "geoguesserScore",
        "geoguesserSession",
        "buildVote",
        "memberRegistryComment",
        "marketAuditLog",
        "telemetryEvent",
        "godDelegate",
        "godAccessGrant",
        "docPage",
    ]) {
        db[key] = delegate();
    }
    return { db };
});
vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { db } from "@/lib/prisma";
import {
    cleanupGuildOrphans,
    deleteOrphanGuildStorageDirs,
    listOrphanGuildStorageDirs,
    scanGuildOrphans,
} from "@/server/guild-orphan-cleanup";

const mockDb = db as any;
const CUID = "cm5guildconfig0001abcd";
const DISCORD_ID = "123456789012345678";
const ORPHAN_CUID = "cm5guildconfig9999orph";
const ORPHAN_SNOWFLAKE = "987654321098765432";
const OTHER_ORPHAN_SNOWFLAKE = "111122223333444455";

const ALL_TABLES = [
    "dreamRun",
    "raidLiveSession",
    "imageHash",
    "timedRoleGrant",
    "guildRecoveryClaim",
    "rushPresence",
    "bombRank",
    "bombScore",
    "geoguesserRank",
    "geoguesserScore",
    "geoguesserSession",
    "buildVote",
    "memberRegistryComment",
    "marketAuditLog",
    "telemetryEvent",
    "godDelegate",
    "godAccessGrant",
    "docPage",
];

let sandbox = "";
let privateRoot = "";
let publicRoot = "";

async function exists(target: string): Promise<boolean> {
    try {
        await access(target);
        return true;
    } catch {
        return false;
    }
}

async function createFixture() {
    const files: Array<{ dir: string; name: string; size: number }> = [
        { dir: path.join(privateRoot, "guilds", CUID), name: "alive.webp", size: 5 },
        { dir: path.join(privateRoot, "guilds", ORPHAN_CUID), name: "old-banner.webp", size: 11 },
        { dir: path.join(privateRoot, "proofs", ORPHAN_SNOWFLAKE), name: "old-proof.webp", size: 17 },
        { dir: path.join(privateRoot, "proofs", DISCORD_ID), name: "alive-proof.webp", size: 7 },
        { dir: path.join(publicRoot, "proofs", OTHER_ORPHAN_SNOWFLAKE), name: "legacy.webp", size: 23 },
        // Dossier non-identifiant : jamais listé, jamais supprimé.
        { dir: path.join(privateRoot, "guilds", "assets"), name: "keep.webp", size: 3 },
    ];
    for (const file of files) {
        await mkdir(file.dir, { recursive: true });
        await writeFile(path.join(file.dir, file.name), Buffer.alloc(file.size));
    }
}

beforeEach(async () => {
    vi.clearAllMocks();
    sandbox = await mkdtemp(path.join(tmpdir(), "sigilos-guild-orphans-"));
    privateRoot = path.join(sandbox, "private_uploads");
    publicRoot = path.join(sandbox, "public", "uploads");
    mockDb.guildConfig.findMany.mockResolvedValue([{ id: CUID, discordGuildId: DISCORD_ID }]);
    for (const key of ALL_TABLES) {
        mockDb[key].count.mockResolvedValue(0);
        mockDb[key].deleteMany.mockResolvedValue({ count: 0 });
    }
});

afterEach(async () => {
    await rm(sandbox, { recursive: true, force: true });
});

describe("analyse des orphelins de stockage", () => {
    it("ne liste que les dossiers d'identifiants valides absents de GuildConfig", async () => {
        await createFixture();

        const dirs = await listOrphanGuildStorageDirs(new Set([CUID, DISCORD_ID]), { privateRoot, publicRoot });

        expect(dirs.map((d) => `${d.scope}:${d.name}`).sort()).toEqual([
            `guilds:${ORPHAN_CUID}`,
            `proofs:${ORPHAN_SNOWFLAKE}`,
            `public-proofs:${OTHER_ORPHAN_SNOWFLAKE}`,
        ]);
        expect(dirs.find((d) => d.name === ORPHAN_CUID)).toMatchObject({ files: 1, bytes: 11 });
        expect(dirs.find((d) => d.name === ORPHAN_SNOWFLAKE)).toMatchObject({ files: 1, bytes: 17 });
        expect(dirs.find((d) => d.name === OTHER_ORPHAN_SNOWFLAKE)).toMatchObject({ files: 1, bytes: 23 });
    });

    it("ne supprime que les dossiers orphelins listés et laisse les guildes vivantes et dossiers tiers", async () => {
        await createFixture();
        const dirs = await listOrphanGuildStorageDirs(new Set([CUID, DISCORD_ID]), { privateRoot, publicRoot });

        const result = await deleteOrphanGuildStorageDirs(dirs, { privateRoot, publicRoot });

        expect(result).toMatchObject({ directoriesDeleted: 3, filesDeleted: 3, bytesFreed: 51, failed: 0 });
        expect(await exists(path.join(privateRoot, "guilds", ORPHAN_CUID))).toBe(false);
        expect(await exists(path.join(privateRoot, "proofs", ORPHAN_SNOWFLAKE))).toBe(false);
        expect(await exists(path.join(publicRoot, "proofs", OTHER_ORPHAN_SNOWFLAKE))).toBe(false);
        expect(await exists(path.join(privateRoot, "guilds", CUID, "alive.webp"))).toBe(true);
        expect(await exists(path.join(privateRoot, "proofs", DISCORD_ID, "alive-proof.webp"))).toBe(true);
        expect(await exists(path.join(privateRoot, "guilds", "assets", "keep.webp"))).toBe(true);
    });
});

describe("rapport et nettoyage complets (stockage + base)", () => {
    it("le rapport compte les lignes orphelines de chaque table (guildId NOT IN ids connus)", async () => {
        await createFixture();
        mockDb.telemetryEvent.count.mockResolvedValue(4);
        mockDb.dreamRun.count.mockResolvedValue(2);

        const report = await scanGuildOrphans({ privateRoot, publicRoot });

        expect(report.knownGuilds).toBe(1);
        expect(report.storageDirs).toHaveLength(3);
        expect(report.storageTotalFiles).toBe(3);
        expect(report.storageTotalBytes).toBe(51);
        expect(report.dbTotalRows).toBe(6);
        expect(report.dbTables.find((t) => t.table === "TelemetryEvent")).toMatchObject({ rows: 4 });
        expect(report.dbTables.find((t) => t.table === "DreamRun")).toMatchObject({ rows: 2 });
        const scope = { guildId: { notIn: [CUID, DISCORD_ID] } };
        expect(mockDb.telemetryEvent.count).toHaveBeenCalledWith({ where: scope });
    });

    it("le nettoyage supprime dossiers orphelins + lignes, et laisse les guildes vivantes", async () => {
        await createFixture();
        mockDb.dreamRun.deleteMany.mockResolvedValue({ count: 2 });
        mockDb.telemetryEvent.deleteMany.mockResolvedValue({ count: 4 });

        const result = await cleanupGuildOrphans({ privateRoot, publicRoot });

        expect(result.storage).toMatchObject({ directoriesDeleted: 3, filesDeleted: 3, bytesFreed: 51, failed: 0 });
        expect(result.database.rowsDeleted).toBe(6);
        expect(result.database.failedTables).toEqual([]);
        expect(result.database.tables.find((t) => t.table === "TelemetryEvent")).toMatchObject({ rowsDeleted: 4 });
        const scope = { guildId: { notIn: [CUID, DISCORD_ID] } };
        expect(mockDb.telemetryEvent.deleteMany).toHaveBeenCalledWith({ where: scope });
        expect(mockDb.imageHash.deleteMany).toHaveBeenCalledWith({ where: scope });
        expect(await exists(path.join(privateRoot, "guilds", CUID, "alive.webp"))).toBe(true);
    });

    it("un échec sur une table n'empêche pas les autres nettoyages et est rapporté", async () => {
        await createFixture();
        mockDb.dreamRun.deleteMany.mockRejectedValue(new Error("boom"));
        mockDb.telemetryEvent.deleteMany.mockResolvedValue({ count: 3 });
        mockDb.imageHash.deleteMany.mockResolvedValue({ count: 1 });

        const result = await cleanupGuildOrphans({ privateRoot, publicRoot });

        expect(result.database.failedTables).toEqual(["DreamRun"]);
        expect(result.database.rowsDeleted).toBe(4);
        expect(mockDb.raidLiveSession.deleteMany).toHaveBeenCalledTimes(1);
    });
});

describe("actions God et comptage du stockage Succès", () => {
    const STORAGE_ACTIONS = readFileSync("src/server/actions/storage-actions.ts", "utf8");
    const PROFILE_ACTIONS = readFileSync("src/server/actions/profile-actions.ts", "utf8");

    it("getGuildOrphansReport et cleanupGuildOrphans exigent super-admin + rate-limit", () => {
        const getFn = STORAGE_ACTIONS.slice(STORAGE_ACTIONS.indexOf("export async function getGuildOrphansReport"));
        expect(getFn).toContain("isSuperAdmin()");
        const cleanFn = STORAGE_ACTIONS.slice(STORAGE_ACTIONS.indexOf("export async function cleanupGuildOrphans"));
        expect(cleanFn).toContain("isSuperAdmin()");
        expect(cleanFn).toContain("rateLimit(");
        expect(cleanFn).toContain("cleanupGuildOrphansCore");
    });

    it("les preuves de succès sont écrites dans guilds/{id}/achievements (et non proofs/{snowflake})", () => {
        const bloc = PROFILE_ACTIONS.slice(
            PROFILE_ACTIONS.indexOf("const uploadRelativeDir"),
            PROFILE_ACTIONS.indexOf("const submission = await (db as any).achievementSubmission.create"),
        );
        expect(bloc).toContain("const uploadRelativeDir = `guilds/${guildConfig.id}/achievements`;");
        expect(bloc).not.toContain("proofs/${guildConfig.discordGuildId}");
    });
});
