/**
 * Calque **PNJ** de la carte du monde : règles **pures** (aucune I/O, aucun import serveur).
 *
 * Croise l'annuaire PNJ (`NpcCatalogIndex` : zones connues par PNJ, rôles de quête,
 * marchands) avec l'index des cartes de `worldmap.json` (`QuestTileIndex`) :
 *  - une carte intérieure (`worldMap: -1`) n'est projetée que si sa sous-zone (ou ses
 *    coordonnées) désigne un monde unique — jamais de tuile inventée ;
 *  - un PNJ n'apparaît que s'il est connu du référentiel client (`byId`) et qu'au moins
 *    une de ses cartes se résout vers une tuile cliquable du monde demandé ;
 *  - les rôles affichés sur une tuile viennent uniquement des quêtes liées à cette
 *    carte ; un marchand n'est marqué `hasShop` que si sa boutique est sur la carte ;
 *  - les bornes (`MAX_NPC_MAP_TILES`, `MAX_NPC_PER_TILE`) garantissent une réponse
 *    bornée sans jamais inventer de données.
 */

import {
    NPC_QUEST_ROLE_ORDER,
    type NpcCatalogIndex,
    type NpcQuestRole,
} from "@/lib/npc-catalog";
import {
    canonicalMapIdForTile,
    resolveMapLocation,
    tileKey,
    type QuestTileIndex,
} from "@/lib/quest-tile-location";

export const MAX_NPC_MAP_TILES = 4000;
export const MAX_NPC_PER_TILE = 120;

export interface NpcMapEntry {
    id: number;
    name: string;
    roles: NpcQuestRole[];
    hasShop: boolean;
    questCount: number;
}

export interface NpcMapTile {
    /** `${worldId}:${x}:${y}` */
    key: string;
    worldId: number;
    x: number;
    y: number;
    mapId: number;
    subAreaId: number | null;
    subAreaName: string | null;
    npcs: NpcMapEntry[];
}

/** Marqueur compact renvoyé au client (aucune donnée de quête complète). */
export interface NpcMapMarker {
    key: string;
    x: number;
    y: number;
    mapId: number;
    subAreaId: number | null;
    subAreaName: string | null;
    count: number;
    previewNpcId: number;
    previewName: string;
}

function sortRoles(roles: Set<NpcQuestRole>): NpcQuestRole[] {
    return NPC_QUEST_ROLE_ORDER.filter((role) => roles.has(role));
}

interface TileAggregate {
    worldId: number;
    x: number;
    y: number;
    mapId: number;
    subAreaId: number | null;
    subAreaName: string | null;
    npcs: Map<number, {
        name: string;
        roles: Set<NpcQuestRole>;
        hasShop: boolean;
        questIds: Set<number>;
    }>;
}

/**
 * Construit les tuiles PNJ d'un monde. Retourne une liste triée (tuiles les plus
 * denses d'abord, puis coordonnées) et bornée.
 */
