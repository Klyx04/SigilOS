/**
 * Encyclopédie — récompenses de succès par objet (données client, sans I/O).
 *
 * Les datasets `achievements`, `achievement_objectives` et `achievement_rewards`
 * sont déjà extraits du client par `client-siphon`. Ce module construit l'index
 * inverse `objet → succès qui le récompensent`, avec objectifs et récompenses
 * (objets, XP/Kamas, points de guilde, titres/sorts/émotes).
 */

export interface SnapshotAchievement {
    id: number;
    name?: string | null;
    description?: string | null;
    icon_id?: number | null;
    category_name?: string | null;
    points?: number | null;
    level?: number | null;
    objective_ids?: number[] | null;
    reward_ids?: number[] | null;
    quest_ids?: number[] | null;
}

export interface SnapshotAchievementObjective {
    id: number;
    achievement_id?: number | null;
    name?: string | null;
    criterion?: string | null;
    order?: number | null;
}

export interface SnapshotAchievementReward {
    id?: number | null;
    achievement_id?: number | null;
    items_reward?: number[] | null;
    items_quantity_reward?: number[] | null;
    items?: Array<{ id?: number | null; quantity?: number | null }> | null;
    experience_ratio?: number | null;
    kamas_ratio?: number | null;
    guild_points?: number | null;
    spells_reward?: unknown[] | null;
    titles_reward?: unknown[] | null;
    emotes_reward?: unknown[] | null;
    ornaments_reward?: unknown[] | null;
    alterations_reward?: unknown[] | null;
}

