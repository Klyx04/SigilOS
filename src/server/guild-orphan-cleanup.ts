/**
 * Lot 2 — analyse et nettoyage des **orphelins déjà présents** après suppression de guildes :
 *
 * 1. **Stockage** : dossiers `private_uploads/guilds/{id}`, `private_uploads/proofs/{id}` et
 *    ancien `public/uploads/proofs/{id}` dont l'identifiant (CUID ou snowflake) n'appartient
 *    plus à aucune `GuildConfig`. Seuls les segments d'identifiant valides sont considérés,
 *    jamais un dossier tiers (`assets`, etc.), et les guildes vivantes sont laissées intactes.
 * 2. **Base** : lignes des tables cloisonnées sans cascade (`guild-scoped-tables.ts`) dont le
 *    `guildId` renseigné n'est plus connu (union id interne + snowflake). Les lignes plateforme
 *    (`guildId` null) et `SupportTicket` sont conservées.
 *
 * Le rapport est en lecture seule ; le nettoyage est appelé par une action God super-admin,
 * rate-limitée, avec confirmation UI. Aucun identifiant de guilde n'est journalisé.
 */
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { measureStorageTree } from "@/server/guild-purge-storage";
import { GUILD_SCOPED_TABLES } from "@/server/guild-scoped-tables";

export type GuildOrphanStorageScope = "guilds" | "proofs" | "public-proofs";

export type OrphanStorageDir = {
    scope: GuildOrphanStorageScope;
    name: string;
    files: number;
    bytes: number;
};

export type GuildOrphansReport = {
    knownGuilds: number;
    storageDirs: OrphanStorageDir[];
    storageTotalBytes: number;
    storageTotalFiles: number;
    dbTables: Array<{ table: string; rows: number }>;
    dbFailedTables: string[];
    dbTotalRows: number;
};

export type GuildOrphansCleanupResult = {
    storage: { directoriesDeleted: number; filesDeleted: number; bytesFreed: number; failed: number };
    database: {
        rowsDeleted: number;
        tables: Array<{ table: string; rowsDeleted: number }>;
        failedTables: string[];
    };
};

export type GuildOrphansRoots = {
    /** Racine de `private_uploads` (surcharge réservée aux tests). */
    privateRoot?: string;
    /** Racine de `public/uploads` (surcharge réservée aux tests). */
    publicRoot?: string;
};

const CUID_SEGMENT = /^[a-z0-9]{20,32}$/i;
const SNOWFLAKE_SEGMENT = /^\d{17,20}$/;

/** Un nom de dossier sous `guilds/` ou `proofs/` est-il un identifiant de guilde plausible ? */
export function isGuildStorageSegment(name: string): boolean {
    return CUID_SEGMENT.test(name) || SNOWFLAKE_SEGMENT.test(name);
}

function resolveRoots(options: GuildOrphansRoots = {}) {
    return {
        privateRoot: path.resolve(options.privateRoot ?? path.join(process.cwd(), "private_uploads")),
        publicRoot: path.resolve(options.publicRoot ?? path.join(process.cwd(), "public", "uploads")),
    };
}

async function listRootOrphans(
    rootPath: string,
    scope: GuildOrphanStorageScope,
    knownIds: Set<string>,
): Promise<OrphanStorageDir[]> {
    let entries;
    try {
        entries = await readdir(rootPath, { withFileTypes: true });
    } catch (error: any) {
        if (error?.code === "ENOENT") return [];
        throw error;
    }

    const orphans: OrphanStorageDir[] = [];
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (!isGuildStorageSegment(entry.name)) continue;
        if (knownIds.has(entry.name)) continue;
        const measured = await measureStorageTree(path.join(rootPath, entry.name));
        if (!measured.exists) continue;
        orphans.push({ scope, name: entry.name, files: measured.files, bytes: measured.bytes });
    }
    return orphans;
}

export async function listOrphanGuildStorageDirs(
    knownIds: Iterable<string>,
    options: GuildOrphansRoots = {},
): Promise<OrphanStorageDir[]> {
    const known = knownIds instanceof Set ? knownIds : new Set(knownIds);
    const { privateRoot, publicRoot } = resolveRoots(options);

    const groups = await Promise.all([
        listRootOrphans(path.join(privateRoot, "guilds"), "guilds", known),
        listRootOrphans(path.join(privateRoot, "proofs"), "proofs", known),
        listRootOrphans(path.join(publicRoot, "proofs"), "public-proofs", known),
    ]);

    return groups
        .flat()
        .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
}

export async function deleteOrphanGuildStorageDirs(
    dirs: OrphanStorageDir[],
    options: GuildOrphansRoots = {},
): Promise<{ directoriesDeleted: number; filesDeleted: number; bytesFreed: number; failed: number }> {
    const { privateRoot, publicRoot } = resolveRoots(options);
    const rootByScope: Record<GuildOrphanStorageScope, string> = {
        guilds: path.join(privateRoot, "guilds"),
        proofs: path.join(privateRoot, "proofs"),
        "public-proofs": path.join(publicRoot, "proofs"),
    };

    const result = { directoriesDeleted: 0, filesDeleted: 0, bytesFreed: 0, failed: 0 };

    for (const dir of dirs) {
        const baseRoot = rootByScope[dir.scope];
        if (!baseRoot || !isGuildStorageSegment(dir.name)) continue;
        const absolute = path.resolve(baseRoot, dir.name);
        if (!absolute.startsWith(baseRoot + path.sep)) {
            result.failed += 1;
            continue;
        }

        try {
            const measured = await measureStorageTree(absolute);
            if (!measured.exists) continue;
            await rm(absolute, { recursive: true, force: true });
            result.directoriesDeleted += 1;
            result.filesDeleted += measured.files;
            result.bytesFreed += measured.bytes;
        } catch (error: any) {
            result.failed += 1;
            logger.warn("[GuildOrphanCleanup] suppression d'un dossier orphelin échouée", {
                scope: dir.scope,
                errCode: error?.code ?? "unknown",
            });
        }
    }

    return result;
}

