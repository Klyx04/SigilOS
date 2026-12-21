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
import { lstat, readdir, readFile, rm, stat, unlink } from "node:fs/promises";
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

export type OrphanGuildStorageFile = {
    filename: string;
    url: string;
    sizeBytes: number;
    modifiedAt: Date;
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

export function isOrphanStorageScope(value: unknown): value is GuildOrphanStorageScope {
    return value === "guilds" || value === "proofs" || value === "public-proofs";
}

/**
 * L'identifiant appartient-il encore à une guilde connue (`id` interne ou snowflake) ?
 * Fail-closed : l'aperçu et la suppression unitaire ne doivent jamais toucher une guilde vivante.
 */
export async function isKnownGuildIdentifier(name: string): Promise<boolean> {
    if (!name) return true;
    const config = await db.guildConfig.findFirst({
        where: { OR: [{ id: name }, { discordGuildId: name }] },
        select: { id: true },
    });
    return !!config;
}

function resolveScopeRoot(scope: GuildOrphanStorageScope, options: GuildOrphansRoots = {}): string | null {
    const { privateRoot, publicRoot } = resolveRoots(options);
    if (scope === "guilds") return path.join(privateRoot, "guilds");
    if (scope === "proofs") return path.join(privateRoot, "proofs");
    if (scope === "public-proofs") return path.join(publicRoot, "proofs");
    return null;
}

function resolveOrphanDirectory(
    scope: GuildOrphanStorageScope,
    name: string,
    options: GuildOrphansRoots = {},
): { baseRoot: string; dirPath: string } | null {
    if (!isOrphanStorageScope(scope) || !isGuildStorageSegment(name)) return null;
    const baseRoot = resolveScopeRoot(scope, options);
    if (!baseRoot) return null;
    const dirPath = path.resolve(baseRoot, name);
    if (!dirPath.startsWith(baseRoot + path.sep)) return null;
    return { baseRoot, dirPath };
}

function resolveOrphanFile(
    scope: GuildOrphanStorageScope,
    name: string,
    relativeFile: string,
    options: GuildOrphansRoots = {},
): string | null {
    const dir = resolveOrphanDirectory(scope, name, options);
    if (!dir || typeof relativeFile !== "string" || !relativeFile || relativeFile.length > 512) return null;
    const segments = relativeFile.split(/[/\\]+/);
    if (segments.some((segment) => !segment || segment === "." || segment === ".." || segment.includes("\0"))) {
        return null;
    }
    const absolute = path.resolve(dir.dirPath, ...segments);
    if (!absolute.startsWith(dir.dirPath + path.sep)) return null;
    return absolute;
}

function orphanFileUrl(scope: GuildOrphanStorageScope, name: string, relativePath: string): string {
    const params = new URLSearchParams({ scope, name, file: relativePath });
    return `/api/god/orphan-storage?${params.toString()}`;
}

async function walkOrphanFiles(
    currentDir: string,
    prefix = "",
): Promise<Array<{ relativePath: string; sizeBytes: number; modifiedAt: Date }>> {
    let entries;
    try {
        entries = await readdir(currentDir, { withFileTypes: true });
    } catch (error: any) {
        if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return [];
        throw error;
    }

    const files: Array<{ relativePath: string; sizeBytes: number; modifiedAt: Date }> = [];
    for (const entry of entries) {
        const absolute = path.join(currentDir, entry.name);
        const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
            files.push(...(await walkOrphanFiles(absolute, relativePath)));
        } else if (entry.isFile()) {
            try {
                const info = await stat(absolute);
                files.push({ relativePath, sizeBytes: info.size, modifiedAt: info.mtime });
            } catch (error: any) {
                if (error?.code !== "ENOENT") throw error;
            }
        }
    }
    return files;
}

/** Liste (lecture seule) les fichiers d'un dossier orphelin, récursivement, avec URL d'aperçu God. */
export async function listOrphanGuildStorageFiles(
    scope: GuildOrphanStorageScope,
    name: string,
    options: GuildOrphansRoots = {},
): Promise<OrphanGuildStorageFile[]> {
    const dir = resolveOrphanDirectory(scope, name, options);
    if (!dir) return [];
    const files = await walkOrphanFiles(dir.dirPath);
    return files
        .sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime() || a.relativePath.localeCompare(b.relativePath))
        .map((file) => ({
            filename: file.relativePath,
            url: orphanFileUrl(scope, name, file.relativePath),
            sizeBytes: file.sizeBytes,
            modifiedAt: file.modifiedAt,
        }));
}

const ORPHAN_MIME_BY_EXT: Record<string, string> = {
    webp: "image/webp",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
};
// Borne mémoire de l'aperçu God : un fichier orphelin anormalement lourd n'est pas servi.
const MAX_ORPHAN_PREVIEW_BYTES = 15 * 1024 * 1024;

/** Lit un fichier d'un dossier orphelin pour l'aperçu God (null si absent / hors allowlist). */
export async function readOrphanGuildStorageFile(
    scope: GuildOrphanStorageScope,
    name: string,
    relativeFile: string,
    options: GuildOrphansRoots = {},
): Promise<{ buffer: Buffer; mimeType: string } | null> {
    const absolute = resolveOrphanFile(scope, name, relativeFile, options);
    if (!absolute) return null;
    try {
        // lstat : refuse les symlinks (un lien dans un dossier orphelin ne doit pas servir
        // un fichier hors racine) et borne la taille avant lecture en mémoire.
        const info = await lstat(absolute);
        if (!info.isFile() || info.size > MAX_ORPHAN_PREVIEW_BYTES) return null;
        const buffer = await readFile(absolute);
        const ext = path.extname(absolute).slice(1).toLowerCase();
        return { buffer, mimeType: ORPHAN_MIME_BY_EXT[ext] ?? "application/octet-stream" };
    } catch (error: any) {
        if (error?.code === "ENOENT" || error?.code === "EISDIR" || error?.code === "ENOTDIR") return null;
        throw error;
    }
}

/** Supprime un fichier précis d'un dossier orphelin (allowlist scope / segment / chemin résolu). */
export async function deleteOrphanGuildStorageFile(
    scope: GuildOrphanStorageScope,
    name: string,
    relativeFile: string,
    options: GuildOrphansRoots = {},
): Promise<{ success: boolean; error?: string }> {
    const absolute = resolveOrphanFile(scope, name, relativeFile, options);
    if (!absolute) return { success: false, error: "Chemin invalide" };
    try {
        await unlink(absolute);
        logger.info("[GuildOrphanCleanup] fichier orphelin supprimé", { scope });
        return { success: true };
    } catch (error: any) {
        if (error?.code === "ENOENT") return { success: false, error: "Fichier introuvable" };
        logger.warn("[GuildOrphanCleanup] suppression d'un fichier orphelin échouée", {
            scope,
            errCode: error?.code ?? "unknown",
        });
        return { success: false, error: "Suppression impossible" };
    }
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
