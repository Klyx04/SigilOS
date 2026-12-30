/**
 * L'Atelier de Kerubim — catalogue serveur en cache process.
 *
 * Source : `GameItem` (recettes `hasRecipe: true`, non dépréciées) + lignes des
 * ingrédients pour résoudre nom/icône locale. Aucun hotlink externe : on sert le
 * WebP local versionné quand il existe, sinon la route locale `/api/assets-dofus/items/{id}`
 * (cache disque + placeholder neutre, jamais de 404). Une icône locale absente
 * n'écarte jamais une recette ou un ingrédient valide. En cas de DB vide/indisponible,
 * on renvoie un catalogue vide sans lever.
 */

import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
    FALLBACK_ITEM_ICON_URL,
    resolveLocalItemIconUrl,
} from "@/lib/ressources/item-icon-url";
import type {
    AtelierCatalog,
    AtelierPoolItem,
    AtelierRecipe,
    AtelierRecipeIngredient,
} from "./atelier-logic";

const CACHE_TTL_MS = 10 * 60 * 1000;
const NEGATIVE_TTL_MS = 30 * 1000;
const INGREDIENT_CHUNK_SIZE = 1000;

export interface AtelierRecipeDbRow {
    ankamaId: number;
    name: string;
    level: number;
    typeName?: string | null;
    recipe: unknown;
    updatedAt?: Date | string | null;
}

export interface AtelierIngredientDbRow {
    ankamaId: number;
    name: string;
    level?: number | null;
    updatedAt?: Date | string | null;
}

export type LocalIconPredicate = (ankamaId: number) => boolean;

