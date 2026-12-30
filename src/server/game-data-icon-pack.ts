/**
 * Stockage serveur du pack d'icônes du client Dofus (Lot F7).
 *
 * Les chunks NDJSON gzip sont reçus dans `private_uploads/game-data/icons/packs/<packId>/`
 * (même volume persistant que les snapshots), vérifiés (taille + sha256 + WebP), puis
 * appliqués dans le volume d'assets `public/uploads/assets-dofus/` :
 *   - objets : `<id>.webp` (id d'entité) ;
 *   - monstres : `<id>.webp` (id d'entité) ;
 *   - sprites de monstres : `<gfx>.sprite.webp` (espace apparence) ;
 *   - sorts : `sort_<iconId>.webp` (espace icône).
 *
 * Cycle de vie : un fichier inchangé (même sha256) n'est pas réécrit, un fichier modifié est
 * remplacé atomiquement, et un fichier disparu du nouveau pack est **archivé** dans
 * `assets-dofus/.archive/<famille>/` (jamais supprimé, jamais servi par le proxy).
 * L'état installé est un JSON gzip atomique dans `private_uploads/game-data/icons/installed.json.gz`.
 */

import { createHash, randomBytes } from "crypto";
import {
    access,
    mkdir,
    open,
    readFile,
    readdir,
    rename,
    rm,
    stat,
    writeFile,
} from "fs/promises";
import path from "path";
import { gunzipSync, gzipSync } from "zlib";
import { logger } from "@/lib/logger";
import {
    GAME_DATA_ICON_FAMILIES,
    GAME_DATA_ICON_FAMILY_ASSET_TYPE,
    GAME_DATA_ICON_FAMILY_MAX_ENTRIES,
    GAME_DATA_ICON_MAX_CHUNK_UNCOMPRESSED_BYTES,
    GAME_DATA_ICON_MAX_ENTRY_BYTES,
    GAME_DATA_ICON_MAX_LINE_BYTES,
    GAME_DATA_ICON_MAX_TOTAL_BYTES,
    GAME_DATA_ICON_PENDING_MAX_AGE_HOURS,
    gameDataIconPackEntrySchema,
    gameDataIconPackManifestSchema,
    gameDataIconTargetFileName,
    isValidWebpIcon,
    type GameDataIconFamily,
    type GameDataIconPackChunk,
    type GameDataIconPackEntry,
    type GameDataIconPackManifest,
    type GameDataIconPackStatusView,
} from "@/lib/game-data-icon-pack";

export interface GameDataIconPackRoots {
    privateRoot: string;
    assetsRoot: string;
}

export function defaultGameDataIconPackRoots(): GameDataIconPackRoots {
    return {
        privateRoot: path.resolve(process.cwd(), "private_uploads"),
        assetsRoot: path.resolve(process.cwd(), "public", "uploads", "assets-dofus"),
    };
}

export type InitGameDataIconPackResult =
    | { ok: true; packId: string; status: "receiving" | "complete"; missing: number[] }
    | { ok: false; status: 400 | 409; error: string };

export type RecordGameDataIconPackChunkResult =
    | { ok: true }
    | { ok: false; status: 400 | 404 | 409; error: string };

export type CompleteGameDataIconPackResult =
    | {
          ok: true;
          status: "complete";
          alreadyComplete: boolean;
          packId: string;
          clientVersion: string;
          scale: string;
          totals: { entries: number; bytes: number; chunks: number };
          families: Record<GameDataIconFamily, number>;
          written: number;
          unchanged: number;
          archived: number;
      }
    | { ok: false; status: 400 | 404 | 409; error: string; missing?: number[] };

interface InstalledIconState extends GameDataIconPackStatusView {
    schema: 1;
    chunkCount: number;
    files: Record<GameDataIconFamily, Record<string, string>>;
}

const PACK_ID_RE = /^[a-f0-9]{64}$/;
const COMPLETE_LOCK_STALE_MS = 10 * 60 * 1000;

