/**
 * Filtres de l'onglet « Quêtes de la tuile » (modale de zone) — règles pures,
 * sans I/O, partagées par le composant et les tests.
 *
 * - recherche texte sans accents ni casse (nom, PNJ, objectifs, Dofus/chaîne) ;
 * - filtre par type de quête (`questTypeKey` → libellé officiel) ;
 * - filtre par Dofus / chaîne (ou « sans chaîne »).
 */
import { QUEST_TYPE_LABELS } from "@/lib/quest-type-icon";

export interface QuestTileFilterQuest {
    id: string;
    name: string;
    questTypeKey?: string | null;
    npcs?: readonly { name?: string | null }[] | null;
    objectives?: readonly { title?: string | null; text?: string | null }[] | null;
    chain?: {
        sectionName?: string | null;
        dofus?: { name?: string | null } | null;
    } | null;
}

export interface QuestTileFilterState {
    query: string;
    type: string;
    chain: string;
}

export interface QuestTileFilterOption {
    value: string;
    label: string;
    count: number;
}

export const QUEST_FILTER_ALL = "";
export const QUEST_FILTER_NO_CHAIN = "__none__";

export function normalizeQuestFilterText(value: unknown): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

/** Libellé de rattachement : Dofus d'abord, sinon la section de chaîne, sinon null. */
export function questChainLabel(quest: QuestTileFilterQuest | null | undefined): string | null {
    const dofus = quest?.chain?.dofus?.name?.trim();
    if (dofus) return dofus;
    const section = quest?.chain?.sectionName?.trim();
    return section || null;
}

export function questTypeFilterValue(quest: QuestTileFilterQuest | null | undefined): string {
    return String(quest?.questTypeKey ?? "").trim() || "secondaire";
}

export function questTypeFilterLabel(value: string): string {
    return (QUEST_TYPE_LABELS as Record<string, string>)[value] ?? value;
}

export function buildQuestTypeFilterOptions(
    quests: readonly QuestTileFilterQuest[],
): QuestTileFilterOption[] {
    const counts = new Map<string, number>();
    for (const quest of quests ?? []) {
        const value = questTypeFilterValue(quest);
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || questTypeFilterLabel(a[0]).localeCompare(questTypeFilterLabel(b[0]), "fr"))
        .map(([value, count]) => ({ value, label: questTypeFilterLabel(value), count }));
}

export function buildQuestChainFilterOptions(
    quests: readonly QuestTileFilterQuest[],
): QuestTileFilterOption[] {
    const counts = new Map<string, number>();
    for (const quest of quests ?? []) {
        const value = questChainLabel(quest) ?? QUEST_FILTER_NO_CHAIN;
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => {
            if (a[0] === QUEST_FILTER_NO_CHAIN) return 1;
            if (b[0] === QUEST_FILTER_NO_CHAIN) return -1;
            return a[0].localeCompare(b[0], "fr");
        })
        .map(([value, count]) => ({
            value,
            label: value === QUEST_FILTER_NO_CHAIN ? "Sans Dofus / chaîne" : value,
            count,
        }));
}

function questSearchHaystack(quest: QuestTileFilterQuest): string {
    const parts: unknown[] = [
        quest.name,
        quest.chain?.dofus?.name,
        quest.chain?.sectionName,
        ...(quest.npcs ?? []).map((npc) => npc?.name),
        ...(quest.objectives ?? []).flatMap((objective) => [objective?.title, objective?.text]),
    ];
    return normalizeQuestFilterText(parts.filter(Boolean).join(" "));
}

export function questMatchesFilters(
    quest: QuestTileFilterQuest,
    filters: QuestTileFilterState,
): boolean {
    if (filters.type && questTypeFilterValue(quest) !== filters.type) return false;
    if (filters.chain) {
        const chain = questChainLabel(quest) ?? QUEST_FILTER_NO_CHAIN;
        if (chain !== filters.chain) return false;
    }
    const needle = normalizeQuestFilterText(filters.query);
    if (!needle) return true;
    const haystack = questSearchHaystack(quest);
    return needle.split(/\s+/).every((term) => haystack.includes(term));
}

export function filterQuestTileQuests<T extends QuestTileFilterQuest>(
    quests: readonly T[],
    filters: QuestTileFilterState,
): T[] {
    return (quests ?? []).filter((quest) => questMatchesFilters(quest, filters));
}

export function hasActiveQuestFilters(filters: QuestTileFilterState): boolean {
    return Boolean(normalizeQuestFilterText(filters.query) || filters.type || filters.chain);
}
