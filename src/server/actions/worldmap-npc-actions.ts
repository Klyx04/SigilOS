"use server";

/**
 * Calque **PNJ** de la carte du monde (lecture seule, données publiques).
 *
 * Deux actions :
 *  - `getWorldNpcMarkers` : marqueurs compacts par tuile du monde demandé (un marqueur
 *    par tuile contenant au moins un PNJ connu, avec le compte et un aperçu) ;
 *  - `getMapTileNpcs` : liste complète des PNJ d'une tuile (portrait, rôles de quête,
 *    marchand) pour le panneau de la carte.
 *
 * Aucune donnée de guilde n'est lue ni renvoyée : comme `getMapTileQuests`, un `guildId`
 * hors mode public déclenche le contrôle de membre (lien interne) ; `isPublic` est une
 * indication d'appel, les données servies restant strictement publiques. Les entrées
 * sont bornées par Zod et les réponses par `worldmap-npcs.ts`.
 */

import { z } from "zod";
import { logger } from "@/lib/logger";
import { buildQuestTileIndex, resolveMapLocation, type QuestTileIndex } from "@/lib/quest-tile-location";
import {
    buildWorldNpcTiles,
    findNpcMapTile,
    toNpcMapMarkers,
    MAX_NPC_MAP_TILES,
    type NpcMapMarker,
    type NpcMapTile,
} from "@/lib/worldmap-npcs";
import type { NpcCatalogIndex } from "@/lib/npc-catalog";
import { getWorldmapData } from "@/server/game/worldmap-data";
import { loadNpcCatalog } from "@/server/game/npc-catalog";
import { assertGuildMemberAccess } from "@/server/guild-access";

const MAX_MAP_ID = 2_000_000_000;
const MAX_POS = 10_000;
const MAX_WORLD = 999;

const worldInputSchema = z.object({
    worldId: z.coerce.number().int().min(1).max(MAX_WORLD),
    guildId: z.string().trim().min(1).max(80).optional(),
    isPublic: z.boolean().optional(),
});

const tileInputSchema = z.object({
    worldId: z.coerce.number().int().min(1).max(MAX_WORLD).optional(),
    mapId: z.coerce.number().int().positive().max(MAX_MAP_ID).optional(),
    subAreaId: z.coerce.number().int().positive().max(MAX_MAP_ID).optional(),
    posX: z.coerce.number().int().min(-MAX_POS).max(MAX_POS).optional(),
    posY: z.coerce.number().int().min(-MAX_POS).max(MAX_POS).optional(),
    guildId: z.string().trim().min(1).max(80).optional(),
    isPublic: z.boolean().optional(),
});

export interface WorldNpcMarkersPayload {
    markers: NpcMapMarker[];
    totalTiles: number;
    totalNpcs: number;
    /** Vrai si le plafond `MAX_NPC_MAP_TILES` a été atteint (affichage indicatif). */
    truncated: boolean;
}

export interface MapTileNpcsPayload {
    tile: {
        x: number;
        y: number;
        worldId: number;
        mapId: number | null;
    } | null;
    npcs: NpcMapTile["npcs"];
    total: number;
}

type ActionResponse<T> = { success: boolean; error?: string; data?: T };

/** Index worldmap mémoïsé par objet (getWorldmapData recharge déjà au changement de mtime). */
const tileIndexCache = new WeakMap<object, QuestTileIndex>();
/**
 * Tuiles PNJ mémoïsées par index de carte (donc invalidées quand `worldmap.json`
 * change) puis par monde ; l'index dérive du catalogue courant du snapshot.
 */
const worldTilesCache = new WeakMap<QuestTileIndex, Map<number, NpcMapTile[]>>();

function getWorldmapTileIndex(): QuestTileIndex | null {
    const data = getWorldmapData();
    if (!data || !Array.isArray(data.maps)) return null;
    let index = tileIndexCache.get(data);
    if (!index) {
        index = buildQuestTileIndex(data.maps as unknown[]);
        tileIndexCache.set(data, index);
    }
    return index;
}

function getWorldTiles(catalog: NpcCatalogIndex, mapIndex: QuestTileIndex, worldId: number): NpcMapTile[] {
    let byWorld = worldTilesCache.get(mapIndex);
    if (!byWorld) {
        byWorld = new Map();
        worldTilesCache.set(mapIndex, byWorld);
    }
    let tiles = byWorld.get(worldId);
    if (!tiles) {
        tiles = buildWorldNpcTiles(catalog, mapIndex, worldId);
        byWorld.set(worldId, tiles);
    }
    return tiles;
}