export interface AchievementRewardSummary {
    achievementId: number;
    name: string;
    description: string | null;
    iconId: number | null;
    categoryName: string | null;
    points: number;
    level: number | null;
    objectives: { name: string; criterion: string | null }[];
    items: { ankamaId: number; quantity: number }[];
    xpRatio: number;
    kamasRatio: number;
    guildPoints: number;
    extraRewards: string[];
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

function toNonNegativeNumber(value: unknown): number {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
}

function toText(value: unknown, max = 400): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

function itemQuantities(reward: SnapshotAchievementReward | Record<string, unknown>): Map<number, number> {
    const out = new Map<number, number>();
    const raw = toRecord(reward);
    if (!raw) return out;
    const ids = Array.isArray(raw.items_reward) ? raw.items_reward : [];
    const quantities = Array.isArray(raw.items_quantity_reward) ? raw.items_quantity_reward : [];
    const structured = Array.isArray(raw.items) ? raw.items : [];
    for (let index = 0; index < ids.length; index += 1) {
        const id = toPositiveInt(ids[index]);
        if (!id) continue;
        const quantity = Math.max(1, Math.trunc(Number(quantities[index]) || 1));
        out.set(id, (out.get(id) ?? 0) + quantity);
    }
    for (const row of structured) {
        const record = toRecord(row);
        if (!record) continue;
        const id = toPositiveInt(record.id);
        if (!id) continue;
        const quantity = Math.max(1, Math.trunc(Number(record.quantity) || 1));
        if (!out.has(id)) out.set(id, quantity);
    }
    return out;
}

/**
 * Remplace les jetons `[challenge,<id>]` des descriptions de succès par le nom
 * du challenge (dataset `challenges`) ; repli neutre si absent (jamais de jeton brut).
 */
function resolveAchievementText(value: string | null, challengeNames: ReadonlyMap<number, string>): string | null {
    if (!value) return value;
    return value.replace(/\[challenge,\s*(\d+)\s*\]/gi, (_match, rawId: string) => {
        const id = Number(rawId);
        const name = Number.isInteger(id) ? challengeNames.get(id) : undefined;
        return name ?? "requis";
    });
}

/**
 * Construit l'index inverse `itemId → succès récompensés`.
 * Tole les lignes corrompues/absentes sans lever ; ordonne par catégorie puis nom.
 */
export function buildAchievementRewardsByItem(
    achievementsRaw: readonly unknown[],
    objectivesRaw: readonly unknown[],
    rewardsRaw: readonly unknown[],
    challengesRaw: readonly unknown[] = [],
): Map<number, AchievementRewardSummary[]> {
    const challengeNames = new Map<number, string>();
    for (const raw of challengesRaw) {
        const challenge = toRecord(raw);
        if (!challenge) continue;
        const id = toPositiveInt(challenge.id);
        const name = toText(challenge.name, 120);
        if (id && name) challengeNames.set(id, name);
    }
    interface ObjectiveRow {
        id: number | null;
        order: number | null;
        name: string;
        criterion: string | null;
    }
    const objectivesByAchievement = new Map<number, ObjectiveRow[]>();
    const objectivesById = new Map<number, ObjectiveRow>();
    for (const raw of objectivesRaw) {
        const objective = toRecord(raw) as SnapshotAchievementObjective | null;
        if (!objective) continue;
        const name = toText(objective.name, 200);
        if (!name) continue;
        const row: ObjectiveRow = {
            id: toPositiveInt(objective.id),
            order: Number.isFinite(Number(objective.order)) ? Math.trunc(Number(objective.order)) : null,
            name,
            criterion: toText(objective.criterion, 200),
        };
        if (row.id) objectivesById.set(row.id, row);
        const achievementId = toPositiveInt(objective.achievement_id);
        if (!achievementId) continue;
        const list = objectivesByAchievement.get(achievementId) ?? [];
        list.push(row);
        objectivesByAchievement.set(achievementId, list);
    }

    const rewardsByAchievement = new Map<number, Record<string, unknown>[]>();
    for (const raw of rewardsRaw) {
        const reward = toRecord(raw);
        if (!reward) continue;
        const achievementId = toPositiveInt(reward.achievement_id);
        if (!achievementId) continue;
        const list = rewardsByAchievement.get(achievementId) ?? [];
        list.push(reward);
        rewardsByAchievement.set(achievementId, list);
    }

    const byItem = new Map<number, AchievementRewardSummary[]>();
    const seen = new Map<number, Map<number, AchievementRewardSummary>>();

    for (const raw of achievementsRaw) {
        const achievement = toRecord(raw) as SnapshotAchievement | null;
        if (!achievement) continue;
        const achievementId = toPositiveInt(achievement.id);
        const name = toText(achievement.name, 160);
        if (!achievementId || !name) continue;
        const rewards = rewardsByAchievement.get(achievementId);
        if (!rewards || rewards.length === 0) continue;

        const itemTotals = new Map<number, number>();
        let xpRatio = 0;
        let kamasRatio = 0;
        let guildPoints = 0;
        let spells = 0;
        let titles = 0;
        let emotes = 0;
        let ornaments = 0;
        let alterations = 0;
        for (const reward of rewards) {
            for (const [id, quantity] of itemQuantities(reward)) {
                itemTotals.set(id, (itemTotals.get(id) ?? 0) + quantity);
            }
            xpRatio = Math.max(xpRatio, toNonNegativeNumber(reward.experience_ratio));
            kamasRatio = Math.max(kamasRatio, toNonNegativeNumber(reward.kamas_ratio));
            guildPoints += toNonNegativeNumber(reward.guild_points);
            if (Array.isArray(reward.spells_reward)) spells += reward.spells_reward.length;
            if (Array.isArray(reward.titles_reward)) titles += reward.titles_reward.length;
            if (Array.isArray(reward.emotes_reward)) emotes += reward.emotes_reward.length;
            if (Array.isArray(reward.ornaments_reward)) ornaments += reward.ornaments_reward.length;
            if (Array.isArray(reward.alterations_reward)) alterations += reward.alterations_reward.length;
        }
        if (itemTotals.size === 0) continue;

        const extraRewards: string[] = [];
        if (spells > 0) extraRewards.push(`${spells} sort${spells > 1 ? "s" : ""}`);
        if (titles > 0) extraRewards.push(`${titles} titre${titles > 1 ? "s" : ""}`);
        if (emotes > 0) extraRewards.push(`${emotes} émote${emotes > 1 ? "s" : ""}`);
        if (ornaments > 0) extraRewards.push(`${ornaments} ornement${ornaments > 1 ? "s" : ""}`);
        if (alterations > 0) extraRewards.push(`${alterations} altération${alterations > 1 ? "s" : ""}`);

        const objectiveRows: ObjectiveRow[] = [];
        const seenObjectiveIds = new Set<string>();
        const candidateRows = [
            ...(Array.isArray(achievement.objective_ids) ? achievement.objective_ids : [])
                .map((id) => {
                    const objectiveId = toPositiveInt(id);
                    return objectiveId ? objectivesById.get(objectiveId) : undefined;
                })
                .filter((row): row is ObjectiveRow => Boolean(row)),
            ...(objectivesByAchievement.get(achievementId) ?? []),
        ];
        for (const row of candidateRows) {
            const key = row.id ? `id:${row.id}` : `name:${row.name}|${row.criterion ?? ""}`;
            if (seenObjectiveIds.has(key)) continue;
            seenObjectiveIds.add(key);
            objectiveRows.push(row);
        }
        objectiveRows.sort(
            (a, b) =>
                (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
                a.name.localeCompare(b.name, "fr"),
        );

        const summary: AchievementRewardSummary = {
            achievementId,
            name,
            description: resolveAchievementText(toText(achievement.description, 400), challengeNames),
            iconId: toPositiveInt(achievement.icon_id),
            categoryName: toText(achievement.category_name, 120),
            points: Math.max(0, Math.trunc(Number(achievement.points) || 0)),
            level: toPositiveInt(achievement.level),
            objectives: objectiveRows.map((row) => ({
                name: resolveAchievementText(row.name, challengeNames) ?? row.name,
                criterion: row.criterion,
            })),
            items: [...itemTotals.entries()]
                .map(([ankamaId, quantity]) => ({ ankamaId, quantity }))
                .sort((a, b) => a.ankamaId - b.ankamaId),
            xpRatio,
            kamasRatio,
            guildPoints,
            extraRewards,
        };

        for (const item of summary.items) {
            const seenForItem = seen.get(item.ankamaId) ?? new Map<number, AchievementRewardSummary>();
            if (seenForItem.has(achievementId)) continue;
            seenForItem.set(achievementId, summary);
            seen.set(item.ankamaId, seenForItem);
            const list = byItem.get(item.ankamaId) ?? [];
            list.push(summary);
            byItem.set(item.ankamaId, list);
        }
    }

    for (const list of byItem.values()) {
        list.sort(
            (a, b) =>
                (a.categoryName ?? "").localeCompare(b.categoryName ?? "", "fr") ||
                a.name.localeCompare(b.name, "fr"),
        );
    }
    return byItem;
}
