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
    matchesEncyclopediaCharacteristic,
    type EncyclopediaFilters,
} from "@/lib/ressources/encyclopedia-search";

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
    itemSets: { id: number; name: string }[];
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

export type EncyclopediaItemUsage = {
    ankamaId: number;
    name: string;
    level: number;
    iconUrl: string;
    quantity: number;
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
        resultLevel: number | null;
        ingredients: { ankamaId: number; name: string; iconUrl: string; quantity: number; level: number | null }[];
    } | null;
    drops: EncyclopediaItemDrop[];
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
 * URL locale **statique** de l'icône d'objet (`/uploads/assets-dofus/items/<id>.webp`) :
 * servie directement par le serveur de fichiers (cache immuable + `?v=`), au lieu de
 * traverser la route proxy Next pour chaque vignette (lente et placeholder transparent
 * sur cache-miss en mode `images=client`). Les composants affichent un pictogramme de
 * repli si le fichier n'est pas encore siphonné.
 */
function itemIconUrl(ankamaId: number, updatedAt?: Date | string | null): string {
    const version = updatedAt ? new Date(updatedAt).getTime() : NaN;
    return `/uploads/assets-dofus/items/${ankamaId}.webp${Number.isFinite(version) ? `?v=${version}` : ""}`;
}

let facetsCache: { data: EncyclopediaFacets; expiresAt: number } | null = null;
const FACETS_TTL_MS = 10 * 60 * 1000;

