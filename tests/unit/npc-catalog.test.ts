import { describe, expect, it } from "vitest";

import {
    buildNpcCatalog,
    enrichRushActivityTags,
    findUniqueNpcByName,
    getNpcCatalogEntry,
    getNpcQuests,
    getNpcShops,
    getNpcZones,
    getNpcsBySubarea,
    getQuestNpcs,
    searchNpcCatalog,
    type NpcCatalogDatasets,
} from "@/lib/npc-catalog";

const DATASETS: NpcCatalogDatasets = {
    npcs: [
        { id: 196, name: "Wogew l'hewmite", look: "{699||3=14189327|90}", gender: 0 },
        { id: 447, name: "Wally Elconom", look: "{5820}", gender: 0 },
        { id: 2205, name: "Mériana", look: "{2501|||80}", gender: 1 },
        { id: 8013, name: "Testinterface", look: "", gender: 0 },
        { id: "bad", name: "Ignoré", look: "{}", gender: 0 },
        { id: 9999, name: "Nom dupliqué", look: "{}", gender: 0 },
        { id: 9998, name: "Nom dupliqué", look: "{}", gender: 0 },
    ],
    quests: [
        {
            id: 18,
            name: "Wogew l'hewmite",
            level_min: 1,
            level_max: 20,
            type: 0,
            start_position: [{ map_id: 160695296, npc_id: 196 }],
        },
        {
            id: 26,
            name: "Manuscrit de Terra Cogita",
            level_min: 10,
            level_max: 30,
            type: 1,
            start_position: [{ map_id: 99092993, npc_id: 447 }],
        },
        {
            id: 2490,
            name: "Bienvenue en Osatopia",
            level_min: 1,
            level_max: 1,
            type: 0,
            start_position: [],
        },
    ],
    quest_steps: [
        { id: 55, quest_id: 18, name: "Étape 18" },
        { id: 74, quest_id: 26, name: "Étape 26" },
        { id: 3147, quest_id: 2490, name: "Étape Osatopia" },
    ],
    quest_objectives: [
        // Type 1 « Aller voir #1 » : p0 = PNJ, map_id = carte.
        {
            id: 330,
            step_id: 74,
            type_id: 1,
            map_id: 99092993,
            parameters: { parameter0: 447 },
        },
        // Type 2/9/12 sur le même PNJ dans la même quête : rôles agrégés.
        {
            id: 200,
            step_id: 74,
            type_id: 2,
            map_id: 99092993,
            parameters: { parameter0: 196, parameter1: 1501, parameter2: 1 },
        },
        {
            id: 201,
            step_id: 74,
            type_id: 9,
            map_id: 99092993,
            parameters: { parameter0: 196 },
        },
        {
            id: 202,
            step_id: 74,
            type_id: 12,
            map_id: 0,
            parameters: { parameter0: 196 },
        },
        // Type 3 « Ramener à #1 » (p0 = PNJ, p1 = objet).
        {
            id: 104,
            step_id: 55,
            type_id: 3,
            map_id: 185862149,
            parameters: { parameter0: 196, parameter1: 1746, parameter2: 1 },
        },
        // Type 6 « Vaincre » : p0 = monstre, jamais un PNJ.
        {
            id: 115,
            step_id: 55,
            type_id: 6,
            map_id: 0,
            parameters: { parameter0: 182, parameter1: 1 },
        },
        // PNJ inconnu du référentiel (Osatopia).
        {
            id: 18988,
            step_id: 3147,
            type_id: 1,
            map_id: 153092354,
            parameters: { parameter0: 7123 },
        },
        // Carte inconnue : le lien reste, sans zone inventée.
        {
            id: 18989,
            step_id: 3147,
            type_id: 1,
            map_id: 42,
            parameters: { parameter0: 196 },
        },
    ],
    maps: [
        { id: 160695296, sub_area_id: 1 },
        { id: 99092993, sub_area_id: 1 },
        { id: 185862149, sub_area_id: 2 },
        { id: 153092354, sub_area_id: 2 },
    ],
    subareas: [
        { id: 1, area_id: 10, name: "Village d'Amakna", area_name: "Amakna" },
        { id: 2, area_id: 10, name: "Lac de Cania", area_name: "Amakna" },
    ],
    npc_shops: [
        {
            npc_id: 196,
            npc_name: "Wogew l'hewmite",
            map_id: 160695296,
            x: -32,
            y: -57,
            price: 50,
            items: [{ id: 100, quantity: 1 }],
        },
    ],
};

