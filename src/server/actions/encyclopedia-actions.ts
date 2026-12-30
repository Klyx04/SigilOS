"use server";

import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getUserContext } from "@/server/actions/user-actions";
import {
    enrichNativeEffects,
    resolveNativeEffects,
} from "@/lib/market/effects";
import { loadMarketReferential, toMarketStatReferentialInput } from "@/lib/market/referential";
import {
    normalizeEncyclopediaFilters,
    paginateEncyclopediaItems,
    sortEncyclopediaItems,
    type EncyclopediaFilters,
} from "@/lib/ressources/encyclopedia-search";
import { FALLBACK_ITEM_ICON_URL, resolveLocalItemIconUrl } from "@/lib/ressources/item-icon-url";
import { resolveMetierJob } from "@/lib/metiers";
import {
    getItemAchievementRewards,
    getItemNpcShops,
    getItemQuestRewards,
    getRecipeCatalogEntry,
    getRecipeCatalogIndex,
} from "@/server/game/encyclopedia-obtention-catalog";
import { buildRecipeUsageByIngredient } from "@/lib/encyclopedia-recipes";
import { listGuildArtisansForMetier } from "@/server/game/guild-artisans";

export type EncyclopediaItemSummary = {
    ankamaId: number;
    name: string;
    level: number;
    typeName: string;
    category: string;
    iconUrl: string;
    itemSetId: number | null;
    itemSetName: string | null;
    realWeight: number | null;
    priceNpc: number | null;
    hasRecipe: boolean;
    updatedAt: string | null;
};

export type EncyclopediaFacets = {
    types: { name: string; count: number }[];
    itemSets: { id: number; name: string; icons: string[] }[];
    characteristics: { id: number; name: string; keyword: string | null; iconKey: string | null }[];
};

