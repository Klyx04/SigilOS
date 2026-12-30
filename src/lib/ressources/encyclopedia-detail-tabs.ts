/**
 * Onglets de la fiche objet Encyclopédie — règle pure (aucun IO).
 *
 * Objectif : ne montrer que les onglets qui ont du contenu, avec des libellés qui ne
 * mélangent plus « recette de fabrication » (comment fabriquer CET objet) et « recettes qui
 * l'utilisent » (dans quelles recettes CET objet entre comme ingrédient).
 *   - « Fabrication » n'apparaît que si l'objet a une recette (`detail.recipe`) ;
 *   - « Utilisée dans (N) » n'apparaît que si l'objet est ingrédient dans ≥ 1 recette ;
 *   - « Achat / Échange PNJ » n'apparaît que si l'objet est proposé par ≥ 1 PNJ ;
 *   - « Obtention » reste toujours présente (drops / succès / quêtes, ou message vide).
 */

export type EncyclopediaDetailTabKey = "obtention" | "recipe" | "usage" | "npc";

export interface EncyclopediaDetailTab {
    key: EncyclopediaDetailTabKey;
    label: string;
}

export interface EncyclopediaDetailTabsInput {
    hasRecipe: boolean;
    usageCount: number;
    npcShopCount: number;
}

export function buildEncyclopediaDetailTabs(input: EncyclopediaDetailTabsInput): EncyclopediaDetailTab[] {
    const usageCount = Math.max(0, Math.trunc(Number(input.usageCount) || 0));
    const npcShopCount = Math.max(0, Math.trunc(Number(input.npcShopCount) || 0));
    const tabs: EncyclopediaDetailTab[] = [{ key: "obtention", label: "Obtention" }];
    if (input.hasRecipe) tabs.push({ key: "recipe", label: "Fabrication" });
    if (usageCount > 0) tabs.push({ key: "usage", label: `Utilisée dans (${usageCount})` });
    if (npcShopCount > 0) tabs.push({ key: "npc", label: "Achat / Échange PNJ" });
    return tabs;
}
