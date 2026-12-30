/**
 * Documentation — lot D-4 : refonte visuelle « Gouache Wakfu ».
 *
 * Verrouille les règles mesurables de la DA sur les trois surfaces docs :
 *  - `src/app/docs/**` (hub, article, layout, états) ;
 *  - `src/components/doc/**` (drawer, contenu, recherche, pagination, fil d'Ariane) ;
 *  - `src/app/god/docs/**` (console God d'édition).
 *
 * Et ce qui ne doit JAMAIS revenir : voile flou, palette Tailwind en dur, hex
 * dans les classes, gros rayons, ombres molles, emoji-icône, dégradé de titre.
 * Le socle `--da-*` vit dans `src/app/da-wakfu.css` (déjà verrouillé par
 * `da-wakfu.test.ts`).
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const DOC_ROOTS = ["src/app/docs", "src/components/doc", "src/app/god/docs"];

function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
        const full = join(dir, entry).replace(/\\/g, "/");
        return statSync(full).isDirectory() ? walk(full) : /\.tsx?$/.test(entry) ? [full] : [];
    });
}

const DOC_FILES = DOC_ROOTS.flatMap(walk);
const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

/** Palette Tailwind nommée : seuls les tokens sémantiques sont admis. */
const HARD_PALETTE = /\b(?:bg|text|border|from|via|to|ring|fill|stroke|shadow|outline|divide|placeholder|decoration)-(?:amber|teal|emerald|sky|rose|zinc|slate|gray|neutral|indigo|violet|purple|pink|red|orange|yellow|lime|green|cyan|blue|fuchsia|white|black)(?:-\d{2,3})?(?:\/\d+)?\b/;
const HEX = /#[0-9a-fA-F]{3,8}\b/;

