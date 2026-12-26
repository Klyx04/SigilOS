import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const INLINE_ICON_RE = /<img\s+(?=[^>]*src="(\/assets\/dofus\/[^"]+)")(?=[^>]*class="[^"]*guide-inline-icon[^"]*")[^>]*>/g;

function inlineIconSources(html: string): string[] {
    return [...html.matchAll(INLINE_ICON_RE)].map((m) => m[1]);
}

describe("Guides raid — icônes Dofus réelles dans les infos clés (FR + EN)", () => {
    const files = {
        sanctuaireFr: "src/content/guides/guide-sanctuaire-jardins-eternels.ts",
        sanctuaireEn: "src/content/guides/en/guide-sanctuaire-jardins-eternels.ts",
        gigalodonFr: "src/content/guides/guide-gigalodon-dofus.ts",
        gigalodonEn: "src/content/guides/en/guide-gigalodon-dofus.ts",
    };

    it("illustre l'Autowin du Sanctuaire : Ret PM, esquive PM, Sagesse, Initiative et classes", () => {
        for (const [label, rel] of [
            ["FR", files.sanctuaireFr],
            ["EN", files.sanctuaireEn],
        ] as const) {
            const html = read(rel);
            const sources = inlineIconSources(html);
            for (const asset of [
                "/assets/dofus/stats/retraitPM.png",
                "/assets/dofus/stats/esquivePM.png",
                "/assets/dofus/stats/sagesse.png",
                "/assets/dofus/stats/initiative.png",
                "/assets/dofus/classes/3.png",
                "/assets/dofus/classes/10.png",
                "/assets/dofus/classes/9.png",
                "/assets/dofus/classes/18.png",
                "/assets/dofus/classes/16.png",
                "/assets/dofus/classes/12.png",
            ]) {
                expect(sources, `${label} ${asset}`).toContain(asset);
            }
            // Les icônes sont décoratives : le texte reste lisible et indexable.
            expect(html).toMatch(/<img\s+src="\/assets\/dofus\/stats\/retraitPM\.png"[^>]*alt=""/);
        }
    });

    it("illustre aussi les stats clés du guide Gigalodon (PM, esquive PM, retrait PM) FR + EN", () => {
        for (const [label, rel] of [
            ["FR", files.gigalodonFr],
            ["EN", files.gigalodonEn],
        ] as const) {
            const html = read(rel);
            const sources = inlineIconSources(html);
            for (const asset of [
                "/assets/dofus/stats/pm.png",
                "/assets/dofus/stats/esquivePM.png",
                "/assets/dofus/stats/retraitPM.png",
            ]) {
                expect(sources, `${label} ${asset}`).toContain(asset);
            }
        }
    });

    it("chaque icône en ligne est décorative (alt vide) et exclue du zoom d'image", () => {
        for (const [label, rel] of Object.entries(files)) {
            const tags = [...read(rel).matchAll(/<img\s+[^>]*class="[^"]*guide-inline-icon[^"]*"[^>]*>/g)].map((m) => m[0]);
            expect(tags.length, label).toBeGreaterThan(10);
            for (const tag of tags) {
                expect(tag, label).toContain('alt=""');
                expect(tag, label).toContain("no-zoom");
            }
        }
    });

    it("ne référence que des assets réellement présents dans public/ (zéro 404)", () => {
        for (const rel of Object.values(files)) {
            for (const src of inlineIconSources(read(rel))) {
                expect(existsSync(path.join(ROOT, "public", src.replace(/^\/+/, ""))), src).toBe(true);
            }
        }
    });

    it("conserve la parité du nombre d'icônes entre FR et EN pour chaque guide", () => {
        expect(inlineIconSources(read(files.sanctuaireFr))).toHaveLength(
            inlineIconSources(read(files.sanctuaireEn)).length
        );
        expect(inlineIconSources(read(files.gigalodonFr))).toHaveLength(
            inlineIconSources(read(files.gigalodonEn)).length
        );
    });
});
