/**
 * Encyclopédie des objets — règles pures de filtres, tri et pagination.
 *
 * Les filtres sont normalisés/bornés ici avant Prisma ; les caractéristiques
 * (`nativeEffects`) sont testées en mémoire pour rester exhaustives sans SQL JSON
 * fragile. Aucune I/O : testable seule.
 */

export type EncyclopediaCategory = "all" | "equipment" | "resources" | "consumables" | "cosmetics";
export type EncyclopediaSort = "level-desc" | "level-asc" | "name-asc" | "weight-desc" | "price-desc" | "recent";

export type EncyclopediaFilters = {
    q: string;
    category: EncyclopediaCategory;
    typeName: string | null;
    levelMin: number | null;
    levelMax: number | null;
    itemSetId: number | null;
    characteristicId: number | null;
    hasRecipeOnly: boolean;
    weightMax: number | null;
    sort: EncyclopediaSort;
    page: number;
    pageSize: number;
};

export const ENCYCLOPEDIA_PAGE_SIZE = 24;

export const ENCYCLOPEDIA_CATEGORY_LABELS: Record<EncyclopediaCategory, string> = {
    all: "Tous",
    equipment: "Équipements",
    resources: "Ressources",
    consumables: "Consommables",
    cosmetics: "Apparats",
};

const CATEGORIES = new Set<string>(["all", "equipment", "resources", "consumables", "cosmetics"]);
const SORTS = new Set<string>(["level-desc", "level-asc", "name-asc", "weight-desc", "price-desc", "recent"]);

function boundedInt(raw: unknown, min: number, max: number): number | null {
    if (raw === null || raw === undefined || raw === "") return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function normalizeEncyclopediaFilters(raw: Record<string, unknown> = {}): EncyclopediaFilters {
    const q = typeof raw.q === "string" ? raw.q.trim().slice(0, 80) : "";
    const category = typeof raw.category === "string" && CATEGORIES.has(raw.category) ? (raw.category as EncyclopediaCategory) : "all";
    const sort = typeof raw.sort === "string" && SORTS.has(raw.sort) ? (raw.sort as EncyclopediaSort) : "level-desc";
    const levelMin = boundedInt(raw.levelMin, 1, 200);
    const levelMax = boundedInt(raw.levelMax, 1, 200);
    const pageSize = boundedInt(raw.pageSize, 12, 48) ?? ENCYCLOPEDIA_PAGE_SIZE;
    return {
        q,
        category,
        typeName: typeof raw.typeName === "string" && raw.typeName.trim() ? raw.typeName.trim().slice(0, 80) : null,
        levelMin,
        levelMax: levelMax !== null && levelMin !== null && levelMax < levelMin ? levelMin : levelMax,
        itemSetId: boundedInt(raw.itemSetId, 1, 100000),
        characteristicId: boundedInt(raw.characteristicId, 1, 200),
        hasRecipeOnly: raw.hasRecipeOnly === true || raw.hasRecipeOnly === "true",
        weightMax: boundedInt(raw.weightMax, 0, 10000),
        sort,
        page: boundedInt(raw.page, 1, 100000) ?? 1,
        pageSize,
    };
}

/** Vrai si l'un des effets natifs porte la caractéristique demandée (id numérique). */
export function matchesEncyclopediaCharacteristic(nativeEffects: unknown, characteristicId: number | null): boolean {
    if (characteristicId === null) return true;
    if (!Array.isArray(nativeEffects)) return false;
    return nativeEffects.some((effect) => {
        if (!effect || typeof effect !== "object") return false;
        const record = effect as Record<string, unknown>;
        return Number(record.characteristic) === characteristicId;
    });
}

export type SortableEncyclopediaItem = {
    level?: number | null;
    name?: string | null;
    realWeight?: number | null;
    priceNpc?: number | null;
    updatedAt?: Date | string | null;
};

export function sortEncyclopediaItems<T extends SortableEncyclopediaItem>(
    items: readonly T[],
    sort: EncyclopediaSort,
): T[] {
    const list = [...items];
    const byName = (a: T, b: T) => (a.name || "").localeCompare(b.name || "", "fr", { sensitivity: "base" });
    switch (sort) {
        case "level-asc":
            return list.sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || byName(a, b));
        case "name-asc":
            return list.sort(byName);
        case "weight-desc":
            return list.sort((a, b) => (b.realWeight ?? -1) - (a.realWeight ?? -1) || byName(a, b));
        case "price-desc":
            return list.sort((a, b) => (b.priceNpc ?? -1) - (a.priceNpc ?? -1) || byName(a, b));
        case "recent": {
            const ts = (value: Date | string | null | undefined) => {
                if (!value) return 0;
                const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
                return Number.isNaN(t) ? 0 : t;
            };
            return list.sort((a, b) => ts(b.updatedAt) - ts(a.updatedAt) || byName(a, b));
        }
        case "level-desc":
        default:
            return list.sort((a, b) => (b.level ?? 0) - (a.level ?? 0) || byName(a, b));
    }
}

export function paginateEncyclopediaItems<T>(
    items: readonly T[],
    page: number,
    pageSize: number = ENCYCLOPEDIA_PAGE_SIZE,
): { items: T[]; total: number; page: number; pageSize: number; totalPages: number } {
    const size = Math.max(1, Math.min(48, Math.trunc(pageSize) || ENCYCLOPEDIA_PAGE_SIZE));
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / size));
    const safePage = Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);
    const start = (safePage - 1) * size;
    return { items: items.slice(start, start + size), total, page: safePage, pageSize: size, totalPages };
}

/** Formate un taux de drop (0–100) en pourcentage FR ; `null` si inconnu. */
export function formatDropPercent(value: unknown): string | null {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return null;
    return `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`;
}
