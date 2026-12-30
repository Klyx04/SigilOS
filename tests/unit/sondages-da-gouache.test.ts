/**
 * Sondages — lot S-4 « refonte visuelle Gouache Wakfu ».
 *
 * 🛡️ Ce que ce test verrouille (lecture seule, aucune base) :
 * ① la portée DA (`DA_DASHBOARD_SCOPE` + `.da-portal`) et l'en-tête Gouache
 *    (`gouache`, `.da-sondages-header`, plus aucun `iconColor` en dur) sur les
 *    pages Sondages, Archives, Programmes et les réglages admin ;
 * ② les modales / popovers Radix reçoivent la portée et les matières DA ;
 * ③ les surfaces `src/components/sondages/**` et pages sont désloppées :
 *    0 hex, 0 palette Tailwind en dur, 0 flou, 0 rayon ≥ xl, 0 ombre molle,
 *    0 `font-black`, 0 `tracking-widest`, 0 `animate-in` / `scale` décoratif ;
 * ④ le mapping catégorie → icône Lucide est centralisé (`poll-category-icons.ts`),
 *    partagé par les tuiles, la carte et la fiche — aucun emoji-icône de catégorie
 *    (les emojis d'options saisis par l'utilisateur restent du contenu autorisé) ;
 * ⑤ les classes `.da-sondages-*` existent dans `src/app/da-wakfu.css` et portent
 *    les jetons `--da-*` (filets 1,5 px, coins courts, aucune ombre molle).
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const COMPONENT_DIR = "src/components/sondages";
const PAGES = [
    "src/app/dashboard/[guildId]/sondages/page.tsx",
    "src/app/dashboard/[guildId]/sondages/[pollId]/page.tsx",
    "src/app/dashboard/[guildId]/sondages/archives/page.tsx",
    "src/app/dashboard/[guildId]/admin/_components/poll-settings-client.tsx",
    "src/app/dashboard/[guildId]/admin/_components/scheduled-poll-settings-client.tsx",
    "src/app/dashboard/[guildId]/admin/sondages-programmes/page.tsx",
] as const;

const HEADER_PAGES = [
    "src/app/dashboard/[guildId]/sondages/page.tsx",
    "src/app/dashboard/[guildId]/sondages/archives/page.tsx",
    "src/app/dashboard/[guildId]/admin/sondages-programmes/page.tsx",
] as const;

const TILES = `${COMPONENT_DIR}/poll-category-tiles.tsx`;
const ICONS = `${COMPONENT_DIR}/poll-category-icons.ts`;
const CARD = `${COMPONENT_DIR}/poll-card.tsx`;
const DETAIL = `${COMPONENT_DIR}/poll-detail.tsx`;
const LIST = `${COMPONENT_DIR}/poll-list.tsx`;
const CREATOR = `${COMPONENT_DIR}/poll-creator.tsx`;
const STAFF_FORM = `${COMPONENT_DIR}/programmes/scheduled-poll-form.tsx`;
const FILTER = `${COMPONENT_DIR}/poll-participation-filter.tsx`;
const CSS = "src/app/da-wakfu.css";

function walk(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, out);
        else if (/\.(tsx?|ts)$/.test(entry.name)) out.push(full.replace(/\\/g, "/"));
    }
    return out;
}

/** Le code seul : la prose peut citer les anciens motifs pour expliquer le lot. */
const codeOnly = (source: string) =>
    source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const readCode = (file: string) => codeOnly(readFileSync(file, "utf8"));

const COMPONENT_FILES = walk(COMPONENT_DIR);
const SURFACES = [...COMPONENT_FILES, ...PAGES];

