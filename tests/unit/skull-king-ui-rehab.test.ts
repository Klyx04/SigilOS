import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}]/u;

const UI_DIR = "public/assets/games/skull-king/ui";
const ASSETS = [
    "texture-wood.svg",
    "texture-parchment.svg",
    "texture-sail.svg",
    "rope-rail.svg",
    "divider-flourish.svg",
    "compass-rose.svg",
    "moon-waves.svg",
    "crest-corsair.svg",
] as const;

const css = read("src/app/da-wakfu.css");
const blockStart = css.indexOf("LE ROI DES CRÂNES — Skull King");
const refonteMarker = "Refonte hybride « Gouache Wakfu × pirate / Île de Moon »";
const refonteStart = css.indexOf(refonteMarker);
const sigilStart = css.indexOf("Mini-jeux — Sigil-Guesser interne", blockStart);
const block = css.slice(blockStart, sigilStart > blockStart ? sigilStart : undefined);
const refonte = css.slice(refonteStart, sigilStart > refonteStart ? sigilStart : undefined);

describe("Le Roi des Crânes — refonte hybride Gouache Wakfu × pirate / Île de Moon", () => {
    it("embarque des SVG peints, légers, sans script ni dépendance externe", () => {
        const dir = resolve(process.cwd(), UI_DIR);
        expect(existsSync(dir)).toBe(true);
        const files = readdirSync(dir).filter((name) => name.endsWith(".svg"));
        for (const name of ASSETS) {
            expect(files, name).toContain(name);
            const path = resolve(dir, name);
            expect(statSync(path).isFile(), name).toBe(true);
            const svg = readFileSync(path, "utf8");
            expect(svg, name).toContain("<svg");
            expect(svg, name).toMatch(/viewBox="0 0 \d+ \d+"/);
            expect(svg, name).toContain("</svg>");
            const body = svg.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, "");
            expect(body, name).not.toMatch(
                /<script|\son\w+=|javascript:|https?:\/\/|file:\/\/|console\.|data:image|base64/i,
            );
            expect(svg, name).not.toMatch(EMOJI);
            const shapes =
                svg.match(/<(?:path|circle|rect|ellipse|line|polygon|polyline)\b/g) ?? [];
            expect(shapes.length, `${name} doit être peint, pas vide`).toBeGreaterThanOrEqual(6);
        }
        const total = ASSETS.reduce(
            (sum, name) => sum + statSync(resolve(dir, name)).size,
            0,
        );
        expect(total).toBeLessThan(32 * 1024);
        for (const name of files) {
            expect(ASSETS as readonly string[], `${name} doit être référencé`).toContain(name);
        }
    });

    it("référence les textures dans le bloc Skull King, sans hex, dégradé, flou ni rayon > 12 px", () => {
        expect(blockStart).toBeGreaterThan(-1);
        expect(refonteStart).toBeGreaterThan(blockStart);
        expect(sigilStart).toBeGreaterThan(refonteStart);
        for (const name of ASSETS) {
            expect(block, name).toContain(`/assets/games/skull-king/ui/${name}`);
        }
        for (const match of block.matchAll(
            /url\("(\/assets\/games\/skull-king\/ui\/[^"]+)"\)/g,
        )) {
            const relative = match[1].replace(/^\//, "");
            expect(existsSync(resolve(process.cwd(), "public", relative)), match[1]).toBe(true);
        }
        expect(block).not.toMatch(HEX_COLOR);
        expect(block).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((match) =>
            match[1].trim(),
        );
        for (const radius of radii) {
            for (const value of radius.match(/(\d+(?:\.\d+)?)px/g) ?? []) {
                expect(parseFloat(value), `rayon ${radius}`).toBeLessThanOrEqual(12);
            }
        }
    });

    it("habille en-tête, HUD, sièges, centre, main, panneaux et écrans salon", () => {
        expect(refonte.length).toBeGreaterThan(4000);
        for (const needle of [
            ".da-sk-root > .da-mg-header",
            ".da-sk-root .da-mg-header-icon",
            ".da-sk-root .da-mg-header-actions",
            ".da-sk-root .da-minijeux-btn",
            'data-variant="main"',
            'data-variant="ok"',
            'data-variant="danger"',
            ".da-sk-hud-meta .da-minijeux-chip",
            ".da-sk-hud-scores-total",
            ".da-sk-hud-code",
            ".da-sk-hud-actions .da-sk-hud-config",
            ".da-sk-timer-kind",
            ".da-sk-timer-clock",
            ".da-sk-timer-value",
            ".da-sk-status",
            ".da-sk-note",
            ".da-sk-seat",
            '.da-sk-seat[data-bot="true"]',
            '.da-sk-seat[data-self="true"]',
            '.da-sk-seat[data-absent="true"]',
            '.da-sk-seat[data-active="true"]',
            '.da-sk-seat[data-connected="false"]',
            ".da-sk-avatar",
            ".da-sk-mini-tag",
            ".da-sk-stat",
            ".da-sk-turn-tag",
            ".da-sk-center::before",
            ".da-sk-center::after",
            ".da-sk-center-title",
            ".da-sk-trick-card",
            ".da-sk-trick-outcome",
            ".da-sk-suit-row .da-sk-stat",
            ".da-sk-bid-btn",
            ".da-sk-hand-dock",
            ".da-sk-hand-card .da-sk-card-img",
            ".da-sk-hand-zoom",
            ".da-sk-declare",
            ".da-sk-peek",
            ".da-sk-action-panel",
            '.da-sk-sheet[data-sheet="score"]',
            '.da-sk-sheet[data-sheet="end"]',
            '.da-sk-sheet[data-sheet="ability"]',
            '.da-sk-sheet[data-sheet="scoreboard"]',
            '.da-sk-sheet[data-sheet="feed"]',
            ".da-sk-score-total",
            ".da-sk-score-grid",
            ".da-sk-bonus-list",
            ".da-sk-ranking-row",
            ".da-sk-ability-power",
            ".da-sk-choice-card",
            ".da-sk-feed-entry",
            ".da-sk-scoreboard-scroll",
            ".da-sk-sb-total strong",
            ".da-sk-vote-bar",
            ".da-sk-vote-count",
            ".da-sk-preset",
            ".da-sk-code",
            ".da-sk-input",
            ".da-sk-room-row",
            ".da-sk-lobby-player",
            ".da-sk-root .da-minijeux-dialog",
            ".da-sk-zoom-img",
            "var(--da-font-title)",
            "var(--da-font-serif)",
            "var(--da-font-mono)",
            "var(--da-amber-ink)",
            "color-mix(",
        ]) {
            expect(refonte, needle).toContain(needle);
        }
        expect(refonte).toContain("divider-flourish.svg");
        expect(refonte).toContain("crest-corsair.svg");
        expect(refonte).toContain("compass-rose.svg");
        expect(refonte).toContain("moon-waves.svg");
        expect(refonte).toContain("rope-rail.svg");
        expect(refonte).toContain("texture-wood.svg");
        expect(refonte).toContain("texture-parchment.svg");
        expect(refonte).toContain("texture-sail.svg");
    });

    it("affirme la hiérarchie typographique et distingue les états sans couleur seule", () => {
        expect(refonte).toMatch(/\.da-sk-score-total\s*\{[^}]*font:\s*700 25px/);
        expect(refonte).toMatch(/\.da-sk-timer-value\s*\{[^}]*font:\s*700 19px/);
        expect(refonte).toMatch(/\.da-sk-ranking-score\s*\{[^}]*font:\s*700 19px/);
        expect(refonte).toMatch(/\.da-sk-hud-actions \.da-sk-hud-config\s*\{[^}]*var\(--da-font-serif\)/);
        expect(refonte).toMatch(/\.da-sk-ability-power\s*\{[^}]*var\(--da-font-serif\)/);
        expect(refonte).toMatch(
            /\.da-sk-seat\[data-absent="true"\]\s*\{[^}]*border-style:\s*dashed/,
        );
        expect(refonte).toMatch(
            /\.da-sk-seat\[data-connected="false"\]\s*\{[^}]*border-style:\s*dashed/,
        );
        expect(refonte).toMatch(
            /\.da-sk-seat\[data-self="true"\]\s*\{[^}]*border-left-color:\s*var\(--da-amber\)/,
        );
        expect(refonte).toMatch(
            /\.da-sk-seat\[data-active="true"\]\s*\{[^}]*border-left-color:\s*var\(--da-acc\)/,
        );
        expect(refonte).toMatch(
            /\.da-sk-seat\[data-bot="true"\]\s*\{[^}]*border-left-color:\s*var\(--da-acc2\)/,
        );
    });

    it("reste sobre et sûre : pas de hauteur imposée, pas de largeur fixe > 44 px, mouvement réduit", () => {
        expect(refonte).not.toContain("!important");
        expect(refonte).not.toMatch(/\banimation:\s/);
        expect(refonte).not.toMatch(/\binfinite\b/);
        expect(refonte).not.toContain("grid-template-rows");
        expect(refonte).not.toContain("da-sk-playfield");
        expect(refonte).not.toMatch(/^\s*max-height:/m);
        const minWidths = [...refonte.matchAll(/min-width:\s*(\d+(?:\.\d+)?)px/g)];
        for (const match of minWidths) {
            expect(parseFloat(match[1]), match[0]).toBeLessThanOrEqual(44);
        }
        const fixedWidths = [...refonte.matchAll(/(?:^|[;{]\s*)width:\s*(\d+(?:\.\d+)?)px/g)];
        expect(fixedWidths, "aucune largeur fixe en px ne doit déborder à 390 px").toEqual([]);
        for (const needle of [
            "@media (max-width: 767px)",
            "@media (max-width: 480px)",
            "@media (max-height: 560px)",
            "@media (prefers-reduced-motion: reduce)",
        ]) {
            expect(refonte, needle).toContain(needle);
        }
        const reduced = refonte.slice(refonte.indexOf("@media (prefers-reduced-motion: reduce)"));
        expect(reduced).toContain("transition: none");
        expect(reduced).toContain("transform: none");
    });
});
