/**
 * Encyclopédie — catalogue d'obtention lu dans le snapshot client de référence
 * (`achievements*`, `quests*`, `quest_step_rewards`, `npcs`, `maps`, `recipes`,
 * `jobs`, `skills`), sans migration et sans accès réseau.
 *
 * Même règle de sélection du snapshot que `client-dungeon-catalog` : dernier snapshot
 * COMPLETE stable, sinon dernier COMPLETE. Cache mémoire 10 min + single-flight ;
 * fail-soft (`[]` / `null`) si le snapshot ou un dataset manque.
 */

import { existsSync } from "node:fs";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { streamNdjsonRecords } from "@/server/game-data-ndjson";
import { clientSnapshotDatasetPath } from "@/server/game-data-snapshot-storage";
import {
    buildAchievementRewardsByItem,
    type AchievementRewardSummary,
} from "@/lib/encyclopedia-achievement-rewards";
import {
    buildQuestRewardsByItem,
    collectQuestObjectiveLookupIds,
    type QuestRewardSummary,
} from "@/lib/encyclopedia-quest-rewards";
import {
    buildRecipeCatalog,
    type RecipeCatalogEntry,
} from "@/lib/encyclopedia-recipes";
import {
    buildNpcShopIndex,
    type NpcShopSummary,
} from "@/lib/encyclopedia-npc-shops";
import {
    isGameDataClientDatasetName,
    type GameDataClientDatasetName,
} from "@/lib/game-data-client-snapshots";

const CACHE_TTL_MS = 10 * 60 * 1000;

interface SnapshotRow {
    id: string;
    clientVersion: string;
    snapshotSha256: string;
    environment: string;
}

export type { NpcShopSummary };

interface CacheEntry<T> {
    snapshotId: string;
    value: T;
    expiresAt: number;
}

let achievementsCache: CacheEntry<Map<number, AchievementRewardSummary[]>> | null = null;
let achievementsInFlight: Promise<Map<number, AchievementRewardSummary[]>> | null = null;
let questsCache: CacheEntry<Map<number, QuestRewardSummary[]>> | null = null;
let questsInFlight: Promise<Map<number, QuestRewardSummary[]>> | null = null;
let recipesCache: CacheEntry<Map<number, RecipeCatalogEntry>> | null = null;
let recipesInFlight: Promise<Map<number, RecipeCatalogEntry>> | null = null;
let npcShopsCache: CacheEntry<Map<number, NpcShopSummary[]>> | null = null;
let npcShopsInFlight: Promise<Map<number, NpcShopSummary[]>> | null = null;
let achievementsNegativeUntil = 0;
let questsNegativeUntil = 0;
let recipesNegativeUntil = 0;
let npcShopsNegativeUntil = 0;

export function resetEncyclopediaObtentionCatalogCache(): void {
    achievementsCache = null;
    achievementsInFlight = null;
    questsCache = null;
    questsInFlight = null;
    recipesCache = null;
    recipesInFlight = null;
    npcShopsCache = null;
    npcShopsInFlight = null;
    achievementsNegativeUntil = 0;
    questsNegativeUntil = 0;
    recipesNegativeUntil = 0;
    npcShopsNegativeUntil = 0;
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
    dataset: GameDataClientDatasetName,
): Promise<unknown[] | null> {
    if (!isGameDataClientDatasetName(dataset)) return null;
    const filePath = clientSnapshotDatasetPath(snapshot.clientVersion, snapshot.snapshotSha256, dataset);
    if (!existsSync(filePath)) return null;
    const rows: unknown[] = [];
    for await (const record of streamNdjsonRecords(filePath)) rows.push(record);
    return rows;
}

async function readOptionalDataset(
    snapshot: SnapshotRow,
    dataset: string,
): Promise<unknown[] | null> {
    if (!isGameDataClientDatasetName(dataset)) return null;
    try {
        return await readSnapshotDataset(snapshot, dataset);
    } catch {
        return null;
    }
}

// ---------------------------------------------------------------------------
// Succès
// ---------------------------------------------------------------------------

async function loadAchievementsIndex(): Promise<Map<number, AchievementRewardSummary[]>> {
    if (achievementsCache && achievementsCache.expiresAt > Date.now()) {
        return achievementsCache.value;
    }
    if (achievementsNegativeUntil > Date.now()) return new Map();
    if (achievementsInFlight) return achievementsInFlight;

    const task = (async (): Promise<Map<number, AchievementRewardSummary[]>> => {
        try {
            if (process.env.VITEST === "true") return new Map();
            const snapshot = await selectReferenceSnapshot();
            if (!snapshot) {
                achievementsNegativeUntil = Date.now() + CACHE_TTL_MS;
                return new Map();
            }
            if (achievementsCache?.snapshotId === snapshot.id) {
                achievementsCache.expiresAt = Date.now() + CACHE_TTL_MS;
                return achievementsCache.value;
            }
            const [achievements, objectives, rewards, challenges] = await Promise.all([
                readSnapshotDataset(snapshot, "achievements"),
                readSnapshotDataset(snapshot, "achievement_objectives"),
                readSnapshotDataset(snapshot, "achievement_rewards"),
                readOptionalDataset(snapshot, "challenges"),
            ]);
            if (!achievements || !objectives || !rewards) {
                logger.warn("[encyclopedia-obtention] datasets succès absents du snapshot", {
                    version: snapshot.clientVersion,
                });
                achievementsNegativeUntil = Date.now() + 60_000;
                return new Map();
            }
            const map = buildAchievementRewardsByItem(
                achievements,
                objectives,
                rewards,
                challenges ?? [],
            );
            achievementsCache = { snapshotId: snapshot.id, value: map, expiresAt: Date.now() + CACHE_TTL_MS };
            achievementsNegativeUntil = 0;
            return map;
        } catch (error) {
            logger.warn("[encyclopedia-obtention] index succès indisponible", { error: String(error) });
            achievementsNegativeUntil = Date.now() + 60_000;
            return new Map();
        } finally {
            achievementsInFlight = null;
        }
    })();
    achievementsInFlight = task;
    return task;
}