export type EncyclopediaSearchResult = {
    items: EncyclopediaItemSummary[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    facets: EncyclopediaFacets;
};

export type EncyclopediaItemDrop = {
    monsterId: number;
    monsterName: string;
    dungeonName: string | null;
    imageUrl: string | null;
    percent: number;
    percentByGrade: number[];
};

export type EncyclopediaItemUsageIngredient = {
    ankamaId: number;
    name: string;
    iconUrl: string;
    quantity: number;
};

export type EncyclopediaItemUsage = {
    ankamaId: number;
    name: string;
    level: number;
    iconUrl: string;
    quantity: number;
    jobName: string | null;
    resultLevel: number | null;
    ingredients: EncyclopediaItemUsageIngredient[];
};

export type EncyclopediaItemAchievementReward = {
    achievementId: number;
    name: string;
    description: string | null;
    iconUrl: string | null;
    categoryName: string | null;
    points: number;
    level: number | null;
    objectives: { name: string; criterion: string | null }[];
    rewards: {
        items: { ankamaId: number; name: string; iconUrl: string; quantity: number }[];
        xpRatio: number;
        kamasRatio: number;
        guildPoints: number;
        extraRewards: string[];
    };
};

export type EncyclopediaItemArtisan = {
    profileId: string;
    name: string;
    level: number;
    avatar: string | null;
    classe: string | null;
};

export type EncyclopediaItemQuestReward = {
    questId: number;
    name: string;
    description: string | null;
    levelMin: number | null;
    levelMax: number | null;
    iconUrl: string;
    objectives: { text: string; x: number | null; y: number | null; npcId: number | null }[];
    steps: {
        name: string | null;
        objectives: { text: string; x: number | null; y: number | null; npcId: number | null }[];
    }[];
    rewards: {
        items: { ankamaId: number; name: string; iconUrl: string; quantity: number }[];
        xpRatio: number;
        kamasRatio: number;
        extraRewards: string[];
    };
};

export type EncyclopediaItemNpcShop = {
    npcId: number;
    npcName: string;
    mapId: number | null;
    x: number | null;
    y: number | null;
    price: number;
    tokenItemId: number | null;
    tokenName: string | null;
    tokenIconUrl: string | null;
    tokenQuantity: number | null;
    buyCriterion: string | null;
    items: { ankamaId: number; name: string; iconUrl: string; quantity: number }[];
};

export type EncyclopediaItemDetail = {
    ankamaId: number;
    name: string;
    level: number;
    typeName: string;
    category: string;
    description: string | null;
    iconUrl: string;
    realWeight: number | null;
    priceNpc: number | null;
    hasRecipe: boolean;
    isLegendary: boolean;
    isSaleable: boolean;
    twoHanded: boolean;
    criterions: string | null;
    conditions: unknown | null;
    updatedAt: string | null;
    nativeEffects: unknown[];
    recipe: {
        jobName: string | null;
        jobId: number | null;
        jobIconUrl: string | null;
        skillName: string | null;
        resultLevel: number | null;
        ingredients: { ankamaId: number; name: string; iconUrl: string; quantity: number; level: number | null }[];
        artisans: EncyclopediaItemArtisan[];
    } | null;
    drops: EncyclopediaItemDrop[];
    achievementRewards: EncyclopediaItemAchievementReward[];
    questRewards: EncyclopediaItemQuestReward[];
    npcShops: EncyclopediaItemNpcShop[];
    usage: EncyclopediaItemUsage[];
    itemSet: {
        id: number;
        name: string;
        itemCount: number;
        tiers: unknown;
        pieces: { ankamaId: number; name: string; level: number; iconUrl: string; typeName: string }[];
    } | null;
};

/**
 * URL locale de l'icône d'objet : WebP statique si le fichier est présent dans le volume
 * (`?v=`), sinon pictogramme local de repli — **jamais d'URL vers un fichier absent**
 * (zéro 404 dans la console réseau), ni de passage par la route proxy lente.
 */
function itemIconUrl(ankamaId: number, updatedAt?: Date | string | null): string {
    return resolveLocalItemIconUrl(ankamaId, updatedAt);
}

let facetsCache: { data: EncyclopediaFacets; expiresAt: number } | null = null;
let facetsInFlight: Promise<EncyclopediaFacets> | null = null;
const FACETS_TTL_MS = 10 * 60 * 1000;

async function loadFacets(): Promise<EncyclopediaFacets> {
    if (facetsCache && facetsCache.expiresAt > Date.now()) return facetsCache.data;
    if (facetsInFlight) return facetsInFlight;
    facetsInFlight = buildFacets().finally(() => {
        facetsInFlight = null;
    });
    return facetsInFlight;
}

async function buildFacets(): Promise<EncyclopediaFacets> {
    if (facetsCache && facetsCache.expiresAt > Date.now()) return facetsCache.data;
    try {
        const [typesRows, itemSets, characteristics] = await Promise.all([
            db.gameItem.groupBy({
                by: ["typeName"],
                where: { isDeprecated: false },
                _count: { _all: true },
                orderBy: { _count: { typeName: "desc" } },
            }),
            db.gameItemSet.findMany({
                orderBy: { name: "asc" },
                take: 500,
                select: { id: true, name: true, itemsIds: true },
            }),
            db.gameCharacteristic.findMany({
                orderBy: { name: "asc" },
                take: 200,
                select: { id: true, name: true, keyword: true, iconKey: true },
            }),
        ]);
        // Aperçu visuel des panoplies : jusqu'à 6 icônes de pièces, côte à côte dans le filtre.
        const MAX_SET_ICONS = 6;
        const pieceIdsBySet = new Map<number, number[]>();
        const allPieceIds = new Set<number>();
        for (const set of itemSets) {
            const ids = (Array.isArray(set.itemsIds) ? set.itemsIds : [])
                .map((value) => Math.floor(Number(value)))
                .filter((id) => Number.isSafeInteger(id) && id > 0)
                .slice(0, MAX_SET_ICONS);
            pieceIdsBySet.set(set.id, ids);
            for (const id of ids) allPieceIds.add(id);
        }
        const pieceRows = allPieceIds.size > 0
            ? await db.gameItem.findMany({
                  where: { ankamaId: { in: [...allPieceIds] } },
                  select: { ankamaId: true, updatedAt: true },
              })
            : [];
        const pieceUpdatedAt = new Map(pieceRows.map((row) => [row.ankamaId, row.updatedAt]));
        const data: EncyclopediaFacets = {
            types: typesRows
                .map((row) => ({
                    name: String((row as { typeName?: unknown }).typeName ?? ""),
                    count: Number((row as { _count?: { _all?: number } })._count?._all ?? 0),
                }))
                .filter((entry) => entry.name.length > 0)
                .sort((a, b) => a.name.localeCompare(b.name, "fr")),
            itemSets: itemSets.map((set) => ({
                id: set.id,
                name: set.name,
                icons: (pieceIdsBySet.get(set.id) ?? [])
                    .map((id) => itemIconUrl(id, pieceUpdatedAt.get(id)))
                    .filter((url) => url !== FALLBACK_ITEM_ICON_URL),
            })),
            characteristics,
        };
        facetsCache = { data, expiresAt: Date.now() + FACETS_TTL_MS };
        return data;
    } catch (error) {
        logger.warn("[encyclopedia] facettes indisponibles", { error: String(error) });
        return { types: [], itemSets: [], characteristics: [] };
    }
}

// ─── Index inverse caractéristique → objets (construit une fois, cache 10 min, single-flight) ──

let characteristicIndexCache: { map: Map<number, Set<number>>; expiresAt: number } | null = null;
let characteristicIndexInFlight: Promise<Map<number, Set<number>>> | null = null;

// Mesure locale (2026-12) : 21 886 objets actifs, caractéristique la plus commune
// (id 11) = 2 612 objets. Sous ce seuil on garde un seul `IN` ; au-delà on découpe en
// lots bornés pour ne jamais approcher la limite de paramètres PostgreSQL (~32k).
const CHARACTERISTIC_ID_CHUNK_SIZE = 2000;
const CHARACTERISTIC_ID_IN_LIMIT = 5000;

async function getCharacteristicItemIndex(): Promise<Map<number, Set<number>>> {
    if (characteristicIndexCache && characteristicIndexCache.expiresAt > Date.now()) {
        return characteristicIndexCache.map;
    }
    if (characteristicIndexInFlight) return characteristicIndexInFlight;
    characteristicIndexInFlight = buildCharacteristicItemIndex().finally(() => {
        characteristicIndexInFlight = null;
    });
    return characteristicIndexInFlight;
}

/**
 * Index inverse `caractéristique → ankamaIds` : requête slim (sans colonnes lourdes),
 * construite une fois puis mise en cache, pour remplacer le scan complet de la recherche.
 */
async function buildCharacteristicItemIndex(): Promise<Map<number, Set<number>>> {
    if (characteristicIndexCache && characteristicIndexCache.expiresAt > Date.now()) {
        return characteristicIndexCache.map;
    }
    const map = new Map<number, Set<number>>();
    try {
        const rows = await db.gameItem.findMany({
            where: { isDeprecated: false },
            select: { ankamaId: true, nativeEffects: true },
            orderBy: { ankamaId: "asc" },
        });
        for (const row of rows) {
            const effects = row.nativeEffects;
            if (!Array.isArray(effects)) continue;
            const seen = new Set<number>();
            for (const effect of effects) {
                if (!effect || typeof effect !== "object") continue;
                const characteristic = Number((effect as Record<string, unknown>).characteristic);
                if (!Number.isSafeInteger(characteristic) || characteristic <= 0 || seen.has(characteristic)) {
                    continue;
                }
                seen.add(characteristic);
                let ids = map.get(characteristic);
                if (!ids) {
                    ids = new Set<number>();
                    map.set(characteristic, ids);
                }
                ids.add(row.ankamaId);
            }
        }
    } catch (error) {
        // Échec transitoire : ne jamais mettre en cache une Map vide 10 min.
        // Le single-flight est libéré par `finally`, la requête suivante retente.
        logger.warn("[encyclopedia] index caractéristiques indisponible", { error: String(error) });
        return map;
    }
    characteristicIndexCache = { map, expiresAt: Date.now() + FACETS_TTL_MS };
    return map;
}

const boundedNumericInput = (min: number, max: number) =>
    z
        .union([z.number(), z.string().regex(/^-?\d+$/)])
        .transform((value) => Number(value))
        .refine((value) => Number.isInteger(value) && value >= min && value <= max, "Valeur hors borne")
        .nullable()
        .optional();

const searchInputSchema = z
    .object({
        q: z.string().max(200).optional(),
        category: z.enum(["all", "equipment", "resources", "consumables", "cosmetics"]).optional(),
        typeName: z.string().max(80).nullable().optional(),
        levelMin: boundedNumericInput(1, 200),
        levelMax: boundedNumericInput(1, 200),
        itemSetId: boundedNumericInput(1, 100_000),
        characteristicId: boundedNumericInput(1, 200),
        hasRecipeOnly: z.boolean().optional(),
        weightMax: boundedNumericInput(0, 10_000),
        sort: z.enum(["level-desc", "level-asc", "name-asc", "weight-desc", "price-desc", "recent"]).optional(),
        page: boundedNumericInput(1, 100_000),
        pageSize: boundedNumericInput(12, 48),
    })
    .strict();

/** Recherche locale des objets (zéro appel réseau) — filtres complets + facettes. */
export async function searchEncyclopediaItems(
    guildId: string,
    rawInput: unknown = {},
): Promise<{ success: boolean; error?: string; data?: EncyclopediaSearchResult }> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember || !ctx.canViewResources) {
        return { success: false, error: "Accès refusé" };
    }
    const parsedInput = searchInputSchema.safeParse(rawInput ?? {});
    if (!parsedInput.success) {
        return { success: false, error: "Filtres invalides" };
    }
    const filters: EncyclopediaFilters = normalizeEncyclopediaFilters(
        parsedInput.data as Record<string, unknown>,
    );

    try {
        const where: Record<string, unknown> = {
            isDeprecated: false,
            ...(filters.category !== "all" ? { category: filters.category } : {}),
            ...(filters.q.length > 0 ? { name: { contains: filters.q, mode: "insensitive" } } : {}),
            ...(filters.typeName ? { typeName: filters.typeName } : {}),
            ...(filters.itemSetId !== null ? { itemSetId: filters.itemSetId } : {}),
            ...(filters.hasRecipeOnly ? { hasRecipe: true } : {}),
            ...(filters.weightMax !== null ? { realWeight: { lte: filters.weightMax } } : {}),
            ...(filters.levelMin !== null || filters.levelMax !== null
                ? {
                      level: {
                          ...(filters.levelMin !== null ? { gte: filters.levelMin } : {}),
                          ...(filters.levelMax !== null ? { lte: filters.levelMax } : {}),
                      },
                  }
                : {}),
        };

        const select = {
            ankamaId: true,
            name: true,
            level: true,
            typeName: true,
            category: true,
            iconUrl: true,
            itemSetId: true,
            itemSetName: true,
            realWeight: true,
            priceNpc: true,
            hasRecipe: true,
            updatedAt: true,
        } as const;

        const orderBy = (() => {
            switch (filters.sort) {
                case "level-asc":
                    return [{ level: "asc" as const }, { name: "asc" as const }];
                case "name-asc":
                    return [{ name: "asc" as const }];
                case "weight-desc":
                    return [{ realWeight: { sort: "desc" as const, nulls: "last" as const } }, { name: "asc" as const }];
                case "price-desc":
                    return [{ priceNpc: { sort: "desc" as const, nulls: "last" as const } }, { name: "asc" as const }];
                case "recent":
                    return [{ updatedAt: "desc" as const }, { name: "asc" as const }];
                case "level-desc":
                default:
                    return [{ level: "desc" as const }, { name: "asc" as const }];
            }
        })();

        const mapSummary = (item: {
            ankamaId: number;
            name: string;
            level: number;
            typeName: string;
            category: string;
            itemSetId: number | null;
            itemSetName: string | null;
            realWeight: number | null;
            priceNpc: number | null;
            hasRecipe: boolean;
            updatedAt: Date | string | null;
        }): EncyclopediaItemSummary => ({
            ankamaId: item.ankamaId,
            name: item.name,
            level: item.level,
            typeName: item.typeName,
            category: item.category,
            itemSetId: item.itemSetId ?? null,
            itemSetName: item.itemSetName ?? null,
            realWeight: item.realWeight ?? null,
            priceNpc: item.priceNpc ?? null,
            hasRecipe: item.hasRecipe,
            updatedAt: item.updatedAt ? new Date(item.updatedAt).toISOString() : null,
            iconUrl: itemIconUrl(item.ankamaId, item.updatedAt),
        });

        let items: EncyclopediaItemSummary[];
        let total: number;
        let page = filters.page;
        let pageSize = filters.pageSize;
        let totalPages = 1;

        let matchingIds: number[] | null = null;
        if (filters.characteristicId !== null) {
            // Filtre par caractéristique : l'index inverse donne les ankamaIds concernés,
            // puis Prisma compte/trie/pagine la requête combinée aux autres filtres.
            const index = await getCharacteristicItemIndex();
            matchingIds = [...(index.get(filters.characteristicId) ?? [])];
            if (matchingIds.length === 0) {
                const emptyPaged = paginateEncyclopediaItems([], filters.page, filters.pageSize);
                page = emptyPaged.page;
                pageSize = emptyPaged.pageSize;
                totalPages = emptyPaged.totalPages;
                total = 0;
                items = [];
                const facets = await loadFacets();
                return {
                    success: true,
                    data: { items, total, page, pageSize, totalPages, facets },
                };
            }
            if (matchingIds.length <= CHARACTERISTIC_ID_IN_LIMIT) {
                where.ankamaId = { in: matchingIds };
            }
        }

        if (matchingIds !== null && matchingIds.length > CHARACTERISTIC_ID_IN_LIMIT) {
            // Caractéristique très commune : lots bornés (count + findMany ordonné par lot),
            // fusion puis pagination de la page demandée — jamais d'IN géant.
            const chunks: number[][] = [];
            for (let i = 0; i < matchingIds.length; i += CHARACTERISTIC_ID_CHUNK_SIZE) {
                chunks.push(matchingIds.slice(i, i + CHARACTERISTIC_ID_CHUNK_SIZE));
            }
            const counts = await Promise.all(
                chunks.map((chunk) =>
                    db.gameItem.count({ where: { ...where, ankamaId: { in: chunk } } as never }),
                ),
            );
            const count = counts.reduce((sum, value) => sum + value, 0);
            const pagedCount = paginateEncyclopediaItems(new Array(count).fill(0), filters.page, filters.pageSize);
            page = pagedCount.page;
            pageSize = pagedCount.pageSize;
            totalPages = pagedCount.totalPages;
            total = count;
            const skip = (page - 1) * pageSize;
            const rows = count > 0
                ? await Promise.all(
                      chunks.map((chunk) =>
                          db.gameItem.findMany({
                              where: { ...where, ankamaId: { in: chunk } } as never,
                              select,
                              orderBy: orderBy as never,
                              take: skip + pageSize,
                          }),
                      ),
                  ).then((perChunk) =>
                      sortEncyclopediaItems(perChunk.flat(), filters.sort).slice(skip, skip + pageSize),
                  )
                : [];
            items = rows.map(mapSummary);
        } else {
            const count = await db.gameItem.count({ where: where as never });
            const pagedCount = paginateEncyclopediaItems(new Array(count).fill(0), filters.page, filters.pageSize);
            page = pagedCount.page;
            pageSize = pagedCount.pageSize;
            totalPages = pagedCount.totalPages;
            total = count;
            const skip = (page - 1) * pageSize;
            const rows = count > 0
                ? await db.gameItem.findMany({
                      where: where as never,
                      select,
                      orderBy: orderBy as never,
                      skip,
                      take: pageSize,
                  })
                : [];
            items = rows.map(mapSummary);
        }

        const facets = await loadFacets();
        return {
            success: true,
            data: { items, total, page, pageSize, totalPages, facets },
        };
    } catch (error) {
        logger.error("[searchEncyclopediaItems]", error);
        return { success: false, error: "Recherche indisponible" };
    }
}

