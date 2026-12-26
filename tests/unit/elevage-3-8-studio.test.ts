import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { MOUNT_GENETON_REWARDS, MOUNT_XP_PER_10S_BY_TIER } from "@/lib/elevage-constants";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

function extractGuideGenetons(src: string): Record<number, number> {
    const out: Record<number, number> = {};
    for (const match of src.matchAll(/Gen (\d+)<\/span>[\s\S]{0,300}?\+(\d+)/g)) {
        out[Number(match[1])] = Number(match[2]);
    }
    return out;
}

function extractGuideXpTiers(src: string): Record<number, number> {
    const out: Record<number, number> = {};
    for (const match of src.matchAll(
        /<strong>Tier (\d+)<\/strong><\/td>\s*<td>[^<]+<\/td>\s*<td>(\d+) XP \/ 10 s<\/td>/g
    )) {
        out[Number(match[1])] = Number(match[2]);
    }
    return out;
}

/**
 * Garde 3.8 — cohérence guide Élevage / Studio / page publique.
 *
 * - Le guide et la page /elevage annoncent la version courante 3.8 (l'historique 3.7 reste dans le corps).
 * - Les CTA `/elevage` du guide sont des `.da-btn[data-variant="main"]` : la règle `.reg-doc a` écrasait `--da-on`
 *   (texte peu contrasté sur l'ancien fond `bg-amber-500` / `bg-cyan-500`).
 * - Les constantes du Studio (Génétons, XP mangeoire) sont lues dans le guide : Gen 9 = 500, Gen 10 = 0 ;
 *   Tier 1→4 = 10/20/30/40 XP/10s.
 */
describe("Élevage 3.8 — guide, page et Studio cohérents", () => {
    it("guide FR/EN : version 3.8, CTA /elevage tous en .da-btn[data-variant=main], plus de ✨", () => {
        const fr = read("src/content/guides/guide-elevage-enclos-guilde-dofus.ts");
        const en = read("src/content/guides/en/guide-elevage-enclos-guilde-dofus.ts");

        expect(fr).toContain('title: "Élevage de montures Dofus 3.8 : le guide"');
        expect(fr).toMatch(/description:\s*\n?\s*"Capturer sa monture.*3\.8/);
        expect(fr).not.toContain("Élevage de montures Dofus 3.7 : le guide");
        expect(en).toContain('title: "Raising mounts in Dofus Unity: Breeder guide for beginners (Update 3.8)"');
        expect(en).toMatch(/description:\s*\n?\s*"Where to start:.*Update 3\.8/);
        expect(en).not.toContain("Breeder guide for beginners (Update 3.7)");

        for (const src of [fr, en]) {
            expect(src).not.toContain("text-[var(--da-on)]");
            expect(src).not.toContain("✨");
            expect(src.match(/href="\/elevage"/g)?.length ?? 0).toBe(4);
            expect(src.match(/<a href="\/elevage" class="da-btn[^"]*"[^>]*data-variant="main"/g)?.length ?? 0).toBe(4);
        }
    });

    it("CSS DA : les boutons .da-btn des guides gardent le contraste --da-on (main) et --da-ink", () => {
        const css = read("src/app/da-wakfu.css");
        expect(css).toMatch(/\.reg-doc a\.da-btn\s*\{\s*color:\s*var\(--da-ink\)/);
        expect(css).toMatch(/\.reg-doc a\.da-btn\[data-variant="main"\]\s*\{\s*color:\s*var\(--da-on\)/);
        expect(css).toMatch(/\.reg-doc a\.da-btn\[data-variant="main"\]:hover\s*\{\s*color:\s*var\(--da-on\)/);
    });

    it("page /elevage et i18n : 3.8, badge sans Sparkles, FAQ Gen 10 = 0, libellés courants à jour", () => {
        const page = read("src/app/elevage/page.tsx");
        expect(page).not.toContain("Sparkles");
        expect(page).not.toContain("Guide & Mécaniques Dofus Unity 3.7");
        expect(page).toContain("Guide & Mécaniques Dofus Unity 3.8");
        expect(page).toContain("Guide & Mechanics Dofus Unity 3.8");
        expect(page).not.toContain("Studio Élevage 3.7 Dofus Unity");
        expect(page).not.toContain("Élevage Studio 3.7");
        expect(page).toContain("0 en Gen 10");
        expect(page).toContain("0 at Gen 10");

        const fr = read("src/lib/i18n/locales/fr.ts");
        const en = read("src/lib/i18n/locales/en.ts");
        expect(fr).toContain('heroTitle: "Studio Élevage 3.8"');
        expect(fr).not.toContain("Studio Élevage 3.7");
        expect(fr).toContain('elevageGain: "Calculateur de génération cible 3.8');
        expect(fr).toContain('guideLinkText: "Consulter le Guide Complet de l\'Éleveur 3.8"');
        expect(fr).toContain('optimakina: "Optimakina (+20% génération cible)"');
        expect(fr).toContain('animakina: "Animakina (Garantir le sexe du bébé)"');
        expect(fr).toContain('muldo: "Muldos (10 Générations)"');
        expect(en).toContain('heroTitle: "Breeding Studio 3.8"');
        expect(en).not.toContain("Breeding Studio 3.7");
        expect(en).toContain('elevageGain: "3.8 Target generation calculator');
        expect(en).toContain('guideLinkText: "Read the Complete 3.8 Breeder Guide"');
        expect(en).toContain('optimakina: "Optimakina (+20% target generation)"');
        expect(en).toContain('animakina: "Animakina (Guarantee baby sex)"');
        expect(en).toContain('volkorne: "Rhineetles (10 Generations)"');

        const header = read("src/components/layout/public-header.tsx");
        expect(header).not.toContain("Élevage Studio 3.7");
    });

    it("Studio : Génétons et XP alignés sur les tableaux du guide FR/EN (Gen 9 = 500, Gen 10 = 0 ; 10/20/30/40)", () => {
        for (const rel of [
            "src/content/guides/guide-elevage-enclos-guilde-dofus.ts",
            "src/content/guides/en/guide-elevage-enclos-guilde-dofus.ts",
        ]) {
            const guide = read(rel);
            const guideGenetons = extractGuideGenetons(guide);
            expect(Object.keys(guideGenetons), rel).toHaveLength(9);
            expect(MOUNT_GENETON_REWARDS, rel).toEqual({ ...guideGenetons, 10: 0 });
            expect(extractGuideXpTiers(guide), rel).toEqual(MOUNT_XP_PER_10S_BY_TIER);
        }

        const studio = read("src/app/elevage/_components/ElevageStudioClient.tsx");
        expect(studio).toContain("MOUNT_GENETON_REWARDS");
        expect(studio).toContain("MOUNT_XP_PER_10S_BY_TIER[catalystTier]");
        expect(studio).toContain("MOUNT_XP_PER_10S_BY_TIER[tierNum]");
        expect(studio).not.toMatch(/catalystTier \* 20|tierNum \* 20/);
        expect(studio).not.toMatch(/GENETON_TABLE/);
        expect(studio).not.toContain("Synthèse du Croisement 3.7");
        expect(studio).not.toContain("Optimakina 3.7");
        expect(studio).not.toContain("Astuce Génétons 3.7");
    });
});
