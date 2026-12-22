/**
 * Facteurs « dommages subis » de la cible pour la prévisu tactique partagée
 * (`SpellRangeGrid`, overlay monstres inclus).
 *
 * Les boosts de lanceur de l'ancien onglet Simulation de la fiche stuff ont été
 * retirés avec cet onglet ; seules les aides consommées par la grille restent.
 */

import type { SpellDamageLine } from "@/lib/dofus-spells";

/** Applique le facteur « dommages subis » à une fourchette (troncature, convention Dofus). */
export function applyDamageTakenFactor(
    range: { min: number; max: number },
    factor: number
): { min: number; max: number } {
    if (!Number.isFinite(factor) || factor === 1 || factor <= 0) return range;
    return { min: Math.floor(range.min * factor), max: Math.floor(range.max * factor) };
}

/** Le même facteur, appliqué à des **lignes de dégâts** (jets normaux et critiques). */
export function applyDamageTakenToLines(lines: SpellDamageLine[], factor: number): SpellDamageLine[] {
    if (!Number.isFinite(factor) || factor === 1 || factor <= 0) return lines;
    return lines.map((line) => ({
        ...line,
        ...applyDamageTakenFactor({ min: line.min, max: line.max }, factor),
        crit: line.crit ? applyDamageTakenFactor(line.crit, factor) : line.crit ?? null,
    }));
}

/** Le même facteur, appliqué à un **total par cible** (jet normal + jet critique). */
export function applyDamageTakenToTotal(
    total: { min: number; max: number; critMin: number | null; critMax: number | null },
    factor: number
): { min: number; max: number; critMin: number | null; critMax: number | null } {
    if (!Number.isFinite(factor) || factor === 1 || factor <= 0) return total;
    const applied = applyDamageTakenFactor({ min: total.min, max: total.max }, factor);
    return {
        ...applied,
        critMin: total.critMin === null ? null : Math.floor(total.critMin * factor),
        critMax: total.critMax === null ? null : Math.floor(total.critMax * factor),
    };
}

/** `% Dommages subis` affichable à partir du facteur (`1.15` → `15`), arrondi à l'entier. */
export function damageTakenPercentFromFactor(factor: number): number {
    if (!Number.isFinite(factor) || factor <= 1) return 0;
    return Math.round((factor - 1) * 100);
}
