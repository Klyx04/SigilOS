/**
 * Constantes d'élevage partagées entre le Studio (/elevage) et les tests.
 *
 * Source de vérité : `src/content/guides/guide-elevage-enclos-guilde-dofus.ts`
 * (barème des Génétons par génération et XP mangeoire par tier de carburant).
 */
export const MOUNT_GENETON_REWARDS: Readonly<Record<number, number>> = {
    1: 2,
    2: 4,
    3: 8,
    4: 16,
    5: 30,
    6: 60,
    7: 120,
    8: 240,
    9: 500,
    // Aucune génération 11 dans Dofus 3 : une monture Gen 10 ne produit pas de Généton de génération.
    10: 0,
};

/** XP gagnée en mangeoire toutes les 10 s, par tier de carburant (Tier 4 = 40 XP / 10 s). */
export const MOUNT_XP_PER_10S_BY_TIER: Readonly<Record<1 | 2 | 3 | 4, number>> = {
    1: 10,
    2: 20,
    3: 30,
    4: 40,
};
