import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { RUNE_PWR_ROWS } from "@/lib/guide-rune-data";
import {
    computeBrisageCmin,
    computeFocusConversion,
    computeRunePoolOver,
    filterRunePwrRows,
} from "@/lib/guide-mini-tools";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const HTML_ENTITIES: Record<string, string> = {
    "&amp;": "&",
    "&nbsp;": " ",
    "&#39;": "'",
    "&quot;": '"',
};

function decodeEntities(value: string): string {
    // Passe unique : évite un double-décodage (ex. &amp;lt; → <) signalé par CodeQL.
    return value.replace(/&(?:amp|nbsp|quot|#39);/g, (entity) => HTML_ENTITIES[entity] ?? entity);
}

function extractGuidePwrTable(rel: string): string[][] {
    const source = read(rel);
    const start = source.indexOf("<table>");
    const end = source.indexOf("</table>", start);
    expect(start, `table absente dans ${rel}`).toBeGreaterThanOrEqual(0);
    const html = source.slice(start, end + 8);
    const cellText = (row: string) =>
        [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((match) =>
            decodeEntities(
                match[1]
                    .replace(/<[^>]+>/g, " ")
                    .replace(/\s+/g, " ")
                    .trim()
            )
        );
    return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((match) => cellText(match[1])).slice(1);
}

describe("Lot 7b — tableau PWR filtrable et source unique", () => {
    it("les 24 runes du jeu sont alignées sur les tableaux FR et EN des guides", () => {
        const fr = extractGuidePwrTable("src/content/guides/poids-runes-forgemagie-dofus.ts");
        const en = extractGuidePwrTable("src/content/guides/en/poids-runes-forgemagie-dofus.ts");

        expect(RUNE_PWR_ROWS).toHaveLength(24);
        expect(fr).toHaveLength(24);
        expect(en).toHaveLength(24);

        RUNE_PWR_ROWS.forEach((row, i) => {
            expect([row.fr.name, row.fr.simple, row.fr.pa, row.fr.ra, String(row.weightPerPoint), row.fr.overMax]).toEqual(fr[i]);
            expect([row.en.name, row.en.simple, row.en.pa, row.en.ra, String(row.weightPerPoint), row.en.overMax]).toEqual(en[i]);
        });
    });

    it("filtre par recherche insensible aux accents et par famille", () => {
        expect(filterRunePwrRows(RUNE_PWR_ROWS, "", "all", "fr")).toHaveLength(24);
        expect(filterRunePwrRows(RUNE_PWR_ROWS, "vitalite", "all", "fr").map((r) => r.id)).toEqual(["vitalite"]);
        expect(filterRunePwrRows(RUNE_PWR_ROWS, "vitality", "all", "en").map((r) => r.id)).toEqual(["vitalite"]);
        expect(filterRunePwrRows(RUNE_PWR_ROWS, "ga pa", "all", "fr").map((r) => r.id)).toContain("ga-pa");

        const major = filterRunePwrRows(RUNE_PWR_ROWS, "", "major", "fr");
        expect(major.map((r) => r.id)).toEqual(["ga-pa", "ga-pm", "po", "invocations"]);

        const enSearch = filterRunePwrRows(RUNE_PWR_ROWS, "critical", "offense", "en");
        expect(enSearch.map((r) => r.id)).toEqual(["crit"]);
        expect(filterRunePwrRows(RUNE_PWR_ROWS, "introuvable-xyz", "all", "fr")).toEqual([]);
    });
});

describe("Lot 7b — calculateurs clients (puits/overmax, c_min, Focus)", () => {
    it("calcule le puits et l'overmax restant selon la règle des 101 PWR", () => {
        expect(computeRunePoolOver({ weightPerPoint: 1, removedLinePwr: 100 })).toMatchObject({
            poolPwr: 100,
            overRemainingPwr: 101,
            poolUnits: 100,
            overMaxUnits: 101,
            overCapExceeded: false,
        });
        expect(computeRunePoolOver({ weightPerPoint: 0.2, removedLinePwr: 100 })).toMatchObject({
            poolUnits: 500,
            overMaxUnits: 505,
        });
        expect(computeRunePoolOver({ weightPerPoint: 100, pooledPwr: 100 })).toMatchObject({
            poolUnits: 1,
            overMaxUnits: 1,
        });
        expect(computeRunePoolOver({ weightPerPoint: 1, overUsedPwr: 100 })).toMatchObject({
            overRemainingPwr: 1,
            overMaxUnits: 1,
            overCapExceeded: false,
        });
        expect(computeRunePoolOver({ weightPerPoint: 1, overUsedPwr: 105 })).toMatchObject({
            overRemainingPwr: 0,
            overMaxUnits: 0,
            overCapExceeded: true,
        });
        expect(computeRunePoolOver({ weightPerPoint: 0, removedLinePwr: 100 }).poolUnits).toBe(0);
        expect(computeRunePoolOver({ weightPerPoint: 1, removedLinePwr: Number.NaN, pooledPwr: -50 }).poolPwr).toBe(0);
    });

    it("calcule c_min et le seuil d'équilibre avec l'exemple officiel du guide", () => {
        const result = computeBrisageCmin({ craftCost: 40_000, valueAt100: 16_000, feeRate: 0.02 });
        expect(result).not.toBeNull();
        expect(result!.netValueAt100).toBeCloseTo(15_680, 5);
        expect(result!.ratio).toBeCloseTo(2.5510204, 5);
        expect(result!.percent).toBeCloseTo(255.10204, 4);

        const noFee = computeBrisageCmin({ craftCost: 40_000, valueAt100: 16_000, feeRate: 0 });
        expect(noFee!.percent).toBeCloseTo(250, 5);

        expect(computeBrisageCmin({ craftCost: 40_000, valueAt100: 0 })).toBeNull();
        expect(computeBrisageCmin({ craftCost: -1, valueAt100: 16_000 })).toBeNull();
        expect(computeBrisageCmin({ craftCost: 40_000, valueAt100: Number.NaN })).toBeNull();
    });

    it("simule la conversion Focus 50 % avec l'exemple du guide (100 + 300 ÷ 2 = 250)", () => {
        expect(computeFocusConversion({ targetDensity: 100, otherDensity: 300 })).toEqual({
            targetDensity: 100,
            otherDensity: 300,
            otherReduced: 150,
            focusTotal: 250,
            standardTotal: 400,
            lost: 150,
        });
        expect(computeFocusConversion({ targetDensity: -10, otherDensity: Number.NaN })).toMatchObject({
            focusTotal: 0,
            standardTotal: 0,
        });
    });
});

describe("Lot 7b — intégration des mini-outils dans les guides", () => {
    const page = read("src/app/guides/[slug]/page.tsx");
    const pwr = read("src/components/guides/tools/PwrTableTool.tsx");
    const brisage = read("src/components/guides/tools/BrisageTools.tsx");

    it("branche les outils sur les bons slugs, sous la DA Gouache et avant le corps du guide", () => {
        expect(page).toContain('from "@/components/guides/tools/PwrTableTool"');
        expect(page).toContain('from "@/components/guides/tools/BrisageTools"');
        expect(page).toMatch(/slug === "poids-runes-forgemagie-dofus"[\s\S]*?<PwrTableTool locale=\{locale\}/);
        expect(page).toMatch(/slug === "guide-brisage-rentabilite-runes"[\s\S]*?<BrisageTools locale=\{locale\}/);
        expect(page.indexOf("<PwrTableTool")).toBeLessThan(page.indexOf("<DocContent"));
        expect(page.indexOf("<BrisageTools")).toBeLessThan(page.indexOf("<DocContent"));
    });

    it("rend un tableau filtrable/recherchable et un calculateur 100 % client sans couleur en dur", () => {
        expect(pwr).toContain('"use client"');
        expect(pwr).toContain("filterRunePwrRows");
        expect(pwr).toContain("computeRunePoolOver");
        expect(pwr).toMatch(/type="search"|role="searchbox"/);
        expect(pwr).toContain("Règle des 101");
        expect(brisage).toContain('"use client"');
        expect(brisage).toContain("computeBrisageCmin");
        expect(brisage).toContain("computeFocusConversion");
        expect(brisage).toContain("c_min");
        expect(brisage).toContain("Focus 50");

        const palette = /(?:text|bg|border|decoration)-(?:white|black|zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d+)?(?:\/[\d.]+)?|(?:bg|text|border)-\[#[0-9a-fA-F]{3,8}\]/;
        for (const source of [pwr, brisage]) {
            expect(source).not.toMatch(palette);
            expect(source).not.toContain("font-black");
            expect(source).not.toContain("backdrop-blur");
        }
    });
});