function sha256Hex(data: Buffer): string {
    return createHash("sha256").update(data).digest("hex");
}

function stableStringify(value: unknown): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
}

function emptyFamilyRecord<T>(value: () => T): Record<GameDataIconFamily, T> {
    return {
        items: value(),
        monsters: value(),
        monster_sprites: value(),
        spells: value(),
        achievements: value(),
        challenges: value(),
        npcs: value(),
    };
}

function iconsRoot(roots: GameDataIconPackRoots): string {
    return path.resolve(roots.privateRoot, "game-data", "icons");
}

function packsRoot(roots: GameDataIconPackRoots): string {
    return path.join(iconsRoot(roots), "packs");
}

function packDir(roots: GameDataIconPackRoots, packId: string): string {
    if (!PACK_ID_RE.test(packId)) throw new Error("Identifiant de pack invalide");
    return path.join(packsRoot(roots), packId);
}

function packManifestPath(roots: GameDataIconPackRoots, packId: string): string {
    return path.join(packDir(roots, packId), "manifest.json");
}

function packChunkPath(roots: GameDataIconPackRoots, packId: string, index: number): string {
    return path.join(packDir(roots, packId), "chunks", `${index}.gz`);
}

function installedStatePath(roots: GameDataIconPackRoots): string {
    return path.join(iconsRoot(roots), "installed.json.gz");
}

function completeLockPath(roots: GameDataIconPackRoots): string {
    return path.join(iconsRoot(roots), "complete.lock");
}

/**
 * Verrou d'exclusion mutuelle entre deux clôtures de pack (fichier créé en `wx`) : une
 * clôture concurrente est refusée proprement (409) plutôt que d'entrelacer écritures,
 * archivage et état final. Un verrou orphelin de > 10 min (process tué) est repris.
 */
async function acquireCompleteLock(roots: GameDataIconPackRoots): Promise<(() => Promise<void>) | null> {
    const lockPath = completeLockPath(roots);
    await mkdir(path.dirname(lockPath), { recursive: true });
    for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
            const handle = await open(lockPath, "wx");
            try {
                await handle.writeFile(
                    JSON.stringify({ pid: process.pid, at: new Date().toISOString() }),
                    "utf8",
                );
            } finally {
                await handle.close();
            }
            return async () => {
                await rm(lockPath, { force: true }).catch(() => undefined);
            };
        } catch (error) {
            if ((error as NodeJS.ErrnoException)?.code !== "EEXIST") throw error;
            try {
                const info = await stat(lockPath);
                if (Date.now() - info.mtimeMs > COMPLETE_LOCK_STALE_MS) {
                    await rm(lockPath, { force: true }).catch(() => undefined);
                    continue;
                }
            } catch {
                continue;
            }
            return null;
        }
    }
    return null;
}

export function gameDataIconAssetFilePath(
    roots: GameDataIconPackRoots,
    family: GameDataIconFamily,
    target: number,
): string {
    return path.join(
        roots.assetsRoot,
        GAME_DATA_ICON_FAMILY_ASSET_TYPE[family],
        gameDataIconTargetFileName(family, target),
    );
}

function archiveFilePath(roots: GameDataIconPackRoots, family: GameDataIconFamily, target: number): string {
    return path.join(
        roots.assetsRoot,
        ".archive",
        family,
        gameDataIconTargetFileName(family, target),
    );
}

async function writeFileAtomic(targetPath: string, data: Buffer): Promise<void> {
    await mkdir(path.dirname(targetPath), { recursive: true });
    const tmp = `${targetPath}.${process.pid}.${Date.now()}.${randomBytes(6).toString("hex")}.tmp`;
    try {
        await writeFile(tmp, data);
        await rename(tmp, targetPath);
    } catch (error) {
        await rm(tmp, { force: true }).catch(() => undefined);
        throw error;
    }
}