/** Succès qui récompensent cet objet (données client, ordre stable). */
export async function getItemAchievementRewards(itemId: number): Promise<AchievementRewardSummary[]> {
    if (!Number.isInteger(itemId) || itemId <= 0) return [];
    const index = await loadAchievementsIndex();
    return index.get(itemId) ?? [];
}

// ---------------------------------------------------------------------------
// Quêtes
// ---------------------------------------------------------------------------

async function loadQuestsIndex(): Promise<Map<number, QuestRewardSummary[]>> {
    if (questsCache && questsCache.expiresAt > Date.now()) return questsCache.value;
    if (questsNegativeUntil > Date.now()) return new Map();
    if (questsInFlight) return questsInFlight;

    const task = (async (): Promise<Map<number, QuestRewardSummary[]>> => {
        try {
            if (process.env.VITEST === "true") return new Map();
            const snapshot = await selectReferenceSnapshot();
            if (!snapshot) {
                questsNegativeUntil = Date.now() + CACHE_TTL_MS;
                return new Map();
            }
            if (questsCache?.snapshotId === snapshot.id) {
                questsCache.expiresAt = Date.now() + CACHE_TTL_MS;
                return questsCache.value;
            }
            const [quests, steps, objectives, rewards, npcs, maps, subareas] = await Promise.all([
                readSnapshotDataset(snapshot, "quests"),
                readSnapshotDataset(snapshot, "quest_steps"),
                readSnapshotDataset(snapshot, "quest_objectives"),
                readSnapshotDataset(snapshot, "quest_step_rewards"),
                readOptionalDataset(snapshot, "npcs"),
                readOptionalDataset(snapshot, "maps"),
                readOptionalDataset(snapshot, "subareas"),
            ]);
            if (!quests || !steps || !objectives || !rewards) {
                logger.warn("[encyclopedia-obtention] datasets quêtes absents du snapshot", {
                    version: snapshot.clientVersion,
                });
                questsNegativeUntil = Date.now() + 60_000;
                return new Map();
            }

            // Noms d'objets/monstres cités par les objectifs : lus dans les catalogues
            // locaux en une passe (jamais le snapshot `items`/`monsters` complet).
            const { itemIds, monsterIds } = collectQuestObjectiveLookupIds(objectives);
            const [itemRows, monsterRows] = await Promise.all([
                itemIds.length > 0
                    ? db.gameItem.findMany({
                          where: { ankamaId: { in: itemIds } },
                          select: { ankamaId: true, name: true },
                      }).catch((error) => {
                          logger.warn("[encyclopedia-obtention] noms d'objets indisponibles", { error: String(error) });
                          return [];
                      })
                    : Promise.resolve([]),
                monsterIds.length > 0
                    ? db.monsterStat.findMany({
                          where: { monsterId: { in: monsterIds } },
                          select: { monsterId: true, monsterName: true },
                      }).catch((error) => {
                          logger.warn("[encyclopedia-obtention] noms de monstres indisponibles", { error: String(error) });
                          return [];
                      })
                    : Promise.resolve([]),
            ]);
            const itemNames = new Map<number, string>();
            for (const row of itemRows) {
                if (typeof row?.name === "string" && row.name.trim()) itemNames.set(row.ankamaId, row.name.trim());
            }
            const monsterNames = new Map<number, string>();
            for (const row of monsterRows) {
                if (typeof row?.monsterName === "string" && row.monsterName.trim()) {
                    monsterNames.set(row.monsterId, row.monsterName.trim());
                }
            }
            const subareaNames = new Map<number, string>();
            for (const raw of subareas ?? []) {
                if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
                const row = raw as Record<string, unknown>;
                const id = Number(row.id);
                const name = typeof row.name === "string" ? row.name.trim() : "";
                if (Number.isInteger(id) && id > 0 && name) subareaNames.set(id, name);
            }

            const map = buildQuestRewardsByItem(
                quests,
                steps,
                objectives,
                rewards,
                npcs ?? [],
                maps ?? [],
                { itemNames, monsterNames, subareaNames },
            );
            questsCache = { snapshotId: snapshot.id, value: map, expiresAt: Date.now() + CACHE_TTL_MS };
            questsNegativeUntil = 0;
            return map;
        } catch (error) {
            logger.warn("[encyclopedia-obtention] index quêtes indisponible", { error: String(error) });
            questsNegativeUntil = Date.now() + 60_000;
            return new Map();
        } finally {
            questsInFlight = null;
        }
    })();
    questsInFlight = task;
    return task;
}

