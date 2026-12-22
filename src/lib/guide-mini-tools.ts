/**
 * Lot 7b — règles pures des mini-outils publics des guides (100 % client-side).
 * Aucun accès réseau, aucun stockage : uniquement des calculs bornés et testables.
 */

import type { RunePwrFamily, RunePwrRow } from "@/lib/guide-rune-data";

export type GuideToolLocale = "fr" | "en";

/** Normalise une recherche : minuscules, sans accents, espaces compactés. */
export function normalizeSearchText(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

/** Filtre le tableau PWR par famille et recherche plein texte localisée (accents ignorés). */
export function filterRunePwrRows(
    rows: readonly RunePwrRow[],
    query: string,
    family: RunePwrFamily | "all",
    locale: GuideToolLocale
): RunePwrRow[] {
    const needle = normalizeSearchText(query);
    return rows.filter((row) => {
        if (family !== "all" && row.family !== family) return false;
        if (!needle) return true;
        const text = row[locale];
        const haystack = normalizeSearchText(
            `${text.name} ${text.simple} ${text.pa} ${text.ra} ${text.overMax} ${row.weightPerPoint}`
        );
        return haystack.includes(needle);
    });
}

function nonNegative(value: number | undefined, fallback = 0): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    return Math.max(0, value);
}

export interface RunePoolOverInput {
    /** Poids PWR par unité de la rune ciblée (0.2 Vitalité, 1 Force, 100 Ga PA…). */
    weightPerPoint: number;
    /** PWR libéré par une ligne lourde retirée (ex. 100 pour +1 PA, 90 pour +1 PM, 51 pour +1 PO). */
    removedLinePwr?: number;
    /** Reliquat (puits) déjà présent avant l'opération. */
    pooledPwr?: number;
    /** Densité d'over déjà consommée sur l'équipement. */
    overUsedPwr?: number;
    /** Plafond d'over (101 PWR par défaut). */
    overCapPwr?: number;
}

export interface RunePoolOverResult {
    poolPwr: number;
    overRemainingPwr: number;
    poolUnits: number;
    overMaxUnits: number;
    overCapExceeded: boolean;
}

/** Calcule le puits disponible et l'overmax restant selon la règle des 101 PWR. */
export function computeRunePoolOver(input: RunePoolOverInput): RunePoolOverResult {
    const weight = nonNegative(input.weightPerPoint);
    const removed = nonNegative(input.removedLinePwr);
    const pooled = nonNegative(input.pooledPwr);
    const overUsed = nonNegative(input.overUsedPwr);
    const cap = nonNegative(input.overCapPwr, 101) || 101;
    const poolPwr = removed + pooled;
    const overRemainingPwr = Math.max(0, cap - overUsed);
    const units = (pwr: number) => (weight > 0 ? Math.floor((pwr + 1e-9) / weight) : 0);
    return {
        poolPwr,
        overRemainingPwr,
        poolUnits: units(poolPwr),
        overMaxUnits: units(overRemainingPwr),
        overCapExceeded: overUsed > cap,
    };
}

export interface BrisageCminInput {
    /** Coût de fabrication (kamas). */
    craftCost: number;
    /** Valeur estimée des runes à 100 % (kamas). */
    valueAt100: number;
    /** Frais HDV en décimal (0.02 = 2 %). */
    feeRate?: number;
}

export interface BrisageCminResult {
    /** Valeur nette après frais HDV. */
    netValueAt100: number;
    /** Multiplicateur d'équilibre (ex. 2.551). */
    ratio: number;
    /** Seuil en pourcentage (ex. 255.1). */
    percent: number;
}

/** c_min = Coût de fabrication ÷ (Valeur estimée à 100 % × (1 − Frais HDV)). */
export function computeBrisageCmin(input: BrisageCminInput): BrisageCminResult | null {
    if (!Number.isFinite(input.craftCost) || input.craftCost < 0) return null;
    if (!Number.isFinite(input.valueAt100) || input.valueAt100 <= 0) return null;
    const rawFee = typeof input.feeRate === "number" && Number.isFinite(input.feeRate) ? input.feeRate : 0.02;
    const feeRate = Math.min(0.99, Math.max(0, rawFee));
    const netValueAt100 = input.valueAt100 * (1 - feeRate);
    if (netValueAt100 <= 0) return null;
    const ratio = input.craftCost / netValueAt100;
    return { netValueAt100, ratio, percent: ratio * 100 };
}

export interface FocusConversionInput {
    /** Densité de la statistique ciblée par le Focus. */
    targetDensity: number;
    /** Densité cumulée de toutes les autres statistiques. */
    otherDensity: number;
}

export interface FocusConversionResult {
    targetDensity: number;
    otherDensity: number;
    otherReduced: number;
    focusTotal: number;
    standardTotal: number;
    lost: number;
}

/** Densité Focus = Densité ciblée + (Densité des autres ÷ 2). */
export function computeFocusConversion(input: FocusConversionInput): FocusConversionResult {
    const target = nonNegative(input.targetDensity);
    const other = nonNegative(input.otherDensity);
    const otherReduced = other / 2;
    return {
        targetDensity: target,
        otherDensity: other,
        otherReduced,
        focusTotal: target + otherReduced,
        standardTotal: target + other,
        lost: otherReduced,
    };
}
