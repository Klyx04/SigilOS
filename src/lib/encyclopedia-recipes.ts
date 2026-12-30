/**
 * Encyclopédie — catalogue des recettes client (métiers + compétences), sans I/O.
 *
 * Les recettes `GameItem.recipe` peuvent venir de sources historiques sans métier
 * fiable. Le snapshot client `recipes` porte `job_id` / `skill_id` / `result_level` ;
 * `jobs` et `skills` donnent les libellés FR. Ce module construit l'index par objet.
 */

export interface RecipeCatalogIngredient {
    ankamaId: number;
    quantity: number;
}

export interface RecipeCatalogEntry {
    resultId: number;
    resultName: string | null;
    resultLevel: number | null;
    jobId: number | null;
    jobName: string | null;
    skillId: number | null;
    skillName: string | null;
    ingredients: RecipeCatalogIngredient[];
}

export interface RecipeUsageEntry {
    resultId: number;
    resultName: string | null;
    resultLevel: number | null;
    jobName: string | null;
    quantityUsed: number;
    ingredients: RecipeCatalogIngredient[];
}

/**
 * Index inverse `ingredientId → recettes qui l'utilisent` (pour l'onglet Utilisation).
 * Une recette qui utilise deux fois le même ingrédient n'apparaît qu'une fois, avec
 * la quantité cumulée.
 */
export function buildRecipeUsageByIngredient(
    recipes: Iterable<RecipeCatalogEntry>,
): Map<number, RecipeUsageEntry[]> {
    const index = new Map<number, RecipeUsageEntry[]>();
    for (const recipe of recipes) {
        const quantities = new Map<number, number>();
        for (const ingredient of recipe.ingredients) {
            quantities.set(ingredient.ankamaId, (quantities.get(ingredient.ankamaId) ?? 0) + ingredient.quantity);
        }
        for (const [ingredientId, quantityUsed] of quantities) {
            const entry: RecipeUsageEntry = {
                resultId: recipe.resultId,
                resultName: recipe.resultName,
                resultLevel: recipe.resultLevel,
                jobName: recipe.jobName,
                quantityUsed,
                ingredients: recipe.ingredients,
            };
            const list = index.get(ingredientId) ?? [];
            list.push(entry);
            index.set(ingredientId, list);
        }
    }
    for (const list of index.values()) {
        list.sort(
            (a, b) =>
                (a.resultLevel ?? 0) - (b.resultLevel ?? 0) ||
                (a.resultName ?? `#${a.resultId}`).localeCompare(b.resultName ?? `#${b.resultId}`, "fr"),
        );
    }
    return index;
}

function toRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function toPositiveInt(value: unknown): number | null {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : null;
}

function toText(value: unknown, max = 120): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

/** Index `resultId → recette` avec noms de métier et de compétence résolus. */
export function buildRecipeCatalog(
    recipesRaw: readonly unknown[],
    jobsRaw: readonly unknown[],
    skillsRaw: readonly unknown[],
): Map<number, RecipeCatalogEntry> {
    const jobNames = new Map<number, string>();
    for (const raw of jobsRaw) {
        const job = toRecord(raw);
        if (!job) continue;
        const id = toPositiveInt(job.id);
        const name = toText(job.name);
        if (id && name) jobNames.set(id, name);
    }

    const skillById = new Map<number, { name: string | null; parentJobId: number | null }>();
    for (const raw of skillsRaw) {
        const skill = toRecord(raw);
        if (!skill) continue;
        const id = toPositiveInt(skill.id);
        if (!id) continue;
        skillById.set(id, {
            name: toText(skill.name),
            parentJobId: toPositiveInt(skill.parent_job_id),
        });
    }

    const index = new Map<number, RecipeCatalogEntry>();
    for (const raw of recipesRaw) {
        const recipe = toRecord(raw);
        if (!recipe) continue;
        const resultId = toPositiveInt(recipe.result_id);
        if (!resultId) continue;

        const skillId = toPositiveInt(recipe.skill_id);
        const jobId = toPositiveInt(recipe.job_id);
        const skill = skillId ? skillById.get(skillId) : null;
        const resolvedJobId = jobId ?? skill?.parentJobId ?? null;
        const jobName = resolvedJobId ? jobNames.get(resolvedJobId) ?? null : null;

        const ingredients: RecipeCatalogIngredient[] = [];
        const rawIngredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
        for (const rawIngredient of rawIngredients) {
            const ingredient = toRecord(rawIngredient);
            if (!ingredient) continue;
            const id = toPositiveInt(ingredient.id);
            if (!id) continue;
            const quantity = Math.max(1, Math.trunc(Number(ingredient.quantity) || 1));
            ingredients.push({ ankamaId: id, quantity });
        }
        if (ingredients.length === 0) continue;

        index.set(resultId, {
            resultId,
            resultName: toText(recipe.result_name, 160),
            resultLevel: toPositiveInt(recipe.result_level),
            jobId: resolvedJobId,
            jobName,
            skillId,
            skillName: skill?.name ?? null,
            ingredients,
        });
    }
    return index;
}
