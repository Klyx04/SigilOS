/**
 * Module « Marché » — **poids unitaires FM** (source de vérité partagée).
 *
 * ⚠️ Fichier **PUR** et sans dépendance (`effects.ts`, Prisma, React) : importable
 * par le référentiel `fm-effects.ts` comme par le tableau PWR des guides
 * (`guide-rune-data.ts`) et leurs tests de parité.
 *
 * Chaque poids est la densité consommée **par point** de caractéristique
 * (Vitalité = 0,2 ; CC = 10…), sur le plafond FM de 101 points.
 */
export type FmEffectKey =
    | "actionPoints"
    | "movementPoints"
    | "range"
    | "summons"
    | "vitality"
    | "strength"
    | "intelligence"
    | "chance"
    | "agility"
    | "wisdom"
    | "power"
    | "initiative"
    | "pods"
    | "prospecting"
    | "criticalHits"
    | "heals"
    | "reflectDamage"
    | "tackle"
    | "dodge"
    | "apReduction"
    | "mpReduction"
    | "apDodge"
    | "mpDodge"
    | "damage"
    | "neutralDamage"
    | "earthDamage"
    | "fireDamage"
    | "waterDamage"
    | "airDamage"
    | "criticalDamage"
    | "pushbackDamage"
    | "trapDamage"
    | "weaponDamagePercent"
    | "spellDamagePercent"
    | "meleeDamagePercent"
    | "rangedDamagePercent"
    | "trapPower"
    | "neutralResistance"
    | "earthResistance"
    | "fireResistance"
    | "waterResistance"
    | "airResistance"
    | "criticalResistance"
    | "pushbackResistance"
    | "neutralResistancePercent"
    | "earthResistancePercent"
    | "fireResistancePercent"
    | "waterResistancePercent"
    | "airResistancePercent"
    | "meleeResistancePercent"
    | "rangedResistancePercent"
    | "huntingWeapon";

/**
 * Poids unitaire (PWR par point) des 52 lignes forgeables.
 *
 * 📌 Décisions de référence :
 * - **Pods = 0,1** (Q15, 14/09/2026 : « Rune Pod » `7443` = +10 Pods pour 1 PWR)
 *   et non 0,25 — le guide public et `RUNE_PWR_ROWS` alignés sur cette valeur ;
 * - **Renvoi de dommages = 5** (tableau PWR FR/EN : +1 Renv = 5 PWR, over
 *   théorique +20) — corrigé depuis l'ancienne valeur 10 de `fm-effects.ts`.
 */
export const FM_EFFECT_UNIT_WEIGHTS: Record<FmEffectKey, number> = {
    actionPoints: 100,
    movementPoints: 90,
    range: 51,
    summons: 30,
    vitality: 0.2,
    strength: 1,
    intelligence: 1,
    chance: 1,
    agility: 1,
    wisdom: 3,
    power: 2,
    initiative: 0.1,
    pods: 0.1,
    prospecting: 3,
    criticalHits: 10,
    heals: 10,
    reflectDamage: 5,
    tackle: 4,
    dodge: 4,
    apReduction: 7,
    mpReduction: 7,
    apDodge: 7,
    mpDodge: 7,
    damage: 20,
    neutralDamage: 5,
    earthDamage: 5,
    fireDamage: 5,
    waterDamage: 5,
    airDamage: 5,
    criticalDamage: 5,
    pushbackDamage: 5,
    trapDamage: 5,
    weaponDamagePercent: 15,
    spellDamagePercent: 15,
    meleeDamagePercent: 15,
    rangedDamagePercent: 15,
    trapPower: 2,
    neutralResistance: 2,
    earthResistance: 2,
    fireResistance: 2,
    waterResistance: 2,
    airResistance: 2,
    criticalResistance: 2,
    pushbackResistance: 2,
    neutralResistancePercent: 6,
    earthResistancePercent: 6,
    fireResistancePercent: 6,
    waterResistancePercent: 6,
    airResistancePercent: 6,
    meleeResistancePercent: 15,
    rangedResistancePercent: 15,
    huntingWeapon: 5,
};