describe("Documentation Gouache — portée de la DA", () => {
    it("le layout /docs pose la portée dashboard + grain + passerelle", () => {
        const layout = read("src/app/docs/layout.tsx");
        expect(layout).toMatch(/import \{ DA_DASHBOARD_SCOPE \} from "@\/lib\/da-scope"/);
        expect(layout).toMatch(/\{\.\.\.DA_DASHBOARD_SCOPE\}/);
        expect(layout).toContain("da-portal");
        expect(layout).toContain("da-grain");
        // L'état « accès réservé » est une surface publique Gouache.
        expect(layout).toMatch(/data-da="wakfu"[\s\S]{0,160}da-public da-grain/);
    });

    it("la console God et l'éditeur portent la portée, y compris les listes Radix", () => {
        const page = read("src/app/god/docs/page.tsx");
        expect(page).toMatch(/\{\.\.\.DA_DASHBOARD_SCOPE\}/);
        expect(page).toContain("da-portal");

        const editor = read("src/app/god/docs/_components/doc-editor.tsx");
        expect(editor).toMatch(/\{\.\.\.DA_DASHBOARD_SCOPE\}/);
        expect(editor).toContain("da-portal");
        // SelectContent sort de l'arbre React : il reçoit la portée + la passerelle.
        expect(editor).toMatch(/<SelectContent\s+\{\.\.\.DA_DASHBOARD_SCOPE\}\s+className="da-portal/);
    });

    it("le drawer contextuel et la recherche portent la portée hors arbre", () => {
        const drawer = read("src/components/doc/doc-drawer.tsx");
        expect(drawer).toMatch(/\{\.\.\.DA_DASHBOARD_SCOPE\}/);
        expect(drawer).toContain("da-portal");
        expect(drawer).toContain("da-grain");
        expect(drawer).toContain("da-docs-drawer");

        const search = read("src/components/doc/docs-search.tsx");
        expect(search).toMatch(/\{\.\.\.DA_DASHBOARD_SCOPE\}/);
        expect(search).toContain("da-portal");
        expect(search).toContain("da-modal");
        expect(search).toContain("da-docs-search-dialog");
    });

    it("le hub, l'article, le contenu et le drawer sont habillés en classes da-docs-*", () => {
        expect(read("src/app/docs/page.tsx")).toMatch(/da-docs-hero[\s\S]*da-docs-cat/);
        expect(read("src/app/docs/page.tsx")).toContain("<DocsSearch guildId={guildId} />");
        expect(read("src/app/docs/[...slug]/_components/doc-viewer.tsx")).toContain("da-docs-badge");
        expect(read("src/components/doc/doc-content.tsx")).toContain("da-docs-doc");
        expect(read("src/components/doc/doc-content.tsx")).toContain("da-docs-lightbox");
        expect(read("src/components/doc/doc-drawer.tsx")).toContain("da-docs-btn");
    });

    it("la feuille Gouache définit les classes docs avec les tokens --da-*", () => {
        const css = read("src/app/da-wakfu.css");
        const block = css.slice(css.indexOf("/* ═══ Documentation"));
        expect(block, "bloc Documentation absent").not.toBe("");
        expect(block).toContain(".da-docs-hero");
        expect(block).toContain(".da-docs-cat");
        expect(block).toContain('[data-da="wakfu"] .da-docs-doc');
        expect(block).toContain(".da-docs-drawer");
        expect(block).toMatch(/\.da-docs-drawer\s*\{[^}]*background:\s*var\(--da-panel\)/);
        expect(block).not.toMatch(/backdrop-filter|backdrop-blur/);
    });
});

describe("Documentation Gouache — interdits visuels", () => {
    it("aucun flou d'arrière-plan", () => {
        for (const file of DOC_FILES) {
            const source = codeOnly(read(file));
            expect(source, `${file} : backdrop-blur`).not.toMatch(/backdrop-blur|backdrop-filter/);
            expect(source, `${file} : blur-`).not.toMatch(/\bblur-[a-z0-9[]/);
        }
    });

    it("aucune couleur de palette Tailwind en dur ni hex dans les classes", () => {
        for (const file of DOC_FILES) {
            const source = codeOnly(read(file));
            expect(source, `${file} : palette en dur`).not.toMatch(HARD_PALETTE);
            expect(source, `${file} : hex en dur`).not.toMatch(HEX);
        }
    });

    it("aucun grand rayon, aucune ombre molle, aucun font-black ni tracking extrême", () => {
        for (const file of DOC_FILES) {
            const source = codeOnly(read(file));
            expect(source, `${file} : rayon`).not.toMatch(/rounded-(?:2xl|3xl|\[2rem\])/);
            expect(source, `${file} : ombre`).not.toMatch(/shadow-(?:2xl|xl)\b/);
            expect(source, `${file} : graisse`).not.toMatch(/font-black/);
            expect(source, `${file} : tracking`).not.toMatch(/tracking-widest/);
            expect(source, `${file} : dégradé`).not.toMatch(/bg-gradient-to-/);
        }
    });

    it("aucun emoji-icône dans le code docs", () => {
        for (const file of DOC_FILES) {
            expect(read(file), `${file} : emoji-icône`).not.toMatch(/\p{Extended_Pictographic}/u);
        }
    });

    it("le drawer ne garde ni voile flou ni ombre ni couleur d'ambre/teal en dur", () => {
        const source = codeOnly(read("src/components/doc/doc-drawer.tsx"));
        expect(source).not.toMatch(/backdrop-blur|shadow-2xl|rounded-2xl/);
        expect(source).not.toMatch(/amber-\d|teal-\d|text-white/);
    });

    it("le badge Staff de l'article n'est plus en ambre Tailwind", () => {
        const source = codeOnly(read("src/app/docs/[...slug]/_components/doc-viewer.tsx"));
        expect(source).not.toMatch(/amber-\d|font-black|tracking-widest/);
        expect(source).toContain('data-tone="staff"');
    });

    it("le titre God n'est plus un dégradé ni une pilule arrondie", () => {
        const page = codeOnly(read("src/app/god/docs/page.tsx"));
        expect(page).not.toMatch(/bg-clip-text|bg-gradient-to|text-transparent|rounded-full|text-5xl|text-7xl/);
        expect(page).toContain("da-docs-title");
    });
});

describe("Documentation Gouache — gardes D-1 conservées", () => {
    it("les invariants D-1 de sécurité, de recherche et de contenu restent en place", () => {
        const layout = read("src/app/docs/layout.tsx");
        expect(layout).toContain("<DocsSearch guildId={guildId} />");
        expect(layout).toContain("Accès réservé");
        expect(layout).toContain("userGuilds.length === 0");

        const content = read("src/components/doc/doc-content.tsx");
        expect(content).toContain("docs-main-scroll");
        expect(content).toContain("sanitizeHtml(content)");
        expect(content).not.toContain("pane.style.display = 'none'");
        expect(content).not.toContain("pane.classList.add('hidden')");

        const editor = read("src/app/god/docs/_components/doc-editor.tsx");
        expect(editor).toContain("Aucun visiteur anonyme ne lit la doc");
        expect(editor).toContain('value="MEMBER"');
        expect(editor).toContain('value="ADMIN"');
        expect(editor).toContain('accessLevel: initialData?.accessLevel || "MEMBER"');
        expect(editor).not.toContain('handleChange("slug"');
    });
});