export function buildWorldNpcTiles(
    index: NpcCatalogIndex,
    mapIndex: QuestTileIndex | null | undefined,
    worldId: number,
    options: { maxTiles?: number; maxNpcsPerTile?: number } = {},
): NpcMapTile[] {
    if (!mapIndex || !Number.isInteger(worldId) || worldId < 1 || worldId > 999) return [];
    const maxTiles = Math.max(1, Math.trunc(options.maxTiles ?? MAX_NPC_MAP_TILES));
    const maxNpcsPerTile = Math.max(1, Math.trunc(options.maxNpcsPerTile ?? MAX_NPC_PER_TILE));

    const tiles = new Map<string, TileAggregate>();

    for (const [npcId, zones] of index.zonesByNpc) {
        const entry = index.byId.get(npcId);
        if (!entry) continue; // PNJ inconnu du référentiel client : jamais affiché sous un faux nom
        const questLinks = index.questsByNpc.get(npcId) ?? [];
        const shops = index.shopsByNpc.get(npcId) ?? [];

        for (const zone of zones) {
            const location = resolveMapLocation(mapIndex, zone.mapId);
            if (!location || location.tileKey == null || location.worldId !== worldId) continue;
            if (location.x == null || location.y == null) continue;

            const key = location.tileKey;
            let tile = tiles.get(key);
            if (!tile) {
                const canonicalMapId = canonicalMapIdForTile(mapIndex, worldId, location.x, location.y);
                tile = {
                    worldId,
                    x: location.x,
                    y: location.y,
                    mapId: canonicalMapId ?? location.mapId,
                    subAreaId: zone.subareaId,
                    subAreaName: zone.subareaName,
                    npcs: new Map(),
                };
                tiles.set(key, tile);
            }
            if (tile.subAreaId == null && zone.subareaId != null) {
                tile.subAreaId = zone.subareaId;
                tile.subAreaName = zone.subareaName;
            }

            let npc = tile.npcs.get(npcId);
            if (!npc) {
                npc = { name: entry.name, roles: new Set(), hasShop: false, questIds: new Set() };
                tile.npcs.set(npcId, npc);
            }
            for (const link of questLinks) {
                if (!link.mapIds.includes(zone.mapId)) continue;
                npc.questIds.add(link.questId);
                for (const role of link.roles) npc.roles.add(role);
            }
            if (shops.some((shop) => shop.mapId === zone.mapId)) npc.hasShop = true;
        }
    }

    const out: NpcMapTile[] = [];
    for (const [key, tile] of tiles) {
        const npcs: NpcMapEntry[] = Array.from(tile.npcs.entries())
            .map(([id, npc]) => ({
                id,
                name: npc.name,
                roles: sortRoles(npc.roles),
                hasShop: npc.hasShop,
                questCount: npc.questIds.size,
            }))
            .sort((a, b) => a.name.localeCompare(b.name, "fr") || a.id - b.id)
            .slice(0, maxNpcsPerTile);
        if (npcs.length === 0) continue;
        out.push({
            key,
            worldId: tile.worldId,
            x: tile.x,
            y: tile.y,
            mapId: tile.mapId,
            subAreaId: tile.subAreaId,
            subAreaName: tile.subAreaName,
            npcs,
        });
    }

    out.sort(
        (a, b) =>
            b.npcs.length - a.npcs.length ||
            a.y - b.y ||
            a.x - b.x ||
            a.key.localeCompare(b.key),
    );
    return out.slice(0, maxTiles);
}

/** Réduit les tuiles à la charge utile des marqueurs (sans la liste complète des PNJ). */
export function toNpcMapMarkers(tiles: readonly NpcMapTile[]): NpcMapMarker[] {
    return tiles.map((tile) => {
        const first = tile.npcs[0];
        return {
            key: tile.key,
            x: tile.x,
            y: tile.y,
            mapId: tile.mapId,
            subAreaId: tile.subAreaId,
            subAreaName: tile.subAreaName,
            count: tile.npcs.length,
            previewNpcId: first?.id ?? 0,
            previewName: first?.name ?? "",
        };
    });
}

/** Retrouve une tuile dans une liste construite pour un monde. */
export function findNpcMapTile(
    tiles: readonly NpcMapTile[],
    worldId: number,
    x: number,
    y: number,
): NpcMapTile | null {
    const key = tileKey(worldId, x, y);
    return tiles.find((tile) => tile.key === key) ?? null;
}

/** Tuile correspondant à une carte précise (projection intérieure incluse). */
export function findNpcMapTileForMap(
    tiles: readonly NpcMapTile[],
    mapIndex: QuestTileIndex | null | undefined,
    mapId: number,
): NpcMapTile | null {
    const location = resolveMapLocation(mapIndex, mapId);
    if (!location || location.tileKey == null || location.worldId == null) return null;
    return tiles.find((tile) => tile.key === location.tileKey) ?? null;
}
