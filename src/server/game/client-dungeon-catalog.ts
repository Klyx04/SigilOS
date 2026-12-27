/**
 * Chargement serveur du **catalogue de cartes client** depuis le snapshot Dofus de référence
 * (`dungeon_maps` + `dungeons`), avec cache mémoire 5 min et single-flight.
 *
 * Même règle de choix du snapshot que la réconciliation (`runPassE`) : dernier snapshot
 * `COMPLETE` stable (`environment != "beta"`), sinon le dernier `COMPLETE` tout court.
 * Fail-soft : si la base, le snapshot ou les datasets manquent (dev, tests, prod avant snapshot),
 * on retourne `null` — les appelants retombent sur le registre statique `client-maps-registry`
 * puis, seulement en mode `secours`, sur Dofensive.
 *
 * Aucun accès réseau : lecture disque du NDJSON gzippé déjà ingéré (`private_uploads/game-data`).
 */

import { existsSync } from "node:fs";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { streamNdjsonRecords } from "@/server/game-data-ndjson";
import { clientSnapshotDatasetPath } from "@/server/game-data-snapshot-storage";
import {
    buildClientDungeonIndex,
    getClientDungeonBossMonsters,
    getClientDungeonInfoForBoss,
    getClientDungeonMapData,
    type ClientBossMonsterEntry,
    type ClientDungeonIndex,
    type ClientDungeonLookupOptions,
} from "@/lib/dungeons/client-dungeon-snapshot";
import type { DofensiveDungeonInfo, DofensiveMapData } from "@/lib/dofensive-api";

const CACHE_TTL_MS = 5 * 60 * 1000;

let catalogCache: { snapshotId: string; index: ClientDungeonIndex; expiresAt: number } | null = null;
let catalogInFlight: Promise<ClientDungeonIndex | null> | null = null;
/** Anti-spam : une absence de snapshot/dataset n'est pas re-testée à chaque requête. */
let negativeCacheUntil = 0;

/** Vide le cache mémoire (tests / invalidation explicite). */
export function resetClientDungeonCatalogCache(): void {
    catalogCache = null;
    catalogInFlight = null;
    negativeCacheUntil = 0;
}

interface SnapshotRow {
    id: string;
    clientVersion: string;
    snapshotSha256: string;
    environment: string;
}

async function selectReferenceSnapshot(): Promise<SnapshotRow | null> {
    const model = (db as unknown as {
        gameDataSnapshot?: {
            findMany?: (args: unknown) => Promise<SnapshotRow[]>;
        };
    }).gameDataSnapshot;
    if (!model || typeof model.findMany !== "function") return null;
    const select = {
        id: true,
        clientVersion: true,
        snapshotSha256: true,
        environment: true,
    } as const;
    const orderBy = [
        { completedAt: { sort: "desc" as const, nulls: "last" as const } },
        { createdAt: "desc" as const },
    ];
    const stable = await model.findMany({
        where: { status: "COMPLETE", environment: { not: "beta" } },
        orderBy,
        select,
        take: 1,
    });
    if (stable.length > 0) return stable[0];
    const latest = await model.findMany({
        where: { status: "COMPLETE" },
        orderBy,
        select,
        take: 1,
    });
    return latest[0] ?? null;
}

async function readSnapshotDataset(
    snapshot: SnapshotRow,
    dataset: "dungeon_maps" | "dungeons" | "subareas",
): Promise<unknown[] | null> {
    const filePath = clientSnapshotDatasetPath(snapshot.clientVersion, snapshot.snapshotSha256, dataset);
    if (!existsSync(filePath)) return null;
    const rows: unknown[] = [];
    for await (const record of streamNdjsonRecords(filePath)) rows.push(record);
    return rows;
}

/**
 * Panne de rafraîchissement (DB hoquet, dataset disparu) : on sert le dernier index en mémoire
 * (durée courte) plutôt que de basculer immédiatement sur le registre statique incomplet.
 */
function fallbackToStaleIndex(): ClientDungeonIndex | null {
    if (catalogCache) {
        catalogCache.expiresAt = Date.now() + 60_000;
        return catalogCache.index;
    }
    negativeCacheUntil = Date.now() + CACHE_TTL_MS;
    return null;
}

export async function loadClientDungeonCatalog(): Promise<ClientDungeonIndex | null> {
    if (catalogCache && catalogCache.expiresAt > Date.now()) return catalogCache.index;
    if (negativeCacheUntil > Date.now()) return null;
    if (catalogInFlight) return catalogInFlight;

    const task = (async (): Promise<ClientDungeonIndex | null> => {
        try {
            // Les tests Vitest ne lisent jamais PostgreSQL (même garde que `DB_READABLE`).
            if (process.env.VITEST === "true") return null;
            const snapshot = await selectReferenceSnapshot();
            if (!snapshot) return fallbackToStaleIndex();
            if (catalogCache && catalogCache.snapshotId === snapshot.id) {
                catalogCache.expiresAt = Date.now() + CACHE_TTL_MS;
                return catalogCache.index;
            }
            const [rooms, dungeons, subareas] = await Promise.all([
                readSnapshotDataset(snapshot, "dungeon_maps"),
                readSnapshotDataset(snapshot, "dungeons"),
                readSnapshotDataset(snapshot, "subareas"),
            ]);
            if (!rooms || !dungeons) return fallbackToStaleIndex();
            const index = buildClientDungeonIndex(rooms, dungeons, subareas ?? []);
            if (index.roomsById.size === 0) return fallbackToStaleIndex();
            negativeCacheUntil = 0;
            catalogCache = { snapshotId: snapshot.id, index, expiresAt: Date.now() + CACHE_TTL_MS };
            return index;
        } catch (error) {
            logger.warn("[client-dungeon-catalog] catalogue client indisponible — repli registre statique", {
                error: String(error),
            });
            return fallbackToStaleIndex();
        } finally {
            catalogInFlight = null;
        }
    })();

    catalogInFlight = task;
    return task;
}

export async function getClientMapDataFromSnapshot(mapId: number): Promise<DofensiveMapData | null> {
    const index = await loadClientDungeonCatalog();
    return index ? getClientDungeonMapData(index, mapId) : null;
}

export async function getClientDungeonInfoFromSnapshot(
    bossName: string,
    dungeonName?: string,
    opts?: ClientDungeonLookupOptions,
): Promise<DofensiveDungeonInfo | null> {
    const index = await loadClientDungeonCatalog();
    return index ? getClientDungeonInfoForBoss(index, bossName, dungeonName, opts) : null;
}

export async function getClientDungeonBossMonstersFromSnapshot(
    bossName: string,
    dungeonName?: string,
    bossMonsterId?: number | null,
): Promise<ClientBossMonsterEntry[]> {
    const index = await loadClientDungeonCatalog();
    return index ? getClientDungeonBossMonsters(index, bossName, dungeonName, bossMonsterId) : [];
}
