/**
 * Annuaire PNJ **serveur** — lit le snapshot client de référence (`npcs`, `quests`,
 * `quest_steps`, `quest_objectives`, `maps`, `subareas`, `npc_shops`) avec cache mémoire
 * 10 min + single-flight, exactement comme `client-dungeon-catalog` /
 * `encyclopedia-obtention-catalog`.
 *
 * Repli fail-soft : si la base, le snapshot ou le dataset `npcs` manquent (dev, tests, prod
 * avant snapshot), on lit le référentiel statique du dépôt (`prisma/seed-data/npcs/`) —
 * noms + looks seulement, sans quêtes/zones/marchands. Jamais d'écran vide ni de faux lien.
 *
 * Aucun accès réseau : lecture disque des NDJSON gzippés déjà ingérés.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { streamNdjsonRecords } from "@/server/game-data-ndjson";
import { clientSnapshotDatasetPath } from "@/server/game-data-snapshot-storage";
import { npcIdFromQuestContent } from "@/lib/npc-name";
import {
    buildNpcCatalog,
    enrichRushActivityTags,
    getNpcCatalogEntry as getNpcEntryFromIndex,
    getNpcQuests as getNpcQuestsFromIndex,
    getNpcShops as getNpcShopsFromIndex,
    getNpcZones as getNpcZonesFromIndex,
    getNpcsBySubarea as getNpcsBySubareaFromIndex,
    getQuestNpcs as getQuestNpcsFromIndex,
    searchNpcCatalog as searchNpcIndex,
    type NpcCatalogEntry,
    type NpcCatalogIndex,
    type NpcQuestLink,
    type NpcShopSummary,
    type NpcZoneRef,
    type QuestNpcRef,
} from "@/lib/npc-catalog";

const CACHE_TTL_MS = 10 * 60 * 1000;
const NEGATIVE_TTL_MS = 5 * 60 * 1000;

const SNAPSHOT_DATASETS = [
    "npcs",
    "quests",
    "quest_steps",
    "quest_objectives",
    "maps",
    "subareas",
    "npc_shops",
] as const;

interface SnapshotRow {
    id: string;
    clientVersion: string;
    snapshotSha256: string;
    environment: string;
}

let catalogCache: { snapshotId: string; index: NpcCatalogIndex; expiresAt: number } | null = null;
let catalogInFlight: Promise<NpcCatalogIndex> | null = null;
let negativeCacheUntil = 0;
let staticFallback: NpcCatalogIndex | null = null;

/** Vide le cache mémoire (tests / invalidation explicite). */
export function resetNpcCatalogCache(): void {
    catalogCache = null;
    catalogInFlight = null;
    negativeCacheUntil = 0;
    staticFallback = null;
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
    dataset: (typeof SNAPSHOT_DATASETS)[number],
): Promise<unknown[] | null> {
    try {
        const filePath = clientSnapshotDatasetPath(snapshot.clientVersion, snapshot.snapshotSha256, dataset);
        if (!existsSync(filePath)) return null;
        const rows: unknown[] = [];
        for await (const record of streamNdjsonRecords(filePath)) rows.push(record);
        return rows;
    } catch {
        return null;
    }
}

function loadStaticFallback(): NpcCatalogIndex {
    if (staticFallback) return staticFallback;
    try {
        const raw = readFileSync(
            join(process.cwd(), "prisma", "seed-data", "npcs", "npcs-client.json"),
            "utf8",
        );
        const parsed: unknown = JSON.parse(raw);
        staticFallback = buildNpcCatalog({ npcs: Array.isArray(parsed) ? parsed : [] });
    } catch (error) {
        logger.warn("[npc-catalog] référentiel statique illisible", { error: String(error) });
        staticFallback = buildNpcCatalog({});
    }
    return staticFallback;
}

function fallbackToStaleOrStatic(): NpcCatalogIndex {
    if (catalogCache) {
        catalogCache.expiresAt = Date.now() + 60_000;
        return catalogCache.index;
    }
    negativeCacheUntil = Date.now() + NEGATIVE_TTL_MS;
    return loadStaticFallback();
}

