/**
 * Catalogue public `/bestiaire` V2 — règles **pures** (aucun import serveur, testables).
 *
 * Deux vues : **Créatures** (grille plate paginée 60/page) et **Familles** (grille de familles
 * paginée 60/page). Filtres, tri, pagination et URL (`?vue=&q=&niveau=&famille=&documentees=&tri=&page=`)
 * sont calculés côté serveur à partir du sommaire mis en cache 1 h — aucune liste de 4 400
 * entrées n'est envoyée au client.
 */
import {
    ALL_LEVELS_ID,
    BOSS_LEVEL_BRACKETS,
    findLevelBracket,
    matchesLevelBracket,
} from "@/lib/level-brackets";
import { monsterSpriteUrl } from "@/lib/monster-fiche";

export const BESTIARY_VIEWS = ["creatures", "familles"] as const;
export type BestiaryView = (typeof BESTIARY_VIEWS)[number];

export const BESTIARY_SORTS = ["nom", "niveau-asc", "niveau-desc"] as const;
export type BestiarySort = (typeof BESTIARY_SORTS)[number];

/** Taille d'une page (créatures ou familles) : 60 cartes → 30 rangées mobiles maximum. */
export const BESTIARY_PAGE_SIZE = 60;

export interface BestiarySourceMonster {
    slug: string;
    name: string;
    level?: number | null;
    monsterId?: number | null;
    indexable?: boolean | null;
}

export interface BestiarySourceFamily {
    raceId: number;
    name?: string | null;
    superRaceName?: string | null;
    monsters: readonly BestiarySourceMonster[];
}

export interface BestiaryCatalogMonster {
    slug: string;
    name: string;
    level: number;
    monsterId: number | null;
    indexable: boolean;
    familyRaceId: number;
    familyName: string;
    superRaceName: string | null;
}

export interface BestiaryFamilySummary {
    raceId: number;
    name: string;
    superRaceName: string | null;
    count: number;
    documentedCount: number;
    spriteUrl: string | null;
}

export interface BestiaryCatalog {
    monsters: BestiaryCatalogMonster[];
    families: BestiaryFamilySummary[];
}

export interface BestiaryCatalogParams {
    vue: BestiaryView;
    q: string;
    niveau: string;
    famille: number | null;
    documentees: boolean;
    tri: BestiarySort;
    page: number;
}

export const DEFAULT_BESTIARY_CATALOG_PARAMS: BestiaryCatalogParams = {
    vue: "creatures",
    q: "",
    niveau: ALL_LEVELS_ID,
    famille: null,
    documentees: false,
    tri: "nom",
    page: 1,
};

export interface BestiaryCatalogPage<T> {
    items: T[];
    page: number;
    totalPages: number;
    total: number;
    pageSize: number;
}

