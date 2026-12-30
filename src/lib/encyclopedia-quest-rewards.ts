/**
 * Encyclopédie — récompenses de quête par objet (données client, sans I/O).
 *
 * Les datasets `quests`, `quest_steps`, `quest_objectives`, `quest_step_rewards`,
 * `npcs` et `maps` sont extraits du client par `client-siphon`. Ce module construit
 * l'index inverse `objet → quêtes qui le récompensent`, avec objectifs lisibles
 * (noms de PNJ + coordonnées) et récompenses agrégées.
 */

import { questTypeIconPath, resolveQuestTypeKey } from "@/lib/quest-type-icon";

export interface QuestRewardItem {
    ankamaId: number;
    quantity: number;
}

export interface QuestRewardObjective {
    text: string;
    x: number | null;
    y: number | null;
    /** PNJ ciblé par l'objectif (Aller voir / Ramener à / …), pour le portrait local. */
    npcId: number | null;
}

export interface QuestRewardSummary {
    questId: number;
    name: string;
    description: string | null;
    levelMin: number | null;
    levelMax: number | null;
    /** Icône du type de quête (sprite client). */
    iconUrl: string;
    objectives: QuestRewardObjective[];
    items: QuestRewardItem[];
    xpRatio: number;
    kamasRatio: number;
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

function toIntArray(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    const out: number[] = [];
    for (const entry of value) {
        const number = Number(entry);
        if (Number.isInteger(number) && number > 0) out.push(number);
    }
    return out;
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

function formatNumber(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

const NPC_PLACEHOLDER_TYPES = /^(Aller voir|Retourner voir|Ramener à|Rapporter|Montrer à|Escorter)/i;

function formatObjectiveText(
    typeName: string,
    parameters: Record<string, unknown>,
    npcNames: Map<number, string>,
): string | null {
    if (/^#\d+$/.test(typeName.trim())) return null;
    const values: (number | null)[] = [];
    for (let index = 0; index < 5; index += 1) {
        const raw = parameters[`parameter${index}`];
        const number = Number(raw);
        values.push(Number.isInteger(number) && number !== 0 ? number : null);
    }
    const isNpcObjective = NPC_PLACEHOLDER_TYPES.test(typeName);
    const text = typeName.replace(/#([1-5])/g, (_match, rawIndex: string) => {
        const index = Number(rawIndex) - 1;
        const value = values[index] ?? null;
        if (value === null) return "?";
        if (isNpcObjective && index === 0) {
            return npcNames.get(value) ?? `PNJ #${value}`;
        }
        return formatNumber(value);
    });
    const formatted = text.replace(/\s+/g, " ").trim();
    if (!formatted || !/[A-Za-zÀ-ÿ]/.test(formatted)) return null;
    return formatted;
}

function validCoordinate(value: unknown): number | null {
    if (typeof value === "number") {
        if (!Number.isFinite(value) || value < -100000 || value > 100000) return null;
        return Math.trunc(value);
    }
    if (typeof value === "string" && value.trim() !== "") {
        const number = Number(value);
        if (!Number.isFinite(number) || number < -100000 || number > 100000) return null;
        return Math.trunc(number);
    }
    return null;
}

function itemQuantities(rawReward: Record<string, unknown>): Map<number, number> {
    const out = new Map<number, number>();
    const structured = Array.isArray(rawReward.items) ? rawReward.items : [];
    for (const entry of structured) {
        const row = toRecord(entry);
        if (!row) continue;
        const id = toPositiveInt(row.id);
        if (!id) continue;
        const quantity = Math.max(1, Math.trunc(Number(row.quantity) || 1));
        out.set(id, (out.get(id) ?? 0) + quantity);
    }
    if (out.size > 0) return out;
    // Repli : certaines versions anciennes n'exposent que des paires brutes.
    const rawItems = Array.isArray(rawReward.items_reward) ? rawReward.items_reward : [];
    for (const entry of rawItems) {
        const row = toRecord(entry);
        const nested = row && Array.isArray(row.values) ? row.values : null;
        if (!nested || nested.length < 2) continue;
        const id = toPositiveInt(nested[0]);
        if (!id) continue;
        const quantity = Math.max(1, Math.trunc(Number(nested[1]) || 1));
        out.set(id, (out.get(id) ?? 0) + quantity);
    }
    return out;
}

/**
 * Construit l'index inverse `itemId → quêtes récompensées`.
 * Tolère les lignes corrompues ; renvoie des listes triées par niveau puis nom.
 */
export function buildQuestRewardsByItem(
    questsRaw: readonly unknown[],
    stepsRaw: readonly unknown[],
    objectivesRaw: readonly unknown[],
    rewardsRaw: readonly unknown[],
    npcsRaw: readonly unknown[],
    mapsRaw: readonly unknown[],
): Map<number, QuestRewardSummary[]> {
    const npcNames = new Map<number, string>();
    for (const raw of npcsRaw) {
        const npc = toRecord(raw);
        if (!npc) continue;
        const id = toPositiveInt(npc.id);
        const name = toText(npc.name, 120);
        if (id && name) npcNames.set(id, name);
    }

    const mapPositions = new Map<number, { x: number; y: number }>();
    for (const raw of mapsRaw) {
        const map = toRecord(raw);
        if (!map) continue;
        const id = toPositiveInt(map.id);
        if (!id) continue;
        const x = validCoordinate(map.pos_x ?? map.posX);
        const y = validCoordinate(map.pos_y ?? map.posY);
        if (x !== null && y !== null) mapPositions.set(id, { x, y });
    }

    const objectivesById = new Map<number, Record<string, unknown>>();
    for (const raw of objectivesRaw) {
        const objective = toRecord(raw);
        if (!objective) continue;
        const id = toPositiveInt(objective.id);
        if (id) objectivesById.set(id, objective);
    }

    const rewardsById = new Map<number, Record<string, unknown>>();
    for (const raw of rewardsRaw) {
        const reward = toRecord(raw);
        if (!reward) continue;
        const id = toPositiveInt(reward.id);
        if (id) rewardsById.set(id, reward);
    }

    const stepsByQuest = new Map<number, Record<string, unknown>[]>();
    const stepsById = new Map<number, Record<string, unknown>>();
    for (const raw of stepsRaw) {
        const step = toRecord(raw);
        if (!step) continue;
        const id = toPositiveInt(step.id);
        const questId = toPositiveInt(step.quest_id);
        if (!id || !questId) continue;
        stepsById.set(id, step);
        const list = stepsByQuest.get(questId) ?? [];
        list.push(step);
        stepsByQuest.set(questId, list);
    }

    const objectiveTextByStep = new Map<number, QuestRewardObjective[]>();
    for (const [stepId, step] of stepsById) {
        const out: QuestRewardObjective[] = [];
        const seen = new Set<string>();
        for (const objectiveId of toIntArray(step.objective_ids)) {
            const objective = objectivesById.get(objectiveId);
            if (!objective) continue;
            const typeName = toText(objective.type_name, 160);
            if (!typeName) continue;
            const parameters = toRecord(objective.parameters) ?? {};
            const text = formatObjectiveText(typeName, parameters, npcNames);
            if (!text) continue;
            if (!/[A-Za-zÀ-ÿ]/.test(text)) continue;
            const coords = toRecord(objective.coords);
            let x = validCoordinate(coords?.x);
            let y = validCoordinate(coords?.y);
            if (x === null || y === null) {
                const mapId = toPositiveInt(objective.map_id);
                const position = mapId ? mapPositions.get(mapId) : null;
                if (position) {
                    x = position.x;
                    y = position.y;
                }
            }
            const npcId = NPC_PLACEHOLDER_TYPES.test(typeName) ? toPositiveInt(parameters.parameter0) : null;
            const key = `${text}|${x ?? ""}|${y ?? ""}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ text, x, y, npcId });
            if (out.length >= 24) break;
        }
        objectiveTextByStep.set(stepId, out);
    }

    const byItem = new Map<number, QuestRewardSummary[]>();
    const seenQuestByItem = new Map<number, Set<number>>();

    for (const raw of questsRaw) {
        const quest = toRecord(raw);
        if (!quest) continue;
        const questId = toPositiveInt(quest.id);
        const name = toText(quest.name, 160);
        if (!questId || !name) continue;

        const stepIds = toIntArray(quest.step_ids);
        const questSteps = [
            ...stepIds.map((id) => stepsById.get(id)).filter((step): step is Record<string, unknown> => Boolean(step)),
            ...(stepsByQuest.get(questId) ?? []),
        ];
        const uniqueSteps = [...new Set(questSteps)];
        if (uniqueSteps.length === 0) continue;

        const itemTotals = new Map<number, number>();
        let xpRatio = 0;
        let kamasRatio = 0;
        let jobs = 0;
        let spells = 0;
        let emotes = 0;
        let titles = 0;
        const objectives: QuestRewardObjective[] = [];
        const seenObjectives = new Set<string>();
        let description: string | null = null;

        for (const step of uniqueSteps) {
            const stepId = toPositiveInt(step.id);
            if (!stepId) continue;
            if (!description) description = toText(step.description, 400);
            for (const objective of objectiveTextByStep.get(stepId) ?? []) {
                const key = `${objective.text}|${objective.x ?? ""}|${objective.y ?? ""}`;
                if (seenObjectives.has(key)) continue;
                seenObjectives.add(key);
                objectives.push(objective);
            }
            const rewardIds = toIntArray(step.rewards_ids);
            const embeddedRewards = Array.isArray(step.rewards) ? step.rewards : [];
            const rewards: Record<string, unknown>[] = [];
            for (const rewardId of rewardIds) {
                const reward = rewardsById.get(rewardId);
                if (reward) rewards.push(reward);
            }
            for (const rawReward of embeddedRewards) {
                const reward = toRecord(rawReward);
                if (reward) rewards.push(reward);
            }
            for (const reward of rewards) {
                for (const [itemId, quantity] of itemQuantities(reward)) {
                    itemTotals.set(itemId, (itemTotals.get(itemId) ?? 0) + quantity);
                }
                xpRatio += toNonNegativeNumber(reward.experience_ratio);
                kamasRatio += toNonNegativeNumber(reward.kamas_ratio);
                if (Array.isArray(reward.jobs_reward)) jobs += reward.jobs_reward.length;
                if (Array.isArray(reward.spells_reward)) spells += reward.spells_reward.length;
                if (Array.isArray(reward.emotes_reward)) emotes += reward.emotes_reward.length;
                if (Array.isArray(reward.titles_reward)) titles += reward.titles_reward.length;
            }
        }
        if (itemTotals.size === 0) continue;

        const extraRewards: string[] = [];
        if (jobs > 0) extraRewards.push(`${jobs} métier${jobs > 1 ? "s" : ""}`);
        if (spells > 0) extraRewards.push(`${spells} sort${spells > 1 ? "s" : ""}`);
        if (emotes > 0) extraRewards.push(`${emotes} émote${emotes > 1 ? "s" : ""}`);
        if (titles > 0) extraRewards.push(`${titles} titre${titles > 1 ? "s" : ""}`);

        const levelMin = toPositiveInt(quest.level_min);
        const levelMax = toPositiveInt(quest.level_max);
        const summary: QuestRewardSummary = {
            questId,
            name,
            description,
            levelMin,
            levelMax: levelMax && levelMin && levelMax >= levelMin ? levelMax : null,
            iconUrl: questTypeIconPath(
                resolveQuestTypeKey({
                    type: quest.type,
                    repeatType: quest.repeat_type,
                    isEvent: quest.is_event,
                }),
            ),
            objectives: objectives.slice(0, 16),
            items: [...itemTotals.entries()]
                .map(([ankamaId, quantity]) => ({ ankamaId, quantity }))
                .sort((a, b) => a.ankamaId - b.ankamaId),
            xpRatio,
            kamasRatio,
            extraRewards,
        };

        for (const item of summary.items) {
            const seen = seenQuestByItem.get(item.ankamaId) ?? new Set<number>();
            if (seen.has(questId)) continue;
            seen.add(questId);
            seenQuestByItem.set(item.ankamaId, seen);
            const list = byItem.get(item.ankamaId) ?? [];
            list.push(summary);
            byItem.set(item.ankamaId, list);
        }
    }

    for (const list of byItem.values()) {
        list.sort(
            (a, b) =>
                (a.levelMin ?? 0) - (b.levelMin ?? 0) ||
                a.name.localeCompare(b.name, "fr"),
        );
    }
    return byItem;
}