export async function loadNpcCatalog(): Promise<NpcCatalogIndex> {
    if (catalogCache && catalogCache.expiresAt > Date.now()) return catalogCache.index;
    if (negativeCacheUntil > Date.now()) return loadStaticFallback();
    if (catalogInFlight) return catalogInFlight;

    const task = (async (): Promise<NpcCatalogIndex> => {
        try {
            // Les tests Vitest ne lisent jamais PostgreSQL (même garde que les autres catalogues).
            if (process.env.VITEST === "true") return loadStaticFallback();
            const snapshot = await selectReferenceSnapshot();
            if (!snapshot) {
                negativeCacheUntil = Date.now() + NEGATIVE_TTL_MS;
                return loadStaticFallback();
            }
            if (catalogCache && catalogCache.snapshotId === snapshot.id) {
                catalogCache.expiresAt = Date.now() + CACHE_TTL_MS;
                return catalogCache.index;
            }
            const rows = await Promise.all(
                SNAPSHOT_DATASETS.map((dataset) => readSnapshotDataset(snapshot, dataset)),
            );
            const [npcs, quests, questSteps, questObjectives, maps, subareas, npcShops] = rows;
            if (!npcs || npcs.length === 0) {
                negativeCacheUntil = Date.now() + NEGATIVE_TTL_MS;
                return loadStaticFallback();
            }
            const index = buildNpcCatalog({
                npcs,
                quests: quests ?? [],
                quest_steps: questSteps ?? [],
                quest_objectives: questObjectives ?? [],
                maps: maps ?? [],
                subareas: subareas ?? [],
                npc_shops: npcShops ?? [],
            });
            if (index.byId.size === 0) {
                negativeCacheUntil = Date.now() + NEGATIVE_TTL_MS;
                return loadStaticFallback();
            }
            negativeCacheUntil = 0;
            catalogCache = { snapshotId: snapshot.id, index, expiresAt: Date.now() + CACHE_TTL_MS };
            return index;
        } catch (error) {
            logger.warn("[npc-catalog] annuaire client indisponible — repli référentiel statique", {
                error: String(error),
            });
            return fallbackToStaleOrStatic();
        } finally {
            catalogInFlight = null;
        }
    })();

    catalogInFlight = task;
    return task;
}

export async function searchClientNpcEntries(query: string, limit = 15): Promise<NpcCatalogEntry[]> {
    const catalog = await loadNpcCatalog();
    return searchNpcIndex(catalog, query, limit);
}

export async function getClientNpcEntry(id: number | string | null | undefined): Promise<NpcCatalogEntry | null> {
    const catalog = await loadNpcCatalog();
    return getNpcEntryFromIndex(catalog, id);
}

/** PNJ donneur d'une quête (id lu dans `contentJson`, nom dans l'annuaire client) — jamais inventé. */
export async function resolveQuestNpcLocal(content: unknown): Promise<{ id: number; name: string } | null> {
    const id = npcIdFromQuestContent(content);
    if (!id) return null;
    const npc = await getClientNpcEntry(id);
    return npc ? { id: npc.id, name: npc.name } : null;
}

export async function getClientNpcQuests(npcId: number): Promise<NpcQuestLink[]> {
    const catalog = await loadNpcCatalog();
    return getNpcQuestsFromIndex(catalog, npcId);
}

export async function getClientQuestNpcs(questId: number): Promise<QuestNpcRef[]> {
    const catalog = await loadNpcCatalog();
    return getQuestNpcsFromIndex(catalog, questId);
}

export async function getClientNpcZones(npcId: number): Promise<NpcZoneRef[]> {
    const catalog = await loadNpcCatalog();
    return getNpcZonesFromIndex(catalog, npcId);
}

export async function getClientNpcShops(npcId: number): Promise<NpcShopSummary[]> {
    const catalog = await loadNpcCatalog();
    return getNpcShopsFromIndex(catalog, npcId);
}

export async function getClientNpcsBySubarea(subareaId: number): Promise<number[]> {
    const catalog = await loadNpcCatalog();
    return getNpcsBySubareaFromIndex(catalog, subareaId);
}

/**
 * Enrichit en lecture les séquences Rush (guide en base) avec le PNJ local : le guide
 * actuel ne porte pas de `npcId` dans ses tags ; le donneur vient des quêtes liées.
 * Aucune écriture DB : les surfaces (dashboard/public/overlay) consomment la vue enrichie.
 */
export async function enrichRushSequencesNpc(
    sequences: Array<{ activityTags?: unknown; questDbIds?: unknown }>,
): Promise<void> {
    if (!Array.isArray(sequences) || sequences.length === 0) return;
    const catalog = await loadNpcCatalog();
    for (const sequence of sequences) {
        sequence.activityTags = enrichRushActivityTags(
            catalog,
            sequence.activityTags,
            sequence.questDbIds,
        );
    }
}