async function readJsonFile(targetPath: string): Promise<unknown | null> {
    try {
        return JSON.parse(await readFile(targetPath, "utf8"));
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
        throw error;
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseInstalledState(value: unknown): InstalledIconState | null {
    if (!isRecord(value) || value.schema !== 1) return null;
    if (
        typeof value.packId !== "string" ||
        typeof value.clientVersion !== "string" ||
        typeof value.scale !== "string" ||
        typeof value.installedAt !== "string" ||
        !isRecord(value.files) ||
        !isRecord(value.counts) ||
        !isRecord(value.bytes)
    ) {
        return null;
    }
    const files = emptyFamilyRecord<Record<string, string>>(() => ({}));
    const counts = emptyFamilyRecord<number>(() => 0);
    const bytes = emptyFamilyRecord<number>(() => 0);
    for (const family of GAME_DATA_ICON_FAMILIES) {
        const rawFiles = value.files[family];
        if (isRecord(rawFiles)) {
            for (const [target, sha] of Object.entries(rawFiles)) {
                if (typeof sha === "string" && PACK_ID_RE.test(sha)) files[family][target] = sha;
            }
        }
        counts[family] = Math.max(0, Math.trunc(Number(value.counts[family]) || 0));
        bytes[family] = Math.max(0, Math.trunc(Number(value.bytes[family]) || 0));
    }
    const rawLastRun = isRecord(value.lastRun) ? value.lastRun : null;
    const lastRun = rawLastRun
        ? {
              written: Math.max(0, Math.trunc(Number(rawLastRun.written) || 0)),
              unchanged: Math.max(0, Math.trunc(Number(rawLastRun.unchanged) || 0)),
              archived: Math.max(0, Math.trunc(Number(rawLastRun.archived) || 0)),
              entries: Math.max(0, Math.trunc(Number(rawLastRun.entries) || 0)),
              bytes: Math.max(0, Math.trunc(Number(rawLastRun.bytes) || 0)),
          }
        : null;
    const totalEntries = GAME_DATA_ICON_FAMILIES.reduce((sum, family) => sum + counts[family], 0);
    const totalBytes = GAME_DATA_ICON_FAMILIES.reduce((sum, family) => sum + bytes[family], 0);
    return {
        schema: 1,
        packId: value.packId,
        clientVersion: value.clientVersion,
        scale: value.scale,
        installedAt: value.installedAt,
        counts,
        bytes,
        totalEntries,
        totalBytes,
        lastRun,
        chunkCount: Math.max(0, Math.trunc(Number(value.chunkCount) || 0)),
        files,
    };
}

async function readInstalledState(roots: GameDataIconPackRoots): Promise<InstalledIconState | null> {
    try {
        const raw = await readFile(installedStatePath(roots));
        let parsed: unknown;
        try {
            parsed = JSON.parse(gunzipSync(raw).toString("utf8"));
        } catch {
            parsed = JSON.parse(raw.toString("utf8"));
        }
        const state = parseInstalledState(parsed);
        if (!state) {
            logger.warn("[GameDataIconPack] état installé illisible (ignoré)");
        }
        return state;
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
        logger.warn("[GameDataIconPack] lecture de l'état installé impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return null;
    }
}

async function loadPendingManifest(
    roots: GameDataIconPackRoots,
    packId: string,
): Promise<GameDataIconPackManifest | null> {
    try {
        const raw = await readJsonFile(packManifestPath(roots, packId));
        if (!raw) return null;
        const parsed = gameDataIconPackManifestSchema.safeParse(raw);
        return parsed.success ? parsed.data : null;
    } catch {
        // Manifeste corrompu / illisible : traité comme absent (jamais 500).
        return null;
    }
}

async function prunePendingPacks(roots: GameDataIconPackRoots, keepPackId: string): Promise<void> {
    try {
        const root = packsRoot(roots);
        const entries = await readdir(root, { withFileTypes: true });
        const maxAgeMs = GAME_DATA_ICON_PENDING_MAX_AGE_HOURS * 60 * 60 * 1000;
        const now = Date.now();
        for (const entry of entries) {
            if (!entry.isDirectory() || !PACK_ID_RE.test(entry.name) || entry.name === keepPackId) continue;
            const manifestPath = path.join(root, entry.name, "manifest.json");
            let mtimeMs = now;
            try {
                mtimeMs = (await stat(manifestPath)).mtimeMs;
            } catch {
                try {
                    mtimeMs = (await stat(path.join(root, entry.name))).mtimeMs;
                } catch {
                    continue;
                }
            }
            if (now - mtimeMs > maxAgeMs) {
                await rm(path.join(root, entry.name), { recursive: true, force: true }).catch(() => undefined);
            }
        }
    } catch {
        // dossier absent / prune best-effort
    }
}

async function isChunkPresent(
    roots: GameDataIconPackRoots,
    packId: string,
    chunk: GameDataIconPackChunk,
): Promise<boolean> {
    try {
        const info = await stat(packChunkPath(roots, packId, chunk.index));
        return info.isFile() && info.size === chunk.gzip_bytes;
    } catch {
        return false;
    }
}

/** Initialise (ou reprend) un pack : idempotent par hash canonique du manifeste. */
export async function initGameDataIconPack(
    manifest: GameDataIconPackManifest,
    roots: GameDataIconPackRoots = defaultGameDataIconPackRoots(),
): Promise<InitGameDataIconPackResult> {
    const parsed = gameDataIconPackManifestSchema.safeParse(manifest);
    if (!parsed.success) return { ok: false, status: 400, error: "Manifeste d'icônes invalide" };
    const valid = parsed.data;
    const packId = sha256Hex(Buffer.from(stableStringify(valid), "utf8"));

    const installed = await readInstalledState(roots);
    if (installed?.packId === packId) {
        return { ok: true, packId, status: "complete", missing: [] };
    }

    const manifestPath = packManifestPath(roots, packId);
    const existing = await loadPendingManifest(roots, packId);
    if (!existing) {
        await writeFileAtomic(manifestPath, Buffer.from(JSON.stringify(valid), "utf8"));
    }
    await prunePendingPacks(roots, packId);

    const missing: number[] = [];
    for (const chunk of valid.chunks) {
        if (!(await isChunkPresent(roots, packId, chunk))) missing.push(chunk.index);
    }
    return { ok: true, packId, status: "receiving", missing };
}

/** Reçoit un chunk gzip : taille + sha256 vérifiés contre le manifeste, écriture atomique. */
export async function recordGameDataIconPackChunk(
    packId: string,
    index: number,
    gzBuffer: Buffer,
    roots: GameDataIconPackRoots = defaultGameDataIconPackRoots(),
): Promise<RecordGameDataIconPackChunkResult> {
    if (!PACK_ID_RE.test(packId)) return { ok: false, status: 400, error: "Identifiant de pack invalide" };
    if (!Number.isInteger(index) || index < 0) return { ok: false, status: 400, error: "Index de chunk invalide" };

    const installed = await readInstalledState(roots);
    if (installed?.packId === packId) {
        return { ok: false, status: 409, error: "Pack déjà installé" };
    }
    const manifest = await loadPendingManifest(roots, packId);
    if (!manifest) return { ok: false, status: 404, error: "Pack inconnu" };
    const chunk = manifest.chunks.find((item) => item.index === index);
    if (!chunk) return { ok: false, status: 400, error: "Chunk absent du manifeste" };
    if (gzBuffer.length !== chunk.gzip_bytes || sha256Hex(gzBuffer) !== chunk.sha256) {
        return { ok: false, status: 400, error: "Hash ou taille du chunk invalide" };
    }
    await writeFileAtomic(packChunkPath(roots, packId, index), gzBuffer);
    return { ok: true };
}

class IconPackValidationError extends Error {}

/** Exécute `worker` sur `items` avec une concurrence bornée (écritures disque en parallèle). */
async function runWithConcurrency<T>(
    items: readonly T[],
    limit: number,
    worker: (item: T) => Promise<void>,
): Promise<void> {
    let cursor = 0;
    const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
        for (;;) {
            const index = cursor;
            cursor += 1;
            if (index >= items.length) return;
            await worker(items[index]);
        }
    });
    await Promise.all(runners);
}

async function scanChunkEntries(
    roots: GameDataIconPackRoots,
    packId: string,
    chunk: GameDataIconPackChunk,
    onEntry: (entry: GameDataIconPackEntry) => void | Promise<void>,
): Promise<void> {
    const chunkPath = packChunkPath(roots, packId, chunk.index);
    const gz = await readFile(chunkPath);
    if (gz.length !== chunk.gzip_bytes || sha256Hex(gz) !== chunk.sha256) {
        throw new IconPackValidationError(`Chunk ${chunk.index} : hash ou taille invalide`);
    }
    let raw: Buffer;
    try {
        raw = gunzipSync(gz, {
            maxOutputLength: Math.min(GAME_DATA_ICON_MAX_CHUNK_UNCOMPRESSED_BYTES, chunk.uncompressed_bytes),
        });
    } catch {
        throw new IconPackValidationError(`Chunk ${chunk.index} : gzip illisible ou trop volumineux`);
    }
    if (raw.length !== chunk.uncompressed_bytes) {
        throw new IconPackValidationError(`Chunk ${chunk.index} : taille décompressée inattendue`);
    }
    if (sha256Hex(raw) !== chunk.content_sha256) {
        throw new IconPackValidationError(`Chunk ${chunk.index} : empreinte du contenu invalide`);
    }

    let start = 0;
    let count = 0;
    while (start < raw.length) {
        let end = raw.indexOf(0x0a, start);
        if (end === -1) end = raw.length;
        let line = raw.subarray(start, end);
        if (line.length > 0 && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1);
        start = end + 1;
        if (line.length === 0) {
            throw new IconPackValidationError(`Chunk ${chunk.index} : ligne vide`);
        }
        if (line.length > GAME_DATA_ICON_MAX_LINE_BYTES) {
            throw new IconPackValidationError(`Chunk ${chunk.index} : ligne trop longue`);
        }
        let json: unknown;
        try {
            json = JSON.parse(line.toString("utf8"));
        } catch {
            throw new IconPackValidationError(`Chunk ${chunk.index} : JSON illisible`);
        }
        const parsed = gameDataIconPackEntrySchema.safeParse(json);
        if (!parsed.success) {
            throw new IconPackValidationError(`Chunk ${chunk.index} : entrée invalide`);
        }
        count += 1;
        if (count > chunk.entries) {
            throw new IconPackValidationError(`Chunk ${chunk.index} : trop d'entrées`);
        }
        await onEntry(parsed.data);
    }
    if (count !== chunk.entries) {
        throw new IconPackValidationError(`Chunk ${chunk.index} : nombre d'entrées inattendu`);
    }
}

function decodeIconEntry(entry: GameDataIconPackEntry): Buffer {
    const buffer = Buffer.from(entry.data, "base64");
    if (buffer.length === 0 || buffer.length > GAME_DATA_ICON_MAX_ENTRY_BYTES) {
        throw new IconPackValidationError("Taille d'icône invalide");
    }
    if (buffer.toString("base64") !== entry.data) {
        throw new IconPackValidationError("Base64 d'icône non canonique");
    }
    if (!isValidWebpIcon(buffer)) {
        throw new IconPackValidationError("Fichier WebP invalide");
    }
    return buffer;
}

/** Nom d'archive unique : ne remplace jamais une archive existante (Windows et Linux). */
async function uniqueArchiveFilePath(
    roots: GameDataIconPackRoots,
    family: GameDataIconFamily,
    target: number,
): Promise<string> {
    const primary = archiveFilePath(roots, family, target);
    const parsed = path.parse(primary);
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const candidate =
            attempt === 0
                ? primary
                : path.join(
                      parsed.dir,
                      `${parsed.name}.${Date.now()}.${randomBytes(3).toString("hex")}${parsed.ext}`,
                  );
        try {
            await access(candidate);
        } catch {
            return candidate;
        }
    }
    throw new Error("Chemin d'archive introuvable");
}