// ─── Index inversés (recettes + drops) — construits une fois puis mis en cache 10 min ──

type UsageIndexEntry = {
    ankamaId: number;
    name: string;
    level: number;
    iconUrl: string;
    quantity: number;
    jobName: string | null;
    resultLevel: number | null;
    ingredients: { ankamaId: number; quantity: number }[];
};

let usageIndexCache: { map: Map<number, UsageIndexEntry[]>; expiresAt: number } | null = null;
let usageIndexInFlight: Promise<Map<number, UsageIndexEntry[]>> | null = null;

async function getItemUsageIndex(): Promise<Map<number, UsageIndexEntry[]>> {
    if (usageIndexCache && usageIndexCache.expiresAt > Date.now()) return usageIndexCache.map;
    if (usageIndexInFlight) return usageIndexInFlight;
    usageIndexInFlight = buildItemUsageIndex().finally(() => {
        usageIndexInFlight = null;
    });
    return usageIndexInFlight;
}

/**
 * Index inverse `ingrédient → recettes qui l'utilisent`.
 * Source primaire : snapshot client `recipes` (les `GameItem.recipe` locaux sont
 * majoritairement nuls) ; repli sur l'ancien JSON local quand le snapshot manque.
 */
async function buildItemUsageIndex(): Promise<Map<number, UsageIndexEntry[]>> {
    if (usageIndexCache && usageIndexCache.expiresAt > Date.now()) return usageIndexCache.map;
    const map = new Map<number, UsageIndexEntry[]>();
    try {
        const recipeCatalog = await getRecipeCatalogIndex();
        const usageByIngredient = buildRecipeUsageByIngredient(recipeCatalog.values());
        const resultIds = [...new Set(recipeCatalog.keys())];
        const itemRows = resultIds.length
            ? await db.gameItem.findMany({
                  where: { ankamaId: { in: resultIds }, isDeprecated: false },
                  select: { ankamaId: true, name: true, level: true, updatedAt: true },
                  orderBy: { ankamaId: "asc" },
                  take: 6000,
              })
            : [];
        const itemById = new Map(itemRows.map((row) => [row.ankamaId, row]));
        for (const [ingredientId, entries] of usageByIngredient) {
            const list: UsageIndexEntry[] = [];
            for (const entry of entries) {
                if (list.length >= 60) break;
                const local = itemById.get(entry.resultId);
                list.push({
                    ankamaId: entry.resultId,
                    name: local?.name || entry.resultName || `Objet #${entry.resultId}`,
                    level: local?.level ?? entry.resultLevel ?? 1,
                    iconUrl: itemIconUrl(entry.resultId, local?.updatedAt),
                    quantity: entry.quantityUsed,
                    jobName: entry.jobName,
                    resultLevel: entry.resultLevel ?? local?.level ?? null,
                    ingredients: entry.ingredients.map((ingredient) => ({
                        ankamaId: ingredient.ankamaId,
                        quantity: ingredient.quantity,
                    })),
                });
            }
            map.set(ingredientId, list);
        }

        if (map.size === 0) {
            const legacyRecipes = await db.gameItem.findMany({
                where: { hasRecipe: true, isDeprecated: false },
                select: { ankamaId: true, name: true, level: true, iconUrl: true, recipe: true, updatedAt: true },
                orderBy: { ankamaId: "asc" },
                take: 6000,
            });
            for (const row of legacyRecipes) {
                const recipe = row.recipe as
                    | { ingredients?: { id?: unknown; name?: unknown }[]; quantities?: unknown[] }
                    | null
                    | undefined;
                const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
                const quantities = Array.isArray(recipe?.quantities) ? recipe.quantities : [];
                for (let i = 0; i < ingredients.length; i += 1) {
                    const ingredientId = Number(ingredients[i]?.id);
                    if (!Number.isFinite(ingredientId) || ingredientId <= 0) continue;
                    const list = map.get(ingredientId) ?? [];
                    if (list.length < 60) {
                        list.push({
                            ankamaId: row.ankamaId,
                            name: row.name,
                            level: row.level,
                            iconUrl: itemIconUrl(row.ankamaId, row.updatedAt),
                            quantity: Number(quantities[i]) || 1,
                            jobName: null,
                            resultLevel: null,
                            ingredients: ingredients
                                .map((ingredient, index) => ({
                                    ankamaId: Number(ingredient?.id) || 0,
                                    quantity: Number(quantities[index]) || 1,
                                }))
                                .filter((ingredient) => ingredient.ankamaId > 0),
                        });
                    }
                    map.set(ingredientId, list);
                }
            }
        }
    } catch (error) {
        logger.warn("[encyclopedia] index recettes indisponible", { error: String(error) });
    }
    usageIndexCache = { map, expiresAt: Date.now() + FACETS_TTL_MS };
    return map;
}

