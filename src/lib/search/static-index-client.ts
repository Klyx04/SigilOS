/**
 * Chargement navigateur de l'index statique du copilote (vague 3).
 *
 * - manifeste relu sans cache (petit) ;
 * - shards versionnés immuables mis en cache (Cache Storage si disponible,
 *   sinon cache HTTP navigateur) ;
 * - aucune donnée privée, aucune requête utilisateur stockée ;
 * - échec silencieux → `null` (les suggestions de pages restent disponibles).
 */
import {
    STATIC_INDEX_CACHE_NAME,
    STATIC_INDEX_FLAGS,
    STATIC_INDEX_MANIFEST_PATH,
    STATIC_INDEX_SHARDS,
    sanitizeStaticEntry,
    type StaticIndexData,
    type StaticIndexEntry,
    type StaticIndexFlag,
    type StaticIndexManifest,
    type StaticIndexShard,
    type StaticIndexShardName,
} from "@/lib/search/static-index";

let indexPromise: Promise<StaticIndexData | null> | null = null;

export function resetStaticIndexCacheForTests(): void {
    indexPromise = null;
}

function isValidManifest(raw: unknown): raw is StaticIndexManifest {
    if (!raw || typeof raw !== "object") return false;
    const record = raw as Record<string, unknown>;
    if (typeof record.version !== "string" || !/^[a-f0-9]{6,32}$/.test(record.version)) return false;
    if (!record.shards || typeof record.shards !== "object") return false;
    return true;
}

async function readCachedJson(url: string): Promise<unknown | null> {
    const cacheStorage = typeof caches !== "undefined" ? caches : null;
    if (cacheStorage) {
        try {
            const cache = await cacheStorage.open(STATIC_INDEX_CACHE_NAME);
            const hit = await cache.match(url);
            if (hit) return await hit.json();
        } catch {
            // Cache Storage indisponible : on retombe sur le fetch.
        }
    }
    try {
        const response = await fetch(url, { credentials: "omit" });
        if (!response.ok) return null;
        if (cacheStorage) {
            try {
                const cache = await cacheStorage.open(STATIC_INDEX_CACHE_NAME);
                await cache.put(url, response.clone());
            } catch {
                // Cache Storage indisponible/plein : le fetch reste la source.
            }
        }
        return await response.json();
    } catch {
        return null;
    }
}

async function loadShardEntries(
    version: string,
    manifestShards: StaticIndexManifest["shards"],
    name: StaticIndexShardName,
): Promise<StaticIndexEntry[]> {
    const relative = manifestShards[name];
    if (typeof relative !== "string") return [];
    if (!/^[a-f0-9]{6,32}\/[a-z-]+\.json$/.test(relative)) return [];
    if (!relative.startsWith(`${version}/`)) return [];
    const url = `/search-index/${relative}`;
    const payload = await readCachedJson(url);
    if (!payload || typeof payload !== "object") return [];
    const entries = (payload as Partial<StaticIndexShard>).entries;
    if (!Array.isArray(entries)) return [];
    const safe: StaticIndexEntry[] = [];
    for (const raw of entries.slice(0, 5000)) {
        const entry = sanitizeStaticEntry(raw);
        if (entry) safe.push(entry);
    }
    return safe;
}

async function fetchStaticIndex(): Promise<StaticIndexData | null> {
    try {
        const manifestResponse = await fetch(STATIC_INDEX_MANIFEST_PATH, {
            credentials: "omit",
            cache: "no-store",
        });
        if (!manifestResponse.ok) return null;
        const rawManifest: unknown = await manifestResponse.json();
        if (!isValidManifest(rawManifest)) return null;
        const manifest = rawManifest;

        const shardResults = await Promise.all(
            STATIC_INDEX_SHARDS.map((name) => loadShardEntries(manifest.version, manifest.shards, name)),
        );
        const entries: StaticIndexEntry[] = [];
        const seen = new Set<string>();
        for (const shardEntries of shardResults) {
            for (const entry of shardEntries) {
                if (seen.has(entry.id)) continue;
                seen.add(entry.id);
                entries.push(entry);
            }
        }
        return entries.length > 0 ? { version: manifest.version, entries } : null;
    } catch {
        return null;
    }
}

/** Charge (une seule fois par onglet) l'index statique ; `null` si indisponible. */
export function loadStaticIndex(): Promise<StaticIndexData | null> {
    if (!indexPromise) {
        indexPromise = fetchStaticIndex().then((data) => {
            if (!data) indexPromise = null;
            return data;
        });
    }
    return indexPromise;
}

/** Filtre d'affichage type `UserContext` → flags reconnus par l'index. */
export function staticFlagsFromContext(ctx: Partial<Record<string, unknown>> | null | undefined): Record<StaticIndexFlag, boolean> {
    const flags = {} as Record<StaticIndexFlag, boolean>;
    for (const flag of STATIC_INDEX_FLAGS) {
        flags[flag] = ctx?.[flag] === true;
    }
    return flags;
}
