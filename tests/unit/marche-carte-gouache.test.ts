/**
 * Carte image Marché (`/api/og/market/[id]`) — DA Gouache + détail Forgemagie.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    MARKET_OG_COLORS,
    marketFmKindColor,
    marketStatBadge,
    marketStatValueColor,
    summarizeMarketFm,
} from "@/lib/market/og-card";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
const OG = "src/app/api/og/market/[id]/route.tsx";

describe("carte OG Marché — palette Gouache", () => {
    it("la carte utilise les jetons Gouache et plus l'ancienne palette indigo", () => {
        const source = codeOnly(read(OG));
        expect(source).toContain("MARKET_OG_COLORS as G");
        expect(source).toContain("G.bgFrom");
        expect(source).toContain("G.gold");
        for (const old of ["#14121f", "#0b0a12", "#241d3d", "#1a1630", "#2a2740", "#3b3560", "#22d3ee", "#8b84ad"]) {
            expect(source, `ancienne couleur ${old}`).not.toContain(old);
        }
        // Palette de la DA : verts profonds + ambre + rouge malus, jamais de violet.
        expect(MARKET_OG_COLORS.bgFrom).toMatch(/^#1d3d34$/i);
        expect(MARKET_OG_COLORS.gold).toMatch(/^#e0b96a$/i);
        expect(MARKET_OG_COLORS.malus).toMatch(/^#f08a7a$/i);
    });

    it("conserve les gardes de la carte (toutes les lignes, hauteur dynamique, objet)", () => {
        const source = codeOnly(read(OG));
        expect(source).toMatch(/const metrics = statRowMetrics\(statLines\.length\);/);
        expect(source).toMatch(/const cardHeight = Math\.max\(/);
        expect(source.match(/height: cardHeight/g)).toHaveLength(2);
        expect(source).toMatch(/const boxSize = hasStatLines \? ITEM_BOX : ITEM_BOX_LARGE;/);
        expect(source).toContain("dracoruneType: component?.dracoruneType ?? listing.dracoruneType");
    });
});

describe("carte OG Marché — couleurs et badges des jets", () => {
    const base = { actualValue: 50, origin: "NATIVE", quality: "NONE", characteristic: 10, label: "Force" };

    it("malus rouge, exo/over cyan, max clair, bon vert, faible ambre", () => {
        expect(marketStatValueColor({ ...base, actualValue: -10 })).toBe(MARKET_OG_COLORS.malus);
        expect(marketStatValueColor({ ...base, origin: "EXO" })).toBe(MARKET_OG_COLORS.exo);
        expect(marketStatValueColor({ ...base, quality: "OVER" })).toBe(MARKET_OG_COLORS.exo);
        expect(marketStatValueColor({ ...base, quality: "PERFECT" })).toBe(MARKET_OG_COLORS.max);
        expect(marketStatValueColor({ ...base, quality: "GOOD" })).toBe(MARKET_OG_COLORS.good);
        expect(marketStatValueColor({ ...base, quality: "LOW" })).toBe(MARKET_OG_COLORS.low);
        expect(marketStatBadge({ ...base, actualValue: -10 })).toBe("malus");
        expect(marketStatBadge({ ...base, origin: "EXO" })).toBe("exo");
        expect(marketStatBadge({ ...base, quality: "OVER" })).toBe("over");
        expect(marketStatBadge({ ...base, quality: "PERFECT" })).toBe("max");
        expect(marketStatBadge(base)).toBeNull();
    });
});

describe("carte OG Marché — détail Forgemagie", () => {
    it("résume uniquement les lignes FM (exo, over, max) avec leur valeur signée", () => {
        const lines = summarizeMarketFm([
            { actualValue: 1, origin: "EXO", quality: "NONE", characteristic: 1, label: "PA" },
            { actualValue: 360, origin: "NATIVE", quality: "OVER", characteristic: 10, label: "Force" },
            { actualValue: 100, origin: "NATIVE", quality: "PERFECT", characteristic: 12, label: "Sagesse" },
            { actualValue: -20, origin: "NATIVE", quality: "NONE", characteristic: 11, label: "Vitalité" },
            { actualValue: 50, origin: "NATIVE", quality: "GOOD", characteristic: 10, label: "Force" },
        ]);
        expect(lines).toEqual([
            { kind: "exo", label: "PA", valueLabel: "+1" },
            { kind: "over", label: "Force", valueLabel: "+360" },
            { kind: "max", label: "Sagesse", valueLabel: "+100" },
        ]);
        expect(marketFmKindColor("max")).toBe(MARKET_OG_COLORS.max);
        expect(marketFmKindColor("exo")).toBe(MARKET_OG_COLORS.exo);
    });

    it("aucun bloc FM quand aucune ligne n'est issue de la forgemagie", () => {
        expect(
            summarizeMarketFm([
                { actualValue: 50, origin: "NATIVE", quality: "GOOD", characteristic: 10, label: "Force" },
                { actualValue: -10, origin: "NATIVE", quality: "NONE", characteristic: 11, label: "Vitalité" },
            ])
        ).toEqual([]);
        const source = codeOnly(read(OG));
        expect(source).toContain("FORGEMAGIE");
        expect(source).toContain("summarizeMarketFm(visibleStats)");
        expect(source).toContain("fmBlockHeight");
    });
});