function cleanString(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

function normalizeSearch(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

/** Aplatit le sommaire en catalogue de créatures + résumés de familles (aucune donnée inventée). */
export function buildBestiaryCatalog(
    families: readonly BestiarySourceFamily[],
    fallbackFamilyName: string,
): BestiaryCatalog {
    const fallback = cleanString(fallbackFamilyName) || "Autres créatures";
    const monsters: BestiaryCatalogMonster[] = [];
    const summaries: BestiaryFamilySummary[] = [];

    for (const family of families ?? []) {
        const familyMonsters = Array.isArray(family.monsters) ? family.monsters : [];
        if (familyMonsters.length === 0) continue;
        const familyName = cleanString(family.name) || fallback;
        const superRaceName = cleanString(family.superRaceName) || null;
        let documentedCount = 0;
        let spriteUrl: string | null = null;

        for (const monster of familyMonsters) {
            const slug = cleanString(monster.slug);
            const name = cleanString(monster.name);
            if (!slug || !name) continue;
            const rawLevel = Number(monster.level);
            const level = Number.isFinite(rawLevel) ? Math.trunc(rawLevel) : 0;
            const rawMonsterId = monster.monsterId == null ? Number.NaN : Number(monster.monsterId);
            const monsterId = Number.isFinite(rawMonsterId) ? Math.trunc(rawMonsterId) : null;
            const indexable = monster.indexable === true;
            if (indexable) documentedCount += 1;
            if (!spriteUrl && monsterId) spriteUrl = monsterSpriteUrl(monsterId);
            monsters.push({
                slug,
                name,
                level,
                monsterId,
                indexable,
                familyRaceId: family.raceId,
                familyName,
                superRaceName,
            });
        }

        if (familyMonsters.length > 0) {
            summaries.push({
                raceId: family.raceId,
                name: familyName,
                superRaceName,
                count: familyMonsters.length,
                documentedCount,
                spriteUrl,
            });
        }
    }

    summaries.sort((a, b) => a.name.localeCompare(b.name, "fr") || a.raceId - b.raceId);
    return { monsters, families: summaries };
}

function compareCreatures(sort: BestiarySort) {
    const byName = (a: BestiaryCatalogMonster, b: BestiaryCatalogMonster) =>
        a.name.localeCompare(b.name, "fr", { sensitivity: "base" }) || a.slug.localeCompare(b.slug);
    if (sort === "niveau-asc") {
        return (a: BestiaryCatalogMonster, b: BestiaryCatalogMonster) =>
            a.level - b.level || byName(a, b);
    }
    if (sort === "niveau-desc") {
        return (a: BestiaryCatalogMonster, b: BestiaryCatalogMonster) =>
            b.level - a.level || byName(a, b);
    }
    return byName;
}

/** Filtre les créatures (recherche normalisée, tranche de niveau, famille, documentées) puis trie. */
export function filterBestiaryCreatures(
    monsters: readonly BestiaryCatalogMonster[],
    params: BestiaryCatalogParams,
): BestiaryCatalogMonster[] {
    const bracket = findLevelBracket(params.niveau);
    const query = normalizeSearch(params.q);
    return monsters
        .filter((monster) => {
            if (params.famille !== null && monster.familyRaceId !== params.famille) return false;
            if (params.documentees && !monster.indexable) return false;
            if (!matchesLevelBracket(monster.level, bracket)) return false;
            if (!query) return true;
            return (
                normalizeSearch(monster.name).includes(query) ||
                normalizeSearch(monster.familyName).includes(query) ||
                normalizeSearch(monster.superRaceName ?? "").includes(query)
            );
        })
        .sort(compareCreatures(params.tri));
}

/** Filtre les familles (recherche sur le nom de famille ou la super-race) puis trie A→Z. */
export function filterBestiaryFamilies(
    families: readonly BestiaryFamilySummary[],
    params: BestiaryCatalogParams,
): BestiaryFamilySummary[] {
    const query = normalizeSearch(params.q);
    return families
        .filter((family) => {
            if (params.famille !== null && family.raceId !== params.famille) return false;
            if (params.documentees && family.documentedCount === 0) return false;
            if (!query) return true;
            return (
                normalizeSearch(family.name).includes(query) ||
                normalizeSearch(family.superRaceName ?? "").includes(query)
            );
        })
        .sort((a, b) => a.name.localeCompare(b.name, "fr") || a.raceId - b.raceId);
}

/** Pagination bornée : jamais de page vide ni d'erreur, même sur `page = 0` ou `NaN`. */
export function paginateBestiary<T>(
    items: readonly T[],
    requestedPage: number,
    pageSize: number = BESTIARY_PAGE_SIZE,
): BestiaryCatalogPage<T> {
    const safeSize = Math.max(1, Math.trunc(pageSize) || BESTIARY_PAGE_SIZE);
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / safeSize));
    const numericPage = Number.isFinite(requestedPage) ? Math.trunc(requestedPage) : 1;
    const page = Math.min(totalPages, Math.max(1, numericPage));
    const start = (page - 1) * safeSize;
    return {
        items: items.slice(start, start + safeSize),
        page,
        totalPages,
        total,
        pageSize: safeSize,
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

/** Lit l'URL du catalogue ; toute valeur inconnue retombe silencieusement sur le défaut. */
export function parseBestiaryCatalogSearchParams(
    input: SearchParamsInput | null | undefined,
): BestiaryCatalogParams {
    if (!input) return { ...DEFAULT_BESTIARY_CATALOG_PARAMS };

    const rawVue = (readParam(input, "vue") ?? "").trim();
    const vue: BestiaryView =
        rawVue === "familles" || rawVue === "creatures" ? rawVue : "creatures";

    const q = (readParam(input, "q") ?? "").replace(/\s+/g, " ").trim();

    const rawNiveau = (readParam(input, "niveau") ?? "").trim();
    const niveau =
        BOSS_LEVEL_BRACKETS.find((bracket) => bracket.id === rawNiveau)?.id ?? ALL_LEVELS_ID;

    const rawFamille = (readParam(input, "famille") ?? "").trim();
    const parsedFamille = /^\d+$/.test(rawFamille) ? Number.parseInt(rawFamille, 10) : null;
    const famille = parsedFamille && parsedFamille > 0 ? parsedFamille : null;

    const rawDocumentees = (readParam(input, "documentees") ?? "").trim();
    const documentees = rawDocumentees === "1" || rawDocumentees === "true";

    const rawTri = (readParam(input, "tri") ?? "").trim();
    const tri: BestiarySort =
        rawTri === "niveau-asc" || rawTri === "niveau-desc" || rawTri === "nom"
            ? rawTri
            : DEFAULT_BESTIARY_CATALOG_PARAMS.tri;

    const rawPage = (readParam(input, "page") ?? "").trim();
    const parsedPage = /^\d+$/.test(rawPage) ? Number.parseInt(rawPage, 10) : 1;
    const page = parsedPage >= 1 ? parsedPage : 1;

    return { vue, q, niveau, famille, documentees, tri, page };
}

/** Vrai dès qu'un filtre, un tri ou une page s'écarte de la vue de base indexable. */
export function isFilteredBestiaryCatalogParams(params: BestiaryCatalogParams): boolean {
    return (
        params.q !== DEFAULT_BESTIARY_CATALOG_PARAMS.q ||
        params.niveau !== DEFAULT_BESTIARY_CATALOG_PARAMS.niveau ||
        params.famille !== DEFAULT_BESTIARY_CATALOG_PARAMS.famille ||
        params.documentees !== DEFAULT_BESTIARY_CATALOG_PARAMS.documentees ||
        params.tri !== DEFAULT_BESTIARY_CATALOG_PARAMS.tri ||
        params.page !== DEFAULT_BESTIARY_CATALOG_PARAMS.page
    );
}

/** URL canonique partageable de `/bestiaire` (paramètres par défaut omis, ordre stable). */
export function buildBestiaryCatalogHref(params: BestiaryCatalogParams): string {
    const search = new URLSearchParams();
    if (params.vue !== DEFAULT_BESTIARY_CATALOG_PARAMS.vue) search.set("vue", params.vue);
    if (params.q.trim()) search.set("q", params.q.trim());
    if (params.niveau !== DEFAULT_BESTIARY_CATALOG_PARAMS.niveau) {
        search.set("niveau", params.niveau);
    }
    if (params.famille !== null) search.set("famille", String(params.famille));
    if (params.documentees) search.set("documentees", "1");
    if (params.tri !== DEFAULT_BESTIARY_CATALOG_PARAMS.tri) search.set("tri", params.tri);
    if (params.page > 1) search.set("page", String(params.page));
    const query = search.toString();
    return query ? `/bestiaire?${query}` : "/bestiaire";
}

/**
 * Synchronise les seuls paramètres du catalogue dans une query existante :
 * les paramètres étrangers (`lang`, `foo`…) sont préservés tels quels.
 */
export function buildBestiaryCatalogSearchParams(
    params: BestiaryCatalogParams,
    current: URLSearchParams = new URLSearchParams(),
): URLSearchParams {
    const next = new URLSearchParams(current);
    for (const key of ["vue", "q", "niveau", "famille", "documentees", "tri", "page"]) next.delete(key);
    if (params.vue !== DEFAULT_BESTIARY_CATALOG_PARAMS.vue) next.set("vue", params.vue);
    if (params.q.trim()) next.set("q", params.q.trim());
    if (params.niveau !== DEFAULT_BESTIARY_CATALOG_PARAMS.niveau) {
        next.set("niveau", params.niveau);
    }
    if (params.famille !== null) next.set("famille", String(params.famille));
    if (params.documentees) next.set("documentees", "1");
    if (params.tri !== DEFAULT_BESTIARY_CATALOG_PARAMS.tri) next.set("tri", params.tri);
    if (params.page > 1) next.set("page", String(params.page));
    return next;
}