const FORBIDDEN: Array<[string, RegExp]> = [
    ["hex", /#[0-9a-fA-F]{3,8}\b/],
    [
        "palette Tailwind en dur",
        /(?<![\w-])(?:[a-z-]+:)*(?:text|bg|border|divide|ring|from|to|via|fill|stroke|outline|decoration)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+/,
    ],
    ["backdrop-blur", /backdrop-blur/],
    ["blur-", /\bblur-/],
    ["rounded-xl/2xl/3xl", /rounded-(?:xl|2xl|3xl)/],
    ["shadow molle", /shadow-(?:2xl|xl|lg|md|sm|inner|\[|[a-z]+-\d)/],
    ["font-black", /font-black/],
    ["tracking-widest", /tracking-widest/],
    ["couleur blanche/noire en dur", /\b(?:text-white|bg-black|bg-white)\b/],
    ["animation/scale slop", /animate-in|fade-in|active:scale|hover:scale|scale-105|scale-110/],
];

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;

describe("Sondages — portée DA Gouache et en-têtes", () => {
    it("chaque page Sondages porte la portée (`DA_DASHBOARD_SCOPE` + `.da-portal`)", () => {
        for (const page of PAGES) {
            const code = readCode(page);
            expect(code, page).toContain("DA_DASHBOARD_SCOPE");
            expect(code, page).toContain("da-portal");
            expect(code, page).toMatch(/da-sondages-page|da-sondages-settings/);
        }
    });

    it("les pages à en-tête passent en variante Gouache sans couleur d'icône en dur", () => {
        for (const page of HEADER_PAGES) {
            const code = readCode(page);
            expect(code, page).toContain("gouache");
            expect(code, page).toContain('className="da-sondages-header"');
            expect(code, page).not.toContain("iconColor=");
            expect(code, page).not.toMatch(/iconColor\s*=/);
        }
    });

    it("les modales et popovers Radix reçoivent la portée et les matières DA", () => {
        for (const file of [CREATOR, DETAIL, STAFF_FORM]) {
            const code = readCode(file);
            expect(code, file).toContain("DA_DASHBOARD_SCOPE");
            expect(code, file).toContain("da-modal da-portal");
            expect(code, file).toContain("overlayClassName=\"da-modal-scrim\"");
        }
        // La liste n'a plus de modale « micro » : aucune surface Radix à porter.
        expect(readCode(LIST)).not.toContain("da-modal");
        for (const file of [FILTER, CREATOR]) {
            const code = readCode(file);
            expect(code, file).toContain("da-sondages-popover");
        }
    });
});

describe("Sondages — déslop et jetons (0 couleur en dur, 0 ombre molle, 0 flou)", () => {
    it("aucun motif interdit sur les composants et les pages listees", () => {
        for (const file of SURFACES) {
            const code = readCode(file);
            for (const [label, pattern] of FORBIDDEN) {
                const hits = code.match(pattern);
                expect(
                    hits,
                    `${file} contient « ${label} » (${hits ? [...new Set(hits)].join(", ") : ""})`
                ).toBeNull();
            }
        }
    });

    it("aucune couleur de palette ni hex dans la fiche et la liste (verrou existant prolongé)", () => {
        for (const file of [DETAIL, LIST, CARD, CREATOR]) {
            const code = readCode(file);
            expect(code, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
            expect(code, file).not.toMatch(/rgba?\(/);
        }
    });

    it("les classes `.da-sondages-*` vivent dans da-wakfu.css et consomment `--da-*`", () => {
        const css = readFileSync(CSS, "utf8");
        for (const cls of [
            ".da-sondages-header",
            ".da-sondages-panel",
            ".da-sondages-card",
            ".da-sondages-tile",
            ".da-sondages-input",
            ".da-sondages-btn-main",
            ".da-sondages-popover",
            ".da-sondages-discord-preview",
            ".da-sondages-empty",
        ]) {
            expect(css, `${cls} absent de da-wakfu.css`).toContain(cls);
        }
        expect(css).toMatch(/\[data-da="wakfu"\]\.da-sondages-header\s*\{[^}]*var\(--da-outline\)/);
        expect(css).toMatch(/\.da-sondages-card\s*\{[^}]*var\(--da-card/);
        expect(css).toMatch(/\.da-sondages-tile\s*\{[^}]*var\(--da-line/);
        expect(css).toMatch(/\.da-sondages-popover[^{]*\{[^}]*backdrop-filter:\s*none/);
    });
});

describe("Sondages — catégories en icônes Lucide (source unique)", () => {
    it("le mapping catégorie → icône est centralisé dans poll-category-icons.ts", () => {
        const helper = readCode(ICONS);
        expect(helper).toContain("from \"lucide-react\"");
        for (const icon of ["Lightbulb", "Wrench", "Calendar", "Target", "Folder"]) {
            expect(helper, `icône ${icon} absente du mapping`).toContain(icon);
        }
        for (const key of ["SUGGESTION", "AMELIORATION", "EVENT", "MISSION", "AUTRE"]) {
            expect(helper, `catégorie ${key} absente du mapping`).toContain(key);
        }
        expect(helper).toContain("POLL_CATEGORY_ICONS");
        expect(helper).toContain("getPollCategoryIcon");
    });

    it("les tuiles, la carte et la fiche consomment le mapping partagé", () => {
        const tiles = readCode(TILES);
        const card = readCode(CARD);
        const detail = readCode(DETAIL);
        expect(tiles).toContain("./poll-category-icons");
        expect(tiles).toContain("POLL_CATEGORY_ICONS");
        expect(card).toContain("./poll-category-icons");
        expect(card).toContain("getPollCategoryIcon");
        expect(detail).toContain("./poll-category-icons");
        expect(detail).toContain("getPollCategoryIcon");
        // Plus de config locale dupliquée ni d'emoji de catégorie.
        expect(detail).not.toContain("CATEGORY_CONFIG");
        expect(card).not.toContain("cat.emoji");
        expect(card).not.toContain("glowColor");
    });

    it("aucun emoji-icône de catégorie dans les tuiles, le mapping ou la carte", () => {
        for (const file of [TILES, ICONS, CARD, DETAIL]) {
            const code = readCode(file);
            expect(code, `${file} contient un emoji de catégorie`).not.toMatch(EMOJI);
        }
        const tiles = readCode(TILES);
        expect(tiles).not.toContain("emoji");
        expect(tiles).toContain("grid-cols-3 sm:grid-cols-5");
        expect(tiles).toContain("overflow-hidden min-w-0");
    });
});