let dropIndexCache: { map: Map<number, EncyclopediaItemDrop[]>; expiresAt: number } | null = null;
let dropIndexInFlight: Promise<Map<number, EncyclopediaItemDrop[]>> | null = null;

async function getItemDropIndex(): Promise<Map<number, EncyclopediaItemDrop[]>> {
    if (dropIndexCache && dropIndexCache.expiresAt > Date.now()) return dropIndexCache.map;
    if (dropIndexInFlight) return dropIndexInFlight;
    dropIndexInFlight = buildItemDropIndex().finally(() => {
        dropIndexInFlight = null;
    });
    return dropIndexInFlight;
}

async function buildItemDropIndex(): Promise<Map<number, EncyclopediaItemDrop[]>> {
    if (dropIndexCache && dropIndexCache.expiresAt > Date.now()) return dropIndexCache.map;
    const map = new Map<number, EncyclopediaItemDrop[]>();
    try {
        const rows = await db.monsterStat.findMany({
            select: { monsterId: true, monsterName: true, dungeonName: true, stats: true },
            orderBy: { monsterId: "asc" },
            take: 6000,
        });
        for (const row of rows) {
            const stats = row.stats as
                | {
                      imageUrl?: unknown;
                      drops?: unknown;
                      grades?: { drops?: unknown }[];
                  }
                | null;
            const imageUrl = typeof stats?.imageUrl === "string" ? stats.imageUrl : null;
            const rawDrops: unknown[] = [];
            if (Array.isArray(stats?.drops)) rawDrops.push(...stats.drops);
            if (Array.isArray(stats?.grades)) {
                for (const grade of stats.grades) {
                    if (grade && Array.isArray(grade.drops)) rawDrops.push(...grade.drops);
                }
            }
            const seen = new Set<number>();
            for (const raw of rawDrops) {
                if (!raw || typeof raw !== "object") continue;
                const drop = raw as Record<string, unknown>;
                const objectId = Number(drop.objectId ?? drop.object_id);
                if (!Number.isFinite(objectId) || objectId <= 0 || seen.has(objectId)) continue;
                seen.add(objectId);
                const percent = Number(drop.percent ?? drop.dropPercent ?? 0) || 0;
                const percentByGrade = Array.isArray(drop.percentByGrade)
                    ? drop.percentByGrade.map((v) => Number(v) || 0).slice(0, 5)
                    : Array.isArray(drop.percent_drops_for_grades)
                      ? (drop.percent_drops_for_grades as unknown[]).map((v) => Number(v) || 0).slice(0, 5)
                      : [];
                const list = map.get(objectId) ?? [];
                if (list.length < 80) {
                    list.push({
                        monsterId: row.monsterId,
                        monsterName: row.monsterName,
                        dungeonName: row.dungeonName ?? null,
                        imageUrl,
                        percent,
                        percentByGrade,
                    });
                }
                map.set(objectId, list);
            }
        }
    } catch (error) {
        logger.warn("[encyclopedia] index drops indisponible", { error: String(error) });
    }
    dropIndexCache = { map, expiresAt: Date.now() + FACETS_TTL_MS };
    return map;
}

