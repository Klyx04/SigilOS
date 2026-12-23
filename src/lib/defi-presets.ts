import { defiCriteriaSchema, type DefiCriteria } from "@/lib/defi-criteria";

/**
 * Presets de l'éditeur de défis PvM : les idées demandées par le staff
 * (One-Turn T1, Speedrun, No-Meta, Mono-Classe…) préremplissent les critères
 * structurés + les textes. Le staff garde la main sur chaque champ : rien
 * n'est imposé, le preset n'est qu'un point de départ.
 */
export type DefiPreset = {
    id: string;
    label: string;
    hint: string;
    suggestedName: string;
    suggestedDescription: string;
    /** Partiel : fusionné avec les critères vides puis validé par le schéma borné. */
    criteria: Partial<DefiCriteria>;
};

export const DEFI_PRESETS: DefiPreset[] = [
    {
        id: "one_turn_t1",
        label: "One-Turn / Blitz T1",
        hint: "Vaincre le donjon en un seul tour, boss compris.",
        suggestedName: "One-Turn T1",
        suggestedDescription: "Vaincre le donjon en 1 tour (T1), salles et boss compris.",
        criteria: { targetType: "DUNGEON", maxTurns: 1, turnsScope: "DUNGEON" },
    },
    {
        id: "boss_rush",
        label: "Speedrun / Boss Rush",
        hint: "Enchaîner plusieurs donjons ou boss le plus vite possible.",
        suggestedName: "Boss Rush",
        suggestedDescription: "Enchaîner les donjons ou boss dans le temps imparti.",
        criteria: { targetType: "MULTI_DUNGEON" },
    },
    {
        id: "no_meta",
        label: "No-Meta",
        hint: "Compositions hors méta, classes interdites à la demande.",
        suggestedName: "No-Meta",
        suggestedDescription: "Défi sans composition méta : privilégie les classes et éléments peu joués.",
        criteria: { conditionsText: "Aucune classe de la méta actuelle n'est autorisée (préciser la liste)." },
    },
    {
        id: "mono_classe",
        label: "Mono-Classe",
        hint: "Toute l'équipe joue la même classe.",
        suggestedName: "Mono-Classe",
        suggestedDescription: "Toute l'équipe joue une seule et même classe.",
        criteria: { monoClass: true },
    },
    {
        id: "cap_niveau",
        label: "Cap de niveau",
        hint: "Niveau maximum imposé pour tout le groupe.",
        suggestedName: "Cap de niveau",
        suggestedDescription: "Vaincre le donjon avec un niveau maximum imposé.",
        criteria: { maxLevel: 100 },
    },
    {
        id: "no_stuff",
        label: "No-Stuff / Low-Cost",
        hint: "Stuff imposé, minimal ou budgété.",
        suggestedName: "No-Stuff",
        suggestedDescription: "Vaincre sans stuff ou avec un stuff imposé / low-cost.",
        criteria: { recommendedStuff: "Stuff imposé ou low-cost à préciser ici." },
    },
    {
        id: "pacifiste",
        label: "Pacifiste",
        hint: "Aucun monstre tué hors objectif.",
        suggestedName: "Pacifiste",
        suggestedDescription: "Traverser le donjon sans tuer de monstre inutile.",
        criteria: { conditionsText: "Aucun monstre ne doit être tué en dehors des objectifs obligatoires." },
    },
    {
        id: "roulette_challenges",
        label: "Roulette des challenges",
        hint: "Un challenge tiré au hasard par le staff.",
        suggestedName: "Roulette des challenges",
        suggestedDescription: "Réaliser le donjon avec le challenge tiré au hasard.",
        criteria: { conditionsText: "Challenge imposé par tirage au sort (à préciser avant le départ)." },
    },
    {
        id: "grand_chelem",
        label: "Grand Chelem",
        hint: "Valider tous les succès d'un donjon ou d'une série.",
        suggestedName: "Grand Chelem",
        suggestedDescription: "Valider l'ensemble des succès visés en une seule sortie.",
        criteria: { targetType: "MULTI_DUNGEON", conditionsText: "Tous les succès listés doivent être validés." },
    },
    {
        id: "delock_unique",
        label: "Délock Unique",
        hint: "Un seul personnage délocke le donjon.",
        suggestedName: "Délock Unique",
        suggestedDescription: "Un seul membre délocke l'accès, les autres suivent.",
        criteria: { conditionsText: "Un seul personnage délocke le donjon ; les autres ne doivent pas avoir la clé." },
    },
    {
        id: "ordre_inverse",
        label: "Ordre Inversé",
        hint: "Salles ou boss dans l'ordre inverse.",
        suggestedName: "Ordre Inversé",
        suggestedDescription: "Nettoyer les salles ou les boss dans l'ordre inversé.",
        criteria: { conditionsText: "Respecter l'ordre inversé des salles / boss." },
    },
    {
        id: "duo_improbable",
        label: "Duo Improbable",
        hint: "Deux joueurs seulement, composition inhabituelle.",
        suggestedName: "Duo Improbable",
        suggestedDescription: "Vaincre le donjon à deux, avec une composition inhabituelle.",
        criteria: { groupSizeMin: 2, groupSizeMax: 2, conditionsText: "Deux joueurs uniquement." },
    },
    {
        id: "escorte",
        label: "Escorte",
        hint: "Protéger un membre escorte jusqu'au boss.",
        suggestedName: "Escorte",
        suggestedDescription: "Escorter un membre désigné jusqu'au boss sans qu'il meure.",
        criteria: { groupSizeMin: 2, groupSizeMax: 8, conditionsText: "Le membre escorte ne doit pas tomber." },
    },
    {
        id: "escalade_butin",
        label: "Escalade de Butin",
        hint: "Butin croissant ou groupe complet.",
        suggestedName: "Escalade de Butin",
        suggestedDescription: "Maximiser le butin sur une série de donjons.",
        criteria: { targetType: "MULTI_DUNGEON", conditionsText: "Le butin récolté doit croître à chaque donjon." },
    },
    {
        id: "relais_guilde",
        label: "Relais de Guilde",
        hint: "Plusieurs équipes se relaient sur le défi.",
        suggestedName: "Relais de Guilde",
        suggestedDescription: "Plusieurs équipes de la guilde se relaient pour boucler le défi.",
        criteria: { conditionsText: "Chaque équipe relayée doit atteindre un jalon défini." },
    },
    {
        id: "groupe_8_thl",
        label: "Groupe 8 — Zone 200 / THL",
        hint: "Sortie complète de 8 joueurs en contenu 200.",
        suggestedName: "Groupe 8 — THL",
        suggestedDescription: "Sortie en groupe de 8 sur du contenu niveau 200.",
        criteria: { targetType: "FREE", groupSizeMin: 8, groupSizeMax: 8, maxLevel: 200 },
    },
];

/** Applique un preset sur des critères existants : les champs du preset écrasent les autres. */
export function applyDefiPreset(current: unknown, preset: DefiPreset): DefiCriteria {
    const base = defiCriteriaSchema.safeParse(current ?? {});
    const merged = {
        ...(base.success ? base.data : defiCriteriaSchema.parse({})),
        ...preset.criteria,
    };
    const parsed = defiCriteriaSchema.safeParse(merged);
    if (parsed.success) return parsed.data;
    // Un preset qui violerait une règle (ex. composition > groupe) retombe sur le
    // preset seul, validé avec les valeurs par défaut.
    return defiCriteriaSchema.parse(preset.criteria);
}
