/**
 * Rattachement **pur** des quêtes aux tuiles HD de la carte du monde.
 *
 * Pourquoi ce module : `DofusQuestEntry.mapId` n'était jamais renseigné (mesure
 * locale du 30/12/2026 : 0/921) et les coordonnées vivent dans `coords`
 * (`{ x, y, worldId }`), `positions`, les objectifs de `GameQuest.contentJson`
 * et la carte de départ `GameQuest.imageUrl`. Ici on calcule, sans I/O, les
 * clés de tuile (`worldId:x:y`) et de carte (`map:<id>`) d'une quête, puis le
 * backfill les écrit et l'action carte les interroge par index.
 *
 * Règles vérifiées :
 *  - `(0, 0)` du monde 1 reste « position inconnue » (même règle que
 *    `hasKnownGameCoords`) ; un sous-monde > 1 peut avoir une vraie carte à (0,0) ;
 *  - les cartes `worldMap: -1` (intérieurs) sont projetées sur le monde de leur
 *    sous-zone quand il est unique, sinon sur le seul monde positif présent aux
 *    mêmes coordonnées ; sinon elles ne restent qu'une clé `map:<id>` ;
 *  - `rush-quest-positions.json` n'est qu'un **repli** quand aucune autre source
 *    ne localise la quête (évite les conflits départ/objectif mesurés).
 */

export const MAX_TILE_COORD = 10_000;
export const MAX_TILE_WORLD = 999;
export const MAX_TILE_KEYS = 64;
export const MAX_OBJECTIVE_MAP_IDS = 32;

export interface QuestTileMap {
    id: number;
    x: number;
    y: number;
    worldMap: number;
    subAreaId?: number | null;
    outdoor?: boolean;
}

export interface QuestTileIndex {
    mapById: Map<number, QuestTileMap>;
    /** `${worldMap}:${x}:${y}` → cartes (monde positif ou -1). */
    mapsByTile: Map<string, QuestTileMap[]>;
    /** Sous-zone → mondes positifs qui la portent. */
    worldsBySubArea: Map<number, Set<number>>;
    /** `x:y` → mondes positifs qui ont une carte à ces coordonnées. */
    worldsByCoords: Map<string, Set<number>>;
}

export type QuestLocationSource = "coords" | "positions" | "image" | "objective" | "rush";

export interface ResolvedQuestLocation {
    tileKey: string | null;
    mapId: number | null;
    worldId: number | null;
    x: number;
    y: number;
    source: QuestLocationSource;
}

export interface QuestLocationInput {
    coords?: unknown;
    positions?: unknown;
    objectives?: unknown;
    /** `mapId` extrait de `GameQuest.imageUrl` (carte de départ DofusDB). */
    imageMapId?: number | null;
    /** `mapId` des objectifs de `GameQuest.contentJson`. */
    contentObjectiveMapIds?: readonly number[] | null;
}

export interface QuestLocationResult {
    tileKeys: string[];
    locations: ResolvedQuestLocation[];
    primary: { worldId: number; x: number; y: number; mapId: number } | null;
}

export function tileKey(worldId: number, x: number, y: number): string {
    return `${worldId}:${x}:${y}`;
}

export function mapKey(mapId: number): string {
    return `map:${mapId}`;
}

export function isValidTileCoordinate(worldId: number, x: number, y: number): boolean {
    if (!Number.isInteger(worldId) || worldId < 1 || worldId > MAX_TILE_WORLD) return false;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
    if (Math.abs(x) > MAX_TILE_COORD || Math.abs(y) > MAX_TILE_COORD) return false;
    if (x === 0 && y === 0 && worldId === 1) return false;
    return true;
}

function isValidMapId(value: unknown): value is number {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647;
}

function readInt(value: unknown): number | null {
    if (typeof value === "number") return Number.isInteger(value) ? value : null;
    if (typeof value === "string" && value.trim() !== "") {
        const n = Number(value);
        return Number.isInteger(n) ? n : null;
    }
    return null;
}

function asArray(value: unknown): unknown[] {
    if (Array.isArray(value)) return value;
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
    return [];
}

