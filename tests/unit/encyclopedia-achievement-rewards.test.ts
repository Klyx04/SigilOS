/**
 * Encyclopédie — récompenses de succès par objet : index inverse pur + câblage UI.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildAchievementRewardsByItem } from "@/lib/encyclopedia-achievement-rewards";

const ACHIEVEMENTS = [
    {
        id: 928,
        name: "Donjons à l'ancienne",
        description: "Terminer les quêtes suivantes.",
        icon_id: 203,
        category_name: "Île de Frigost",
        points: 10,
        level: 200,
        objective_ids: [2784, 2785],
    },
    { id: 937, name: "Sans récompense d'objet", icon_id: 204, points: 5, objective_ids: [] },
];

const OBJECTIVES = [
    { id: 2784, achievement_id: 928, name: "Porte, Nileza, trésor", criterion: "(QF>1311,0)" },
    { id: 2785, achievement_id: 928, name: "Porte, Sylargh, trésor", criterion: "(QF>1312,0)" },
];

const REWARDS = [
    {
        id: 1838,
        achievement_id: 928,
        items_reward: [13917, 13934],
        items_quantity_reward: [1, 2],
        experience_ratio: 0,
        kamas_ratio: 0,
    },
    { id: 3583, achievement_id: 928, items_reward: [], experience_ratio: 0.1, kamas_ratio: 0 },
    { id: 5190, achievement_id: 928, items_reward: [], experience_ratio: 0, kamas_ratio: 1, guild_points: 5 },
    {
        id: 1,
        achievement_id: 937,
        items_reward: [999999],
        items_quantity_reward: [1],
        experience_ratio: 0,
        kamas_ratio: 0,
    },
];

describe("buildAchievementRewardsByItem", () => {
    it("indexe les succès par objet récompensé avec objectifs et récompenses agrégées", () => {
        const map = buildAchievementRewardsByItem(ACHIEVEMENTS, OBJECTIVES, REWARDS);
        const rewards = map.get(13917);
        expect(rewards).toHaveLength(1);
        expect(rewards![0]).toMatchObject({
            achievementId: 928,
            name: "Donjons à l'ancienne",
            iconId: 203,
            categoryName: "Île de Frigost",
            points: 10,
            level: 200,
            xpRatio: 0.1,
            kamasRatio: 1,
            guildPoints: 5,
        });
        expect(rewards![0].objectives.map((o) => o.name)).toEqual([
            "Porte, Nileza, trésor",
            "Porte, Sylargh, trésor",
        ]);
        expect(rewards![0].items).toEqual([
            { ankamaId: 13917, quantity: 1 },
            { ankamaId: 13934, quantity: 2 },
        ]);
        expect(map.get(13934)?.[0].achievementId).toBe(928);
        expect(map.get(999999)?.[0].achievementId).toBe(937);
    });

    it("résout les jetons [challenge,id] des descriptions avec le dataset challenges", () => {
        const achievements = [
            {
                id: 1472,
                name: "Larve de Koutoulou (Prudent)",
                description: "Vaincre la Larve de Koutoulou dans son donjon en validant le challenge [challenge, 361].",
                icon_id: 325,
                category_name: "Niveaux 191 à 200",
                points: 10,
                level: 200,
                objective_ids: [4564],
            },
        ];
        const objectives = [{ id: 4564, achievement_id: 1472, name: "Larve de Koutoulou", criterion: "(EH>361,0)", order: 0 }];
        const rewards = [
            {
                id: 2273,
                achievement_id: 1472,
                items_reward: [17989],
                items_quantity_reward: [2],
                experience_ratio: 4,
                kamas_ratio: 1,
            },
        ];
        const resolved = buildAchievementRewardsByItem(achievements, objectives, rewards, [{ id: 361, name: "Prudent" }]);
        expect(resolved.get(17989)?.[0].description).toBe(
            "Vaincre la Larve de Koutoulou dans son donjon en validant le challenge Prudent.",
        );
        const fallback = buildAchievementRewardsByItem(achievements, objectives, rewards);
        expect(fallback.get(17989)?.[0].description).toBe(
            "Vaincre la Larve de Koutoulou dans son donjon en validant le challenge requis.",
        );
    });

    it("ignore les lignes corrompues et les succès sans récompense d'objet", () => {
        const map = buildAchievementRewardsByItem(
            [...ACHIEVEMENTS, null, { id: "x" }],
            [...OBJECTIVES, { id: 1, achievement_id: 928 }],
            [...REWARDS, { achievement_id: 928, items_reward: ["bad"] }],
        );
        expect(map.get(13917)).toHaveLength(1);
        expect(map.size).toBeGreaterThan(0);
    });
});

describe("fiche objet — section Récompense de succès", () => {
    it("l'action et l'UI exposent les récompenses de succès avec icônes", () => {
        const action = readFileSync(path.join(process.cwd(), "src/server/actions/encyclopedia-actions.ts"), "utf8");
        expect(action).toContain("getItemAchievementRewards");
        expect(action).toContain("achievementRewards");
        expect(action).toContain("/api/assets-dofus/achievements/");
        const ui = readFileSync(
            path.join(process.cwd(), "src/components/ressources/EncyclopediaItemDetail.tsx"),
            "utf8",
        );
        expect(ui).toContain("Récompense de succès");
        expect(ui).toContain("da-encyclo-source");
        expect(ui).toContain("achievementRewards");
    });
});
