/**
 * Encyclopédie — obtention complète : récompenses de quête, recettes/métiers
 * du client et artisans de guilde par métier.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildQuestRewardsByItem, collectQuestObjectiveLookupIds } from "@/lib/encyclopedia-quest-rewards";
import { buildRecipeCatalog, buildRecipeUsageByIngredient } from "@/lib/encyclopedia-recipes";
import { buildNpcShopIndex, formatNpcShopBuyCriterion } from "@/lib/encyclopedia-npc-shops";
import { collectGuildArtisans, metierLevelForArtisan } from "@/lib/guild-artisans";

const QUESTS = [
    {
        id: 1321,
        name: "La fifille à son papa",
        level_min: 200,
        level_max: 200,
        step_ids: [1944],
    },
    { id: 9999, name: "Sans récompense", level_min: 1, level_max: 10, step_ids: [9000] },
];

const STEPS = [
    {
        id: 1944,
        quest_id: 1321,
        description: "Retrouver la fille du Baron.",
        objective_ids: [7349, 7350],
        rewards_ids: [4371],
    },
];

const OBJECTIVES = [
    {
        id: 7349,
        type_name: "Aller voir #1",
        parameters: { parameter0: 2002 },
        coords: { x: -67, y: -75 },
        map_id: 108789760,
    },
    {
        id: 7350,
        type_name: "Aller voir #1",
        parameters: { parameter0: 2049 },
        coords: { x: -2147483648, y: -2147483648 },
        map_id: 108789760,
    },
];

const REWARDS = [
    {
        id: 4371,
        step_id: 1944,
        items: [
            { id: 11196, name: "Kama de glace", quantity: 6 },
            { id: 13917, name: "Cervelle de Peunch", quantity: 1 },
        ],
        experience_ratio: 1,
        kamas_ratio: 1,
        jobs_reward: [1],
        spells_reward: [],
        emotes_reward: [],
        titles_reward: [],
    },
];

const NPCS = [{ id: 2002, name: "Ness Gessé" }];
const MAPS = [{ id: 108789760, pos_x: -67, pos_y: -75 }];

describe("buildQuestRewardsByItem", () => {
    it("indexe les quêtes par objet récompensé avec objectifs, PNJ et coordonnées", () => {
        const map = buildQuestRewardsByItem(QUESTS, STEPS, OBJECTIVES, REWARDS, NPCS, MAPS);
        const quests = map.get(13917);
        expect(quests).toHaveLength(1);
        expect(quests![0]).toMatchObject({
            questId: 1321,
            name: "La fifille à son papa",
            description: "Retrouver la fille du Baron.",
            levelMin: 200,
            levelMax: 200,
            iconUrl: "/assets/dofus/quests/type-secondaire.webp",
            xpRatio: 1,
            kamasRatio: 1,
        });
        expect(quests![0].objectives[0]).toEqual({
            text: "Aller voir Ness Gessé",
            x: -67,
            y: -75,
            npcId: 2002,
        });
        expect(quests![0].objectives[1]).toMatchObject({
            text: "Aller voir un PNJ",
            x: -67,
            y: -75,
            npcId: 2049,
        });
        expect(quests![0].steps).toEqual([
            {
                name: null,
                objectives: quests![0].objectives.slice(0, 2),
            },
        ]);
        expect(quests![0].items).toEqual([
            { ankamaId: 11196, quantity: 6 },
            { ankamaId: 13917, quantity: 1 },
        ]);
        expect(quests![0].extraRewards).toEqual(["1 métier"]);
        expect(map.get(11196)?.[0].questId).toBe(1321);
    });

    it("résout objets, monstres, zones et cartes, groupe par étape dans l'ordre de la quête et masque les jetons non résolus", () => {
        const quests = [
            { id: 5001, name: "Quête test", level_min: 100, level_max: 100, step_ids: [20, 10] },
        ];
        const steps = [
            {
                id: 10,
                quest_id: 5001,
                name: "Étape A",
                description: "Desc A",
                objective_ids: [101, 102, 103],
                rewards_ids: [300],
            },
            {
                id: 20,
                quest_id: 5001,
                name: "Étape B",
                description: "Desc B",
                objective_ids: [104, 105, 106, 107, 108],
                rewards_ids: [],
            },
        ];
        const objectives = [
            // Type 0 : texte narratif hors snapshot → ignoré (jamais de nombre brut).
            { id: 101, type_id: 0, type_name: "#1", parameters: { parameter0: 885811 }, coords: { x: -2147483648, y: -2147483648 }, map_id: 0 },
            { id: 102, type_id: 3, type_name: "Ramener à #1 : x#3 #2", parameters: { parameter0: 196, parameter1: 11213, parameter2: 10 }, coords: { x: -3, y: -45 }, map_id: 0 },
            { id: 103, type_id: 4, type_name: "Découvrir la carte : #1", parameters: { parameter0: 452632 }, coords: { x: -80, y: -44 }, map_id: 0 },
            { id: 104, type_id: 5, type_name: "Découvrir la zone #1", parameters: { parameter0: 165 }, coords: { x: -1, y: -2 }, map_id: 0 },
            { id: 105, type_id: 6, type_name: "Vaincre x#2 #1 en un seul combat", parameters: { parameter0: 4453, parameter1: 1 }, coords: { x: -2147483648, y: -2147483648 }, map_id: 0 },
            { id: 106, type_id: 12, type_name: "Rapporter #3 âme de #2 à #1.", parameters: { parameter0: 914, parameter1: 4453, parameter2: 1 }, coords: { x: -55, y: 15 }, map_id: 0 },
            { id: 107, type_id: 16, type_name: "Vaincre x#2 #1 sur la carte #3 en un seul combat", parameters: { parameter0: 4453, parameter1: 1, parameter2: 999 }, coords: { x: -2147483648, y: -2147483648 }, map_id: 0 },
            { id: 108, type_id: 17, type_name: "Fabriquer #2 #1 et fermer l'interface", parameters: { parameter0: 17989, parameter1: 1 }, coords: { x: -2147483648, y: -2147483648 }, map_id: 0 },
        ];
        const rewards = [{ id: 300, step_id: 10, items: [{ id: 11196, name: "Kama de glace", quantity: 1 }], experience_ratio: 2, kamas_ratio: 0.035 }];
        const lookups = {
            itemNames: new Map([[11213, "Tiques de Boufmouth"], [17989, "Aile de Larve de Koutoulou"]]),
            monsterNames: new Map([[4453, "Larve de Koutoulou"]]),
            subareaNames: new Map([[165, "Port de Madrestam"]]),
        };

        expect(collectQuestObjectiveLookupIds(objectives)).toEqual({
            itemIds: [11213, 17989],
            monsterIds: [4453],
        });

        const map = buildQuestRewardsByItem(
            quests,
            steps,
            objectives,
            rewards,
            [{ id: 196, name: "Wogew l'hewmite" }, { id: 914, name: "Otomaï" }],
            [{ id: 999, pos_x: -4, pos_y: -24 }],
            lookups,
        );
        const summary = map.get(11196)?.[0];
        expect(summary).toBeDefined();
        expect(summary!.description).toBe("Desc B");
        expect(summary!.steps.map((step) => step.name)).toEqual(["Étape B", "Étape A"]);
        expect(summary!.steps[0].objectives.map((objective) => objective.text)).toEqual([
            "Découvrir la zone Port de Madrestam",
            "Vaincre x1 Larve de Koutoulou en un seul combat",
            "Rapporter 1 âme de Larve de Koutoulou à Otomaï.",
            "Vaincre x1 Larve de Koutoulou sur la carte [-4, -24] en un seul combat",
            "Fabriquer 1 Aile de Larve de Koutoulou et fermer l'interface",
        ]);
        expect(summary!.steps[1].objectives).toEqual([
            { text: "Ramener à Wogew l'hewmite : x10 Tiques de Boufmouth", x: -3, y: -45, npcId: 196 },
            { text: "Découvrir la carte", x: -80, y: -44, npcId: null },
        ]);
        expect(summary!.objectives).toEqual([
            ...summary!.steps[0].objectives,
            ...summary!.steps[1].objectives,
        ]);
        // Aucun id technique brut dans les textes formatés.
        for (const objective of summary!.objectives) {
            expect(objective.text).not.toMatch(/#\d|\[challenge|11213|4453|452632/);
        }
        expect(summary!.objectives.find((objective) => objective.text.startsWith("Rapporter"))?.npcId).toBe(914);
    });

    it("infère le type sans type_id et ne laisse jamais fuiter un identifiant brut", () => {
        const objectives = [
            {
                id: 1,
                type_id: null,
                type_name: "Ramener à #1 : x#3 #2",
                parameters: { parameter0: 196, parameter1: 11213, parameter2: 2 },
                coords: { x: 1, y: 2 },
                map_id: 0,
            },
            {
                // Type inconnu du formateur : le placeholder disparaît, jamais l'id 999999.
                id: 2,
                type_id: null,
                type_name: "Type inconnu #1",
                parameters: { parameter0: 999999 },
                coords: { x: 1, y: 2 },
                map_id: 0,
            },
        ];
        expect(collectQuestObjectiveLookupIds(objectives).itemIds).toEqual([11213]);
        const map = buildQuestRewardsByItem(
            [{ id: 7001, name: "Quête sans type_id", level_min: 1, step_ids: [700] }],
            [{ id: 700, quest_id: 7001, name: "Étape", objective_ids: [1, 2], rewards_ids: [7000] }],
            objectives,
            [{ id: 7000, items: [{ id: 11196, name: "Kama de glace", quantity: 1 }] }],
            [{ id: 196, name: "Wogew l'hewmite" }],
            [],
            { itemNames: new Map([[11213, "Tiques de Boufmouth"]]) },
        );
        const summary = map.get(11196)?.[0];
        expect(summary?.objectives[0]).toEqual({
            text: "Ramener à Wogew l'hewmite : x2 Tiques de Boufmouth",
            x: 1,
            y: 2,
            npcId: 196,
        });
        expect(summary?.objectives[1]).toMatchObject({ text: "Type inconnu", npcId: null });
        expect(summary?.objectives.some((objective) => objective.text.includes("999999"))).toBe(false);
    });

    it("garde les coordonnées nulles et retombe sur la position de la carte", () => {
        const map = buildQuestRewardsByItem(
            QUESTS,
            STEPS,
            [{ ...OBJECTIVES[0], coords: { x: null, y: null } }],
            REWARDS,
            NPCS,
            MAPS,
        );
        expect(map.get(13917)?.[0].objectives[0]).toEqual({
            text: "Aller voir Ness Gessé",
            x: -67,
            y: -75,
            npcId: 2002,
        });
    });

    it("accepte le repli des récompenses en paires brutes", () => {
        const map = buildQuestRewardsByItem(
            QUESTS,
            STEPS,
            OBJECTIVES,
            [
                {
                    id: 4371,
                    step_id: 1944,
                    items_reward: [{ values: [13917, 2] }],
                    experience_ratio: 0,
                    kamas_ratio: 0,
                },
            ],
            NPCS,
            MAPS,
        );
        expect(map.get(13917)?.[0].items).toEqual([{ ankamaId: 13917, quantity: 2 }]);
    });

    it("ignore les lignes corrompues et les quêtes sans récompense d'objet", () => {
        const map = buildQuestRewardsByItem(
            [...QUESTS, null, { id: "x" }],
            [...STEPS, { id: 9000, quest_id: 9999, rewards_ids: [] }],
            [...OBJECTIVES, { id: 1, type_name: "Aller voir #1" }],
            [...REWARDS, { id: 1, items: [{ id: "bad" }] }],
            NPCS,
            MAPS,
        );
        expect(map.get(13917)).toHaveLength(1);
        expect(map.size).toBeGreaterThan(0);
    });
});

describe("buildRecipeCatalog", () => {
    const JOBS = [
        { id: 11, name: "Forgeron" },
        { id: 15, name: "Cordonnier" },
    ];
    const SKILLS = [
        { id: 20, name: "Forge d'épées", parent_job_id: 11 },
        { id: 41, name: "Cordonnerie", parent_job_id: 15 },
    ];
    const RECIPES = [
        {
            result_id: 44,
            result_name: "Épée de Boisaille",
            result_level: 7,
            job_id: 11,
            skill_id: 20,
            ingredients: [{ id: 16512, name: "Bois", quantity: 3 }],
        },
        {
            result_id: 49,
            result_name: "Bottes",
            result_level: 15,
            job_id: null,
            skill_id: 41,
            ingredients: [{ id: 377, quantity: 2 }],
        },
        {
            result_id: 14160,
            result_name: "Amulette Rangleur",
            result_level: 196,
            job_id: 15,
            skill_id: 41,
            ingredients: [
                { id: 13917, quantity: 2 },
                { id: 13917, quantity: 1 },
                { id: 16512, quantity: 1 },
            ],
        },
        { result_id: 50, result_level: 1, job_id: 11, skill_id: 20, ingredients: [] },
    ];

    it("résout le métier et la compétence, y compris par le parent de la compétence", () => {
        const index = buildRecipeCatalog(RECIPES, JOBS, SKILLS);
        expect(index.get(44)).toMatchObject({
            jobId: 11,
            jobName: "Forgeron",
            resultName: "Épée de Boisaille",
            skillName: "Forge d'épées",
            resultLevel: 7,
            ingredients: [{ ankamaId: 16512, quantity: 3 }],
        });
        expect(index.get(49)).toMatchObject({
            jobId: 15,
            jobName: "Cordonnier",
            skillName: "Cordonnerie",
        });
        expect(index.has(50)).toBe(false);
    });

    it("tolère des datasets vides ou incomplets", () => {
        const index = buildRecipeCatalog(RECIPES.slice(0, 1), [], []);
        expect(index.get(44)?.jobId).toBe(11);
        expect(index.get(44)?.jobName).toBeNull();
    });

    it("indexe les recettes qui utilisent un ingrédient (quantités cumulées, métier)", () => {
        const index = buildRecipeCatalog(RECIPES, JOBS, SKILLS);
        const usage = buildRecipeUsageByIngredient(index.values());
        const entries = usage.get(13917);
        expect(entries).toHaveLength(1);
        expect(entries![0]).toMatchObject({
            resultId: 14160,
            resultName: "Amulette Rangleur",
            resultLevel: 196,
            jobName: "Cordonnier",
            quantityUsed: 3,
        });
        expect(entries![0].ingredients).toHaveLength(3);
        expect(usage.get(16512)?.map((entry) => entry.resultId)).toEqual([44, 14160]);
    });
});

describe("formatNpcShopBuyCriterion", () => {
    it("traduit les critères lisibles et masque les critères techniques du client", () => {
        expect(formatNpcShopBuyCriterion("(Sc=703&0f=626)")).toBeNull();
        expect(formatNpcShopBuyCriterion("(Ps=1)")).toBe("Alignement : Bontarien");
        expect(formatNpcShopBuyCriterion("(Ps=2&Ps=0)")).toBe("Alignement : Brâkmarien · Alignement : Neutre");
        expect(formatNpcShopBuyCriterion(null)).toBeNull();
        expect(formatNpcShopBuyCriterion("  ")).toBeNull();
        expect(formatNpcShopBuyCriterion("Achat libre")).toBe("Achat libre");
    });
});

describe("buildNpcShopIndex", () => {
    it("normalise les échanges PNJ sans transformer les coordonnées nulles en 0", () => {
        const index = buildNpcShopIndex([
            {
                npc_id: 2002,
                npc_name: "Ness Gessé",
                map_id: 108789760,
                x: null,
                y: null,
                price: 4,
                token_id: 11196,
                token_quantity: 4,
                buy_criterion: "Qf=1324",
                items: [{ id: 13917, quantity: 1 }],
            },
            { npc_id: 2002, npc_name: "Ness Gessé", item_id: 13934, x: -67, y: -75, price: 0 },
            { npc_id: "bad" },
            null,
        ]);
        const shops = index.get(13917);
        expect(shops).toHaveLength(1);
        expect(shops![0]).toMatchObject({
            npcId: 2002,
            npcName: "Ness Gessé",
            mapId: 108789760,
            x: null,
            y: null,
            price: 4,
            tokenItemId: 11196,
            tokenQuantity: 4,
            buyCriterion: "Qf=1324",
            items: [{ ankamaId: 13917, quantity: 1 }],
        });
        expect(index.get(13934)?.[0]).toMatchObject({ x: -67, y: -75, tokenItemId: null });
    });
});

describe("collectGuildArtisans", () => {
    const PROFILES = [
        {
            id: "p1",
            pseudoDofus: "Alice",
            classe: "iop",
            metiers: ["forgeron"],
            user: { name: "alice-dc", image: null },
        },
        {
            id: "p2",
            pseudoDofus: null,
            classe: "cra",
            metiers: [{ name: "Forgeron 200", level: 180 }],
            user: { name: "Bob", image: "https://cdn.example/bob.png" },
        },
        {
            id: "p3",
            pseudoDofus: "Chloé",
            classe: null,
            metiers: [{ id: "tailleur", level: 200 }],
            user: null,
        },
        {
            id: "p4",
            pseudoDofus: "Désinscrit",
            classe: null,
            metiers: [{ name: "Forgeron", level: 0 }],
            user: null,
        },
    ];

    it("trie les artisans par niveau puis nom et respecte le niveau requis", () => {
        expect(metierLevelForArtisan(PROFILES[0].metiers, "Forgeron")).toBe(200);
        expect(metierLevelForArtisan(PROFILES[2].metiers, "Forgeron")).toBe(0);
        expect(metierLevelForArtisan(PROFILES[3].metiers, "Forgeron")).toBe(0);
        const rows = collectGuildArtisans(PROFILES, "Épée", {});
        expect(rows).toEqual([]);
        const artisans = collectGuildArtisans(PROFILES, "forgeron");
        expect(artisans.map((row) => row.name)).toEqual(["Alice", "Bob"]);
        expect(artisans[0].level).toBe(200);
        expect(artisans[1]).toMatchObject({
            name: "Bob",
            level: 180,
            avatar: "https://cdn.example/bob.png",
        });
        expect(collectGuildArtisans(PROFILES, "Forgeron", { requiredLevel: 200 })).toHaveLength(1);
        expect(collectGuildArtisans(PROFILES, "Forgeron", { limit: 1 })).toHaveLength(1);
    });
});

describe("fiche objet — câblage UI et action", () => {
    it("expose les sections quêtes, métier/artisans et achat PNJ", () => {
        const action = readFileSync(
            path.join(process.cwd(), "src/server/actions/encyclopedia-actions.ts"),
            "utf8",
        );
        expect(action).toContain("getItemQuestRewards");
        expect(action).toContain("getRecipeCatalogEntry");
        expect(action).toContain("getRecipeCatalogIndex");
        expect(action).toContain("buildRecipeUsageByIngredient");
        expect(action).toContain("listGuildArtisansForMetier");
        expect(action).toContain("npcShops");
        expect(action).toContain("questRewards");

        const ui = readFileSync(
            path.join(process.cwd(), "src/components/ressources/EncyclopediaItemDetail.tsx"),
            "utf8",
        );
        expect(ui).toContain("Récompense de quête");
        expect(ui).toContain("Artisans disponibles en guilde");
        expect(ui).toContain("Achat / Échange à un PNJ");
        expect(ui).toContain("jobIconUrl");
        expect(ui).toContain("Utilisation — recettes");
        expect(ui).toContain("buildEncyclopediaDetailTabs");
        expect(ui).not.toContain("Aucune recette de fabrication pour cet objet.");
        expect(ui).toContain("quest.steps");
        expect(ui).toContain("QuestObjectiveRow");
        expect(ui).toContain("RewardRatioChip");
        expect(ui).toContain("CopyNpcPositionButton");

        const page = readFileSync(
            path.join(
                process.cwd(),
                "src/app/dashboard/[guildId]/ressources/encyclopedie/[ankamaId]/page.tsx",
            ),
            "utf8",
        );
        expect(page).toContain("<EncyclopediaItemDetail guildId={guildId} detail={result.data} />");
        expect(page).not.toContain("DETAIL_TABS");

        const serviceForm = readFileSync(
            path.join(
                process.cwd(),
                "src/app/dashboard/[guildId]/services/_components/service-form.tsx",
            ),
            "utf8",
        );
        expect(serviceForm).toContain("GuildArtisansInline");
    });
});
