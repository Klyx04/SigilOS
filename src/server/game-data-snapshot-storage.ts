/**
 * Stockage disque des snapshots client (Lot 2) dans `private_uploads/game-data/snapshots/`.
 *
 * Toute construction de chemin passe par `clientSnapshotStorageSegments` (version regex,
 * sha256 hex, nom de dataset dans l'allowlist) et vérifie que le résultat reste sous la racine
 * `private_uploads` — aucune traversée de chemin possible depuis un nom de dataset ou une
 * version venus du réseau. Écriture atomique (tmp + rename), suppression best-effort.
 */

import { randomBytes } from "crypto";
import { access, mkdir, readFile, rename, rm, rmdir, writeFile } from "fs/promises";
import path from "path";
import {
    GAME_DATA_SNAPSHOT_CHANGES_FILENAME,
    GAME_DATA_SNAPSHOT_DATASETS_SUBDIR,
    GAME_DATA_SNAPSHOT_MANIFEST_FILENAME,
    clientSnapshotDatasetFilename,
    clientSnapshotStorageSegments,
} from "@/lib/game-data-client-snapshots";

export function gameDataPrivateUploadsRoot(): string {
    return path.resolve(process.cwd(), "private_uploads");
}

/** Dossier d'un snapshot : `private_uploads/game-data/snapshots/<version>/<sha12>/`. */
export function clientSnapshotDir(clientVersion: string, snapshotSha256: string): string {
    const root = gameDataPrivateUploadsRoot();
    const dir = path.resolve(root, ...clientSnapshotStorageSegments(clientVersion, snapshotSha256));
    if (dir !== root && !dir.startsWith(root + path.sep)) {
        throw new Error("Chemin de snapshot hors de private_uploads");
    }
    return dir;
}

export function clientSnapshotDatasetPath(clientVersion: string, snapshotSha256: string, datasetName: string): string {
    return path.join(
        clientSnapshotDir(clientVersion, snapshotSha256),
        GAME_DATA_SNAPSHOT_DATASETS_SUBDIR,
        clientSnapshotDatasetFilename(datasetName),
    );
}

export function clientSnapshotChangesPath(clientVersion: string, snapshotSha256: string): string {
    return path.join(clientSnapshotDir(clientVersion, snapshotSha256), GAME_DATA_SNAPSHOT_CHANGES_FILENAME);
}

export function clientSnapshotManifestPath(clientVersion: string, snapshotSha256: string): string {
    return path.join(clientSnapshotDir(clientVersion, snapshotSha256), GAME_DATA_SNAPSHOT_MANIFEST_FILENAME);
}

/** Fichier d'édition du changelog Discord (Lot 2 ter) : `game-data/changelogs/<snapshotId>.json`. */
export function clientChangelogEditionPath(snapshotId: string): string {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(snapshotId)) throw new Error("snapshotId invalide");
    const root = gameDataPrivateUploadsRoot();
    const dir = path.resolve(root, "game-data", "changelogs");
    if (!dir.startsWith(root + path.sep)) throw new Error("Chemin de changelog hors de private_uploads");
    return path.join(dir, `${snapshotId}.json`);
}

/** Écriture atomique : fichier temporaire unique dans le même dossier puis rename. */
export async function writeClientSnapshotFileAtomic(targetPath: string, data: Buffer): Promise<void> {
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

export async function readClientSnapshotFile(targetPath: string): Promise<Buffer> {
    return readFile(targetPath);
}

export async function clientSnapshotFileExists(targetPath: string): Promise<boolean> {
    try {
        await access(targetPath);
        return true;
    } catch {
        return false;
    }
}

/** Supprime le dossier d'un snapshot (purge de rétention) — jamais bloquant. */
export async function removeClientSnapshotDir(clientVersion: string, snapshotSha256: string): Promise<void> {
    try {
        const dir = clientSnapshotDir(clientVersion, snapshotSha256);
        await rm(dir, { recursive: true, force: true });
        // Nettoie le dossier de version s'il est devenu vide (rmdir échoue sinon, sans effet).
        await rmdir(path.dirname(dir)).catch(() => undefined);
    } catch {
        // best-effort : un dossier orphelin sera repris à la purge suivante
    }
}
