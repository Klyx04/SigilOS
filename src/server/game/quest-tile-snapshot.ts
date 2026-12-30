/**
 * Chargement serveur de l'index **quêtes → tuiles** depuis le snapshot client de
 * référence (`quests`, `quest_steps`, `quest_objectives`), avec cache mémoire
 * 10 min + single-flight, comme `npc-catalog` / `client-dungeon-catalog`.
 *
 * Repli fail-soft : si la base, le snapshot ou les datasets manquent (dev,
 * tests, prod avant snapshot), l'index est `null` et l'action `getMapTileQuests`
 * conserve uniquement les quêtes `DofusQuestEntry` déjà backfillées.
 */

import { existsSync } from "node:fs";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { streamNdjsonRecords } from "@/server/game-data-ndjson";
import { clientSnapshotDatasetPath } from "@/server/game-data-snapshot-storage";
import {
    buildQuestTileSnapshotIndex,
    type QuestTileSnapshotIndex,
} from "@/lib/quest-tile-snapshot";
import type { QuestTileIndex } from "@/lib/quest-tile-location";

const CACHE_TTL_MS = 10 * 60 * 1000;
const SNAPSHOT_DATASETS = ["quests", "quest_steps", "quest_objectives"] as const;

interface SnapshotRow {
    id: string;
    clientVersion: string;
    snapshotSha256: string;
    environment: string;
}

let cache: {
    snapshotId: string;
    tileIndex: QuestTileIndex;
    index: QuestTileSnapshotIndex;
    expiresAt: number;
} | null = null;
let inFlight: Promise<QuestTileSnapshotIndex | null> | null = null;

/** Vide le cache mémoire (tests / invalidation explicite). */
export function resetQuestTileSnapshotCache(): void {
    cache = null;
    inFlight = null;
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

/**
 * Index quêtes → tuiles du snapshot stable, ou `null` si aucun snapshot n'est
 * disponible. Le cache est lié à l'objet `tileIndex` (mémoïsé par la carte).
 */
export async function loadQuestTileSnapshotIndex(
    tileIndex: QuestTileIndex,
): Promise<QuestTileSnapshotIndex | null> {
    if (process.env.VITEST === "true") return null;
    if (cache && cache.tileIndex === tileIndex && cache.expiresAt > Date.now()) return cache.index;
    if (inFlight) return inFlight;

    const task = (async () => {
        try {
            const snapshot = await selectReferenceSnapshot();
            if (!snapshot) return null;
            if (cache && cache.snapshotId === snapshot.id && cache.tileIndex === tileIndex) {
                cache.expiresAt = Date.now() + CACHE_TTL_MS;
                return cache.index;
            }
            const [quests, steps, objectives] = await Promise.all(
                SNAPSHOT_DATASETS.map((dataset) => readSnapshotDataset(snapshot, dataset)),
            );
            if (!quests || quests.length === 0) return null;
            const index = buildQuestTileSnapshotIndex(
                {
                    quests,
                    quest_steps: steps ?? [],
                    quest_objectives: objectives ?? [],
                },
                tileIndex,
            );
            if (index.quests.size === 0) return null;
            cache = {
                snapshotId: snapshot.id,
                tileIndex,
                index,
                expiresAt: Date.now() + CACHE_TTL_MS,
            };
            return index;
        } catch (error) {
            logger.warn("[quest-tile-snapshot] snapshot indisponible", { error: String(error) });
            return null;
        } finally {
            inFlight = null;
        }
    })();

    inFlight = task;
    return task;
}
