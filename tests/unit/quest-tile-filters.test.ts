import { describe, expect, it } from "vitest";
import {
    buildQuestChainFilterOptions,
    buildQuestTypeFilterOptions,
    filterQuestTileQuests,
    hasActiveQuestFilters,
    QUEST_FILTER_ALL,
    QUEST_FILTER_NO_CHAIN,
    questChainLabel,
} from "@/lib/quest-tile-filters";

const QUESTS = [
    {
        id: "1",
        name: "Crache Test",
        questTypeKey: "secondaire",
        chain: { sectionName: "Trame officielle", dofus: { name: "Dofus Nébuleux" } },
        npcs: [{ name: "Major Qiu" }],
        objectives: [{ title: "Tester", text: "Tester le cracheur" }],
    },
    {
        id: "2",
        name: "Elle va finir par se faire coffrer",
        questTypeKey: "secondaire",
        chain: { sectionName: "Trame officielle", dofus: { name: "Dofus Nébuleux" } },
        npcs: [{ name: "Gladis" }],
        objectives: [{ title: null, text: "Escorter l'Agent Tyiette" }],
    },
    {
        id: "3",
        name: "Faux-semblants",
        questTypeKey: "principale",
        chain: { sectionName: "Trame officielle", dofus: { name: "Dofus Émeraude" } },
        npcs: [{ name: "Sergent Raskrac" }],
        objectives: [],
    },
    {
        id: "4",
        name: "Quête sans chaîne",
        questTypeKey: "repetable",
        chain: { sectionName: "Quêtes diverses", dofus: null },
        npcs: [],
        objectives: [{ title: "Collecter", text: "10 plumes" }],
    },
    {
        id: "5",
        name: "Sans rattachement",
        questTypeKey: "secondaire",
        chain: null,
        npcs: [],
        objectives: [],
    },
];

describe("quest-tile-filters — filtres de l'onglet Quêtes d'une tuile", () => {
    it("recherche sans accent ni casse dans le nom, les PNJ et les objectifs", () => {
        const all = { query: "", type: QUEST_FILTER_ALL, chain: QUEST_FILTER_ALL };
        expect(filterQuestTileQuests(QUESTS, { ...all, query: "nebuleux" }).map((q) => q.id)).toEqual(["1", "2"]);
        expect(filterQuestTileQuests(QUESTS, { ...all, query: "GLADIS" }).map((q) => q.id)).toEqual(["2"]);
        expect(filterQuestTileQuests(QUESTS, { ...all, query: "cracheur" }).map((q) => q.id)).toEqual(["1"]);
        expect(filterQuestTileQuests(QUESTS, { ...all, query: "plumes" }).map((q) => q.id)).toEqual(["4"]);
        // Tous les termes doivent matcher.
        expect(filterQuestTileQuests(QUESTS, { ...all, query: "cracheur gladis" })).toEqual([]);
    });

    it("filtre par type de quête et par Dofus / chaîne, y compris « sans chaîne »", () => {
        const all = { query: "", type: QUEST_FILTER_ALL, chain: QUEST_FILTER_ALL };
        expect(filterQuestTileQuests(QUESTS, { ...all, type: "principale" }).map((q) => q.id)).toEqual(["3"]);
        expect(filterQuestTileQuests(QUESTS, { ...all, chain: "Dofus Nébuleux" }).map((q) => q.id)).toEqual(["1", "2"]);
        expect(filterQuestTileQuests(QUESTS, { ...all, chain: "Quêtes diverses" }).map((q) => q.id)).toEqual(["4"]);
        expect(filterQuestTileQuests(QUESTS, { ...all, chain: QUEST_FILTER_NO_CHAIN }).map((q) => q.id)).toEqual(["5"]);
        expect(questChainLabel(QUESTS[3])).toBe("Quêtes diverses");
        expect(questChainLabel(QUESTS[4])).toBeNull();
    });

    it("combine recherche, type et chaîne", () => {
        const result = filterQuestTileQuests(QUESTS, {
            query: "agent",
            type: "secondaire",
            chain: "Dofus Nébuleux",
        });
        expect(result.map((q) => q.id)).toEqual(["2"]);
    });

    it("construit les options avec leurs compteurs", () => {
        expect(buildQuestTypeFilterOptions(QUESTS)).toEqual([
            { value: "secondaire", label: "Quête secondaire", count: 3 },
            { value: "principale", label: "Quête principale", count: 1 },
            { value: "repetable", label: "Quête répétable", count: 1 },
        ]);
        expect(buildQuestChainFilterOptions(QUESTS)).toEqual([
            { value: "Dofus Émeraude", label: "Dofus Émeraude", count: 1 },
            { value: "Dofus Nébuleux", label: "Dofus Nébuleux", count: 2 },
            { value: "Quêtes diverses", label: "Quêtes diverses", count: 1 },
            { value: QUEST_FILTER_NO_CHAIN, label: "Sans Dofus / chaîne", count: 1 },
        ]);
    });

    it("détecte l'état filtré pour afficher le compteur et le bouton de réinitialisation", () => {
        expect(hasActiveQuestFilters({ query: "", type: QUEST_FILTER_ALL, chain: QUEST_FILTER_ALL })).toBe(false);
        expect(hasActiveQuestFilters({ query: " ", type: QUEST_FILTER_ALL, chain: QUEST_FILTER_ALL })).toBe(false);
        expect(hasActiveQuestFilters({ query: "test", type: QUEST_FILTER_ALL, chain: QUEST_FILTER_ALL })).toBe(true);
        expect(hasActiveQuestFilters({ query: "", type: "secondaire", chain: QUEST_FILTER_ALL })).toBe(true);
        expect(hasActiveQuestFilters({ query: "", type: QUEST_FILTER_ALL, chain: "Dofus Nébuleux" })).toBe(true);
    });
});
