/**
 * Plafond disque des cache d'assets siphonnés (`public/uploads/assets-dofus/*`).
 *
 * Avant : chaque cache-miss écrivait sur disque **sans plafond** — une énumération
 * d'ids pouvait remplir le disque du VPS. Ici :
 *   - budget total par défaut 512 Mo (configurable à l'injection pour les tests) ;
 *   - au dépassement, éviction **LRU** (fichiers les plus anciens par mtime) ;
 *   - un fichier entrant plus gros que le plafond est refusé sans rien supprimer ;
 *   - un dossier absent (premier démarrage) n'est jamais une erreur.
 *
 * La sélection est pure (`selectAssetEvictions`) ; la garde balaie les dossiers
 * avec un cache court (60 s) pour ne pas faire un `stat` de 20 000 fichiers à
 * chaque écriture.
 */
import { readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";

export const DEFAULT_ASSETS_DISK_MAX_BYTES = 512 * 1024 * 1024;
const DEFAULT_CACHE_TTL_MS = 60_000;

export interface AssetFileEntry {
    path: string;
    size: number;
    mtimeMs: number;
}

/** Fichiers à supprimer (du plus ancien au plus récent) pour faire place nette. */
export function selectAssetEvictions(
    files: readonly AssetFileEntry[],
    currentTotalBytes: number,
    incomingBytes: number,
    maxBytes: number,
): AssetFileEntry[] {
    if (incomingBytes > maxBytes) return [];
    let total = currentTotalBytes;
    if (total + incomingBytes <= maxBytes) return [];
    const sorted = [...files].sort((a, b) => a.mtimeMs - b.mtimeMs);
    const victims: AssetFileEntry[] = [];
    for (const file of sorted) {
        if (total + incomingBytes <= maxBytes) break;
        victims.push(file);
        total -= file.size;
    }
    return victims;
}

export interface AssetsDiskGuard {
    enforce(
        incomingBytes: number,
        incomingPath?: string,
    ): Promise<{ allowed: boolean; evicted: number; totalBytes: number }>;
    reset(): void;
}

export interface CreateAssetsDiskGuardOptions {
    dirs: readonly string[];
    maxBytes?: number;
    cacheTtlMs?: number;
}

export function createAssetsDiskGuard(options: CreateAssetsDiskGuardOptions): AssetsDiskGuard {
    const maxBytes = options.maxBytes ?? DEFAULT_ASSETS_DISK_MAX_BYTES;
    if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
        throw new Error("maxBytes must be a positive number");
    }
    const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    let cache: { entries: AssetFileEntry[]; totalBytes: number; expiresAt: number } | null = null;
    // Sérialise les décisions (scan / éviction / réservation) : deux écritures concurrentes
    // ne peuvent pas autoriser chacune 500 Mo sur un plafond de 512 Mo.
    let queue: Promise<unknown> = Promise.resolve();

    async function scan(): Promise<{ entries: AssetFileEntry[]; totalBytes: number }> {
        const entries: AssetFileEntry[] = [];
        let totalBytes = 0;
        for (const dir of options.dirs) {
            let dirents;
            try {
                dirents = await readdir(dir, { withFileTypes: true });
            } catch {
                continue; // dossier absent / illisible : rien à évincer
            }
            for (const dirent of dirents) {
                if (!dirent.isFile()) continue;
                const filePath = path.join(dir, dirent.name);
                try {
                    const st = await stat(filePath);
                    if (!st.isFile()) continue;
                    entries.push({ path: filePath, size: st.size, mtimeMs: st.mtimeMs });
                    totalBytes += st.size;
                } catch {
                    // fichier disparu entre readdir et stat
                }
            }
        }
        return { entries, totalBytes };
    }

    async function enforceSerialized(
        incomingBytes: number,
        incomingPath?: string,
    ): Promise<{ allowed: boolean; evicted: number; totalBytes: number }> {
        const bytes = Number.isFinite(incomingBytes) ? Math.max(0, Math.trunc(incomingBytes)) : 0;
        if (bytes > maxBytes) {
            return { allowed: false, evicted: 0, totalBytes: cache?.totalBytes ?? 0 };
        }
        const now = Date.now();
        let state = cache && now < cache.expiresAt ? cache : null;
        if (!state) {
            const scanned = await scan();
            state = { ...scanned, expiresAt: now + cacheTtlMs };
            cache = state;
        }

        // Réécriture d'un asset déjà connu : on remplace son ancienne taille au lieu de la compter 2×.
        if (incomingPath) {
            const existingIdx = state.entries.findIndex((e) => e.path === incomingPath);
            if (existingIdx !== -1) {
                state.totalBytes -= state.entries[existingIdx].size;
                state.entries.splice(existingIdx, 1);
            }
        }

        if (state.totalBytes + bytes <= maxBytes) {
            state.totalBytes += bytes;
            if (incomingPath) {
                state.entries.push({ path: incomingPath, size: bytes, mtimeMs: now });
            }
            return { allowed: true, evicted: 0, totalBytes: state.totalBytes };
        }

        const victims = selectAssetEvictions(state.entries, state.totalBytes, bytes, maxBytes);
        const evictedPaths = new Set<string>();
        let evicted = 0;
        let totalBytes = state.totalBytes;
        for (const victim of victims) {
            try {
                await unlink(victim.path);
                evicted += 1;
                totalBytes -= victim.size;
                evictedPaths.add(victim.path);
            } catch {
                // déjà supprimé / verrouillé : on continue (la taille reste comptée)
            }
        }
        const remaining = state.entries.filter((e) => !evictedPaths.has(e.path));
        const allowed = totalBytes + bytes <= maxBytes;
        if (allowed) {
            totalBytes += bytes;
            if (incomingPath) {
                remaining.push({ path: incomingPath, size: bytes, mtimeMs: now });
            }
        }
        cache = {
            entries: remaining,
            totalBytes,
            expiresAt: now + cacheTtlMs,
        };
        return { allowed, evicted, totalBytes };
    }

    return {
        reset() {
            cache = null;
        },
        enforce(incomingBytes: number, incomingPath?: string) {
            const run = queue.then(
                () => enforceSerialized(incomingBytes, incomingPath),
                () => enforceSerialized(incomingBytes, incomingPath),
            );
            queue = run.then(
                () => undefined,
                () => undefined,
            );
            return run;
        },
    };
}
