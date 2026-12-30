/**
 * Garde DA Gouache du module Commandes Discord.
 *
 * Le guide membres passe sous la portée DA du dashboard, avec un en-tête
 * Gouache + scène peinte originale, des icônes Lucide (jamais d'emoji-icône)
 * et aucun motif hors DA (palette en dur, ombres, flou, dégradés, rayons > 8 px).
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const PAGE = "src/app/dashboard/[guildId]/commandes/page.tsx";
const GUIDE = "src/components/commands/CommandsVisualGuide.tsx";
const CSS = "src/app/da-wakfu.css";
const SCENE = "public/assets/illustrations/commandes/entete-commandes.webp";

const read = (path: string) => readFileSync(path, "utf8");

function codeOnly(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

const FORBIDDEN: Array<[string, RegExp]> = [
    ["palette en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline|decoration|accent|caret)-(?:[a-z]+-)?(?:zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}\b/],
    ["noir/blanc en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline)-(?:black|white)(?:\/[0-9]+)?\b/],
    ["hex en dur", /\[#[0-9a-fA-F]{3,8}\]/],
    ["emoji-icône", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u],
    ["font-black", /\bfont-black\b/],
    ["majuscules décoratives", /\buppercase\b/],
    ["rayon > 8 px", /\brounded-(?:xl|2xl|3xl)\b/],
    ["flou d'arrière-plan", /\bbackdrop-blur(?:-\w+)?\b|\bblur-(?:xl|2xl|3xl|\[)/],
    ["dégradé décoratif", /\bbg-gradient-to-/],
    ["ombre", /\bshadow(?:-\S+)?\b/],
    ["animation gratuite", /\banimate-(?:in|pulse|bounce)\b/],
    ["zoom au survol", /\bhover:scale-/],
];

describe("DA Gouache — Commandes Discord", () => {
    it("la page passe sous la portée DA et active l'en-tête Gouache avec scène", () => {
        const page = codeOnly(read(PAGE));
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toMatch(/<UnifiedModuleHeader[\s\S]*?\bgouache\b[\s\S]*?\/>/);
        expect(page).toContain('sceneSrc="/assets/illustrations/commandes/entete-commandes.webp"');
        expect(page).toContain('className="da-commandes-header"');
        expect(page).not.toMatch(/iconColor="#/);
    });

    it("la scène peinte existe en WebP léger et propre", () => {
        expect(existsSync(SCENE)).toBe(true);
        const bytes = readFileSync(SCENE);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(bytes.length).toBeLessThan(120_000);
    });

    it("le guide respecte la DA et n'utilise ni palette en dur ni emoji-icône", () => {
        const source = codeOnly(read(GUIDE));
        for (const [label, pattern] of FORBIDDEN) {
            expect(pattern.test(source), `${label} détecté dans ${GUIDE}`).toBe(false);
        }
    });

    it("les catégories portent de vraies icônes Lucide", () => {
        const source = read(GUIDE);
        expect(source).toContain("Swords");
        expect(source).toContain("UserRound");
        expect(source).toContain("ShieldAlert");
        // Plus d'icônes emoji dans la table de catégories.
        expect(source).not.toMatch(/icon:\s*"[^"]*"/);
    });

    it("le CSS porte la classe d'en-tête du module dans le groupe Gouache", () => {
        const css = read(CSS);
        expect(css).toContain(".da-commandes-header");
        expect(css).toMatch(/\.da-defis-header[^{]*\.da-commandes-header|\.da-commandes-header[^{]*\.da-defis-header/);
    });
});
