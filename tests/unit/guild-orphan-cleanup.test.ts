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
        guildConfig: { findMany: vi.fn(), findFirst: vi.fn() },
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
        "atelierRank",
        "atelierScore",
        "skullKingRank",
        "skullKingScore",
        "skullKingMatchPlayer",
        "skullKingMatch",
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
    deleteOrphanGuildStorageFile,
    isKnownGuildIdentifier,
    isOrphanStorageScope,
    listOrphanGuildStorageDirs,
    listOrphanGuildStorageFiles,
    readOrphanGuildStorageFile,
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
    "atelierRank",
    "atelierScore",
    "skullKingRank",
    "skullKingScore",
    "skullKingMatchPlayer",
    "skullKingMatch",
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
// GodDelegate / GodAccessGrant restent hors du nettoyage orphelin (guildId libre, scopes God) :
// ils ne sont purgés que par la suppression explicite d'une guilde.
const ORPHAN_TABLES = ALL_TABLES.filter((key) => key !== "godDelegate" && key !== "godAccessGrant");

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
    mockDb.guildConfig.findFirst.mockResolvedValue(null);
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
        expect(report.dbTables.some((t) => t.table === "GodDelegate" || t.table === "GodAccessGrant")).toBe(false);
        expect(mockDb.godDelegate.count).not.toHaveBeenCalled();
        expect(mockDb.godAccessGrant.count).not.toHaveBeenCalled();
        const scope = { guildId: { notIn: [CUID, DISCORD_ID] } };
        expect(mockDb.telemetryEvent.count).toHaveBeenCalledWith({ where: scope });
    });

    it("sans aucune guilde connue, l'analyse et le nettoyage refusent (fail-closed)", async () => {
        await createFixture();
        mockDb.guildConfig.findMany.mockResolvedValue([]);

        await expect(scanGuildOrphans({ privateRoot, publicRoot })).rejects.toThrow(/Aucune guilde connue/);
        await expect(cleanupGuildOrphans({ privateRoot, publicRoot })).rejects.toThrow(/Aucune guilde connue/);
        expect(mockDb.telemetryEvent.deleteMany).not.toHaveBeenCalled();
        expect(await exists(path.join(privateRoot, "guilds", ORPHAN_CUID))).toBe(true);
    });

    it("si la liste des guildes change pendant le scan, le nettoyage s'arrête sans rien supprimer", async () => {
        await createFixture();
        mockDb.guildConfig.findMany
            .mockResolvedValueOnce([{ id: CUID, discordGuildId: DISCORD_ID }])
            .mockResolvedValueOnce([
                { id: CUID, discordGuildId: DISCORD_ID },
                { id: "cm5newguild0000000000000x", discordGuildId: "222233334444555566" },
            ]);

        await expect(cleanupGuildOrphans({ privateRoot, publicRoot })).rejects.toThrow(/changé pendant l'analyse/);

        expect(mockDb.dreamRun.deleteMany).not.toHaveBeenCalled();
        expect(await exists(path.join(privateRoot, "guilds", ORPHAN_CUID, "old-banner.webp"))).toBe(true);
    });

    it("un comptage en échec est signalé dans le rapport sans masquer les autres tables", async () => {
        await createFixture();
        mockDb.dreamRun.count.mockRejectedValue(new Error("db indisponible"));
        mockDb.telemetryEvent.count.mockResolvedValue(3);

        const report = await scanGuildOrphans({ privateRoot, publicRoot });

        expect(report.dbFailedTables).toEqual(["DreamRun"]);
        expect(report.dbTotalRows).toBe(3);
        expect(report.dbTables.some((t) => t.table === "DreamRun")).toBe(false);
        expect(report.dbTables.find((t) => t.table === "TelemetryEvent")).toMatchObject({ rows: 3 });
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
        for (const table of ORPHAN_TABLES) {
            expect(mockDb[table].deleteMany, `${table} doit être purgée`).toHaveBeenCalledWith({ where: scope });
        }
        expect(mockDb.godDelegate.deleteMany).not.toHaveBeenCalled();
        expect(mockDb.godAccessGrant.deleteMany).not.toHaveBeenCalled();
        expect(await exists(path.join(privateRoot, "guilds", CUID, "alive.webp"))).toBe(true);
    });

    it("refuse un nom de dossier hors allowlist (traversée) sans rien supprimer", async () => {
        await mkdir(privateRoot, { recursive: true });
        const outside = path.join(privateRoot, "evil-keep.webp");
        await writeFile(outside, Buffer.from("keep"));

        const result = await deleteOrphanGuildStorageDirs(
            [{ scope: "guilds", name: "../evil", files: 1, bytes: 4 }],
            { privateRoot, publicRoot },
        );

        expect(result).toMatchObject({ directoriesDeleted: 0, filesDeleted: 0, bytesFreed: 0, failed: 0 });
        expect(await exists(outside)).toBe(true);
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

describe("aperçu des fichiers d'un dossier orphelin", () => {
    it("liste récursivement les fichiers avec une URL d'aperçu God encodée", async () => {
        await createFixture();
        await mkdir(path.join(privateRoot, "guilds", ORPHAN_CUID, "proofs"), { recursive: true });
        await writeFile(path.join(privateRoot, "guilds", ORPHAN_CUID, "proofs", "kama.webp"), Buffer.alloc(7));

        const files = await listOrphanGuildStorageFiles("guilds", ORPHAN_CUID, { privateRoot, publicRoot });

        expect(files).toHaveLength(2);
        const banner = files.find((f) => f.filename === "old-banner.webp");
        const nested = files.find((f) => f.filename === "proofs/kama.webp");
        expect(banner).toMatchObject({ sizeBytes: 11 });
        expect(nested).toMatchObject({ sizeBytes: 7 });
        expect(banner?.modifiedAt).toBeInstanceOf(Date);
        expect(banner?.url).toContain("/api/god/orphan-storage?");
        expect(banner?.url).toContain(`scope=guilds`);
        expect(nested?.url).toContain("file=proofs%2Fkama.webp");
        expect(isOrphanStorageScope("guilds")).toBe(true);
        expect(isOrphanStorageScope("public-proofs")).toBe(true);
        expect(isOrphanStorageScope("assets")).toBe(false);
    });

    it("lit un fichier en aperçu (privé et legacy public) avec le bon type MIME", async () => {
        await createFixture();

        const privateFile = await readOrphanGuildStorageFile("guilds", ORPHAN_CUID, "old-banner.webp", { privateRoot, publicRoot });
        expect(privateFile?.mimeType).toBe("image/webp");
        expect(privateFile?.buffer.length).toBe(11);

        const legacy = await readOrphanGuildStorageFile("public-proofs", OTHER_ORPHAN_SNOWFLAKE, "legacy.webp", { privateRoot, publicRoot });
        expect(legacy?.mimeType).toBe("image/webp");
        expect(legacy?.buffer.length).toBe(23);
    });

    it("refuse toute traversée de chemin en lecture comme en suppression", async () => {
        await createFixture();
        await mkdir(privateRoot, { recursive: true });
        const outside = path.join(privateRoot, "outside.webp");
        await writeFile(outside, Buffer.from("keep"));

        expect(await readOrphanGuildStorageFile("guilds", ORPHAN_CUID, "../outside.webp", { privateRoot, publicRoot })).toBeNull();
        expect(await readOrphanGuildStorageFile("guilds", "../evil", "outside.webp", { privateRoot, publicRoot })).toBeNull();
        await expect(
            deleteOrphanGuildStorageFile("guilds", ORPHAN_CUID, "../outside.webp", { privateRoot, publicRoot }),
        ).resolves.toMatchObject({ success: false });
        expect(await exists(outside)).toBe(true);
        expect(await exists(path.join(privateRoot, "guilds", ORPHAN_CUID, "old-banner.webp"))).toBe(true);
    });

    it("supprime un fichier précis d'un dossier orphelin sans toucher aux autres", async () => {
        await createFixture();
        await mkdir(path.join(privateRoot, "guilds", ORPHAN_CUID, "proofs"), { recursive: true });
        await writeFile(path.join(privateRoot, "guilds", ORPHAN_CUID, "proofs", "kama.webp"), Buffer.alloc(7));

        const result = await deleteOrphanGuildStorageFile("guilds", ORPHAN_CUID, "proofs/kama.webp", { privateRoot, publicRoot });

        expect(result.success).toBe(true);
        expect(await exists(path.join(privateRoot, "guilds", ORPHAN_CUID, "proofs", "kama.webp"))).toBe(false);
        expect(await exists(path.join(privateRoot, "guilds", ORPHAN_CUID, "old-banner.webp"))).toBe(true);
    });

    it("reconnaît une guilde vivante (id interne ou snowflake) pour la refuser en aperçu", async () => {
        mockDb.guildConfig.findFirst.mockResolvedValueOnce({ id: CUID });
        expect(await isKnownGuildIdentifier(CUID)).toBe(true);
        mockDb.guildConfig.findFirst.mockResolvedValueOnce(null);
        expect(await isKnownGuildIdentifier(ORPHAN_CUID)).toBe(false);
        expect(mockDb.guildConfig.findFirst).toHaveBeenCalledWith({
            where: { OR: [{ id: CUID }, { discordGuildId: CUID }] },
            select: { id: true },
        });
    });
});

describe("actions God et comptage du stockage Succès", () => {
    const STORAGE_ACTIONS = readFileSync("src/server/actions/storage-actions.ts", "utf8");
    const PROFILE_ACTIONS = readFileSync("src/server/actions/profile-actions.ts", "utf8");

    const actionBlock = (name: string): string => {
        const start = STORAGE_ACTIONS.indexOf(`export async function ${name}`);
        if (start === -1) return "";
        const rest = STORAGE_ACTIONS.slice(start + 1);
        const next = rest.search(/\nexport async function /);
        return next === -1 ? STORAGE_ACTIONS.slice(start) : STORAGE_ACTIONS.slice(start, start + 1 + next);
    };

    it("getGuildOrphansReport exige super-admin avant le cache et l'analyse", () => {
        const fn = actionBlock("getGuildOrphansReport");
        expect(fn).not.toBe("");
        const guard = fn.indexOf("isSuperAdmin()");
        const scan = fn.indexOf("scanGuildOrphans()");
        expect(guard).toBeGreaterThan(-1);
        expect(scan).toBeGreaterThan(guard);
        expect(fn).toContain("orphanReportCache");
        expect(fn).not.toContain("cleanupGuildOrphansCore");
    });

    it("cleanupGuildOrphans exige super-admin puis rate-limit, et invalide les caches", () => {
        const fn = actionBlock("cleanupGuildOrphans");
        expect(fn).not.toBe("");
        const guard = fn.indexOf("isSuperAdmin()");
        const rl = fn.indexOf("rateLimit(");
        const core = fn.indexOf("cleanupGuildOrphansCore()");
        expect(guard).toBeGreaterThan(-1);
        expect(rl).toBeGreaterThan(guard);
        expect(core).toBeGreaterThan(rl);
        expect(fn).toContain("orphanReportCache = null");
        expect(fn).toContain("storageScanCache = null");
    });

    it("les preuves de succès sont écrites dans guilds/{id}/achievements (et non proofs/{snowflake})", () => {
        const bloc = PROFILE_ACTIONS.slice(
            PROFILE_ACTIONS.indexOf("const uploadRelativeDir"),
            PROFILE_ACTIONS.indexOf("const submission = await (db as any).achievementSubmission.create"),
        );
        expect(bloc).toContain("const uploadRelativeDir = `guilds/${guildConfig.id}/achievements`;");
        expect(bloc).not.toContain("proofs/${guildConfig.discordGuildId}");
    });

    it("l'aperçu d'un dossier orphelin exige super-admin (liste + suppression d'un fichier rate-limitée)", () => {
        const readFn = actionBlock("getOrphanGuildStorageFiles");
        expect(readFn).not.toBe("");
        expect(readFn.indexOf("isSuperAdmin()")).toBeGreaterThan(-1);
        expect(readFn.indexOf("isSuperAdmin()")).toBeLessThan(readFn.indexOf("listOrphanGuildStorageFiles"));
        expect(readFn.indexOf("isOrphanStorageScope")).toBeGreaterThan(-1);
        const readKnown = readFn.indexOf("isKnownGuildIdentifier(name)");
        expect(readKnown).toBeGreaterThan(-1);
        expect(readKnown).toBeLessThan(readFn.indexOf("listOrphanGuildStorageFiles"));

        const deleteFn = actionBlock("deleteOrphanGuildStorageFileAction");
        expect(deleteFn).not.toBe("");
        const guard = deleteFn.indexOf("isSuperAdmin()");
        const rl = deleteFn.indexOf("rateLimit(");
        const known = deleteFn.indexOf("isKnownGuildIdentifier(name)");
        const core = deleteFn.indexOf("deleteOrphanGuildStorageFileCore");
        expect(guard).toBeGreaterThan(-1);
        expect(rl).toBeGreaterThan(guard);
        expect(known).toBeGreaterThan(rl);
        expect(core).toBeGreaterThan(known);
        expect(deleteFn).toContain("orphanReportCache = null");
    });

    it("la route d'aperçu God est gardée super-admin, zod-validée, orpheline-only et non cachée", () => {
        const route = readFileSync("src/app/api/god/orphan-storage/route.ts", "utf8");
        expect(route).toContain("isSuperAdmin()");
        expect(route).toContain("querySchema.safeParse");
        expect(route).toContain("isKnownGuildIdentifier(name)");
        expect(route).toContain("readOrphanGuildStorageFile(scope, name, file)");
        expect(route).toContain("private, no-store");
        expect(route).toContain("X-Content-Type-Options");
        const guard = route.indexOf("isSuperAdmin()");
        const known = route.indexOf("isKnownGuildIdentifier(name)");
        const read = route.indexOf("readOrphanGuildStorageFile(scope, name, file)");
        expect(guard).toBeGreaterThan(-1);
        expect(known).toBeGreaterThan(guard);
        expect(read).toBeGreaterThan(known);
    });
});
