import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { SERP_TITLE_MAX_LENGTH, SERP_DESCRIPTION_MAX_LENGTH, buildAlmanaxTitle, composeBossLevelSuffix, composeBossTitle } from "@/lib/seo";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("SEO 2027 — assainissement indexation, assets et garde-fous", () => {
    it("robots.txt autorise les assets Dofus et les assets Next sans ouvrir /api/", () => {
        const robots = read("src/app/robots.ts");
        expect(robots).toContain("'/api/assets-dofus/'");
        // /api/ reste bloqué : l'allowlist ciblée ne doit jamais devenir un blanket allow.
        expect(robots).toMatch(/disallow:[\s\S]*?'\/api\/'/);
        expect(robots).not.toMatch(/disallow:[\s\S]*?'\/_next\/'/);
        // /bestiaire reste crawlable pour que Google lise le noindex par fiche.
        expect(robots).toContain("'/bestiaire'");
    });

    it("le proxy d'assets borne les ids et limite les cache-miss coûteux", () => {
        const route = read("src/app/api/assets-dofus/[type]/[id]/route.ts");
        expect(route).toMatch(/MAX_ASSET_ID_LENGTH/);
        expect(route).toMatch(/rawId\.length\s*>/);
        expect(route).toContain("rateLimit(");
        expect(route).toMatch(/cache-miss|asset-fetch|miss/i);
    });

    it("le hub bestiaire n'expose plus de liens cachés sr-only et gate les liens sur indexable", () => {
        const page = read("src/app/bestiaire/page.tsx");
        const client = read("src/app/bestiaire/_components/bestiary-monster-card.tsx");
        const actions = read("src/server/actions/game-data-actions.ts");

        // Le sr-only de 7 548 liens (aria-hidden) servait uniquement Googlebot : lien caché =
        // pratique trompeuse, et 3 326 de ces pages sont noindex.
        expect(page).not.toMatch(/sr-only[\s\S]{0,200}href=\{`\/bestiaire\/\$\{monster\.slug\}`\}/);
        expect(page).not.toContain("Liens de maillage interne et rendu serveur");
        expect(page).not.toContain("aria-hidden=\"true\"");

        // Le client rend les fiches indexables en <Link> et les noindex en bouton (navigation JS,
        // même rendu pour tout le monde) : aucun <a href> vers une page noindex dans le HTML.
        expect(actions).toMatch(/indexable:\s*documented\.has\(slug\)/);
        expect(actions).toContain("indexable: boolean");
        expect(client).toContain("monster.indexable");
        expect(client).toContain("router.push(`/bestiaire/${monster.slug}`)");
        expect(client).toContain("useRouter");
    });

    it("les hubs /boss et /bestiaire tiennent dans les bornes SERP", () => {
        const fr = read("src/lib/i18n/locales/fr.ts");
        const en = read("src/lib/i18n/locales/en.ts");
        for (const source of [fr, en]) {
            const title = source.match(/bossPage:\s*\{[\s\S]*?metaTitle:\s*"([^"]+)"/)?.[1] ?? "";
            const desc = source.match(/bossPage:\s*\{[\s\S]*?metaDesc:\s*"([^"]+)"/)?.[1] ?? "";
            expect(title.length).toBeGreaterThan(0);
            expect(title.length).toBeLessThanOrEqual(SERP_TITLE_MAX_LENGTH);
            expect(desc.length).toBeGreaterThan(0);
            expect(desc.length).toBeLessThanOrEqual(SERP_DESCRIPTION_MAX_LENGTH);
        }
    });

    it("Almanax porte la date du jour dans son titre SERP et son H1", () => {
        const page = read("src/app/almanax/page.tsx");
        expect(page).toContain("buildAlmanaxTitle");
        expect(page).toMatch(/<h1[^>]*>[\s\S]*todayDateFormatted[\s\S]*<\/h1>/);
        expect(buildAlmanaxTitle("Almanax du jour : offrande, bonus et calendrier", "23 décembre 2026"))
            .toMatch(/^Almanax du jour \(23 décembre 2026\)/);
        expect(buildAlmanaxTitle("Almanax du jour : offrande, bonus et calendrier", "23 décembre 2026").length)
            .toBeLessThanOrEqual(60);
        expect(buildAlmanaxTitle("Almanax du jour : offrande, bonus et calendrier", null))
            .toBe("Almanax du jour : offrande, bonus et calendrier");
        // EN : pas de français codé en dur ; préfixe/qualificatif localisés fournis par l'appelant.
        const en = buildAlmanaxTitle("Daily Dofus Almanax: tribute, bonus & calendar", "23 December 2026", {
            prefix: "Daily Dofus Almanax",
            qualifier: "tribute & bonus",
        });
        expect(en).toMatch(/^Daily Dofus Almanax \(23 December 2026\)/);
        expect(en).not.toMatch(/offrande|bonus et/);
        expect(en.length).toBeLessThanOrEqual(60);
    });

    it("les fiches boss homonymes -2 reçoivent un titre distinct même avec un libellé long", () => {
        expect(composeBossLevelSuffix(30, "Niv.", "Aventure")).toBe("(Niv. 30 — Aventure)");
        expect(composeBossLevelSuffix(200, "Niv.", null)).toBe("(Niv. 200)");
        const title = composeBossTitle("Fardeau de l'Historienne", 30, "Niv.", "sorts, portées, résistances", "Aventure");
        expect(title).toBe("Fardeau de l'Historienne (Niv. 30 — Aventure)");
        expect(title.length).toBeLessThanOrEqual(60);
        // Même avec un libellé de variante très long, le suffixe reste distinct et borné.
        const longLabel = composeBossTitle("Fardeau de l'Historienne", 30, "Niv.", "sorts", "Archives d'Écorce Aventure Spéciale Très Longue");
        expect(longLabel).not.toBe(composeBossTitle("Fardeau de l'Historienne", 200, "Niv.", "sorts"));
        expect(longLabel).toContain("Fardeau de l'Historienne");
        expect(longLabel.length).toBeLessThanOrEqual(60);
        const page = read("src/app/boss/[dungeonId]/page.tsx");
        expect(page).toContain("composeBossTitle");
        expect(page).toMatch(/\/-2\$\//);
    });

    it("le sitemap ne publie plus de lastmod artificiel (hub, Almanax, monstres non synchronisés)", () => {
        const sitemap = read("src/app/sitemap.ts");
        expect(sitemap).not.toMatch(/almanax[\s\S]{0,400}lastModified:\s*now/);
        expect(sitemap).not.toMatch(/url:\s*`\$\{baseUrl\}\/bestiaire`[\s\S]{0,200}lastModified:\s*now/);
        expect(sitemap).not.toMatch(/monster\.lastSyncedAt\s*\?\?\s*now/);
        expect(sitemap).toContain("if (monster.lastSyncedAt)");
    });

    it("un skill SEO projet documente mesure, indexation, sécurité et anti-cloaking", () => {
        const skillPath = ".agents/skills/seo/SKILL.md";
        expect(existsSync(path.join(ROOT, skillPath))).toBe(true);
        const skill = read(skillPath);
        expect(skill).toMatch(/name:\s*seo/);
        expect(skill).toContain("beta.sigilos.fr");
        expect(skill).toContain("sigilos.fr");
        expect(skill).toMatch(/cloaking|liens cachés/i);
        expect(skill).toMatch(/noindex/);
        expect(skill).toMatch(/21.?30 jours/i);
        expect(read("AGENTS.md")).toContain(".agents/skills/seo/");
    });
});
