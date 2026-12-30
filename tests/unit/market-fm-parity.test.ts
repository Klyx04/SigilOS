import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
    FM_DENSITY_CAP,
    FM_EFFECTS,
    FM_TRANSCENDENCE_PALIERS,
    fmTranscendenceFamily,
    getFmEffect,
} from "@/lib/market/fm-effects";
import { FM_EFFECT_UNIT_WEIGHTS } from "@/lib/market/fm-weights";
import { RUNE_PWR_FM_KEYS, RUNE_PWR_ROWS } from "@/lib/guide-rune-data";
import { RUNE_CODE_LABELS, SMITHMAGIC_PALIERS } from "@/lib/market/smithmagic";
import { OFFICIAL_DOCS } from "@/lib/docs-catalog";

/**
 * Parité de la source de vérité des poids :
 * `FM_EFFECT_UNIT_WEIGHTS` → `FM_EFFECTS` → `RUNE_PWR_ROWS` → guides FR/EN.
 * Un seul écart de poids casse ce fichier.
 */

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

function extractGuidePwrTable(rel: string): string[][] {
    const source = read(rel);
    const start = source.indexOf("<table>");
    const end = source.indexOf("</table>", start);
    expect(start, `table absente dans ${rel}`).toBeGreaterThanOrEqual(0);
    const html = source.slice(start, end + 8);
    const cellText = (row: string) =>
        [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((match) =>
            match[1]
                .replace(/<[^>]+>/g, " ")
                .replace(/&amp;/g, "&")
                .replace(/&nbsp;/g, " ")
                .replace(/\s+/g, " ")
                .trim()
        );
    return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
        .map((match) => cellText(match[1]))
        .slice(1);
}

describe("Marché 4a — parité des poids FM ↔ guide PWR", () => {
    it("déclare un poids unique par clé FM, sans clé manquante ni orpheline", () => {
        const fmKeys = FM_EFFECTS.map((effect) => effect.key).sort();
        const weightKeys = Object.keys(FM_EFFECT_UNIT_WEIGHTS).sort();
        expect(weightKeys).toEqual(fmKeys);
        for (const effect of FM_EFFECTS) {
            expect(effect.unitWeight).toBe(FM_EFFECT_UNIT_WEIGHTS[effect.key]);
        }
    });

    it("aligne le Renvoi de dommages sur le tableau PWR (5/pt, over max 20) et Pods sur 0,1/pt", () => {
        const reflect = getFmEffect("reflectDamage")!;
        expect(reflect.unitWeight).toBe(5);
        expect(reflect.maxOverStandalone).toBe(20);
        expect(reflect.maxOverStandalone).toBe(Math.floor(FM_DENSITY_CAP / reflect.unitWeight));
        const pods = getFmEffect("pods")!;
        expect(pods.unitWeight).toBe(0.1);
        expect(pods.maxOverStandalone).toBe(1010);
    });

    it("couvre les 52 clés FM dans les 24 lignes du tableau PWR, avec un poids identique", () => {
        const mappedKeys = Object.values(RUNE_PWR_FM_KEYS).flat();
        expect(mappedKeys).toHaveLength(FM_EFFECTS.length);
        expect(new Set(mappedKeys).size).toBe(FM_EFFECTS.length);
        expect([...mappedKeys].sort()).toEqual(FM_EFFECTS.map((effect) => effect.key).sort());

        for (const row of RUNE_PWR_ROWS) {
            const keys = RUNE_PWR_FM_KEYS[row.id];
            const weights = keys.map((key) => FM_EFFECTS.find((effect) => effect.key === key)!.unitWeight);
            expect(new Set(weights).size).toBe(1);
            expect(row.weightPerPoint).toBe(weights[0]);
        }
    });

    it("aligne les colonnes poids et over max des tableaux FR et EN sur FM_EFFECTS", () => {
        const fr = extractGuidePwrTable("src/content/guides/poids-runes-forgemagie-dofus.ts");
        const en = extractGuidePwrTable("src/content/guides/en/poids-runes-forgemagie-dofus.ts");
        expect(fr).toHaveLength(RUNE_PWR_ROWS.length);
        expect(en).toHaveLength(RUNE_PWR_ROWS.length);

        RUNE_PWR_ROWS.forEach((row, index) => {
            const keys = RUNE_PWR_FM_KEYS[row.id];
            const weight = FM_EFFECT_UNIT_WEIGHTS[keys[0]];
            const isHuntingWeapon = keys.includes("huntingWeapon");
            const expectedOver = isHuntingWeapon ? 1 : Math.floor(FM_DENSITY_CAP / weight);
            const overNumber = (value: string) => Number(/\+\s*(\d+)/.exec(value)?.[1] ?? Number.NaN);

            expect(fr[index][4], `FR ${row.id} poids`).toBe(String(weight));
            expect(en[index][4], `EN ${row.id} poids`).toBe(String(weight));
            expect(overNumber(fr[index][5]), `FR ${row.id} over max`).toBe(expectedOver);
            expect(overNumber(en[index][5]), `EN ${row.id} over max`).toBe(expectedOver);
        });
    });
});

describe("Marché 4a — Transcendance et orbes (cohérence documentée)", () => {
    it("partage les mêmes paliers et couvre tous les libellés de runes", () => {
        expect(SMITHMAGIC_PALIERS).toBe(FM_TRANSCENDENCE_PALIERS);
        expect([...SMITHMAGIC_PALIERS]).toEqual(["Ta", "PaTa", "RaTa"]);
        for (const [code, label] of Object.entries(RUNE_CODE_LABELS)) {
            expect(fmTranscendenceFamily(label), `famille manquante pour ${code} « ${label} »`).not.toBeNull();
        }
    });

    it("documente le reset par orbe régénérant (Transcendance comprise) dans les guides FR/EN et la fiche membre", () => {
        const fr = read("src/content/guides/poids-runes-forgemagie-dofus.ts");
        const en = read("src/content/guides/en/poids-runes-forgemagie-dofus.ts");
        const marketDoc = OFFICIAL_DOCS.find((doc) => doc.slug === "marche")?.content ?? "";
        expect(fr).toMatch(/orbe r[ée]g[ée]n[ée]rant[\s\S]*Transcendance comprise[\s\S]*rune est perdue/i);
        expect(en).toMatch(/regenerating orb[\s\S]*Transcendence included[\s\S]*rune is lost/i);
        expect(marketDoc).toMatch(/orbe r[ée]g[ée]n[ée]rant[\s\S]*Transcendance comprise/i);
        expect(marketDoc).toMatch(/[ée]clats, gemmes, orbes/i);
    });
});
