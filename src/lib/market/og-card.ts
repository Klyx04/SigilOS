/**
 * Marché — carte OG (`/api/og/market/[id]`), règles pures partagées avec les
 * tests : couleurs et badges des lignes de jet (DA Gouache Wakfu), et résumé
 * « Forgemagie » (exo / over / max) pour le bloc dédié de la carte.
 *
 * Fichier PUR : aucune I/O, aucun React.
 */

export type MarketOgStatLike = {
    actualValue: number;
    origin: string;
    quality: string;
    characteristic: number | null;
    label?: string;
    naturalMin?: number | null;
    naturalMax?: number | null;
};

/** Palette Gouache de la carte (verts profonds, ambre, rouge malus, cyan froid). */
export const MARKET_OG_COLORS = {
    bgFrom: "#1d3d34",
    bgMid: "#122a23",
    bgTo: "#0c1c17",
    outline: "#0a1410",
    headerFrom: "#234a3d",
    headerTo: "#183329",
    line: "#3c5a4a",
    panel: "#10241d",
    panelLine: "#2c4b3c",
    title: "#f3e8c8",
    ink: "#efe4c8",
    muted: "#a9c0b5",
    gold: "#e0b96a",
    goldSoft: "#f0c060",
    goldLine: "#8a6a2a",
    goldBg: "#2a2110",
    malus: "#f08a7a",
    exo: "#6fc7d6",
    good: "#8fd3a6",
    low: "#e8b85a",
    max: "#f7efd9",
    neutral: "#d7cdb4",
} as const;

/** Couleur d'une ligne de jet — lecture immédiate, comme en jeu. */
export function marketStatValueColor(stat: MarketOgStatLike): string {
    if (stat.actualValue < 0) return MARKET_OG_COLORS.malus; // malus
    if (stat.origin === "EXO") return MARKET_OG_COLORS.exo; // exo
    if ([1, 23, 19].includes(stat.characteristic ?? -1)) return MARKET_OG_COLORS.exo; // PA / PM / PO
    switch (stat.quality) {
        case "OVER":
            return MARKET_OG_COLORS.exo;
        case "PERFECT":
            return MARKET_OG_COLORS.max;
        case "GOOD":
            return MARKET_OG_COLORS.good;
        case "LOW":
            return MARKET_OG_COLORS.low;
        default:
            return MARKET_OG_COLORS.neutral;
    }
}

/** Étiquette courte affichée après la valeur (`over`, `exo`, `malus`, `max`). */
export function marketStatBadge(stat: { actualValue: number; origin: string; quality: string }): string | null {
    if (stat.actualValue < 0) return "malus";
    if (stat.origin === "EXO") return "exo";
    if (stat.quality === "OVER") return "over";
    if (stat.quality === "PERFECT") return "max";
    return null;
}

export type MarketOgFmLine = {
    kind: "exo" | "over" | "max";
    label: string;
    valueLabel: string;
};

/**
 * Résumé Forgemagie de la carte : uniquement les lignes issues de la FM
 * (exotique, over-max, max). Un malus natif reste peint en rouge dans les
 * effets (ce n'est pas une rune FM) ; un malus est donc absent de ce résumé.
 */
export function summarizeMarketFm(stats: readonly MarketOgStatLike[]): MarketOgFmLine[] {
    const out: MarketOgFmLine[] = [];
    for (const stat of stats) {
        if (!stat.label) continue;
        const valueLabel = stat.actualValue >= 0 ? `+${stat.actualValue}` : `${stat.actualValue}`;
        if (stat.origin === "EXO") {
            out.push({ kind: "exo", label: stat.label, valueLabel });
        } else if (stat.quality === "OVER") {
            out.push({ kind: "over", label: stat.label, valueLabel });
        } else if (stat.quality === "PERFECT") {
            out.push({ kind: "max", label: stat.label, valueLabel });
        }
    }
    return out;
}

/** Couleur du badge d'un résumé FM. */
export function marketFmKindColor(kind: MarketOgFmLine["kind"]): string {
    if (kind === "max") return MARKET_OG_COLORS.max;
    return MARKET_OG_COLORS.exo;
}
