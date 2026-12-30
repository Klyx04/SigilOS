/**
 * Espace visiteur — lot « simplification & harmonisation ».
 *
 * Ce que ce verrou protège :
 *  1. l'onglet de l'espace visiteur parle le même vocabulaire que la barre publique
 *     (« Joueurs », plus « Communauté SigilOS ») ;
 *  2. la page Général ne répète plus les compteurs : un seul bandeau de 4 chiffres
 *     déclarés, une seule carte de visibilité, le formulaire d'identité à côté ;
 *  3. tous les écrans de l'espace partagent les mêmes rayons de la DA (≤ 6 px via
 *     `rounded-lg` du scope `.registre`) et les onglets restent des cibles tactiles
 *     de 44 px minimum ;
 *  4. aucune régression des ancres de visite (`data-tour`).
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/app/espace-visiteur";
const read = (path: string) => readFileSync(path, "utf8");

function walk(dir: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) files.push(...walk(full));
        else if (/\.(tsx|ts)$/.test(entry)) files.push(full.replace(/\\/g, "/"));
    }
    return files;
}

describe("Espace visiteur — navigation harmonisée", () => {
    const NAV = read(`${ROOT}/_components/visitor-nav.tsx`);

    it("l'onglet de l'annuaire s'appelle « Joueurs », comme la barre publique", () => {
        expect(NAV).toContain('label: "Joueurs"');
        expect(NAV).not.toContain("Communauté SigilOS");
    });

    it("les onglets sont des cibles tactiles de 44 px avec focus visible", () => {
        expect(NAV).toContain("min-h-11");
        expect(NAV).toContain("focus-visible:ring-2");
        expect(NAV).toContain("aria-current");
    });

    it("la coque garde le titre de l'espace et les ancres de visite", () => {
        const layout = read(`${ROOT}/layout.tsx`);
        expect(layout).toContain("Espace visiteur");
        // La coque ne porte pas de <h1> : chaque page garde son titre principal unique.
        expect(layout).not.toContain("<h1");
        expect(layout).toContain("<VisitorNav");
        expect(NAV).toContain('data-tour="visitor-nav"');
        for (const anchor of [
            "visitor-nav-general",
            "visitor-nav-notifications",
            "visitor-nav-mules",
            "visitor-nav-presentation",
            "visitor-nav-succes",
            "visitor-nav-metiers",
            "visitor-nav-community",
            "visitor-nav-settings",
        ]) {
            expect(NAV).toContain(`tour: "${anchor}"`);
        }
    });
});

describe("Espace visiteur — page Général simplifiée", () => {
    const GENERAL = read(`${ROOT}/general/page.tsx`);

    it("regroupe les quatre compteurs déclarés dans le héros, sans doublon", () => {
        for (const label of ["Succès cochés", "Avis faits", "Métiers", "Mules"]) {
            expect(GENERAL).toContain(label);
        }
        // « Avis faits » n'apparaît plus deux fois (héros + ancienne carte progression).
        expect(GENERAL.match(/Avis faits/g)).toHaveLength(1);
        expect(GENERAL).not.toContain("Ma progression");
    });

    it("garde l'identité à côté de la visibilité et les ancres du tour", () => {
        expect(GENERAL).toContain('data-tour="visitor-identity"');
        expect(GENERAL).toContain('data-tour="visitor-metamob"');
        expect(GENERAL).toContain("<IdentityForm");
        expect(GENERAL).toContain("<MetamobForm");
        expect(GENERAL).toContain("Ma visibilité");
    });

    it("propose un lien direct vers la fiche publique seulement si le profil est listé", () => {
        expect(GENERAL).toContain("profile.showOnDirectory ?");
        expect(GENERAL).toContain("visitorProfileHref");
        expect(GENERAL).toContain("Voir ma fiche publique");
        expect(GENERAL).toMatch(/profile\.showOnDirectory\s*\?\s*\(\s*<Link/);
    });

    it("parle des joueurs et non de la « communauté SigilOS » pour le lien annuaire", () => {
        expect(GENERAL).not.toContain("Voir la communauté SigilOS");
        expect(GENERAL).toContain("Voir les joueurs");
    });
});

describe("Espace visiteur — rayon et grammaire visuelle unifiés", () => {
    it("aucun écran de l'espace n'utilise un rayon hors DA (> 6 px)", () => {
        const offenders = walk(ROOT).filter((file) => /\brounded-(?:xl|2xl|3xl)\b/.test(read(file)));
        expect(offenders).toEqual([]);
    });

    it("la section partagée porte le rayon 6 px du scope registre et un en-tête lisible", () => {
        const section = read(`${ROOT}/_components/visitor-section.tsx`);
        expect(section).toContain("rounded-lg");
        expect(section).not.toContain("rounded-xl");
        expect(section).toContain("leading-relaxed");
    });
});