describe("annuaire PNJ — règles pures", () => {
    const index = buildNpcCatalog(DATASETS);

    it("ne garde que les PNJ valides et conserve look/genre", () => {
        expect(index.byId.size).toBe(6);
        expect(getNpcCatalogEntry(index, 2205)).toEqual({
            id: 2205,
            name: "Mériana",
            look: "{2501|||80}",
            gender: 1,
        });
        expect(getNpcCatalogEntry(index, "bad")).toBeNull();
        expect(index.stats).toMatchObject({ npcs: 6, withLook: 5, withoutLook: 1 });
    });

    it("relie un PNJ à plusieurs quêtes avec ses rôles (donneur, à voir, retour, âme)", () => {
        const quests = getNpcQuests(index, 196);
        expect(quests.map((quest) => quest.questId)).toEqual([18, 26, 2490]);
        expect(quests[0]).toMatchObject({
            questId: 18,
            name: "Wogew l'hewmite",
            roles: ["giver", "bring"],
            mapIds: [160695296, 185862149],
        });
        expect(quests[1]).toMatchObject({
            questId: 26,
            roles: ["show", "return", "soul"],
            mapIds: [99092993],
        });
        // Le type 6 « Vaincre » n'ajoute jamais de faux lien PNJ.
        expect(quests.some((quest) => quest.roles.includes("giver") && quest.questId === 26)).toBe(false);
        expect(getNpcQuests(index, 447)).toEqual([
            {
                questId: 26,
                name: "Manuscrit de Terra Cogita",
                levelMin: 10,
                levelMax: 30,
                type: 1,
                roles: ["giver", "goto"],
                mapIds: [99092993],
            },
        ]);
    });

    it("relie une quête à tous ses PNJ, y compris ceux absents du client", () => {
        const quest = getQuestNpcs(index, 26);
        expect(quest.find((npc) => npc.npcId === 447)).toMatchObject({
            name: "Wally Elconom",
            roles: ["giver", "goto"],
            known: true,
        });
        expect(quest.find((npc) => npc.npcId === 196)).toMatchObject({
            name: "Wogew l'hewmite",
            roles: ["show", "return", "soul"],
            known: true,
        });
        const osatopia = getQuestNpcs(index, 2490);
        expect(osatopia).toEqual([
            {
                npcId: 196,
                name: "Wogew l'hewmite",
                roles: ["goto"],
                known: true,
            },
            {
                npcId: 7123,
                name: null,
                roles: ["goto"],
                known: false,
            },
        ]);
        expect(index.unknownNpcIds).toEqual([7123]);
    });

    it("résout les zones carte → sous-zone → zone sans inventer les cartes inconnues", () => {
        expect(getNpcZones(index, 196)).toEqual([
            {
                mapId: 99092993,
                subareaId: 1,
                subareaName: "Village d'Amakna",
                areaId: 10,
                areaName: "Amakna",
            },
            {
                mapId: 160695296,
                subareaId: 1,
                subareaName: "Village d'Amakna",
                areaId: 10,
                areaName: "Amakna",
            },
            {
                mapId: 185862149,
                subareaId: 2,
                subareaName: "Lac de Cania",
                areaId: 10,
                areaName: "Amakna",
            },
        ]);
        expect(getNpcsBySubarea(index, 1)).toEqual([196, 447]);
        expect(getNpcsBySubarea(index, 999)).toEqual([]);
    });

    it("expose les marchands et leurs coordonnées sans mélange avec les PNJ absents", () => {
        expect(getNpcShops(index, 196)).toHaveLength(1);
        expect(getNpcShops(index, 196)[0]).toMatchObject({
            npcId: 196,
            npcName: "Wogew l'hewmite",
            mapId: 160695296,
            price: 50,
        });
        expect(getNpcShops(index, 447)).toEqual([]);
    });

    it("recherche par nom sans accents ni casse, limites et homonymes stables", () => {
        expect(searchNpcCatalog(index, "meriana").map((npc) => npc.id)).toEqual([2205]);
        expect(searchNpcCatalog(index, "WOGEW").map((npc) => npc.id)).toEqual([196]);
        expect(searchNpcCatalog(index, "nom duplique", 1).map((npc) => npc.id)).toEqual([9998]);
        expect(searchNpcCatalog(index, "a").length).toBeLessThanOrEqual(15);
        expect(searchNpcCatalog(index, "  ")).toEqual([]);
    });

    it("enrichit les tags Rush depuis le nom unique ou le donneur des quêtes liées", () => {
        expect(findUniqueNpcByName(index, "Mériana")?.id).toBe(2205);
        expect(findUniqueNpcByName(index, "Nom dupliqué")).toBeNull();

        expect(enrichRushActivityTags(index, [{ type: "npc", name: "Mériana" }], []))
            .toEqual([{ type: "npc", name: "Mériana", npcId: 2205 }]);
        expect(enrichRushActivityTags(index, [], [18]))
            .toEqual([{ type: "npc", name: "Wogew l'hewmite", npcId: 196 }]);
        // Homonyme sans contexte : jamais deviné.
        expect(enrichRushActivityTags(index, [{ type: "npc", name: "Nom dupliqué" }], []))
            .toEqual([{ type: "npc", name: "Nom dupliqué" }]);
        // Un tag déjà lié reste intact ; un tag non-PNJ est conservé.
        const kept = enrichRushActivityTags(index, [{ type: "item", name: "Bois" }], [18]);
        expect(kept).toEqual([
            { type: "item", name: "Bois" },
            { type: "npc", name: "Wogew l'hewmite", npcId: 196 },
        ]);
        expect(enrichRushActivityTags(index, [], [999999])).toEqual([]);
        // Un tag déjà lié garde son id (jamais réécrit par une résolution par nom).
        expect(enrichRushActivityTags(index, [{ type: "npc", name: "Mériana", npcId: 447 }], []))
            .toEqual([{ type: "npc", name: "Mériana", npcId: 447 }]);
        // Séquence sans tags ni quête : aucun faux PNJ.
        expect(enrichRushActivityTags(index, undefined, undefined)).toEqual([]);

        const ambiguous = buildNpcCatalog({
            npcs: [
                { id: 1, name: "Homonyme", look: "{}", gender: 0 },
                { id: 2, name: "Homonyme", look: "{}", gender: 0 },
            ],
            quests: [{ id: 5, name: "Q5", start_position: [{ map_id: 1, npc_id: 2 }] }],
            maps: [{ id: 1, sub_area_id: 1 }],
            subareas: [{ id: 1, name: "Z", area_id: 1, area_name: "A" }],
        });
        expect(enrichRushActivityTags(ambiguous, [{ type: "npc", name: "Homonyme" }], [5]))
            .toEqual([{ type: "npc", name: "Homonyme", npcId: 2 }]);
    });

    it("tolère des datasets vides ou malformés sans planter", () => {
        const empty = buildNpcCatalog({
            npcs: [],
            quests: [],
            quest_steps: [],
            quest_objectives: [],
            maps: [],
            subareas: [],
            npc_shops: [],
        });
        expect(empty.byId.size).toBe(0);
        expect(empty.unknownNpcIds).toEqual([]);
        expect(empty.stats).toMatchObject({ npcs: 0, questLinks: 0, shops: 0, unknownRefs: 0 });
        expect(index.stats).toMatchObject({ npcs: 6, questLinks: 5, shops: 1, unknownRefs: 1 });
        const robust = buildNpcCatalog({
            ...DATASETS,
            npcs: [null, { id: 1, name: "" }, { id: 2, name: "Ok", look: null }],
            quests: [{ id: 1, name: "Q", start_position: { map_id: 1, npc_id: 2 } }],
            quest_objectives: [{ id: 1, step_id: 1, type_id: 1, parameters: null }],
        });
        expect(robust.byId.size).toBe(1);
        expect(getNpcQuests(robust, 2).map((quest) => quest.roles)).toEqual([["giver"]]);
    });
});
