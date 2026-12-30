/**
 * L'Atelier de Kerubim — règles pures (tirage de manche, payload public, score).
 *
 * Aucune I/O ici : le catalogue est chargé par `atelier-catalog.ts`, la salle
 * et le manager vivent dans `RecipeRoom.ts` / `RecipeManager.ts`.
 */

export const ATELIER_DEFAULTS = {
    maxRounds: 10,
    timePerRound: 15,
} as const;

export const ATELIER_LIMITS = {
    minRounds: 1,
    maxRounds: 20,
    minTime: 5,
    maxTime: 60,
    maxPlayers: 8,
    optionCount: 5,
} as const;

export const ATELIER_SCORE = {
    base: 1000,
    exactBonus: 250,
} as const;

/** Durée d'affichage de la révélation entre deux manches (ms). */
export const ATELIER_REVEAL_MS = 5000;

export interface AtelierItem {
    id: number;
    name: string;
    iconUrl: string;
}

export interface AtelierRecipeIngredient extends AtelierItem {
    quantity: number;
}

export interface AtelierRecipe {
    resultId: number;
    resultName: string;
    resultIconUrl: string;
    resultTypeName: string;
    level: number;
    jobName: string | null;
    ingredients: AtelierRecipeIngredient[];
    ingredientIds: number[];
}

export interface AtelierPoolItem extends AtelierItem {
    level: number;
    jobName: string | null;
}

export interface AtelierCatalog {
    recipes: AtelierRecipe[];
    pool: AtelierPoolItem[];
}

export interface AtelierRoundSecret {
    recipe: AtelierRecipe;
    hiddenIndex: number;
    hiddenIngredient: AtelierRecipeIngredient;
    /** 5 propositions uniques (la bonne + 4 distracteurs), déjà mélangées. */
    options: AtelierItem[];
    correctIndex: number;
}

export interface AtelierPublicIngredient {
    hidden?: true;
    name?: string;
    iconUrl?: string;
    quantity?: number;
}

export interface AtelierPublicRound {
    round: number;
    totalRounds: number;
    endsAt: number;
    durationMs: number;
    resultName: string;
    resultIconUrl: string;
    resultTypeName: string;
    level: number;
    jobName: string | null;
    ingredients: AtelierPublicIngredient[];
    /** Uniquement les URL d'icônes : jamais les noms ni les ids des propositions. */
    options: string[];
}

