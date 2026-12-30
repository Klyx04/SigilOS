/**
 * Garde DA Gouache + lisibilité du module Planning.
 *
 * Constat user : « ce scroll infernal du planning, icône classe, praticabilité,
 * gouache etc ». Le planning passe sous la portée DA, abandonne le double scroll
 * (conteneur 68vh + min-width 800px) et les motifs hors DA, affiche l'icône de
 * classe des membres et propose une vue mobile jour par jour.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const PAGE = "src/app/dashboard/[guildId]/planning/page.tsx";
const CALENDAR = "src/components/directory/guild-absence-calendar.tsx";
const EDIT = "src/components/directory/planning-edit-button.tsx";
const CSS = "src/app/da-wakfu.css";
const SCENE = "public/assets/illustrations/planning/entete-planning.webp";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

describe("DA Gouache — Planning", () => {
    it("la page vit sous la portée DA avec en-tête Gouache et scène peinte", () => {
        const page = codeOnly(read(PAGE));
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("da-planning-page");
        expect(page).toMatch(/<UnifiedModuleHeader[\s\S]*?\bgouache\b[\s\S]*?\/>/);
        expect(page).toContain('sceneSrc="/assets/illustrations/planning/entete-planning.webp"');
        expect(page).toContain('className="da-planning-header"');
        expect(page).not.toMatch(/iconColor="#/);
    });

    it("la scène peinte existe en WebP léger et propre", () => {
        expect(existsSync(SCENE)).toBe(true);
        const bytes = readFileSync(SCENE);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(bytes.length).toBeLessThan(120_000);
    });

    it("le planning n'a plus de double scroll ni de largeur fixe 800 px", () => {
        const source = codeOnly(read(CALENDAR));
        expect(source).not.toContain("max-h-[68vh]");
        expect(source).not.toContain("min-w-[800px]");
        expect(source).not.toContain("onScroll=");
        expect(source).not.toContain("overflow-auto");
        expect(source).not.toContain("overflow-y-auto max-h");
    });

    it("le planning affiche l'icône de classe et une vue mobile sans débordement", () => {
        const source = read(CALENDAR);
        expect(source).toContain("ClassIcon");
        expect(source).toContain("lg:hidden");
        expect(source).toMatch(/className="hidden[^"]*\blg:block\b/);
    });

    it("aucun motif hors DA dans le planning (palette, ombres, flou, rayons, dégradés)", () => {
        const source = codeOnly(read(CALENDAR));
        const forbidden: Array<[string, RegExp]> = [
            ["palette en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/],
            ["rayon > 12 px", /\brounded-(?:2xl|3xl|\[2rem\])\b/],
            ["flou", /\bbackdrop-blur|\bblur-(?:xl|2xl|3xl|\[)/],
            ["ombre", /\bshadow-(?:sm|md|lg|xl|2xl)\b/],
            ["dégradé", /\bbg-gradient-to-/],
            ["glass", /\bglass-premium\b/],
            ["emoji-icône", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u],
        ];
        for (const [label, pattern] of forbidden) {
            expect(pattern.test(source), `${label} détecté dans ${CALENDAR}`).toBe(false);
        }
    });

    it("la modale d'édition du planning passe sous la portée DA", () => {
        const source = read(EDIT);
        expect(source).toContain("DA_DASHBOARD_SCOPE");
        expect(source).toContain("da-modal");
        expect(source).toContain("da-portal");
    });

    it("le CSS porte l'en-tête Planning dans le groupe Gouache et les crochets du module", () => {
        const css = read(CSS);
        expect(css).toContain(".da-planning-header");
        expect(css).toMatch(/\.da-defis-header[^{]*\.da-planning-header|\.da-planning-header[^{]*\.da-defis-header/);
        expect(css).toContain(".da-planning-toolbar");
    });
});