interface ParsedStoredRecipe {
    ingredients: { id: number; name: string; quantity: number }[];
    jobName: string | null;
    resultLevel: number | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function toPositiveInt(value: unknown): number | null {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : null;
}

function toTrimmedText(value: unknown, max = 160): string {
    if (typeof value !== "string") return "";
    const trimmed = value.trim();
    return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

function readIngredientName(raw: Record<string, unknown>): string {
    if (typeof raw.name === "string") return toTrimmedText(raw.name);
    const nested = asRecord(raw.name);
    if (nested && typeof nested.fr === "string") return toTrimmedText(nested.fr);
    if (typeof raw.label === "string") return toTrimmedText(raw.label);
    return "";
}

function readJobName(rawRecipe: Record<string, unknown>): string | null {
    const job = asRecord(rawRecipe.job);
    if (job) {
        if (typeof job.name === "string" && job.name.trim()) return toTrimmedText(job.name, 80);
        const nested = asRecord(job.name);
        if (nested && typeof nested.fr === "string" && nested.fr.trim()) {
            return toTrimmedText(nested.fr, 80);
        }
    }
    if (typeof rawRecipe.jobName === "string" && rawRecipe.jobName.trim()) {
        return toTrimmedText(rawRecipe.jobName, 80);
    }
    return null;
}

/** Lit la forme persistée `GameItem.recipe` (ingrédients + quantités + métier). */
export function parseStoredRecipe(recipe: unknown): ParsedStoredRecipe {
    const rawRecipe = asRecord(recipe);
    if (!rawRecipe) return { ingredients: [], jobName: null, resultLevel: null };
    const rawIngredients = Array.isArray(rawRecipe.ingredients) ? rawRecipe.ingredients : [];
    const rawQuantities = Array.isArray(rawRecipe.quantities) ? rawRecipe.quantities : [];

    const ingredients: ParsedStoredRecipe["ingredients"] = [];
    const seen = new Set<number>();
    for (let index = 0; index < rawIngredients.length; index++) {
        const raw = asRecord(rawIngredients[index]);
        if (!raw) continue;
        const id = toPositiveInt(raw.id ?? raw.ankamaId ?? raw.itemId);
        if (!id || seen.has(id)) continue;
        const quantityRaw = Number(rawQuantities[index] ?? raw.quantity ?? raw.qty ?? 1);
        const quantity = Number.isFinite(quantityRaw)
            ? Math.min(999, Math.max(1, Math.trunc(quantityRaw)))
            : 1;
        seen.add(id);
        ingredients.push({ id, name: readIngredientName(raw), quantity });
    }

    const resultLevel = toPositiveInt(rawRecipe.resultLevel ?? rawRecipe.result_level);
    return {
        ingredients,
        jobName: readJobName(rawRecipe),
        resultLevel,
    };
}

/**
 * Icône d'objet pour l'Atelier : WebP statique local s'il existe, sinon la route
 * API locale des assets Dofus (auto-réparatrice sur le volume, jamais 404).
 * Exporté pour les tests de non-régression.
 */
export function resolveAtelierItemIconUrl(
    ankamaId: number,
    updatedAt: Date | string | null | undefined,
    hasLocalIcon?: LocalIconPredicate,
): string {
    if (!Number.isInteger(ankamaId) || ankamaId <= 0) return FALLBACK_ITEM_ICON_URL;
    const resolved = resolveLocalItemIconUrl(ankamaId, updatedAt ?? null, hasLocalIcon);
    if (resolved && resolved !== FALLBACK_ITEM_ICON_URL) return resolved;
    return `/api/assets-dofus/items/${ankamaId}`;
}

function iconFor(
    ankamaId: number,
    updatedAt: Date | string | null | undefined,
    hasLocalIcon?: LocalIconPredicate,
): string {
    return resolveAtelierItemIconUrl(ankamaId, updatedAt, hasLocalIcon);
}

/**
 * Construit le catalogue normalisé à partir des lignes DB.
 * Exporté pur pour les tests (prédicat d'icône injectable).
 */
export function buildAtelierCatalog(
    recipeRows: readonly AtelierRecipeDbRow[],
    ingredientRows: readonly AtelierIngredientDbRow[],
    hasLocalIcon?: LocalIconPredicate,
): AtelierCatalog {
    const itemMeta = new Map<number, { name: string; level: number; updatedAt: Date | string | null }>();
    for (const row of ingredientRows) {
        if (!row || !Number.isInteger(row.ankamaId) || row.ankamaId <= 0) continue;
        itemMeta.set(row.ankamaId, {
            name: toTrimmedText(row.name) || `Ingrédient #${row.ankamaId}`,
            level: Number.isInteger(row.level) && (row.level ?? 0) > 0 ? Number(row.level) : 1,
            updatedAt: row.updatedAt ?? null,
        });
    }
    for (const row of recipeRows) {
        if (!row || !Number.isInteger(row.ankamaId) || row.ankamaId <= 0) continue;
        const existing = itemMeta.get(row.ankamaId);
        if (!existing) {
            itemMeta.set(row.ankamaId, {
                name: toTrimmedText(row.name) || `Objet #${row.ankamaId}`,
                level: Number.isInteger(row.level) && row.level > 0 ? row.level : 1,
                updatedAt: row.updatedAt ?? null,
            });
        }
    }

    const recipes: AtelierRecipe[] = [];
    const poolById = new Map<number, AtelierPoolItem>();

    for (const row of recipeRows) {
        if (!row || !Number.isInteger(row.ankamaId) || row.ankamaId <= 0) continue;
        const parsed = parseStoredRecipe(row.recipe);
        if (parsed.ingredients.length < 3) continue;

        const ingredients: AtelierRecipeIngredient[] = [];
        for (const entry of parsed.ingredients) {
            const meta = itemMeta.get(entry.id);
            const name = meta?.name || entry.name;
            if (!name) continue;
            const iconUrl = iconFor(entry.id, meta?.updatedAt ?? null, hasLocalIcon);
            // Une icône absente ne doit jamais écarter un ingrédient valide : on garde
            // le repli local fiable (WebP, route API ou pictogramme du dépôt).
            if (!iconUrl) continue;
            ingredients.push({
                id: entry.id,
                name,
                iconUrl,
                quantity: entry.quantity,
            });
        }
        if (ingredients.length < 3) continue;

        const resultName = toTrimmedText(row.name) || `Objet #${row.ankamaId}`;
        const resultIconUrl = iconFor(row.ankamaId, row.updatedAt ?? null, hasLocalIcon);
        const level =
            Number.isInteger(row.level) && row.level > 0
                ? row.level
                : parsed.resultLevel ?? 1;
        const jobName = parsed.jobName;

        const recipe: AtelierRecipe = {
            resultId: row.ankamaId,
            resultName,
            resultIconUrl,
            resultTypeName: toTrimmedText(row.typeName ?? "", 80),
            level,
            jobName,
            ingredients,
            ingredientIds: ingredients.map((ingredient) => ingredient.id),
        };
        recipes.push(recipe);

        for (const ingredient of ingredients) {
            if (!poolById.has(ingredient.id)) {
                poolById.set(ingredient.id, {
                    id: ingredient.id,
                    name: ingredient.name,
                    iconUrl: ingredient.iconUrl,
                    level: itemMeta.get(ingredient.id)?.level ?? 1,
                    jobName: null,
                });
            }
        }
        if (!poolById.has(row.ankamaId)) {
            poolById.set(row.ankamaId, {
                id: row.ankamaId,
                name: resultName,
                iconUrl: resultIconUrl,
                level,
                jobName,
            });
        }
    }

    return {
        recipes,
        pool: [...poolById.values()],
    };
}

const EMPTY_CATALOG: AtelierCatalog = { recipes: [], pool: [] };

let cache: { value: AtelierCatalog; expiresAt: number } | null = null;
let inFlight: Promise<AtelierCatalog> | null = null;
let negativeUntil = 0;

export function resetAtelierCatalogCache(): void {
    cache = null;
    inFlight = null;
    negativeUntil = 0;
}

async function fetchIngredientRows(ids: number[]): Promise<AtelierIngredientDbRow[]> {
    const rows: AtelierIngredientDbRow[] = [];
    for (let offset = 0; offset < ids.length; offset += INGREDIENT_CHUNK_SIZE) {
        const chunk = ids.slice(offset, offset + INGREDIENT_CHUNK_SIZE);
        const result = await db.gameItem.findMany({
            where: { ankamaId: { in: chunk } },
            select: { ankamaId: true, name: true, level: true, updatedAt: true },
        });
        rows.push(...(result as AtelierIngredientDbRow[]));
    }
    return rows;
}

/** Catalogue en cache process (10 min), rechargé paresseusement une seule fois. */
export async function loadAtelierCatalog(): Promise<AtelierCatalog> {
    const now = Date.now();
    if (cache && cache.expiresAt > now) return cache.value;
    if (negativeUntil > now) return EMPTY_CATALOG;
    if (inFlight) return inFlight;

    const task = (async (): Promise<AtelierCatalog> => {
        try {
            const recipeRows = (await db.gameItem.findMany({
                where: { hasRecipe: true, isDeprecated: false },
                select: {
                    ankamaId: true,
                    name: true,
                    level: true,
                    typeName: true,
                    recipe: true,
                    updatedAt: true,
                },
            })) as AtelierRecipeDbRow[];

            const ingredientIds = new Set<number>();
            for (const row of recipeRows) {
                const parsed = parseStoredRecipe(row.recipe);
                for (const ingredient of parsed.ingredients) ingredientIds.add(ingredient.id);
            }
            const ingredientRows = ingredientIds.size
                ? await fetchIngredientRows([...ingredientIds])
                : [];
            const catalog = buildAtelierCatalog(recipeRows, ingredientRows);

            if (catalog.recipes.length === 0) {
                negativeUntil = Date.now() + NEGATIVE_TTL_MS;
                logger.warn("[Atelier] Catalogue de recettes vide");
                return EMPTY_CATALOG;
            }
            cache = { value: catalog, expiresAt: Date.now() + CACHE_TTL_MS };
            negativeUntil = 0;
            return catalog;
        } catch (error) {
            negativeUntil = Date.now() + NEGATIVE_TTL_MS;
            logger.warn("[Atelier] Chargement du catalogue impossible", {
                error: error instanceof Error ? error.message : String(error),
            });
            return EMPTY_CATALOG;
        } finally {
            inFlight = null;
        }
    })();
    inFlight = task;
    return task;
}