/** Construit l'index des cartes depuis `worldmap.json.maps` (tolérant aux formes brutes). */
export function buildQuestTileIndex(maps: readonly unknown[] | null | undefined): QuestTileIndex {
    const index: QuestTileIndex = {
        mapById: new Map(),
        mapsByTile: new Map(),
        worldsBySubArea: new Map(),
        worldsByCoords: new Map(),
    };
    if (!Array.isArray(maps)) return index;

    for (const raw of maps) {
        if (!raw || typeof raw !== "object") continue;
        const record = raw as Record<string, unknown>;
        const id = Number(record.id);
        const x = Number(record.x);
        const y = Number(record.y);
        const worldMap = Number(record.worldMap);
        if (!isValidMapId(id) || !Number.isInteger(x) || !Number.isInteger(y)) continue;
        if (!Number.isInteger(worldMap) || worldMap < -1 || worldMap > MAX_TILE_WORLD) continue;
        const subAreaRaw = record.subAreaId;
        const subAreaId =
            subAreaRaw != null && Number.isInteger(Number(subAreaRaw)) && Number(subAreaRaw) > 0
                ? Number(subAreaRaw)
                : null;
        const map: QuestTileMap = {
            id,
            x,
            y,
            worldMap,
            subAreaId,
            outdoor: record.outdoor === true ? true : record.outdoor === false ? false : undefined,
        };
        index.mapById.set(id, map);

        const key = tileKey(worldMap, x, y);
        const bucket = index.mapsByTile.get(key);
        if (bucket) bucket.push(map);
        else index.mapsByTile.set(key, [map]);

        if (worldMap > 0) {
            if (subAreaId != null) {
                const worlds = index.worldsBySubArea.get(subAreaId);
                if (worlds) worlds.add(worldMap);
                else index.worldsBySubArea.set(subAreaId, new Set([worldMap]));
            }
            const xy = `${x}:${y}`;
            const worlds = index.worldsByCoords.get(xy);
            if (worlds) worlds.add(worldMap);
            else index.worldsByCoords.set(xy, new Set([worldMap]));
        }
    }
    return index;
}

/** Toutes les cartes cliquables d'une tuile (monde positif exact). */
export function resolveTileMapIds(
    index: QuestTileIndex | null | undefined,
    worldId: number,
    x: number,
    y: number,
): number[] {
    if (!index || !isValidTileCoordinate(worldId, x, y)) return [];
    const maps = index.mapsByTile.get(tileKey(worldId, x, y)) ?? [];
    return maps
        .filter((map) => map.worldMap === worldId)
        .map((map) => map.id)
        .sort((a, b) => a - b);
}

/**
 * `mapId` canonique d'une tuile : pour le monde 1 on préfère une carte
 * extérieure (les intérieurs ne sont pas cliquables sur la carte publique),
 * puis le plus petit id stable.
 */
export function canonicalMapIdForTile(
    index: QuestTileIndex | null | undefined,
    worldId: number,
    x: number,
    y: number,
): number | null {
    const ids = resolveTileMapIds(index, worldId, x, y);
    if (ids.length === 0) return null;
    if (worldId === 1) {
        const outdoor = ids.filter((id) => index?.mapById.get(id)?.outdoor !== false);
        if (outdoor.length > 0) return outdoor[0] ?? null;
    }
    return ids[0] ?? null;
}

/** Résout une carte (positive ou intérieure `-1`) vers sa tuile cliquable. */
export function resolveMapLocation(
    index: QuestTileIndex | null | undefined,
    mapId: number,
): { tileKey: string | null; mapId: number; worldId: number | null; x: number; y: number } | null {
    if (!index || !isValidMapId(mapId)) return null;
    const map = index.mapById.get(mapId);
    if (!map) return null;

    if (map.worldMap > 0) {
        if (!isValidTileCoordinate(map.worldMap, map.x, map.y)) return null;
        return {
            tileKey: tileKey(map.worldMap, map.x, map.y),
            mapId: map.id,
            worldId: map.worldMap,
            x: map.x,
            y: map.y,
        };
    }

    if (map.worldMap === -1) {
        let worldId: number | null = null;
        if (map.subAreaId != null) {
            const worlds = index.worldsBySubArea.get(map.subAreaId);
            if (worlds && worlds.size === 1) worldId = [...worlds][0] ?? null;
        }
        if (worldId == null) {
            const worlds = index.worldsByCoords.get(`${map.x}:${map.y}`);
            if (worlds && worlds.size === 1) worldId = [...worlds][0] ?? null;
        }
        if (worldId != null && isValidTileCoordinate(worldId, map.x, map.y)) {
            const key = tileKey(worldId, map.x, map.y);
            if (index.mapsByTile.has(key)) {
                return { tileKey: key, mapId: map.id, worldId, x: map.x, y: map.y };
            }
        }
        return { tileKey: null, mapId: map.id, worldId: null, x: map.x, y: map.y };
    }

    return null;
}

/** `mapId` portés par les objectifs (tableau ou JSON) — borné, dédupliqué. */
export function extractObjectiveMapIds(raw: unknown): number[] {
    const out = new Set<number>();
    for (const candidate of asArray(raw)) {
        if (out.size >= MAX_OBJECTIVE_MAP_IDS) break;
        if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
        const record = candidate as Record<string, unknown>;
        const parameters =
            record.parameters && typeof record.parameters === "object" && !Array.isArray(record.parameters)
                ? (record.parameters as Record<string, unknown>)
                : null;
        const rawMapId = record.mapId ?? parameters?.mapId;
        if (!isValidMapId(rawMapId)) continue;
        out.add(Number(rawMapId));
    }
    return [...out];
}

