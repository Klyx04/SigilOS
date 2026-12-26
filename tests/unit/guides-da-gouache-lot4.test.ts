import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { extractFaqFromHtml, guideThemeFor } from "@/lib/guide-theme";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("Lot 4 — guideThemeFor & extractFaqFromHtml", () => {
    it("associe un bloc DA Gouache et un visuel existant à chaque guide (gouache sauf visuel réel des raids)", () => {
        const landingWebp = /^\/assets\/landing\/[a-z0-9-]+\.webp$/;
        const cases = [
            ["guide-elevage-enclos-guilde-dofus", "ocre", landingWebp],
            ["poids-runes-forgemagie-dofus", "ocre", landingWebp],
            ["guide-brisage-rentabilite-runes", "ocre", landingWebp],
            ["raid-gigalodon-dofus-guide", "cauchemar", /^\/assets\/calendar\/calendar_raid_gigalodon\.jpg$/],
            ["raid-sanctuaire-jardins-eternels-dofus-guide", "cauchemar", /^\/assets\/calendar\/calendar_raid_sanctuaire\.jpg$/],
            ["creer-gerer-guilde-dofus-2026", "emeraude", landingWebp],
            ["gerer-discord-guilde-dofus", "emeraude", landingWebp],
        ] as const;

        for (const [slug, expectedBlock, bannerPattern] of cases) {
            const theme = guideThemeFor(slug);
            expect(theme.block).toBe(expectedBlock);
            expect(theme.banner).toMatch(bannerPattern);
            expect(existsSync(path.join(ROOT, "public", theme.banner.replace(/^\/+/, ""))), theme.banner).toBe(true);
        }
    });

    it("extrait proprement les paires Q/R d'une section FAQ HTML (FR et EN)", () => {
        const frHtml = `
            <h2>6. XP métier</h2>
            <p>Texte normal.</p>
            <h2>7. Questions fréquentes</h2>
            <h3>Quelle est la probabilité d'un exo PA ?</h3>
            <p>Elle est fixée à <strong>1 %</strong> par tentative.</p>
            <h3>Combien de paliers ?</h3>
            <p>Cinq paliers au total.</p>
        `;
        expect(extractFaqFromHtml(frHtml)).toEqual([
            { question: "Quelle est la probabilité d'un exo PA ?", answer: "Elle est fixée à 1 % par tentative." },
            { question: "Combien de paliers ?", answer: "Cinq paliers au total." },
        ]);

        const enHtml = `
            <h2>7. Frequently Asked Questions</h2>
            <h3>What is the chance of an AP exo?</h3>
            <p>It is fixed at <strong>1%</strong> per attempt.</p>
        `;
        expect(extractFaqFromHtml(enHtml)).toEqual([
            { question: "What is the chance of an AP exo?", answer: "It is fixed at 1% per attempt." },
        ]);
    });

    it("retourne un tableau vide sans section FAQ", () => {
        expect(extractFaqFromHtml("<h2>I. Intro</h2><p>Bonjour</p>")).toEqual([]);
    });

    it("neutralise le double décodage et les balises dans les réponses FAQ (CodeQL #144/#145)", () => {
        const html = `
            <h2>Questions fréquentes</h2>
            <h3>Q1</h3><p>&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;</p>
            <h3>Q2</h3><p><img src="x" onerror="alert(1)">Texte <strong>sûr</strong></p>
        `;
        expect(extractFaqFromHtml(html)).toEqual([
            { question: "Q1", answer: "&lt;script&gt;alert(1)&lt;/script&gt;" },
            { question: "Q2", answer: "Texte sûr" },
        ]);
    });
});

describe("Lot 4 — DA Gouache Wakfu sur /guides et /guides/[slug]", () => {
    it("enveloppe /guides dans da-public avec DaWakfuFilters et la bannière guides-carte.webp", () => {
        const page = read("src/app/guides/page.tsx");
        expect(page).toContain('data-da="wakfu"');
        expect(page).toContain("da-public");
        expect(page).toContain("<DaWakfuFilters");
        expect(page).toContain('surface="wakfu"');
        expect(page).toContain("/assets/landing/guides-carte.webp");
    });

    it("enveloppe /guides/[slug] dans da-public avec le bloc du guide, bannière gouache et FAQPage JSON-LD", () => {
        const page = read("src/app/guides/[slug]/page.tsx");
        expect(page).toContain('data-da="wakfu"');
        expect(page).toContain("data-block={theme.block}");
        expect(page).toContain("da-public");
        expect(page).toContain("<DaWakfuFilters");
        expect(page).toContain('surface="wakfu"');
        expect(page).toContain("extractFaqFromHtml");
        expect(page).toContain('"@type": "FAQPage"');
    });

    it("garde tous les onglets guide-tab-pane visibles dans DocContent (fin du display:none nuisible au SEO)", () => {
        const docContent = read("src/components/doc/doc-content.tsx");
        expect(docContent).not.toContain("pane.style.display = 'none'");
        expect(docContent).not.toContain("pane.classList.add('hidden')");
    });

    it("n'embarque plus de classes legacy bg-zinc-900/shadow-2xl/bg-gradient-to- dans les guides FR", () => {
        const guides = [
            "src/content/guides/creer-gerer-guilde-dofus-2026.ts",
            "src/content/guides/guide-brisage-rentabilite-runes.ts",
            "src/content/guides/guide-elevage-enclos-guilde-dofus.ts",
        ];
        for (const rel of guides) {
            const src = read(rel);
            expect(src, rel).not.toMatch(/bg-zinc-900|bg-zinc-950|shadow-xl|shadow-2xl|bg-gradient-to-/);
        }
    });
});