async function loadKnownGuildIdentifiers(): Promise<{
    knownGuilds: number;
    knownIds: string[];
    knownSet: Set<string>;
}> {
    const configs = await db.guildConfig.findMany({
        select: { id: true, discordGuildId: true },
    });
    const knownIds = configs.flatMap((config) => [config.id, config.discordGuildId]);
    // Fail-closed : sans aucune guilde connue, `notIn: []` et le scan rendraient TOUT orphelin.
    if (configs.length === 0 || knownIds.length === 0) {
        throw new Error("Aucune guilde connue — analyse/nettoyage refusé (fail-closed)");
    }
    return { knownGuilds: configs.length, knownIds, knownSet: new Set(knownIds) };
}

function sameIdentifierSet(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    const setA = new Set(a);
    return b.every((id) => setA.has(id));
}

/** Rapport en lecture seule : dossiers orphelins (taille réelle) + lignes orphelines par table. */
export async function scanGuildOrphans(options: GuildOrphansRoots = {}): Promise<GuildOrphansReport> {
    const { knownGuilds, knownIds, knownSet } = await loadKnownGuildIdentifiers();
    const storageDirs = await listOrphanGuildStorageDirs(knownSet, options);

    const dbTables: Array<{ table: string; rows: number }> = [];
    const dbFailedTables: string[] = [];
    let dbTotalRows = 0;

    const tablesWithCount = GUILD_SCOPED_TABLES.filter((table) => typeof table.countOrphans === "function");
    const counts = await Promise.all(
        tablesWithCount.map(async (table) => {
            try {
                return { ok: true as const, table: table.name, rows: await table.countOrphans!(knownIds) };
            } catch (error) {
                logger.warn("[GuildOrphanCleanup] comptage orphelin impossible", {
                    table: table.name,
                    err: error instanceof Error ? error.message : String(error),
                });
                return { ok: false as const, table: table.name };
            }
        }),
    );

    for (const entry of counts) {
        if (entry.ok) {
            dbTables.push({ table: entry.table, rows: entry.rows });
            dbTotalRows += entry.rows;
        } else {
            dbFailedTables.push(entry.table);
        }
    }

    return {
        knownGuilds,
        storageDirs,
        storageTotalBytes: storageDirs.reduce((sum, dir) => sum + dir.bytes, 0),
        storageTotalFiles: storageDirs.reduce((sum, dir) => sum + dir.files, 0),
        dbTables,
        dbFailedTables,
        dbTotalRows,
    };
}

/** Nettoie les dossiers orphelins puis les lignes orphelines ; best-effort isolé par cible. */
export async function cleanupGuildOrphans(
    options: GuildOrphansRoots = {},
): Promise<GuildOrphansCleanupResult> {
    const initial = await loadKnownGuildIdentifiers();
    const orphanDirs = await listOrphanGuildStorageDirs(initial.knownSet, options);

    // Anti-course : le scan disque peut être long. Si une guilde a été créée ou supprimée
    // entre-temps, on refuse de détruire quoi que ce soit à partir d'un snapshot périmé.
    const fresh = await loadKnownGuildIdentifiers();
    if (!sameIdentifierSet(initial.knownIds, fresh.knownIds)) {
        throw new Error("La liste des guildes a changé pendant l'analyse — relance le nettoyage.");
    }

    const storage = await deleteOrphanGuildStorageDirs(orphanDirs, options);

    const tables: Array<{ table: string; rowsDeleted: number }> = [];
    const failedTables: string[] = [];
    let rowsDeleted = 0;

    const tablesWithDelete = GUILD_SCOPED_TABLES.filter((table) => typeof table.deleteOrphans === "function");
    for (const table of tablesWithDelete) {
        try {
            const deleted = await table.deleteOrphans!(fresh.knownIds);
            tables.push({ table: table.name, rowsDeleted: deleted });
            rowsDeleted += deleted;
        } catch (error) {
            failedTables.push(table.name);
            logger.warn("[GuildOrphanCleanup] suppression orpheline impossible", {
                table: table.name,
                err: error instanceof Error ? error.message : String(error),
            });
        }
    }

    if (storage.directoriesDeleted > 0 || rowsDeleted > 0 || storage.failed > 0 || failedTables.length > 0) {
        logger.info("[GuildOrphanCleanup] nettoyage terminé", {
            directoriesDeleted: storage.directoriesDeleted,
            filesDeleted: storage.filesDeleted,
            bytesFreed: storage.bytesFreed,
            storageFailed: storage.failed,
            rowsDeleted,
            failedTables: failedTables.length,
        });
    }

    return {
        storage,
        database: { rowsDeleted, tables, failedTables },
    };
}
