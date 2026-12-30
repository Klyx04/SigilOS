/**
 * Encyclopédie — récompenses de quête par objet (données client, sans I/O).
 *
 * Les datasets `quests`, `quest_steps`, `quest_objectives`, `quest_step_rewards`,
 * `npcs`, `maps` et `subareas` sont extraits du client par `client-siphon`. Ce module
 * construit l'index inverse `objet → quêtes qui le récompensent`, avec objectifs
 * lisibles (noms de PNJ, objets, monstres, zones, coordonnées) groupés par étape
 * dans l'ordre de la quête, et récompenses agrégées.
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

export interface QuestRewardStep {
    name: string | null;
    objectives: QuestRewardObjective[];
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
    steps: QuestRewardStep[];
    items: QuestRewardItem[];
    xpRatio: number;
    kamasRatio: number;
    extraRewards: string[];
}

export interface QuestObjectiveLookups {
    itemNames?: ReadonlyMap<number, string>;
    monsterNames?: ReadonlyMap<number, string>;
    subareaNames?: ReadonlyMap<number, string>;
}

const MAX_OBJECTIVES_PER_STEP = 16;
const MAX_OBJECTIVES_PER_QUEST = 24;

/** Index du paramètre qui porte un objet (id Ankama) selon le type d'objectif client. */
const OBJECTIVE_ITEM_PARAM: Readonly<Record<number, number>> = {
    2: 1, // Montrer à #1 : #3 #2
    3: 1, // Ramener à #1 : x#3 #2
    8: 0, // Utiliser : #1
    17: 0, // Fabriquer #2 #1 et fermer l'interface
};

/** Index du paramètre qui porte un monstre selon le type d'objectif client. */
const OBJECTIVE_MONSTER_PARAM: Readonly<Record<number, number>> = {
    6: 0, // Vaincre x#2 #1 en un seul combat
    7: 0, // Monstre à vaincre : #1
    12: 1, // Rapporter #3 âme de #2 à #1.
    13: 0, // Eliminer #1.
    14: 0, // Vaincre x#2 #1
    16: 0, // Vaincre x#2 #1 sur la carte #3 en un seul combat
};

/** Types dont `parameter0` est un PNJ (jamais les textes narratifs type 0 ni Escorter). */
const OBJECTIVE_NPC_TYPES = new Set([1, 2, 3, 9, 12]);