/** Quêtes qui récompensent cet objet (données client, ordre stable). */
export async function getItemQuestRewards(itemId: number): Promise<QuestRewardSummary[]> {
    if (!Number.isInteger(itemId) || itemId <= 0) return [];
    const index = await loadQuestsIndex();
    return index.get(itemId) ?? [];
}

// ---------------------------------------------------------------------------
// Recettes & métiers
// ---------------------------------------------------------------------------

async function loadRecipeCatalog(): Promise<Map<number, RecipeCatalogEntry>> {
    if (recipesCache && recipesCache.expiresAt > Date.now()) return recipesCache.value;
    if (recipesNegativeUntil > Date.now()) return new Map();
    if (recipesInFlight) return recipesInFlight;

    const task = (async (): Promise<Map<number, RecipeCatalogEntry>> => {
        try {
            if (process.env.VITEST === "true") return new Map();
            const snapshot = await selectReferenceSnapshot();
            if (!snapshot) {
                recipesNegativeUntil = Date.now() + CACHE_TTL_MS;
                return new Map();
            }
            if (recipesCache?.snapshotId === snapshot.id) {
                recipesCache.expiresAt = Date.now() + CACHE_TTL_MS;
                return recipesCache.value;
            }
            const [recipes, jobs, skills] = await Promise.all([
                readSnapshotDataset(snapshot, "recipes"),
                readOptionalDataset(snapshot, "jobs"),
                readOptionalDataset(snapshot, "skills"),
            ]);
            if (!recipes) {
                recipesNegativeUntil = Date.now() + 60_000;
                return new Map();
            }
            const map = buildRecipeCatalog(recipes, jobs ?? [], skills ?? []);
            recipesCache = { snapshotId: snapshot.id, value: map, expiresAt: Date.now() + CACHE_TTL_MS };
            recipesNegativeUntil = 0;
            return map;
        } catch (error) {
            logger.warn("[encyclopedia-obtention] catalogue recettes indisponible", { error: String(error) });
            recipesNegativeUntil = Date.now() + 60_000;
            return new Map();
        } finally {
            recipesInFlight = null;
        }
    })();
    recipesInFlight = task;
    return task;
}

/** Recette client (métier, compétence, niveau, ingrédients) pour un objet donné. */
export async function getRecipeCatalogEntry(resultId: number): Promise<RecipeCatalogEntry | null> {
    if (!Number.isInteger(resultId) || resultId <= 0) return null;
    const index = await loadRecipeCatalog();
    return index.get(resultId) ?? null;
}

/** Catalogue complet des recettes client (lecture seule, cache partagé). */
export async function getRecipeCatalogIndex(): Promise<Map<number, RecipeCatalogEntry>> {
    return loadRecipeCatalog();
}

// ---------------------------------------------------------------------------
// Échanges PNJ (dataset optionnel `npc_shops`)
// ---------------------------------------------------------------------------

async function loadNpcShopIndex(): Promise<Map<number, NpcShopSummary[]>> {
    if (npcShopsCache && npcShopsCache.expiresAt > Date.now()) return npcShopsCache.value;
    if (npcShopsNegativeUntil > Date.now()) return new Map();
    if (npcShopsInFlight) return npcShopsInFlight;

    const task = (async (): Promise<Map<number, NpcShopSummary[]>> => {
        try {
            if (process.env.VITEST === "true") return new Map();
            const snapshot = await selectReferenceSnapshot();
            if (!snapshot) {
                npcShopsNegativeUntil = Date.now() + CACHE_TTL_MS;
                return new Map();
            }
            if (npcShopsCache?.snapshotId === snapshot.id) {
                npcShopsCache.expiresAt = Date.now() + CACHE_TTL_MS;
                return npcShopsCache.value;
            }
            const rows = await readOptionalDataset(snapshot, "npc_shops");
            const map = rows ? buildNpcShopIndex(rows) : new Map<number, NpcShopSummary[]>();
            npcShopsCache = { snapshotId: snapshot.id, value: map, expiresAt: Date.now() + CACHE_TTL_MS };
            npcShopsNegativeUntil = 0;
            return map;
        } catch (error) {
            logger.warn("[encyclopedia-obtention] index échanges PNJ indisponible", { error: String(error) });
            return new Map();
        } finally {
            npcShopsInFlight = null;
        }
    })();
    npcShopsInFlight = task;
    return task;
}

/** Échanges / achats auprès d'un PNJ pour cet objet (dataset optionnel). */
export async function getItemNpcShops(itemId: number): Promise<NpcShopSummary[]> {
    if (!Number.isInteger(itemId) || itemId <= 0) return [];
    const index = await loadNpcShopIndex();
    return index.get(itemId) ?? [];
}