async function loadFacets(): Promise<EncyclopediaFacets> {
    if (facetsCache && facetsCache.expiresAt > Date.now()) return facetsCache.data;
    try {
        const [typesRows, itemSets, characteristics] = await Promise.all([
            db.gameItem.groupBy({
                by: ["typeName"],
                where: { isDeprecated: false },
                _count: { _all: true },
                orderBy: { _count: { typeName: "desc" } },
                take: 80,
            }),
            db.gameItemSet.findMany({
                orderBy: { name: "asc" },
                take: 500,
                select: { id: true, name: true },
            }),
            db.gameCharacteristic.findMany({
                orderBy: { name: "asc" },
                take: 200,
                select: { id: true, name: true, keyword: true, iconKey: true },
            }),
        ]);
        const data: EncyclopediaFacets = {
            types: typesRows
                .map((row) => ({
                    name: String((row as { typeName?: unknown }).typeName ?? ""),
                    count: Number((row as { _count?: { _all?: number } })._count?._all ?? 0),
                }))
                .filter((entry) => entry.name.length > 0)
                .sort((a, b) => a.name.localeCompare(b.name, "fr")),
            itemSets: itemSets.map((set) => ({ id: set.id, name: set.name })),
            characteristics,
        };
        facetsCache = { data, expiresAt: Date.now() + FACETS_TTL_MS };
        return data;
    } catch (error) {
        logger.warn("[encyclopedia] facettes indisponibles", { error: String(error) });
        return { types: [], itemSets: [], characteristics: [] };
    }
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
            nativeEffects: true,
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

        if (filters.characteristicId !== null) {
            // Filtre par caractéristique : les effets natifs sont un JSON array ; on
            // charge les candidats déjà bornés par les filtres Prisma puis on filtre en
            // mémoire (exhaustif, aucun SQL JSON fragile).
            const candidates = await db.gameItem.findMany({
                where: where as never,
                select,
                orderBy: orderBy as never,
                take: 25000,
            });
            const filtered = candidates.filter((item) =>
                matchesEncyclopediaCharacteristic(item.nativeEffects, filters.characteristicId),
            );
            const sorted = sortEncyclopediaItems(
                filtered.map((item) => ({
                    ...item,
                    updatedAt: item.updatedAt ?? null,
                })),
                filters.sort,
            );
            const paged = paginateEncyclopediaItems(sorted, page, pageSize);
            // `nativeEffects` n'est utile qu'au filtrage : jamais sérialisé dans le résumé.
            items = paged.items.map(mapSummary);
            total = paged.total;
            page = paged.page;
            pageSize = paged.pageSize;
            totalPages = paged.totalPages;
        } else {
            const count = await db.gameItem.count({ where: where as never });
            const pagedCount = paginateEncyclopediaItems(new Array(count).fill(0), filters.page, filters.pageSize);
            page = pagedCount.page;
            pageSize = pagedCount.pageSize;
            totalPages = pagedCount.totalPages;
            total = count;
            const skip = (page - 1) * pageSize;
            const rows = await db.gameItem.findMany({
                where: where as never,
                select,
                orderBy: orderBy as never,
                skip,
                take: pageSize,
            });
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

type UsageIndexEntry = EncyclopediaItemUsage;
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

async function buildItemUsageIndex(): Promise<Map<number, UsageIndexEntry[]>> {
    if (usageIndexCache && usageIndexCache.expiresAt > Date.now()) return usageIndexCache.map;
    const map = new Map<number, UsageIndexEntry[]>();
    try {
        const recipes = await db.gameItem.findMany({
            where: { hasRecipe: true, isDeprecated: false },
            select: { ankamaId: true, name: true, level: true, iconUrl: true, recipe: true, updatedAt: true },
            orderBy: { ankamaId: "asc" },
            take: 6000,
        });
        for (const row of recipes) {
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
                    });
                }
                map.set(ingredientId, list);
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

        const referential = toMarketStatReferentialInput(await loadMarketReferential());
        const natives = enrichNativeEffects(resolveNativeEffects(item as never) ?? [], referential);

        // Recette : ingrédients + icônes locales
        const rawRecipe = item.recipe as
            | {
                  job?: { id?: number; name?: { fr?: string } } | null;
                  resultLevel?: number | null;
                  ingredients?: { id?: number; name?: { fr?: string } | string }[];
                  quantities?: number[];
              }
            | null;
        const recipeIngredients = Array.isArray(rawRecipe?.ingredients) ? rawRecipe!.ingredients! : [];
        const ingredientIds = recipeIngredients.map((ing) => Number(ing?.id)).filter((id) => Number.isFinite(id) && id > 0);
        const ingredientRows = ingredientIds.length
            ? await db.gameItem.findMany({
                  where: { ankamaId: { in: ingredientIds } },
                  select: { ankamaId: true, name: true, iconUrl: true, level: true, updatedAt: true },
              })
            : [];
        const ingredientById = new Map(ingredientRows.map((row) => [row.ankamaId, row]));
        const recipe = rawRecipe && recipeIngredients.length > 0
            ? {
                  jobName:
                      (typeof rawRecipe.job?.name?.fr === "string" && rawRecipe.job.name.fr) ||
                      (typeof rawRecipe.job?.id === "number" ? `Métier #${rawRecipe.job.id}` : null),
                  resultLevel: rawRecipe.resultLevel ?? null,
                  ingredients: recipeIngredients.map((ingredient, index) => {
                      const id = Number(ingredient?.id) || 0;
                      const local = ingredientById.get(id);
                      const fallbackName =
                          typeof ingredient?.name === "string"
                              ? ingredient.name
                              : ingredient?.name?.fr || `Ingrédient #${id}`;
                      return {
                          ankamaId: id,
                          name: local?.name || fallbackName,
                          iconUrl: itemIconUrl(id, local?.updatedAt),
                          quantity: Number(rawRecipe.quantities?.[index]) || 1,
                          level: local?.level ?? null,
                      };
                  }),
              }
            : null;

        const [usageIndex, dropIndex] = await Promise.all([getItemUsageIndex(), getItemDropIndex()]);
        const drops = dropIndex.get(ankamaId) ?? [];
        const usage = filtersUniqueUsage(usageIndex.get(ankamaId) ?? []);
        const orderedDrops = [...drops].sort((a, b) => b.percent - a.percent).slice(0, 80);

        // Panoplie + pièces
        let itemSet: EncyclopediaItemDetail["itemSet"] = null;
        if (item.itemSetId !== null && item.itemSetId !== undefined && item.itemSetId > 0) {
            const set = await db.gameItemSet.findUnique({
                where: { id: item.itemSetId },
                select: { id: true, name: true, itemCount: true, itemsIds: true, tiers: true },
            });
            if (set) {
                const pieceRows = Array.isArray(set.itemsIds) && set.itemsIds.length > 0
                    ? await db.gameItem.findMany({
                          where: { ankamaId: { in: set.itemsIds } },
                          select: { ankamaId: true, name: true, level: true, iconUrl: true, typeName: true, updatedAt: true },
                      })
                    : [];
                const byId = new Map(pieceRows.map((row) => [row.ankamaId, row]));
                itemSet = {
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
            }
        }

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
        if (out.length >= 80) break;
    }
    return out;
}