function readCoordinate(
    value: unknown,
    defaultWorldId: number,
): { worldId: number; x: number; y: number } | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    const x = readInt(record.x ?? record.posX);
    const y = readInt(record.y ?? record.posY);
    if (x == null || y == null) return null;
    const rawWorld = record.worldId ?? record.worldMap;
    const worldId = rawWorld == null ? defaultWorldId : readInt(rawWorld);
    if (worldId == null || !isValidTileCoordinate(worldId, x, y)) return null;
    return { worldId, x, y };
}

/**
 * Calcule les clés de localisation d'une quête + sa localisation primaire
 * (pour les colonnes historiques `mapId` / `posX` / `posY`).
 */
export function extractQuestLocation(
    input: QuestLocationInput,
    index: QuestTileIndex,
    options: { rushPosition?: unknown } = {},
): QuestLocationResult {
    const keys = new Set<string>();
    const locations: ResolvedQuestLocation[] = [];

    const addTile = (worldId: number, x: number, y: number, source: QuestLocationSource) => {
        if (!isValidTileCoordinate(worldId, x, y)) return;
        const key = tileKey(worldId, x, y);
        // Une clé de tuile n'a de sens que pour une tuile réellement cliquable.
        if (!index.mapsByTile.has(key)) return;
        keys.add(key);
        const canonical = canonicalMapIdForTile(index, worldId, x, y);
        if (canonical != null) keys.add(mapKey(canonical));
        locations.push({ tileKey: key, mapId: canonical, worldId, x, y, source });
    };

    const addMap = (mapId: number, source: QuestLocationSource) => {
        if (!isValidMapId(mapId)) return;
        const resolved = resolveMapLocation(index, mapId);
        if (!resolved) return;
        keys.add(mapKey(resolved.mapId));
        let primaryMapId: number | null = resolved.mapId;
        if (resolved.tileKey) {
            keys.add(resolved.tileKey);
            if (resolved.worldId != null) {
                const canonical = canonicalMapIdForTile(index, resolved.worldId, resolved.x, resolved.y);
                if (canonical != null) {
                    primaryMapId = canonical;
                    keys.add(mapKey(canonical));
                }
            }
        }
        locations.push({
            tileKey: resolved.tileKey,
            mapId: primaryMapId,
            worldId: resolved.worldId,
            x: resolved.x,
            y: resolved.y,
            source,
        });
    };

    const coords = readCoordinate(input.coords, 1);
    if (coords) addTile(coords.worldId, coords.x, coords.y, "coords");

    const defaultWorldId = coords?.worldId ?? 1;
    for (const position of asArray(input.positions)) {
        const tile = readCoordinate(position, defaultWorldId);
        if (tile) addTile(tile.worldId, tile.x, tile.y, "positions");
    }

    if (input.imageMapId != null) addMap(Number(input.imageMapId), "image");
    for (const mapId of input.contentObjectiveMapIds ?? []) addMap(Number(mapId), "objective");
    for (const mapId of extractObjectiveMapIds(input.objectives)) addMap(mapId, "objective");

    // Repli Rush uniquement si aucune source primaire n'a localisé la quête.
    if (locations.length === 0 && options.rushPosition) {
        const rush = readCoordinate(options.rushPosition, 1);
        if (rush) addTile(rush.worldId, rush.x, rush.y, "rush");
    }

    const primaryLocation = locations.find((location) => location.tileKey && location.mapId != null);
    const primary =
        primaryLocation &&
        primaryLocation.worldId != null &&
        primaryLocation.mapId != null
            ? {
                worldId: primaryLocation.worldId,
                x: primaryLocation.x,
                y: primaryLocation.y,
                mapId: primaryLocation.mapId,
            }
            : null;

    const tileKeys = [...keys].slice(0, MAX_TILE_KEYS);
    return { tileKeys, locations, primary };
}

/**
 * Clés à interroger pour une tuile cliquée (`worldId + x/y`) et/ou une carte
 * exacte (`mapId`). L'action les passe en `tileKeys.has` (index GIN).
 */
export function buildQuestTileLookupKeys(input: {
    worldId?: number;
    x?: number;
    y?: number;
    mapId?: number;
}): string[] {
    const out: string[] = [];
    const worldId = Number(input.worldId);
    const x = Number(input.x);
    const y = Number(input.y);
    if (input.worldId != null && input.x != null && input.y != null && isValidTileCoordinate(worldId, x, y)) {
        out.push(tileKey(worldId, x, y));
    }
    if (isValidMapId(input.mapId)) out.push(mapKey(Number(input.mapId)));
    return [...new Set(out)];
}
