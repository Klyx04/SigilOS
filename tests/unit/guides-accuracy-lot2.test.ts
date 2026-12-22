import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("Lot 2 — véracité des 7 guides publics FR", () => {
    it("élevage : corrige les Volkornes/Muldos sauvages, retire Gen 10 +500, rétablit additif/parent, détaille le clonage, couvre la 3.8 et remplit tous les alt", () => {
        const src = read("src/content/guides/guide-elevage-enclos-guilde-dofus.ts");
        // Volkornes sauvages (Prélèvement cornu)
        expect(src).toContain("Ébène, Indigo, Pourpre et Orchidée");
        expect(src).not.toContain("Volkornes sauvages (Amande, Doré, Ébène, Indigo)");
        // Muldos sauvages (Prélèvement marin)
        expect(src).toContain("5 Muldos sauvages");
        expect(src).toContain("Orchidée");
        // Génétons : plus de Gen 10 +500, règle additive par parent présente
        expect(src).not.toMatch(/Gen 10[\s\S]{0,220}?\+500/);
        expect(src).toMatch(/additif|additionn/i);
        // Clonage : 50/50, perte capacité, jauges à 0, conservation du nom (3.7)
        expect(src).toMatch(/50\s*\/\s*50|50%/);
        expect(src).toMatch(/perd sa capacit[eé]/i);
        expect(src).toMatch(/jauges.*z[eé]ro/i);
        expect(src).toMatch(/nom/i);
        // MàJ 3.8 : fin du brisage des montures
        expect(src).toMatch(/3\.8/);
        expect(src).toMatch(/suppression du brisage|ne peuvent plus [eê]tre bris[eé]es/i);
        // Enclos : capacité 10 montures, 2 jauges actives max
        expect(src).toMatch(/10 montures/);
        expect(src).toMatch(/2 jauges actives/);
        // Harmonisation Apprivoisement de monture
        expect(src).not.toContain("avec le sort Apprivoisement de monture.");
        // Maillage interne
        expect(src).toContain('href="/almanax"');
        expect(src).toContain('href="/guides/guide-brisage-rentabilite-runes"');
        // Zéro alt vide
        expect(src).not.toMatch(/alt=""/);
    });

    it("guilde : corrige les seuils Jalon 1 / Jalon 4, ajoute le tableau complet 5 paliers × 4 jalons, la règle mardi, la courbe 1 890 XP et le maillage", () => {
        const src = read("src/content/guides/creer-gerer-guilde-dofus-2026.ts");
        expect(src).toContain("Créer et gérer sa guilde Dofus 3");
        // Vrais seuils Jalon 1 présents
        expect(src).toContain("5 000");
        expect(src).toContain("1 890");
        // Règle des reconnaissances
        expect(src).toMatch(/au moins une mission|1 mission/i);
        expect(src).toMatch(/mardi/i);
        // Maillage interne
        expect(src).toContain('href="/guides/gerer-discord-guilde-dofus"');
        expect(src).toContain('href="/guides/raid-gigalodon-dofus-guide"');
        expect(src).toContain('href="/guides/raid-sanctuaire-jardins-eternels-dofus-guide"');
        expect(src).toContain('href="/guilds"');
        // Contenu étoffé (>= 1 400 mots)
        const words = src.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().split(/\s+/).length;
        expect(words).toBeGreaterThanOrEqual(1400);
    });

    it("brisage : couvre la MàJ 3.8 (fin brisage montures + taxe modif HDV 2%), remplit tous les alt et lie FM + élevage", () => {
        const src = read("src/content/guides/guide-brisage-rentabilite-runes.ts");
        expect(src).toMatch(/3\.8/);
        expect(src).toMatch(/montures.*familiers.*montiliers/i);
        expect(src).toMatch(/Chacha/);
        expect(src).toMatch(/modification.*2\s*%/i);
        expect(src).toContain('href="/guides/poids-runes-forgemagie-dofus"');
        expect(src).not.toMatch(/alt=""/);
    });

    it("forgemagie : corrige Transcendance, nuance exo > 20, ajoute la FAQ, lie brisage et remplit tous les alt", () => {
        const src = read("src/content/guides/poids-runes-forgemagie-dofus.ts");
        expect(src).not.toContain("(jet naturel parfait au maximum)");
        expect(src).toMatch(/aucun over et aucun exo/i);
        expect(src).toMatch(/Questions fr[eé]quentes/i);
        expect(src).toContain('href="/guides/guide-brisage-rentabilite-runes"');
        expect(src).not.toMatch(/alt=""/);
    });

    it("gigalodon : remplace /dashboard par /carte-du-monde, corrige Lapiz et lie le guide guilde", () => {
        const src = read("src/content/guides/guide-gigalodon-dofus.ts");
        expect(src).not.toContain('href="/dashboard"');
        expect(src).toContain('href="/carte-du-monde"');
        expect(src).not.toContain("Lapiz");
        expect(src).toContain("Lapis");
        expect(src).toContain('href="/guides/creer-gerer-guilde-dofus-2026"');
    });

    it("sanctuaire : clarifie la croix du Clos, étoffe les 4 Gardiens, corrige &amp; dans h2 et lie Gigalodon + guilde", () => {
        const src = read("src/content/guides/guide-sanctuaire-jardins-eternels.ts");
        expect(src).toContain("[10,20]");
        expect(src).toContain("[12,20]");
        expect(src).not.toMatch(/<h2>[^<]*&amp;[^<]*<\/h2>/);
        expect(src).toContain('href="/guides/raid-gigalodon-dofus-guide"');
        expect(src).toContain('href="/guides/creer-gerer-guilde-dofus-2026"');
    });

    it("discord : corrige Ouginiak et mentions bannie et lie guilde + raids", () => {
        const src = read("src/content/guides/gerer-discord-guilde-dofus.ts");
        expect(src).not.toContain("Ouginiak");
        expect(src).not.toMatch(/mentions bannie(?!s)/);
        expect(src).toContain("mentions bannies");
        expect(src).toContain('href="/guides/creer-gerer-guilde-dofus-2026"');
        expect(src).toContain('href="/guides/raid-gigalodon-dofus-guide"');
        expect(src).toContain('href="/guides/raid-sanctuaire-jardins-eternels-dofus-guide"');
    });
});

describe("Lot 2 — miroirs EN alignés sur les corrections critiques", () => {
    it("corrige le lien /dashboard dans Gigalodon EN et Gen 10 dans Élevage EN", () => {
        const gigaEn = read("src/content/guides/en/guide-gigalodon-dofus.ts");
        expect(gigaEn).not.toContain('href="/dashboard"');
        expect(gigaEn).toContain('href="/carte-du-monde"');
        const elevEn = read("src/content/guides/en/guide-elevage-enclos-guilde-dofus.ts");
        expect(elevEn).not.toMatch(/Gen 10[\s\S]{0,220}?\+500/);
        expect(elevEn).toMatch(/3\.8/);
        const brisEn = read("src/content/guides/en/guide-brisage-rentabilite-runes.ts");
        expect(brisEn).toMatch(/3\.8/);
    });
});

describe("Lot 2 — maillage global (bloc Guides liés sur la fiche guide)", () => {
    it("affiche une section Guides liés en bas de src/app/guides/[slug]/page.tsx", () => {
        const page = read("src/app/guides/[slug]/page.tsx");
        expect(page).toContain("getPublishedGuides(");
        expect(page).toMatch(/relatedGuides|guidesLi[eé]s/i);
    });
});