export interface AtelierReveal {
    round: number;
    totalRounds: number;
    correctIndex: number;
    correctName: string;
    correctIconUrl: string;
    options: { name: string; iconUrl: string }[];
    recipe: {
        resultName: string;
        resultIconUrl: string;
        resultTypeName: string;
        level: number;
        jobName: string | null;
        ingredients: { name: string; iconUrl: string; quantity: number }[];
    };
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function normalizeKey(value: string): string {
    return value.trim().toLowerCase();
}

function isUsableIcon(iconUrl: string): boolean {
    // Le repli local (route API des assets ou pictogramme) est une icône valide :
    // une absence de WebP statique ne doit jamais bloquer le tirage d'une manche.
    return typeof iconUrl === "string" && iconUrl.trim().length > 0;
}

/**
 * Une partie de l'Atelier n'est classée que si au moins deux joueurs humains y
 * ont participé : le solo (entraînement, y compris face à un bot s'il en existait
 * un jour) reste hors classement, comme Sigil-Bomb et Sigil-Guesser.
 */
export function isRankedAtelierMatch(humanPlayersCount: number): boolean {
    if (!Number.isFinite(humanPlayersCount)) return false;
    return Math.trunc(humanPlayersCount) > 1;
}

/**
 * Score serveur borné : `1000 * temps restant / temps total` (arrondi) + bonus
 * de bonne réponse. Une mauvaise réponse vaut 0. Le temps est borné à `[0, total]`.
 */
export function computeAtelierScore(input: {
    correct: boolean;
    remainingMs: number;
    totalMs: number;
}): number {
    if (!input.correct) return 0;
    const total = Number.isFinite(input.totalMs) && input.totalMs > 0 ? input.totalMs : 1;
    const rawRemaining = Number.isFinite(input.remainingMs) ? input.remainingMs : 0;
    const remaining = Math.min(total, Math.max(0, rawRemaining));
    const base = Math.round((ATELIER_SCORE.base * remaining) / total);
    return Math.max(0, Math.min(ATELIER_SCORE.base, base)) + ATELIER_SCORE.exactBonus;
}

/**
 * Choisit 4 distracteurs proches (même métier d'abord, puis niveau), sans
 * doublon d'id, de nom ou d'icône. Retourne `null` si la réserve est trop pauvre.
 */
export function pickAtelierDistractors(
    recipe: AtelierRecipe,
    hidden: AtelierItem,
    pool: readonly AtelierPoolItem[],
    rng: () => number = Math.random,
    count = ATELIER_LIMITS.optionCount - 1,
): AtelierItem[] | null {
    const hiddenName = normalizeKey(hidden.name);
    const hiddenIcon = hidden.iconUrl;
    const seenIds = new Set<number>([hidden.id]);
    const seenNames = new Set<string>([hiddenName]);
    const seenIcons = new Set<string>([hiddenIcon]);

    const candidates = shuffle(
        pool.filter((item) => {
            if (!Number.isInteger(item.id) || item.id <= 0) return false;
            if (!item.name.trim() || !isUsableIcon(item.iconUrl)) return false;
            return item.id !== hidden.id;
        }),
        rng,
    );

    const rank = (item: AtelierPoolItem): number => {
        const sameJob = recipe.jobName && item.jobName === recipe.jobName ? 0 : 1;
        const distance = Math.abs((item.level || 1) - (recipe.level || 1));
        const bucket = Math.min(50, Math.floor(distance / 10));
        return sameJob * 100 + bucket;
    };

    const ordered = candidates
        .map((item, order) => ({ item, order }))
        .sort((a, b) => rank(a.item) - rank(b.item) || a.order - b.order)
        .map((entry) => entry.item);

    const picked: AtelierItem[] = [];
    for (const item of ordered) {
        const nameKey = normalizeKey(item.name);
        if (seenIds.has(item.id) || seenNames.has(nameKey) || seenIcons.has(item.iconUrl)) continue;
        seenIds.add(item.id);
        seenNames.add(nameKey);
        seenIcons.add(item.iconUrl);
        picked.push({ id: item.id, name: item.name, iconUrl: item.iconUrl });
        if (picked.length >= count) break;
    }
    return picked.length === count ? picked : null;
}

/** Tire une manche (ingrédient masqué + 4 distracteurs), sans jamais exposer la réponse. */
export function createAtelierRound(
    recipe: AtelierRecipe,
    catalog: AtelierCatalog,
    rng: () => number = Math.random,
): AtelierRoundSecret | null {
    if (!recipe || recipe.ingredients.length < 3) return null;
    const hiddenIndex = Math.min(
        recipe.ingredients.length - 1,
        Math.max(0, Math.floor(rng() * recipe.ingredients.length)),
    );
    const hiddenIngredient = recipe.ingredients[hiddenIndex];
    if (!hiddenIngredient || !isUsableIcon(hiddenIngredient.iconUrl)) return null;

    const distractors = pickAtelierDistractors(recipe, hiddenIngredient, catalog.pool, rng);
    if (!distractors) return null;

    const options = shuffle<AtelierItem>(
        [
            { id: hiddenIngredient.id, name: hiddenIngredient.name, iconUrl: hiddenIngredient.iconUrl },
            ...distractors,
        ],
        rng,
    );
    const correctIndex = options.findIndex((option) => option.id === hiddenIngredient.id);
    if (correctIndex < 0) return null;

    return {
        recipe,
        hiddenIndex,
        hiddenIngredient,
        options,
        correctIndex,
    };
}

/** Payload de manche envoyé au client : aucune réponse, aucun id/nom masqué. */
export function buildAtelierPublicRound(
    round: AtelierRoundSecret,
    meta: { round: number; totalRounds: number; endsAt: number; durationMs: number },
): AtelierPublicRound {
    return {
        round: meta.round,
        totalRounds: meta.totalRounds,
        endsAt: meta.endsAt,
        durationMs: meta.durationMs,
        resultName: round.recipe.resultName,
        resultIconUrl: round.recipe.resultIconUrl,
        resultTypeName: round.recipe.resultTypeName,
        level: round.recipe.level,
        jobName: round.recipe.jobName,
        ingredients: round.recipe.ingredients.map((ingredient, index) =>
            index === round.hiddenIndex
                ? { hidden: true as const }
                : {
                      name: ingredient.name,
                      iconUrl: ingredient.iconUrl,
                      quantity: ingredient.quantity,
                  },
        ),
        options: round.options.map((option) => option.iconUrl),
    };
}

/** Révélation de fin de manche : bonne réponse, noms et recette complète. */
export function buildAtelierReveal(
    round: AtelierRoundSecret,
    meta: { round: number; totalRounds: number },
): AtelierReveal {
    return {
        round: meta.round,
        totalRounds: meta.totalRounds,
        correctIndex: round.correctIndex,
        correctName: round.hiddenIngredient.name,
        correctIconUrl: round.hiddenIngredient.iconUrl,
        options: round.options.map((option) => ({ name: option.name, iconUrl: option.iconUrl })),
        recipe: {
            resultName: round.recipe.resultName,
            resultIconUrl: round.recipe.resultIconUrl,
            resultTypeName: round.recipe.resultTypeName,
            level: round.recipe.level,
            jobName: round.recipe.jobName,
            ingredients: round.recipe.ingredients.map((ingredient) => ({
                name: ingredient.name,
                iconUrl: ingredient.iconUrl,
                quantity: ingredient.quantity,
            })),
        },
    };
}
