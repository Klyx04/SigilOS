/**
 * Tableau PWR (24 runes) pour le guide de forgemagie et l'outil client de
 * recherche / calcul puits & overmax.
 *
 * ⚠️ Les **poids** ne sont pas dupliqués ici : ils viennent de la source unique
 * `FM_EFFECT_UNIT_WEIGHTS` (`src/lib/market/fm-weights.ts`). Les libellés FR/EN
 * restent verrouillés sur les guides par `tests/unit/guides-mini-tools-lot7.test.ts`
 * et la parité avec `FM_EFFECTS` par `tests/unit/market-fm-parity.test.ts`.
 */
import { FM_EFFECT_UNIT_WEIGHTS, type FmEffectKey } from "@/lib/market/fm-weights";

export type RunePwrFamily = "major" | "offense" | "defense" | "utility" | "characteristics";

export type RunePwrRowId =
    | "ga-pa"
    | "ga-pm"
    | "po"
    | "invocations"
    | "dommages-fixes"
    | "dommages-pourcent"
    | "resistance-distance-melee"
    | "soins"
    | "crit"
    | "retrait-pa-pm"
    | "esquive-pa-pm"
    | "resistances-elementaires"
    | "dommages-elementaires"
    | "renvoi-dommages"
    | "arme-de-chasse"
    | "fuite-tacle"
    | "sagesse"
    | "prospection"
    | "puissance"
    | "resistances-fixes"
    | "force-intelligence-chance-agilite"
    | "vitalite"
    | "pods"
    | "initiative";

export interface RunePwrText {
    name: string;
    simple: string;
    pa: string;
    ra: string;
    overMax: string;
}

export interface RunePwrRow {
    id: RunePwrRowId;
    family: RunePwrFamily;
    /** Poids PWR par unité de statistique (règle des 101 PWR pour l'overmax). */
    weightPerPoint: number;
    fr: RunePwrText;
    en: RunePwrText;
}

export const RUNE_PWR_FAMILIES: readonly RunePwrFamily[] = ["major", "offense", "defense", "utility", "characteristics"];

/** Clés FM couvertes par chaque ligne groupée du tableau PWR (parité testée). */
export const RUNE_PWR_FM_KEYS: Record<RunePwrRowId, readonly FmEffectKey[]> = {
    "ga-pa": ["actionPoints"],
    "ga-pm": ["movementPoints"],
    po: ["range"],
    invocations: ["summons"],
    "dommages-fixes": ["damage"],
    "dommages-pourcent": [
        "weaponDamagePercent",
        "spellDamagePercent",
        "meleeDamagePercent",
        "rangedDamagePercent",
    ],
    "resistance-distance-melee": ["meleeResistancePercent", "rangedResistancePercent"],
    soins: ["heals"],
    crit: ["criticalHits"],
    "retrait-pa-pm": ["apReduction", "mpReduction"],
    "esquive-pa-pm": ["apDodge", "mpDodge"],
    "resistances-elementaires": [
        "neutralResistancePercent",
        "earthResistancePercent",
        "fireResistancePercent",
        "waterResistancePercent",
        "airResistancePercent",
    ],
    "dommages-elementaires": [
        "neutralDamage",
        "earthDamage",
        "fireDamage",
        "waterDamage",
        "airDamage",
        "criticalDamage",
        "pushbackDamage",
        "trapDamage",
    ],
    "renvoi-dommages": ["reflectDamage"],
    "arme-de-chasse": ["huntingWeapon"],
    "fuite-tacle": ["dodge", "tackle"],
    sagesse: ["wisdom"],
    prospection: ["prospecting"],
    puissance: ["power", "trapPower"],
    "resistances-fixes": [
        "neutralResistance",
        "earthResistance",
        "fireResistance",
        "waterResistance",
        "airResistance",
        "criticalResistance",
        "pushbackResistance",
    ],
    "force-intelligence-chance-agilite": ["strength", "intelligence", "chance", "agility"],
    vitalite: ["vitality"],
    pods: ["pods"],
    initiative: ["initiative"],
};

const RUNE_PWR_ROWS_BASE: readonly Omit<RunePwrRow, "weightPerPoint">[] = [
    {
        id: "ga-pa",
        family: "major",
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
        fr: {
            name: "Pods",
            simple: "+10 Pod (1)",
            pa: "+30 Pod (3)",
            ra: "+100 Pod (10)",
            overMax: "+1010 Pods (101 PWR)",
        },
        en: {
            name: "Pods",
            simple: "+10 Pod (1)",
            pa: "+30 Pod (3)",
            ra: "+100 Pod (10)",
            overMax: "+1010 Pods (101 PWR)",
        },
    },
    {
        id: "initiative",
        family: "utility",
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

export const RUNE_PWR_ROWS: readonly RunePwrRow[] = RUNE_PWR_ROWS_BASE.map((row) => {
    const weights = RUNE_PWR_FM_KEYS[row.id].map((key) => FM_EFFECT_UNIT_WEIGHTS[key]);
    const unique = [...new Set(weights)];
    if (unique.length !== 1) {
        throw new Error(`Poids FM divergents pour la ligne PWR ${row.id}`);
    }
    return { ...row, weightPerPoint: unique[0] };
});
