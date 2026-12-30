import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildEncyclopediaDetailTabs } from "@/lib/ressources/encyclopedia-detail-tabs";

describe("buildEncyclopediaDetailTabs — fiche objet Encyclopédie", () => {
    it("ressource ingrédient sans recette propre : Obtention + Utilisée dans (30), jamais Fabrication vide", () => {
        const tabs = buildEncyclopediaDetailTabs({ hasRecipe: false, usageCount: 30, npcShopCount: 1 });
        expect(tabs).toEqual([
            { key: "obtention", label: "Obtention" },
            { key: "usage", label: "Utilisée dans (30)" },
            { key: "npc", label: "Achat / Échange PNJ" },
        ]);
        expect(tabs.some((tab) => tab.key === "recipe")).toBe(false);
    });

    it("objet fabricable, utilisé comme ingrédient et vendu par un PNJ : les quatre onglets nommés clairement", () => {
        const tabs = buildEncyclopediaDetailTabs({ hasRecipe: true, usageCount: 2, npcShopCount: 3 });
        expect(tabs.map((tab) => tab.key)).toEqual(["obtention", "recipe", "usage", "npc"]);
        expect(tabs.find((tab) => tab.key === "recipe")?.label).toBe("Fabrication");
        expect(tabs.find((tab) => tab.key === "usage")?.label).toBe("Utilisée dans (2)");
    });

    it("objet ni fabricable, ni ingrédient, ni vendu par un PNJ : Obtention seule (aucun onglet vide)", () => {
        const tabs = buildEncyclopediaDetailTabs({ hasRecipe: false, usageCount: 0, npcShopCount: 0 });
        expect(tabs).toEqual([{ key: "obtention", label: "Obtention" }]);
    });

    it("borne les compteurs négatifs/non numériques sans inventer d'onglet", () => {
        const tabs = buildEncyclopediaDetailTabs({ hasRecipe: false, usageCount: -4, npcShopCount: Number.NaN });
        expect(tabs).toEqual([{ key: "obtention", label: "Obtention" }]);
    });
});

describe("fiche objet — libellés honnêtes (prix, catégorie)", () => {
    const ui = readFileSync("src/components/ressources/EncyclopediaItemDetail.tsx", "utf8");

    it("affiche « Prix de base » (valeur client) et jamais « Prix PNJ »", () => {
        expect(ui).toContain("Prix de base");
        expect(ui).not.toContain("Prix PNJ");
        expect(ui).toContain("ce n'est pas un prix de vente auprès d'un PNJ");
    });

    it("traduit la catégorie (equipment → Équipements) au lieu d'afficher l'enum brut", () => {
        expect(ui).toContain("ENCYCLOPEDIA_CATEGORY_LABELS");
    });
});