/** Repli pour les lignes sans `type_id` (anciens snapshots / fixtures) : libellé → type. */
function inferObjectiveTypeId(typeName: string): number | null {
    const name = typeName.trim();
    if (!name || /^#\d+$/.test(name)) return 0;
    if (/^Aller voir\b/i.test(name)) return 1;
    if (/^Montrer\b/i.test(name)) return 2;
    if (/^Ramener\b/i.test(name)) return 3;
    if (/^Découvrir la carte\b/i.test(name)) return 4;
    if (/^Découvrir la zone\b/i.test(name)) return 5;
    if (/^Vaincre\b.*\ben un seul combat\b/i.test(name)) {
        return /sur la carte/i.test(name) ? 16 : 6;
    }
    if (/^Vaincre un joueur en défi\b/i.test(name)) return 11;
    if (/^Vaincre x#2\b/i.test(name)) return 14;
    if (/^Monstre à vaincre\b/i.test(name)) return 7;
    if (/^Utiliser\b/i.test(name)) return 8;
    if (/^Retourner voir\b/i.test(name)) return 9;
    if (/^Escorter\b/i.test(name)) return 10;
    if (/^Rapporter\b/i.test(name)) return 12;
    if (/^Eliminer\b/i.test(name)) return 13;
    if (/^Gagner un combat Krosmaster\b/i.test(name)) return 15;
    if (/^Fabriquer\b/i.test(name)) return 17;
    return null;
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

function lookupName(map: ReadonlyMap<number, string> | undefined, id: number | null): string | null {
    if (!map || id === null) return null;
    const value = map.get(id);
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

interface ObjectiveTextContext {
    npcNames: ReadonlyMap<number, string>;
    itemNames?: ReadonlyMap<number, string>;
    monsterNames?: ReadonlyMap<number, string>;
    subareaNames?: ReadonlyMap<number, string>;
    mapPositions: ReadonlyMap<number, { x: number; y: number }>;
}

function resolveObjectiveTypeId(objective: Record<string, unknown>): number | null {
    const raw = objective.type_id;
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) return raw;
    if (typeof raw === "string" && raw.trim() !== "") {
        const parsed = Number(raw);
        if (Number.isInteger(parsed) && parsed >= 0) return parsed;
    }
    const typeName = toText(objective.type_name, 160);
    return typeName ? inferObjectiveTypeId(typeName) : null;
}

function formatPlaceholder(
    typeId: number | null,
    index: number,
    value: number,
    ctx: ObjectiveTextContext,
): string | null {
    // Type inconnu : jamais d'identifiant Ankama brut dans le texte (repli vide).
    if (typeId === null) return null;
    switch (typeId) {
        case 1:
        case 9:
            return index === 0 ? (ctx.npcNames.get(value) ?? "un PNJ") : formatNumber(value);
        case 2:
        case 3:
            if (index === 0) return ctx.npcNames.get(value) ?? "un PNJ";
            if (index === 1) return lookupName(ctx.itemNames, value) ?? "objet";
            if (index === 2) return formatNumber(value);
            return formatNumber(value);
        case 4:
            // `parameter0` est un identifiant de localisation non résolu côté snapshot :
            // on garde le libellé lisible « Découvrir la carte » + la position de l'objectif.
            return index === 0 ? null : formatNumber(value);
        case 5:
            if (index === 0) return lookupName(ctx.subareaNames, value);
            return formatNumber(value);
        case 6:
        case 14:
            if (index === 0) return lookupName(ctx.monsterNames, value) ?? "monstre";
            if (index === 1) return formatNumber(value);
            return formatNumber(value);
        case 7:
        case 13:
            return index === 0 ? (lookupName(ctx.monsterNames, value) ?? "monstre") : formatNumber(value);
        case 8:
            return index === 0 ? (lookupName(ctx.itemNames, value) ?? "objet") : formatNumber(value);
        case 10:
            // `parameter0` est un identifiant de texte narratif non résolu : on garde
            // uniquement le verbe (« Escorter ») + la position de l'objectif.
            return null;
        case 12:
            if (index === 0) return ctx.npcNames.get(value) ?? "un PNJ";
            if (index === 1) return lookupName(ctx.monsterNames, value) ?? "monstre";
            if (index === 2) return formatNumber(value);
            return formatNumber(value);
        case 16:
            if (index === 0) return lookupName(ctx.monsterNames, value) ?? "monstre";
            if (index === 1) return formatNumber(value);
            if (index === 2) {
                const position = ctx.mapPositions.get(value);
                return position ? `[${position.x}, ${position.y}]` : null;
            }
            return formatNumber(value);
        case 17:
            if (index === 0) return lookupName(ctx.itemNames, value) ?? "objet";
            if (index === 1) return formatNumber(value);
            return formatNumber(value);
        default:
            return null;
    }
}

function formatObjectiveText(
    typeId: number | null,
    typeName: string,
    parameters: Record<string, unknown>,
    ctx: ObjectiveTextContext,
): string | null {
    const template = typeName.trim();
    if (!template || /^#\d+$/.test(template)) return null; // type 0 : texte narratif hors snapshot

    const values: (number | null)[] = [];
    for (let index = 0; index < 5; index += 1) {
        const raw = parameters[`parameter${index}`];
        const number = Number(raw);
        values.push(Number.isInteger(number) && number !== 0 ? number : null);
    }

    const text = template.replace(/#([1-5])/g, (_match, rawIndex: string) => {
        const index = Number(rawIndex) - 1;
        const value = values[index] ?? null;
        if (value === null) return "";
        return formatPlaceholder(typeId, index, value, ctx) ?? "";
    });
    const formatted = text
        .replace(/\s+/g, " ")
        .replace(/\s*:\s*$/g, "")
        .replace(/\s+\./g, ".")
        .replace(/\s+,/g, ",")
        .trim();
    if (!formatted || !/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(formatted)) return null;
    return formatted;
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
 * Identifiants d'objets et de monstres cités par les objectifs : sert au chargement
 * serveur à interroger les catalogues locaux en une passe (aucun dataset lourd).
 */
export function collectQuestObjectiveLookupIds(objectivesRaw: readonly unknown[]): {
    itemIds: number[];
    monsterIds: number[];
} {
    const items = new Set<number>();
    const monsters = new Set<number>();
    for (const raw of objectivesRaw) {
        const objective = toRecord(raw);
        if (!objective) continue;
        const typeId = resolveObjectiveTypeId(objective);
        if (typeId === null) continue;
        const parameters = toRecord(objective.parameters) ?? {};
        const itemIndex = OBJECTIVE_ITEM_PARAM[typeId];
        if (itemIndex !== undefined) {
            const id = toPositiveInt(parameters[`parameter${itemIndex}`]);
            if (id) items.add(id);
        }
        const monsterIndex = OBJECTIVE_MONSTER_PARAM[typeId];
        if (monsterIndex !== undefined) {
            const id = toPositiveInt(parameters[`parameter${monsterIndex}`]);
            if (id) monsters.add(id);
        }
    }
    return {
        itemIds: [...items].sort((a, b) => a - b),
        monsterIds: [...monsters].sort((a, b) => a - b),
    };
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
    lookups: QuestObjectiveLookups = {},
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

    const objectiveContext: ObjectiveTextContext = {
        npcNames,
        itemNames: lookups.itemNames,
        monsterNames: lookups.monsterNames,
        subareaNames: lookups.subareaNames,
        mapPositions,
    };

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

    const stepObjectivesCache = new Map<number, QuestRewardObjective[]>();
    const objectivesForStep = (stepId: number): QuestRewardObjective[] => {
        const cached = stepObjectivesCache.get(stepId);
        if (cached) return cached;
        const step = stepsById.get(stepId);
        const out: QuestRewardObjective[] = [];
        const seen = new Set<string>();
        if (step) {
            for (const objectiveId of toIntArray(step.objective_ids)) {
                if (out.length >= MAX_OBJECTIVES_PER_STEP) break;
                const objective = objectivesById.get(objectiveId);
                if (!objective) continue;
                const typeName = toText(objective.type_name, 160);
                if (!typeName) continue;
                const typeId = resolveObjectiveTypeId(objective);
                const parameters = toRecord(objective.parameters) ?? {};
                const text = formatObjectiveText(typeId, typeName, parameters, objectiveContext);
                if (!text) continue;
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
                const npcId = typeId !== null && OBJECTIVE_NPC_TYPES.has(typeId)
                    ? toPositiveInt(parameters.parameter0)
                    : null;
                const key = `${text}|${x ?? ""}|${y ?? ""}`;
                if (seen.has(key)) continue;
                seen.add(key);
                out.push({ text, x, y, npcId });
            }
        }
        stepObjectivesCache.set(stepId, out);
        return out;
    };

    const byItem = new Map<number, QuestRewardSummary[]>();
    const seenQuestByItem = new Map<number, Set<number>>();

    for (const raw of questsRaw) {
        const quest = toRecord(raw);
        if (!quest) continue;
        const questId = toPositiveInt(quest.id);
        const name = toText(quest.name, 160);
        if (!questId || !name) continue;

        // Ordre de la quête : `step_ids` fait foi ; les étapes retrouvées par
        // `quest_id` complètent seulement ce qui manque (jamais de re-tri par nom).
        const orderedSteps: Record<string, unknown>[] = [];
        const seenStepIds = new Set<number>();
        for (const id of toIntArray(quest.step_ids)) {
            const step = stepsById.get(id);
            if (!step || seenStepIds.has(id)) continue;
            seenStepIds.add(id);
            orderedSteps.push(step);
        }
        for (const step of stepsByQuest.get(questId) ?? []) {
            const id = toPositiveInt(step.id);
            if (!id || seenStepIds.has(id)) continue;
            seenStepIds.add(id);
            orderedSteps.push(step);
        }
        if (orderedSteps.length === 0) continue;

        const itemTotals = new Map<number, number>();
        let xpRatio = 0;
        let kamasRatio = 0;
        let jobs = 0;
        let spells = 0;
        let emotes = 0;
        let titles = 0;
        const objectives: QuestRewardObjective[] = [];
        const steps: QuestRewardStep[] = [];
        const seenObjectives = new Set<string>();
        let description: string | null = null;

        for (const step of orderedSteps) {
            const stepId = toPositiveInt(step.id);
            if (!stepId) continue;
            if (!description) description = toText(step.description, 400);
            const stepObjectives: QuestRewardObjective[] = [];
            for (const objective of objectivesForStep(stepId)) {
                if (objectives.length >= MAX_OBJECTIVES_PER_QUEST) break;
                const key = `${objective.text}|${objective.x ?? ""}|${objective.y ?? ""}`;
                if (seenObjectives.has(key)) continue;
                seenObjectives.add(key);
                stepObjectives.push(objective);
                objectives.push(objective);
            }
            const stepName = toText(step.name, 160);
            if (stepObjectives.length > 0) {
                steps.push({ name: stepName, objectives: stepObjectives });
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
            objectives: objectives.slice(0, MAX_OBJECTIVES_PER_QUEST),
            steps,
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