async function checkGuildAccess(
    guildId: string | undefined,
    isPublic: boolean | undefined,
): Promise<{ ok: true } | { ok: false; error: string }> {
    const requestedGuildId = guildId && guildId !== "public" && !isPublic ? guildId : null;
    if (!requestedGuildId) return { ok: true };
    try {
        return await assertGuildMemberAccess(requestedGuildId);
    } catch {
        return { ok: false, error: "Accès refusé." };
    }
}

export async function getWorldNpcMarkers(input: {
    worldId: number;
    guildId?: string;
    isPublic?: boolean;
}): Promise<ActionResponse<WorldNpcMarkersPayload>> {
    const parsed = worldInputSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Monde invalide" };

    const access = await checkGuildAccess(parsed.data.guildId, parsed.data.isPublic);
    if (!access.ok) return { success: false, error: access.error };

    try {
        const mapIndex = getWorldmapTileIndex();
        if (!mapIndex) {
            return { success: true, data: { markers: [], totalTiles: 0, totalNpcs: 0, truncated: false } };
        }
        const catalog = await loadNpcCatalog();
        const tiles = getWorldTiles(catalog, mapIndex, parsed.data.worldId);
        const markers = toNpcMapMarkers(tiles);
        return {
            success: true,
            data: {
                markers,
                totalTiles: markers.length,
                totalNpcs: markers.reduce((sum, marker) => sum + marker.count, 0),
                truncated: tiles.length >= MAX_NPC_MAP_TILES,
            },
        };
    } catch (error) {
        logger.error("[getWorldNpcMarkers] Error:", { error });
        return { success: false, error: "Erreur lors du chargement des PNJ" };
    }
}

export async function getMapTileNpcs(input: {
    worldId?: number;
    mapId?: number;
    subAreaId?: number;
    posX?: number;
    posY?: number;
    guildId?: string;
    isPublic?: boolean;
}): Promise<ActionResponse<MapTileNpcsPayload>> {
    const parsed = tileInputSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Tuile invalide" };

    const { worldId, mapId, posX, posY } = parsed.data;

    // `subAreaId` est accepté pour le contexte d'appel (comme `getMapTileQuests`) :
    // il ne sert pas à localiser une tuile sans coordonnées vérifiées.
    const hasCoords = worldId !== undefined && posX !== undefined && posY !== undefined;

    const access = await checkGuildAccess(parsed.data.guildId, parsed.data.isPublic);
    if (!access.ok) return { success: false, error: access.error };

    if (!hasCoords && mapId === undefined) {
        return { success: false, error: "Tuile invalide" };
    }

    try {
        const mapIndex = getWorldmapTileIndex();
        if (!mapIndex) {
            return { success: true, data: { tile: null, npcs: [], total: 0 } };
        }

        let coords: { worldId: number; x: number; y: number } | null = null;
        if (hasCoords && worldId !== undefined && posX !== undefined && posY !== undefined) {
            coords = { worldId, x: posX, y: posY };
        } else if (mapId !== undefined) {
            const location = resolveMapLocation(mapIndex, mapId);
            if (location && location.tileKey !== null && location.worldId !== null) {
                coords = { worldId: location.worldId, x: location.x, y: location.y };
            }
        }
        if (!coords) {
            return { success: true, data: { tile: null, npcs: [], total: 0 } };
        }

        const catalog = await loadNpcCatalog();
        const tiles = getWorldTiles(catalog, mapIndex, coords.worldId);
        const tile = findNpcMapTile(tiles, coords.worldId, coords.x, coords.y);
        if (!tile) {
            return {
                success: true,
                data: {
                    tile: {
                        x: coords.x,
                        y: coords.y,
                        worldId: coords.worldId,
                        mapId: mapId ?? null,
                    },
                    npcs: [],
                    total: 0,
                },
            };
        }
        return {
            success: true,
            data: {
                tile: {
                    x: tile.x,
                    y: tile.y,
                    worldId: tile.worldId,
                    mapId: tile.mapId,
                },
                npcs: tile.npcs,
                total: tile.npcs.length,
            },
        };
    } catch (error) {
        logger.error("[getMapTileNpcs] Error:", { error });
        return { success: false, error: "Erreur lors du chargement des PNJ" };
    }
}
