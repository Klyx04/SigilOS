/**
 * Source de vérité du tableau PWR (24 runes) pour le guide de forgemagie
 * et pour l'outil client de recherche / calcul puits & overmax.
 * Verrouillé sur les tableaux FR et EN des guides par tests/unit/guides-mini-tools-lot7.test.ts.
 */

export type RunePwrFamily = "major" | "offense" | "defense" | "utility" | "characteristics";

export interface RunePwrText {
    name: string;
    simple: string;
    pa: string;
    ra: string;
    overMax: string;
}

export interface RunePwrRow {
    id: string;
    family: RunePwrFamily;
    /** Poids PWR par unité de statistique (règle des 101 PWR pour l'overmax). */
    weightPerPoint: number;
    fr: RunePwrText;
    en: RunePwrText;
}

export const RUNE_PWR_FAMILIES: readonly RunePwrFamily[] = ["major", "offense", "defense", "utility", "characteristics"];

export const RUNE_PWR_ROWS: readonly RunePwrRow[] = [
    {
        id: "ga-pa",
        family: "major",
        weightPerPoint: 100,
        fr: {
            name: "Point d'Action (Ga PA)",
            simple: "+1 PA (100)",
            pa: "-",
            ra: "-",
            overMax: "+1 PA (100 PWR)",
        },
        en: {
            name: "Action Point (Ga PA)",
            simple: "+1 AP (100)",
            pa: "-",
            ra: "-",
            overMax: "+1 AP (100 PWR)",
        },
    },
    {
        id: "ga-pm",
        family: "major",
        weightPerPoint: 90,
        fr: {
            name: "Point de Mouvement (Ga PM)",
            simple: "+1 PM (90)",
            pa: "-",
            ra: "-",
            overMax: "+1 PM (90 PWR)",
        },
        en: {
            name: "Movement Point (Ga PME)",
            simple: "+1 MP (90)",
            pa: "-",
            ra: "-",
            overMax: "+1 MP (90 PWR)",
        },
    },
    {
        id: "po",
        family: "major",
        weightPerPoint: 51,
        fr: {
            name: "Portée (PO)",
            simple: "+1 PO (51)",
            pa: "-",
            ra: "-",
            overMax: "+1 PO (51 PWR)",
        },
        en: {
            name: "Range (PO)",
            simple: "+1 Range (51)",
            pa: "-",
            ra: "-",
            overMax: "+1 Range (51 PWR)",
        },
    },
    {
        id: "invocations",
        family: "major",
        weightPerPoint: 30,
        fr: {
            name: "Invocations",
            simple: "+1 Invo (30)",
            pa: "-",
            ra: "-",
            overMax: "+3 Invo (90 PWR)",
        },
        en: {
            name: "Summons",
            simple: "+1 Invo (30)",
            pa: "-",
            ra: "-",
            overMax: "+3 Invo (90 PWR)",
        },
    },
    {
        id: "dommages-fixes",
        family: "offense",
        weightPerPoint: 20,
        fr: {
            name: "Dommages Fixes",
            simple: "+1 Do (20)",
            pa: "-",
            ra: "-",
            overMax: "+5 Do (100 PWR)",
        },
        en: {
            name: "Flat Damage",
            simple: "+1 Do (20)",
            pa: "-",
            ra: "-",
            overMax: "+5 Do (100 PWR)",
        },
    },
    {
        id: "dommages-pourcent",
        family: "offense",
        weightPerPoint: 15,
        fr: {
            name: "% Dommages Sorts, Armes, Distance, Mêlée",
            simple: "+1% Do (15)",
            pa: "-",
            ra: "-",
            overMax: "+6% Do (90 PWR)",
        },
        en: {
            name: "% Spell, Weapon, Ranged, Melee Damage",
            simple: "+1% Do (15)",
            pa: "-",
            ra: "-",
            overMax: "+6% Do (90 PWR)",
        },
    },
    {
        id: "resistance-distance-melee",
        family: "defense",
        weightPerPoint: 15,
        fr: {
            name: "% Résistance Distance, Mêlée",
            simple: "+1% Ré (15)",
            pa: "-",
            ra: "-",
            overMax: "+6% Ré (90 PWR)",
        },
        en: {
            name: "% Ranged, Melee Resistance",
            simple: "+1% Res (15)",
            pa: "-",
            ra: "-",
            overMax: "+6% Res (90 PWR)",
        },
    },
    {
        id: "soins",
        family: "utility",
        weightPerPoint: 10,
        fr: {
            name: "Soins",
            simple: "+1 Soin (10)",
            pa: "+3 Soin (30)",
            ra: "-",
            overMax: "+10 Soin (100 PWR)",
        },
        en: {
            name: "Heals",
            simple: "+1 Heal (10)",
            pa: "+3 Heal (30)",
            ra: "-",
            overMax: "+10 Heal (100 PWR)",
        },
    },
    {
        id: "crit",
        family: "offense",
        weightPerPoint: 10,
        fr: {
            name: "% Coup Critique",
            simple: "+1% Cri (10)",
            pa: "-",
            ra: "-",
            overMax: "+10% Cri (100 PWR)",
        },
        en: {
            name: "% Critical Hit",
            simple: "+1% Crit (10)",
            pa: "-",
            ra: "-",
            overMax: "+10% Crit (100 PWR)",
        },
    },
    {
        id: "retrait-pa-pm",
        family: "offense",
        weightPerPoint: 7,
        fr: {
            name: "Retrait PA & Retrait PM",
            simple: "+1 Ret (7)",
            pa: "+3 Ret (21)",
            ra: "-",
            overMax: "+14 Ret (98 PWR)",
        },
        en: {
            name: "AP & MP Reduction",
            simple: "+1 Red (7)",
            pa: "+3 Red (21)",
            ra: "-",
            overMax: "+14 Red (98 PWR)",
        },
    },
    {
        id: "esquive-pa-pm",
        family: "defense",
        weightPerPoint: 7,
        fr: {
            name: "Esquive PA & Esquive PM",
            simple: "+1 Esq (7)",
            pa: "+3 Esq (21)",
            ra: "-",
            overMax: "+14 Esq (98 PWR)",
        },
        en: {
            name: "AP & MP Parry",
            simple: "+1 Parry (7)",
            pa: "+3 Parry (21)",
            ra: "-",
            overMax: "+14 Parry (98 PWR)",
        },
    },
    {
        id: "resistances-elementaires",
        family: "defense",
        weightPerPoint: 6,
        fr: {
            name: "% Résistances Élémentaires",
            simple: "+1% Ré (6)",
            pa: "-",
            ra: "-",
            overMax: "+16% Ré (96 PWR)",
        },
        en: {
            name: "% Elemental Resistances",
            simple: "+1% Res (6)",
            pa: "-",
            ra: "-",
            overMax: "+16% Res (96 PWR)",
        },
    },
    {
        id: "dommages-elementaires",
        family: "offense",
        weightPerPoint: 5,
        fr: {
            name: "Dommages Élémentaires, Do Crit, Do Pou",
            simple: "+1 Do (5)",
            pa: "+3 Do (15)",
            ra: "-",
            overMax: "+20 Do (100 PWR)",
        },
        en: {
            name: "Elemental, Crit, Pushback Damage",
            simple: "+1 Do (5)",
            pa: "+3 Do (15)",
            ra: "-",
            overMax: "+20 Do (100 PWR)",
        },
    },
    {
        id: "renvoi-dommages",
        family: "offense",
        weightPerPoint: 5,
        fr: {
            name: "Renvoi de Dommages",
            simple: "+1 Renv (5)",
            pa: "-",
            ra: "-",
            overMax: "+20 Renv (100 PWR)",
        },
        en: {
            name: "Reflected Damage",
            simple: "+1 Refl (5)",
            pa: "-",
            ra: "-",
            overMax: "+20 Refl (100 PWR)",
        },
    },
    {
        id: "arme-de-chasse",
        family: "utility",
        weightPerPoint: 5,
        fr: {
            name: "Arme de Chasse",
            simple: "+1 Chasse (5)",
            pa: "-",
            ra: "-",
            overMax: "+1 Chasse (5 PWR)",
        },
        en: {
            name: "Hunting Weapon",
            simple: "+1 Hunt (5)",
            pa: "-",
            ra: "-",
            overMax: "+1 Hunt (5 PWR)",
        },
    },
    {
        id: "fuite-tacle",
        family: "utility",
        weightPerPoint: 4,
        fr: {
            name: "Fuite & Tacle",
            simple: "+1 (4)",
            pa: "+3 (12)",
            ra: "-",
            overMax: "+25 Fui/Tac (100 PWR)",
        },
        en: {
            name: "Dodge & Lock",
            simple: "+1 (4)",
            pa: "+3 (12)",
            ra: "-",
            overMax: "+25 Dodge/Lock (100 PWR)",
        },
    },
    {
        id: "sagesse",
        family: "utility",
        weightPerPoint: 3,
        fr: {
            name: "Sagesse",
            simple: "+1 Sa (3)",
            pa: "+3 Sa (9)",
            ra: "+10 Sa (30)",
            overMax: "+33 Sa (99 PWR)",
        },
        en: {
            name: "Wisdom",
            simple: "+1 Wis (3)",
            pa: "+3 Wis (9)",
            ra: "+10 Wis (30)",
            overMax: "+33 Wis (99 PWR)",
        },
    },
    {
        id: "prospection",
        family: "utility",
        weightPerPoint: 3,
        fr: {
            name: "Prospection",
            simple: "+1 PP (3)",
            pa: "+3 PP (9)",
            ra: "-",
            overMax: "+33 PP (99 PWR)",
        },
        en: {
            name: "Prospecting",
            simple: "+1 PP (3)",
            pa: "+3 PP (9)",
            ra: "-",
            overMax: "+33 PP (99 PWR)",
        },
    },
    {
        id: "puissance",
        family: "offense",
        weightPerPoint: 2,
        fr: {
            name: "Puissance & Puissance Pièges",
            simple: "+1 Pui (2)",
            pa: "+3 Pui (6)",
            ra: "+10 Pui (20)",
            overMax: "+50 Pui (100 PWR)",
        },
        en: {
            name: "Power & Trap Power",
            simple: "+1 Pwr (2)",
            pa: "+3 Pwr (6)",
            ra: "+10 Pwr (20)",
            overMax: "+50 Pwr (100 PWR)",
        },
    },
    {
        id: "resistances-fixes",
        family: "defense",
        weightPerPoint: 2,
        fr: {
            name: "Résistances Fixes, Ré Crit, Ré Poussée",
            simple: "+1 Ré (2)",
            pa: "+3 Ré (6)",
            ra: "-",
            overMax: "+50 Ré (100 PWR)",
        },
        en: {
            name: "Fixed, Crit, Pushback Resistances",
            simple: "+1 Res (2)",
            pa: "+3 Res (6)",
            ra: "-",
            overMax: "+50 Res (100 PWR)",
        },
    },
    {
        id: "force-intelligence-chance-agilite",
        family: "characteristics",
        weightPerPoint: 1,
        fr: {
            name: "Force, Intelligence, Chance, Agilité",
            simple: "+1 (1)",
            pa: "+3 (3)",
            ra: "+10 (10)",
            overMax: "+101 Stat (101 PWR)",
        },
        en: {
            name: "Strength, Intelligence, Chance, Agility",
            simple: "+1 (1)",
            pa: "+3 (3)",
            ra: "+10 (10)",
            overMax: "+101 Stat (101 PWR)",
        },
    },
    {
        id: "vitalite",
        family: "characteristics",
        weightPerPoint: 0.2,
        fr: {
            name: "Vitalité",
            simple: "+5 Vi (1)",
            pa: "+15 Vi (3)",
            ra: "+50 Vi (10)",
            overMax: "+505 Vi (101 PWR)",
        },
        en: {
            name: "Vitality",
            simple: "+5 Vit (1)",
            pa: "+15 Vit (3)",
            ra: "+50 Vit (10)",
            overMax: "+505 Vit (101 PWR)",
        },
    },
    {
        id: "pods",
        family: "utility",
        weightPerPoint: 0.25,
        fr: {
            name: "Pods",
            simple: "+10 Pod (2.5)",
            pa: "+30 Pod (7.5)",
            ra: "+100 Pod (25)",
            overMax: "+404 Pods (101 PWR)",
        },
        en: {
            name: "Pods",
            simple: "+10 Pod (2.5)",
            pa: "+30 Pod (7.5)",
            ra: "+100 Pod (25)",
            overMax: "+404 Pods (101 PWR)",
        },
    },
    {
        id: "initiative",
        family: "utility",
        weightPerPoint: 0.1,
        fr: {
            name: "Initiative",
            simple: "+10 Ini (1)",
            pa: "+30 Ini (3)",
            ra: "+100 Ini (10)",
            overMax: "+1010 Ini (101 PWR)",
        },
        en: {
            name: "Initiative",
            simple: "+10 Ini (1)",
            pa: "+30 Ini (3)",
            ra: "+100 Ini (10)",
            overMax: "+1010 Ini (101 PWR)",
        },
    },
];
