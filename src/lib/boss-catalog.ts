/**
 * Catalogue public `/boss` V2 — règles **pures** (aucun import serveur, testables).
 *
 * Périmètre : **Boss & Donjons uniquement** (boss de donjon, avis de recherche, titans,
 * anomalies, raids). Les monstres normaux (`type: "monstre"`) vivent sur `/bestiaire` et
 * sont exclus ici avant tout envoi au client.
 *
 * Le filtrage, le tri et la pagination sont calculés en mémoire à partir d'un catalogue
 * compact déjà borné : aucune requête serveur par frappe, et l'URL (`?type=&niveau=&q=&tri=&page=`)
 * reste partageable et reproductible côté SSR comme côté client.
 */
import {
    ALL_LEVELS_ID,
    BOSS_LEVEL_BRACKETS,
    findLevelBracket,
    matchesLevelBracket,
} from "@/lib/level-brackets";

/** Catégories du périmètre `/boss`, dans l'ordre d'affichage des onglets. */
export const BOSS_SCOPE_TYPES = ["boss", "bounty", "titan", "anomalie", "raid"] as const;

export type BossCatalogType = (typeof BOSS_SCOPE_TYPES)[number];
export type BossCatalogTypeFilter = "all" | BossCatalogType;
export type BossCatalogSort = "nom" | "niveau-asc" | "niveau-desc";

/** Taille d'une page du catalogue : 48 cartes (4–6 colonnes → 8 à 12 rangées). */
export const BOSS_CATALOG_PAGE_SIZE = 48;

/** Entrée brute acceptée par `toBossCatalogItems` (forme `BestiaireEntry` ou plus réduite). */
export interface BossCatalogSourceEntry {
    id: string;
    name?: string | null;
    bossName?: string | null;
    slug?: string | null;
    level?: number | null;
    imageUrl?: string | null;
    dofusdbId?: number | null;
    type?: string | null;
}

/** Entrée compacte transmise au client `/boss`. */
export interface BossCatalogItem {
    id: string;
    slug: string | null;
    name: string;
    bossName: string;
    level: number;
    imageUrl: string | null;
    dofusdbId: number | null;
    type: BossCatalogType;
}

export interface BossCatalogParams {
    type: BossCatalogTypeFilter;
    niveau: string;
    q: string;
    tri: BossCatalogSort;
    page: number;
}

export const DEFAULT_BOSS_CATALOG_PARAMS: BossCatalogParams = {
    type: "all",
    niveau: ALL_LEVELS_ID,
    q: "",
    tri: "nom",
    page: 1,
};

export interface BossCatalogPage<T> {
    items: T[];
    page: number;
    totalPages: number;
    total: number;
    pageSize: number;
}

function cleanString(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

function isBossCatalogType(value: string): value is BossCatalogType {
    return (BOSS_SCOPE_TYPES as readonly string[]).includes(value);
}

function normalizeSearch(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Convertit les entrées du catalogue en périmètre `/boss` normalisé.
 * Les monstres normaux et toute catégorie hors périmètre sont écartés (jamais inventés).
 */
export function toBossCatalogItems(
    entries: readonly BossCatalogSourceEntry[],
): BossCatalogItem[] {
    const items: BossCatalogItem[] = [];
    for (const entry of entries) {
        const type = cleanString(entry.type);
        if (!isBossCatalogType(type)) continue;

        const name = cleanString(entry.name);
        const bossName = cleanString(entry.bossName) || name;
        const rawLevel = Number(entry.level);
        const level = Number.isFinite(rawLevel) ? Math.trunc(rawLevel) : 0;
        const rawDofusdbId = entry.dofusdbId == null ? Number.NaN : Number(entry.dofusdbId);
        const dofusdbId = Number.isFinite(rawDofusdbId) ? Math.trunc(rawDofusdbId) : null;

        items.push({
            id: cleanString(entry.id),
            slug: cleanString(entry.slug) || null,
            name,
            bossName,
            level,
            imageUrl: cleanString(entry.imageUrl) || null,
            dofusdbId,
            type,
        });
    }
    return items;
}

/** Compteurs réels par catégorie : uniquement les catégories présentes, ordre du plan. */
export function getBossTypeCounts(
    items: readonly BossCatalogItem[],
): Array<{ type: BossCatalogType; count: number }> {
    const counts = new Map<BossCatalogType, number>();
    for (const item of items) {
        counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
    }
    const result: Array<{ type: BossCatalogType; count: number }> = [];
    for (const type of BOSS_SCOPE_TYPES) {
        const count = counts.get(type) ?? 0;
        if (count > 0) result.push({ type, count });
    }
    return result;
}

function compareByName(a: BossCatalogItem, b: BossCatalogItem): number {
    return (
        a.bossName.localeCompare(b.bossName, "fr", { sensitivity: "base" }) ||
        a.name.localeCompare(b.name, "fr", { sensitivity: "base" }) ||
        a.id.localeCompare(b.id)
    );
}

function compareItems(sort: BossCatalogSort) {
    if (sort === "niveau-asc") {
        return (a: BossCatalogItem, b: BossCatalogItem) =>
            a.level - b.level || compareByName(a, b);
    }
    if (sort === "niveau-desc") {
        return (a: BossCatalogItem, b: BossCatalogItem) =>
            b.level - a.level || compareByName(a, b);
    }
    return compareByName;
}

/**
 * Applique type + tranche de niveau + recherche normalisée (accents/casse/espaces),
 * puis trie de façon déterministe. Fail-open discret : un type demandé absent des
 * données n'efface pas le catalogue, il retombe sur « tous ».
 */
export function filterBossCatalog(
    items: readonly BossCatalogItem[],
    params: BossCatalogParams,
): BossCatalogItem[] {
    const bracket = findLevelBracket(params.niveau);
    const query = normalizeSearch(params.q);
    const hasRequestedType =
        params.type !== "all" && items.some((item) => item.type === params.type);

    const filtered = items.filter((item) => {
        if (hasRequestedType && item.type !== params.type) return false;
        if (!matchesLevelBracket(item.level, bracket)) return false;
        if (!query) return true;
        return (
            normalizeSearch(item.bossName).includes(query) ||
            normalizeSearch(item.name).includes(query)
        );
    });

    return filtered.sort(compareItems(params.tri));
}

/** Pagination bornée : jamais de page vide ni d'erreur, même sur `page = 0` ou `NaN`. */
export function paginateBossCatalog<T>(
    items: readonly T[],
    requestedPage: number,
): BossCatalogPage<T> {
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / BOSS_CATALOG_PAGE_SIZE));
    const numericPage = Number.isFinite(requestedPage) ? Math.trunc(requestedPage) : 1;
    const page = Math.min(totalPages, Math.max(1, numericPage));
    const start = (page - 1) * BOSS_CATALOG_PAGE_SIZE;
    return {
        items: items.slice(start, start + BOSS_CATALOG_PAGE_SIZE),
        page,
        totalPages,
        total,
        pageSize: BOSS_CATALOG_PAGE_SIZE,
    };
}

