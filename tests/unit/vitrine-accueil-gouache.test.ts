/**
 * Vitrine `sigilos.fr` (`public/maintenance.html`) — DA « Gouache Wakfu ».
 *
 * La page d'accueil de production reste servie par Caddy (fichier statique) : elle doit porter
 * la même grammaire visuelle que la landing React — jetons `--da-*`, thème clair/sombre,
 * aucune ressource distante ni style inline (CSP `style-src 'self'`), et quelques illustrations
 * originales versionnées dans `/assets/landing/`.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";

const html = () => readFileSync("public/maintenance.html", "utf8");
const css = () => readFileSync("public/assets/maintenance.css", "utf8");

const ILLUSTRATIONS = [
  "/assets/landing/hero-orage.webp",
  "/assets/landing/guides-carte.webp",
  "/assets/landing/communaute-camp.webp",
];

describe("page d'accueil sigilos.fr — DA Gouache", () => {
    it("pose la portée Gouache et charge la feuille externe", () => {
        const source = html();
        expect(source).toContain('data-da="wakfu"');
        expect(source).toContain('data-block="emeraude"');
        expect(source).toContain('<link rel="stylesheet" href="/assets/maintenance.css">');
    });

    it("respecte la CSP : aucun <style> ni attribut style inline, aucune police distante", () => {
        // Les commentaires expliquent la règle et citent la forme interdite : on les retire.
        const source = html().replace(/<!--[\s\S]*?-->/g, "");
        expect(source).not.toMatch(/<style[\s>]/i);
        expect(source).not.toMatch(/\sstyle\s*=\s*["']/i);
        expect(source).not.toMatch(/fonts\.(googleapis|gstatic)\.com/i);
        expect(css()).not.toMatch(/@import|https?:\/\//i);
    });

    it("la feuille reprend les jetons Gouache et gère clair + sombre", () => {
        const styles = css();
        expect(styles).toContain("--da-page:");
        expect(styles).toContain("--da-ink:");
        expect(styles).toContain("--da-acc-ink:");
        expect(styles).toContain("prefers-color-scheme: light");
        expect(styles).toContain("prefers-reduced-motion: reduce");
    });

    it("affiche quelques illustrations originales, dimensionnées et chargées utilement", () => {
        const source = html();
        for (const src of ILLUSTRATIONS) {
            expect(source, `illustration absente : ${src}`).toContain(src);
            const file = `public${src}`;
            expect(existsSync(file), `fichier absent : ${file}`).toBe(true);
            const bytes = readFileSync(file);
            expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
            expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
            expect(statSync(file).size, `poids minimal : ${src}`).toBeGreaterThan(20_000);
        }
        expect(source).toMatch(/hero-orage\.webp[^>]*width="1600"[^>]*height="900"/s);
        expect(source).toMatch(/width="1600"[\s\S]*?height="900"[\s\S]*?loading="lazy"/);
        expect(source).toMatch(/alt="Illustration peinte/);
    });

    it("garde le contrat SEO et les liens de la vitrine", () => {
        const source = html();
        expect(source).toContain('<meta name="robots" content="noindex, nofollow">');
        expect(source).toContain("FAQPage");
        expect(source).toContain('href="https://beta.sigilos.fr"');
        expect(source).not.toMatch(/href="\/demo/);
    });
});