/** Clôture et applique un pack complet dans le volume d'assets (sérialisée, idempotente). */
export async function completeGameDataIconPack(
    packId: string,
    roots: GameDataIconPackRoots = defaultGameDataIconPackRoots(),
): Promise<CompleteGameDataIconPackResult> {
    if (!PACK_ID_RE.test(packId)) return { ok: false, status: 400, error: "Identifiant de pack invalide" };
    let release: (() => Promise<void>) | null;
    try {
        release = await acquireCompleteLock(roots);
    } catch (error) {
        logger.error("[GameDataIconPack] verrou d'application impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return { ok: false, status: 409, error: "Application du pack impossible" };
    }
    if (!release) {
        return { ok: false, status: 409, error: "Application du pack déjà en cours" };
    }
    try {
        return await completeGameDataIconPackLocked(packId, roots);
    } finally {
        await release();
    }
}

async function completeGameDataIconPackLocked(
    packId: string,
    roots: GameDataIconPackRoots,
): Promise<CompleteGameDataIconPackResult> {
    const previous = await readInstalledState(roots);
    if (previous?.packId === packId) {
        return {
            ok: true,
            status: "complete",
            alreadyComplete: true,
            packId,
            clientVersion: previous.clientVersion,
            scale: previous.scale,
            totals: {
                entries: previous.totalEntries,
                bytes: previous.totalBytes,
                chunks: previous.chunkCount,
            },
            families: previous.counts,
            written: 0,
            unchanged: 0,
            archived: 0,
        };
    }

    const manifest = await loadPendingManifest(roots, packId);
    if (!manifest) return { ok: false, status: 404, error: "Pack inconnu" };

    const missing: number[] = [];
    for (const chunk of manifest.chunks) {
        if (!(await isChunkPresent(roots, packId, chunk))) missing.push(chunk.index);
    }
    if (missing.length > 0) {
        return { ok: false, status: 409, error: "Pack incomplet", missing };
    }

    const familyCounts = emptyFamilyRecord<number>(() => 0);
    const familyBytes = emptyFamilyRecord<number>(() => 0);
    const seenTargets = new Set<string>();
    let totalEntries = 0;
    let totalBytes = 0;

    try {
        // Passe 1 — validation intégrale AVANT toute écriture dans le volume servi.
        for (const chunk of manifest.chunks) {
            await scanChunkEntries(roots, packId, chunk, (entry) => {
                const key = `${entry.family}:${entry.target}`;
                if (seenTargets.has(key)) {
                    throw new IconPackValidationError(`Entrée dupliquée : ${key}`);
                }
                seenTargets.add(key);
                const buffer = decodeIconEntry(entry);
                familyCounts[entry.family] += 1;
                familyBytes[entry.family] += buffer.length;
                if (familyCounts[entry.family] > GAME_DATA_ICON_FAMILY_MAX_ENTRIES[entry.family]) {
                    throw new IconPackValidationError(`Trop d'entrées pour ${entry.family}`);
                }
                totalEntries += 1;
                totalBytes += buffer.length;
                if (totalEntries > manifest.totals.entries || totalBytes > GAME_DATA_ICON_MAX_TOTAL_BYTES) {
                    throw new IconPackValidationError("Pack trop volumineux");
                }
            });
        }
        if (totalEntries !== manifest.totals.entries || totalBytes !== manifest.totals.bytes) {
            throw new IconPackValidationError("Totaux du pack différents du manifeste");
        }

        // Passe 2 — écriture atomique des fichiers nouveaux ou modifiés (concurrence bornée :
        // ~30k fichiers sur le volume doivent tenir dans le délai HTTP de clôture).
        const nextFiles = emptyFamilyRecord<Record<string, string>>(() => ({}));
        let written = 0;
        let unchanged = 0;
        for (const chunk of manifest.chunks) {
            const entries: GameDataIconPackEntry[] = [];
            await scanChunkEntries(roots, packId, chunk, (entry) => {
                entries.push(entry);
            });
            await runWithConcurrency(entries, 16, async (entry) => {
                const buffer = decodeIconEntry(entry);
                const sha = sha256Hex(buffer);
                const targetKey = String(entry.target);
                const filePath = gameDataIconAssetFilePath(roots, entry.family, entry.target);
                const previousSha = previous?.files?.[entry.family]?.[targetKey];
                if (previousSha === sha) {
                    try {
                        await access(filePath);
                        nextFiles[entry.family][targetKey] = sha;
                        unchanged += 1;
                        return;
                    } catch {
                        // fichier absent malgré l'état : on le réécrit
                    }
                }
                await writeFileAtomic(filePath, buffer);
                nextFiles[entry.family][targetKey] = sha;
                written += 1;
            });
        }

        // Archivage des cibles disparues du nouveau pack (jamais supprimées).
        let archived = 0;
        if (previous) {
            for (const family of GAME_DATA_ICON_FAMILIES) {
                const previousMap = previous.files[family] ?? {};
                const nextMap = nextFiles[family];
                for (const targetKey of Object.keys(previousMap)) {
                    if (nextMap[targetKey] !== undefined) continue;
                    const target = Number(targetKey);
                    if (!Number.isInteger(target) || target <= 0) continue;
                    const sourcePath = gameDataIconAssetFilePath(roots, family, target);
                    try {
                        await stat(sourcePath);
                    } catch {
                        continue;
                    }
                    try {
                        const destination = await uniqueArchiveFilePath(roots, family, target);
                        await mkdir(path.dirname(destination), { recursive: true });
                        await rename(sourcePath, destination);
                        archived += 1;
                    } catch (error) {
                        logger.warn("[GameDataIconPack] archivage impossible", {
                            family,
                            target,
                            error: error instanceof Error ? error.message : String(error),
                        });
                    }
                }
            }
        }

        const state: InstalledIconState = {
            schema: 1,
            packId,
            clientVersion: manifest.client.version,
            scale: manifest.scale,
            installedAt: new Date().toISOString(),
            counts: familyCounts,
            bytes: familyBytes,
            totalEntries,
            totalBytes,
            lastRun: { written, unchanged, archived, entries: totalEntries, bytes: totalBytes },
            chunkCount: manifest.chunks.length,
            files: nextFiles,
        };
        await writeFileAtomic(
            installedStatePath(roots),
            gzipSync(Buffer.from(JSON.stringify(state), "utf8"), { level: 9 }),
        );
        await rm(packDir(roots, packId), { recursive: true, force: true }).catch(() => undefined);

        return {
            ok: true,
            status: "complete",
            alreadyComplete: false,
            packId,
            clientVersion: manifest.client.version,
            scale: manifest.scale,
            totals: { entries: totalEntries, bytes: totalBytes, chunks: manifest.chunks.length },
            families: familyCounts,
            written,
            unchanged,
            archived,
        };
    } catch (error) {
        if (error instanceof IconPackValidationError) {
            return { ok: false, status: 400, error: error.message };
        }
        logger.error("[GameDataIconPack] application impossible", {
            packId,
            error: error instanceof Error ? error.message : String(error),
        });
        return { ok: false, status: 409, error: "Application du pack impossible" };
    }
}

/** État installé pour God (sans la table des hashes par fichier). */
export async function readGameDataIconPackStatus(
    roots: GameDataIconPackRoots = defaultGameDataIconPackRoots(),
): Promise<GameDataIconPackStatusView | null> {
    const state = await readInstalledState(roots);
    if (!state) return null;
    return {
        packId: state.packId,
        clientVersion: state.clientVersion,
        scale: state.scale,
        installedAt: state.installedAt,
        counts: state.counts,
        bytes: state.bytes,
        totalEntries: state.totalEntries,
        totalBytes: state.totalBytes,
        lastRun: state.lastRun,
    };
}