type SearchParamsInput =
    | Record<string, string | string[] | undefined>
    | URLSearchParams;

function readParam(input: SearchParamsInput, key: string): string | undefined {
    if (input instanceof URLSearchParams) return input.get(key) ?? undefined;
    const value = input[key];
    const first = Array.isArray(value) ? value[0] : value;
    return typeof first === "string" ? first : undefined;
}

/** Lit une URL de catalogue ; toute valeur inconnue retombe silencieusement sur le défaut. */
export function parseBossCatalogSearchParams(
    input: SearchParamsInput | null | undefined,
): BossCatalogParams {
    if (!input) return { ...DEFAULT_BOSS_CATALOG_PARAMS };

    const rawType = (readParam(input, "type") ?? "").trim();
    const type: BossCatalogTypeFilter = isBossCatalogType(rawType) ? rawType : "all";

    const rawNiveau = (readParam(input, "niveau") ?? "").trim();
    const niveau =
        BOSS_LEVEL_BRACKETS.find((bracket) => bracket.id === rawNiveau)?.id ?? ALL_LEVELS_ID;

    const q = (readParam(input, "q") ?? "").replace(/\s+/g, " ").trim();

    const rawTri = (readParam(input, "tri") ?? "").trim();
    const tri: BossCatalogSort =
        rawTri === "niveau-asc" || rawTri === "niveau-desc" || rawTri === "nom"
            ? rawTri
            : DEFAULT_BOSS_CATALOG_PARAMS.tri;

    const rawPage = (readParam(input, "page") ?? "").trim();
    const parsedPage = /^\d+$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
    const page = parsedPage >= 1 ? parsedPage : 1;

    return { type, niveau, q, tri, page };
}

/** Vrai dès qu'un filtre, un tri ou une page s'écarte de la page de base indexable. */
export function isFilteredBossCatalogParams(params: BossCatalogParams): boolean {
    return (
        params.type !== DEFAULT_BOSS_CATALOG_PARAMS.type ||
        params.niveau !== DEFAULT_BOSS_CATALOG_PARAMS.niveau ||
        params.q !== DEFAULT_BOSS_CATALOG_PARAMS.q ||
        params.tri !== DEFAULT_BOSS_CATALOG_PARAMS.tri ||
        params.page !== DEFAULT_BOSS_CATALOG_PARAMS.page
    );
}

/** URL canonique partageable de `/boss` (paramètres par défaut omis, ordre stable). */
export function buildBossCatalogHref(params: BossCatalogParams): string {
    const search = new URLSearchParams();
    if (params.type !== DEFAULT_BOSS_CATALOG_PARAMS.type) search.set("type", params.type);
    if (params.niveau !== DEFAULT_BOSS_CATALOG_PARAMS.niveau) {
        search.set("niveau", params.niveau);
    }
    if (params.q.trim()) search.set("q", params.q.trim());
    if (params.tri !== DEFAULT_BOSS_CATALOG_PARAMS.tri) search.set("tri", params.tri);
    if (params.page > 1) search.set("page", String(params.page));
    const query = search.toString();
    return query ? `/boss?${query}` : "/boss";
}

/**
 * Synchronise les seuls paramètres du catalogue dans une query existante :
 * les paramètres étrangers (`lang`, `foo`…) sont préservés tels quels.
 */
export function buildBossCatalogSearchParams(
    params: BossCatalogParams,
    current: URLSearchParams = new URLSearchParams(),
): URLSearchParams {
    const next = new URLSearchParams(current);
    for (const key of ["type", "niveau", "q", "tri", "page"]) next.delete(key);
    if (params.type !== DEFAULT_BOSS_CATALOG_PARAMS.type) next.set("type", params.type);
    if (params.niveau !== DEFAULT_BOSS_CATALOG_PARAMS.niveau) {
        next.set("niveau", params.niveau);
    }
    if (params.q.trim()) next.set("q", params.q.trim());
    if (params.tri !== DEFAULT_BOSS_CATALOG_PARAMS.tri) next.set("tri", params.tri);
    if (params.page > 1) next.set("page", String(params.page));
    return next;
}
