/**
 * Garde DA Gouache + allègement de la Galerie Stuff.
 *
 * Constat user du 28/12/2026 : la galerie lague encore, le hero est lourd et
 * dupliqué avec l'en-tête, et chaque carte monte le `DofusbookPreview` complet
 * (~1 100 lignes + 16 tooltips Radix). Désormais :
 *  - la page passe sous la portée DA avec un en-tête Gouache + scène peinte ;
 *  - la carte build est légère (tête + emblème de classe, slots d'objets sans
 *    tooltip, stats clés, auteur, actions) et la fiche complète n'est montée
 *    qu'à l'ouverture de la modale (`modalOnly`) ;
 *  - plus de palette en dur, d'emoji-icône ni de hero dupliqué.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const PAGE = "src/app/dashboard/[guildId]/galerie-stuff/page.tsx";
const CLIENT = "src/app/dashboard/[guildId]/galerie-stuff/gallery-client.tsx";
const BUILD_CARD = "src/app/dashboard/[guildId]/galerie-stuff/gallery-build-card.tsx";
const SKIN_CARD = "src/app/dashboard/[guildId]/galerie-stuff/gallery-skin-card.tsx";
const CSS = "src/app/da-wakfu.css";
const SCENE = "public/assets/illustrations/galerie/entete-galerie.webp";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const FORBIDDEN: Array<[string, RegExp]> = [
    ["palette en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/],
    ["hex en dur", /\[#[0-9a-fA-F]{3,8}\]/],
    ["emoji-icône", /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u],
    ["font-black", /\bfont-black\b/],
    ["majuscules décoratives", /\buppercase\b/],
    ["rayon > 16 px", /\brounded-(?:3xl|\[2rem\])/],
    ["flou d'arrière-plan", /\bbackdrop-blur(?:-\w+)?\b|\bblur-(?:xl|2xl|3xl|\[)/],
    ["dégradé décoratif", /\bbg-gradient-to-/],
    ["glass", /\bglass-premium\b/],
];

describe("DA Gouache — Galerie Stuff", () => {
    it("la page vit sous la portée DA avec en-tête Gouache et scène peinte", () => {
        const page = codeOnly(read(PAGE));
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("da-galerie-page");
        expect(page).toMatch(/<UnifiedModuleHeader[\s\S]*?\bgouache\b[\s\S]*?\/>/);
        expect(page).toContain('sceneSrc="/assets/illustrations/galerie/entete-galerie.webp"');
        expect(page).toContain('className="da-galerie-header"');
        expect(page).not.toMatch(/iconColor="#/);
    });

    it("la scène peinte existe en WebP léger et propre", () => {
        expect(existsSync(SCENE)).toBe(true);
        const bytes = readFileSync(SCENE);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(bytes.length).toBeLessThan(120_000);
    });

    it("plus de hero dupliqué ni de fond lourd dans la galerie", () => {
        const client = codeOnly(read(CLIENT));
        expect(client).not.toContain("gallery-hero-bg");
        expect(client).not.toContain("Galerie Équipements");
        expect(client).not.toContain("Galerie <span");
    });

    it("la carte build est légère et ne monte pas le preview complet par carte", () => {
        const client = codeOnly(read(CLIENT));
        const card = codeOnly(read(BUILD_CARD));
        expect(card).not.toContain("<DofusbookPreview");
        expect(card).not.toContain('from "@/components/dofus/dofusbook-preview"');
        expect(card).not.toContain("Tooltip");
        expect(card).toContain("da-galerie-paperdoll");
        expect(card).toContain("da-galerie-paperdoll-sprite");
        expect(card).toContain("/assets/dofus/classes/renders/${cls.id}.webp");
        expect(card).toContain("SpriteGround");
        expect(card).not.toContain("da-galerie-stage-sprite");
        expect(card).not.toContain("da-galerie-stage-base");
        expect(card).toContain("dofusbookItemIconUrl");
        // Une seule occurrence du preview complet : la modale, montée à la demande.
        expect(client.match(/<DofusbookPreview/g)?.length ?? 0).toBe(1);
        expect(client).toContain("modalOnly");
        expect(client).toContain("modalGouache");
    });

    it("la galerie garde sa barre de filtres opaque et ses cartes en content-visibility", () => {
        const client = read(CLIENT);
        expect(client).toContain("sticky top-0 z-30");
        expect(client).toMatch(/className="[^"]*bg-surface border border-border\/80 rounded-2xl/);
        expect(client.match(/cv-auto/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    });

    it("les cartes et la page respectent la DA (aucune palette en dur ni emoji-icône)", () => {
        for (const file of [CLIENT, BUILD_CARD, SKIN_CARD]) {
            const source = codeOnly(read(file));
            for (const [label, pattern] of FORBIDDEN) {
                expect(pattern.test(source), `${label} détecté dans ${file}`).toBe(false);
            }
        }
    });

    it("le CSS porte l'en-tête Galerie dans le groupe Gouache et les crochets du module", () => {
        const css = read(CSS);
        expect(css).toContain(".da-galerie-header");
        expect(css).toMatch(/\.da-defis-header[^{]*\.da-galerie-header|\.da-galerie-header[^{]*\.da-defis-header/);
        expect(css).toContain(".da-galerie-page .da-galerie-card");
        expect(css).toContain(".da-galerie-page .da-galerie-toolbar");
    });
});