const itemIdSchema = z.coerce.number().int().positive().max(10_000_000);

/** Fiche objet complète, 100 % locale (effets résolus, recette, drops, utilisations, panoplie). */
export async function getEncyclopediaItemDetail(
    guildId: string,
    rawAnkamaId: unknown,
): Promise<{ success: boolean; error?: string; data?: EncyclopediaItemDetail | null }> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember || !ctx.canViewResources) {
        return { success: false, error: "Accès refusé" };
    }
    const parsed = itemIdSchema.safeParse(rawAnkamaId);
    if (!parsed.success) return { success: false, error: "Objet invalide" };
    const ankamaId = parsed.data;

    try {
        const item = await db.gameItem.findUnique({
            where: { ankamaId },
            select: {
                ankamaId: true,
                name: true,
                level: true,
                typeName: true,
                category: true,
                description: true,
                iconUrl: true,
                effects: true,
                nativeEffects: true,
                recipe: true,
                hasRecipe: true,
                realWeight: true,
                priceNpc: true,
                itemSetId: true,
                itemSetName: true,
                isLegendary: true,
                isSaleable: true,
                twoHanded: true,
                criterions: true,
                conditions: true,
                updatedAt: true,
                isDeprecated: true,
            },
        });
        if (!item || item.isDeprecated) return { success: true, data: null };

        const loadItemSet = async (): Promise<EncyclopediaItemDetail["itemSet"]> => {
            if (item.itemSetId === null || item.itemSetId === undefined || item.itemSetId <= 0) return null;
            const set = await db.gameItemSet.findUnique({
                where: { id: item.itemSetId },
                select: { id: true, name: true, itemCount: true, itemsIds: true, tiers: true },
            });
            if (!set) return null;
            const pieceRows = Array.isArray(set.itemsIds) && set.itemsIds.length > 0
                ? await db.gameItem.findMany({
                      where: { ankamaId: { in: set.itemsIds } },
                      select: { ankamaId: true, name: true, level: true, iconUrl: true, typeName: true, updatedAt: true },
                  })
                : [];
            const byId = new Map(pieceRows.map((row) => [row.ankamaId, row]));
            return {
                id: set.id,
                name: set.name,
                itemCount: set.itemCount,
                tiers: set.tiers,
                pieces: [...set.itemsIds]
                    .map((id) => byId.get(id))
                    .filter((row): row is NonNullable<typeof row> => Boolean(row))
                    .map((row) => ({
                        ankamaId: row.ankamaId,
                        name: row.name,
                        level: row.level,
                        iconUrl: itemIconUrl(row.ankamaId, row.updatedAt),
                        typeName: row.typeName,
                    })),
            };
        };

        const [
            marketReferential,
            usageIndex,
            dropIndex,
            achievementSummaries,
            questSummaries,
            recipeCatalogEntry,
            npcShopSummaries,
            itemSet,
        ] = await Promise.all([
            loadMarketReferential(),
            getItemUsageIndex(),
            getItemDropIndex(),
            getItemAchievementRewards(ankamaId),
            getItemQuestRewards(ankamaId),
            getRecipeCatalogEntry(ankamaId),
            getItemNpcShops(ankamaId),
            loadItemSet(),
        ]);
        const referential = toMarketStatReferentialInput(marketReferential);
        const natives = enrichNativeEffects(resolveNativeEffects(item as never) ?? [], referential);

        // Recette : snapshot client prioritaire (métier/compétence), repli fiche locale.
        const rawRecipe = item.recipe as
            | {
                  job?: { id?: number; name?: { fr?: string } } | null;
                  resultLevel?: number | null;
                  ingredients?: { id?: number; name?: { fr?: string } | string }[];
                  quantities?: number[];
              }
            | null;
        const rawRecipeIngredients = Array.isArray(rawRecipe?.ingredients) ? rawRecipe!.ingredients! : [];
        const canonicalIngredients: { ankamaId: number; quantity: number; fallbackName: string }[] =
            recipeCatalogEntry && recipeCatalogEntry.ingredients.length > 0
                ? recipeCatalogEntry.ingredients.map((ingredient) => ({
                      ankamaId: ingredient.ankamaId,
                      quantity: ingredient.quantity,
                      fallbackName: `Ingrédient #${ingredient.ankamaId}`,
                  }))
                : rawRecipeIngredients
                      .map((ingredient, index) => ({
                          ankamaId: Number(ingredient?.id) || 0,
                          quantity: Number(rawRecipe?.quantities?.[index]) || 1,
                          fallbackName:
                              typeof ingredient?.name === "string"
                                  ? ingredient.name
                                  : ingredient?.name?.fr || `Ingrédient #${Number(ingredient?.id) || 0}`,
                      }))
                      .filter((entry) => Number.isFinite(entry.ankamaId) && entry.ankamaId > 0);
        const ingredientIds = canonicalIngredients.map((entry) => entry.ankamaId);

        const recipeJobName =
            recipeCatalogEntry?.jobName ||
            (typeof rawRecipe?.job?.name?.fr === "string" && rawRecipe.job.name.fr) ||
            (typeof rawRecipe?.job?.id === "number" ? `Métier #${rawRecipe.job.id}` : null);
        const resolvedRecipeJob = recipeJobName ? resolveMetierJob(recipeJobName) : null;
        const recipeHasData = canonicalIngredients.length > 0 || Boolean(recipeCatalogEntry);

        const drops = dropIndex.get(ankamaId) ?? [];
        const usageEntries = filtersUniqueUsage(usageIndex.get(ankamaId) ?? []);
        const orderedDrops = [...drops].sort((a, b) => b.percent - a.percent).slice(0, 80);

        const limitedAchievementSummaries = achievementSummaries.slice(0, 20);
        const limitedQuestSummaries = questSummaries.slice(0, 20);
        const limitedNpcShopSummaries = npcShopSummaries.slice(0, 30);
        const referencedItemIds = new Set<number>();
        for (const summary of limitedAchievementSummaries) {
            for (const entry of summary.items) referencedItemIds.add(entry.ankamaId);
        }
        for (const summary of limitedQuestSummaries) {
            for (const entry of summary.items) referencedItemIds.add(entry.ankamaId);
        }
        for (const shop of limitedNpcShopSummaries) {
            for (const entry of shop.items) referencedItemIds.add(entry.ankamaId);
            if (shop.tokenItemId) referencedItemIds.add(shop.tokenItemId);
        }
        for (const entry of usageEntries) {
            for (const ingredient of entry.ingredients) referencedItemIds.add(ingredient.ankamaId);
        }

        // Les trois lectures restantes sont indépendantes : une seule salve parallèle.
        const [ingredientRows, referencedItemRows, artisans] = await Promise.all([
            ingredientIds.length
                ? db.gameItem.findMany({
                      where: { ankamaId: { in: ingredientIds } },
                      select: { ankamaId: true, name: true, iconUrl: true, level: true, updatedAt: true },
                  })
                : Promise.resolve([]),
            referencedItemIds.size
                ? db.gameItem.findMany({
                      where: { ankamaId: { in: [...referencedItemIds] } },
                      select: { ankamaId: true, name: true, updatedAt: true },
                  })
                : Promise.resolve([]),
            recipeHasData && resolvedRecipeJob
                ? listGuildArtisansForMetier(guildId, resolvedRecipeJob.name, { limit: 12 })
                : Promise.resolve([]),
        ]);
        const ingredientById = new Map(ingredientRows.map((row) => [row.ankamaId, row]));
        const referencedItemById = new Map(
            referencedItemRows.map((row) => [row.ankamaId, row]),
        );
        const recipe = recipeHasData
            ? {
                  jobName: resolvedRecipeJob?.name || recipeJobName,
                  jobId: recipeCatalogEntry?.jobId ?? rawRecipe?.job?.id ?? null,
                  jobIconUrl: resolvedRecipeJob?.icon ?? null,
                  skillName: recipeCatalogEntry?.skillName ?? null,
                  resultLevel: recipeCatalogEntry?.resultLevel ?? rawRecipe?.resultLevel ?? null,
                  ingredients: canonicalIngredients.map((ingredient) => {
                      const local = ingredientById.get(ingredient.ankamaId);
                      return {
                          ankamaId: ingredient.ankamaId,
                          name: local?.name || ingredient.fallbackName,
                          iconUrl: itemIconUrl(ingredient.ankamaId, local?.updatedAt),
                          quantity: ingredient.quantity,
                          level: local?.level ?? null,
                      };
                  }),
                  artisans: artisans.map((artisan) => ({
                      profileId: artisan.profileId,
                      name: artisan.name,
                      level: artisan.level,
                      avatar: artisan.avatar,
                      classe: artisan.classe,
                  })),
              }
            : null;
        const resolveRewardItem = (itemId: number, quantity: number) => {
            const local = referencedItemById.get(itemId);
            return {
                ankamaId: itemId,
                name: local?.name || `Objet #${itemId}`,
                iconUrl: itemIconUrl(itemId, local?.updatedAt),
                quantity,
            };
        };

        const usage: EncyclopediaItemUsage[] = usageEntries.map((entry) => ({
            ankamaId: entry.ankamaId,
            name: entry.name,
            level: entry.level,
            iconUrl: entry.iconUrl,
            quantity: entry.quantity,
            jobName: entry.jobName,
            resultLevel: entry.resultLevel,
            ingredients: entry.ingredients.map((ingredient) => {
                const local = referencedItemById.get(ingredient.ankamaId);
                return {
                    ankamaId: ingredient.ankamaId,
                    name: local?.name || `Objet #${ingredient.ankamaId}`,
                    iconUrl: itemIconUrl(ingredient.ankamaId, local?.updatedAt),
                    quantity: ingredient.quantity,
                };
            }),
        }));

        const achievementRewards: EncyclopediaItemAchievementReward[] = limitedAchievementSummaries
            .map((summary) => ({
                achievementId: summary.achievementId,
                name: summary.name,
                description: summary.description,
                iconUrl: summary.iconId ? `/api/assets-dofus/achievements/${summary.iconId}` : null,
                categoryName: summary.categoryName,
                points: summary.points,
                level: summary.level,
                objectives: summary.objectives,
                rewards: {
                    items: summary.items.map((entry) => resolveRewardItem(entry.ankamaId, entry.quantity)),
                    xpRatio: summary.xpRatio,
                    kamasRatio: summary.kamasRatio,
                    guildPoints: summary.guildPoints,
                    extraRewards: summary.extraRewards,
                },
            }));

        const questRewards: EncyclopediaItemQuestReward[] = limitedQuestSummaries
            .map((summary) => ({
                questId: summary.questId,
                name: summary.name,
                description: summary.description,
                levelMin: summary.levelMin,
                levelMax: summary.levelMax,
                iconUrl: summary.iconUrl,
                objectives: summary.objectives,
                steps: summary.steps.map((step) => ({
                    name: step.name,
                    objectives: step.objectives,
                })),
                rewards: {
                    items: summary.items.map((entry) => resolveRewardItem(entry.ankamaId, entry.quantity)),
                    xpRatio: summary.xpRatio,
                    kamasRatio: summary.kamasRatio,
                    extraRewards: summary.extraRewards,
                },
            }));

        const npcShops: EncyclopediaItemNpcShop[] = limitedNpcShopSummaries
            .map((shop) => {
                const token = shop.tokenItemId ? referencedItemById.get(shop.tokenItemId) : null;
                return {
                    npcId: shop.npcId,
                    npcName: shop.npcName,
                    mapId: shop.mapId,
                    x: shop.x,
                    y: shop.y,
                    price: shop.price,
                    tokenItemId: shop.tokenItemId,
                    tokenName: token?.name ?? null,
                    tokenIconUrl: shop.tokenItemId
                        ? itemIconUrl(shop.tokenItemId, token?.updatedAt)
                        : null,
                    tokenQuantity: shop.tokenQuantity,
                    buyCriterion: shop.buyCriterion,
                    items: shop.items.map((entry) => resolveRewardItem(entry.ankamaId, entry.quantity)),
                };
            });

        return {
            success: true,
            data: {
                ankamaId: item.ankamaId,
                name: item.name,
                level: item.level,
                typeName: item.typeName,
                category: item.category,
                description: item.description ?? null,
                iconUrl: itemIconUrl(item.ankamaId, item.updatedAt),
                realWeight: item.realWeight ?? null,
                priceNpc: item.priceNpc ?? null,
                hasRecipe: item.hasRecipe,
                isLegendary: item.isLegendary,
                isSaleable: item.isSaleable,
                twoHanded: item.twoHanded,
                criterions: item.criterions ?? null,
                conditions: item.conditions ?? null,
                updatedAt: item.updatedAt ? new Date(item.updatedAt).toISOString() : null,
                nativeEffects: natives ?? [],
                recipe,
                drops: orderedDrops,
                achievementRewards,
                questRewards,
                npcShops,
                usage,
                itemSet,
            },
        };
    } catch (error) {
        logger.error("[getEncyclopediaItemDetail]", error);
        return { success: false, error: "Fiche indisponible" };
    }
}

function filtersUniqueUsage(entries: UsageIndexEntry[]): UsageIndexEntry[] {
    const seen = new Set<number>();
    const out: UsageIndexEntry[] = [];
    for (const entry of entries) {
        if (seen.has(entry.ankamaId)) continue;
        seen.add(entry.ankamaId);
        out.push(entry);
        if (out.length >= 30) break;
    }
    return out;
}
