/**
 * Lot M-4 — Mini-jeux : DA Gouache Wakfu et game feel client.
 *
 * Garde statique : les surfaces Bomb / HUD Guesser / widget des parties en cours
 * ne réintroduisent aucune dette visuelle (couleur en dur, flou, ombre molle,
 * rayon > 12 px, emoji-icône, animation JS bouclée) et gardent leurs garde-fous
 * d'accessibilité (role=dialog, aria-modal, Échap, reduced-motion).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const BOMB = "src/components/bomb/BombGame.tsx";
const SOUNDS = "src/components/bomb/useBombSounds.ts";
const HUD = "src/components/worldmap/GeoguesserHUD.tsx";
const WIDGET = "src/components/shared/GamesLiveWidget.tsx";
const CSS = "src/app/da-wakfu.css";

const SURFACES = [BOMB, HUD, WIDGET] as const;

const PALETTE_TAILWIND =
    /\b(?:text|bg|border|ring|from|to|via|fill|stroke|decoration|shadow|accent|caret|divide)-(?:rose|amber|emerald|zinc|indigo|red|blue|green|yellow|slate|gray|neutral|stone|orange|lime|teal|cyan|sky|violet|purple|fuchsia|pink|white|black)(?:-\d+)?(?:\/\d+)?\b/;
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI_ICON = /[\p{Extended_Pictographic}\u{fe0f}\u{2713}\u{2714}\u{2764}\u{26a0}\u{26a1}]/u;

describe("mini-jeux — DA Gouache : aucune dette visuelle", () => {
    for (const file of SURFACES) {
        it(`${file} : tokens DA, zéro couleur/rayon/flou/ombre interdits`, () => {
            const code = codeOnly(read(file));
            expect(code).toContain('data-da="wakfu"');
            expect(code).toMatch(/da-minijeux-/);
            expect(code).not.toMatch(HEX_COLOR);
            expect(code).not.toMatch(PALETTE_TAILWIND);
            expect(code).not.toContain("backdrop-blur");
            expect(code).not.toMatch(/rounded-(?:2xl|3xl|\[[^\]]+\])/);
            expect(code).not.toMatch(/shadow-(?:2xl|xl)\b/);
            expect(code).not.toMatch(/font-black|font-\[1000\]/);
            expect(code).not.toMatch(EMOJI_ICON);
        });

        it(`${file} : mouvement respecte prefers-reduced-motion`, () => {
            const code = codeOnly(read(file));
            expect(code).toMatch(/useReducedMotion|prefers-reduced-motion/);
        });
    }

    it("la feuille Gouache porte le bloc .da-minijeux-* tokené et reduced-motion", () => {
        const css = read(CSS);
        expect(css).toContain("[data-da=\"wakfu\"].da-minijeux-root");
        expect(css).toMatch(/\[data-da="wakfu"\]\s+\.da-minijeux-hud/);
        expect(css).toMatch(/\.da-minijeux-live-panel/);
        expect(css).toMatch(/\.da-minijeux-[^{]*\{[^}]*var\(--da-/);

        const block = css.slice(css.indexOf("Mini-jeux — Bomb"));
        expect(block.length).toBeGreaterThan(0);
        expect(block).toContain("prefers-reduced-motion");
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1].trim());
        const tooBig = radii.filter((value) =>
            (value.match(/(\d+(?:\.\d+)?)px/g) ?? []).some((n) => parseFloat(n) > 12)
        );
        expect(tooBig).toEqual([]);
    });
});

describe("mini-jeux — Bomb : game feel sobre et modales accessibles", () => {
    const bomb = codeOnly(read(BOMB));

    it("les fonds lourds et les boucles JS ont disparu", () => {
        expect(bomb).not.toContain("Roublard.png");
        expect(bomb).not.toContain("AtmosphericParticles");
        expect(bomb).not.toContain("repeat: Infinity");
        expect(bomb).not.toContain("/images/sigil-king/incarnations/");
    });

    it("le tutoriel n'a plus de Markdown littéral", () => {
        expect(bomb).not.toContain("**Vie Bonus**");
        expect(bomb).toContain("Vie Bonus");
    });

    it("les modales partagées portent role=dialog, aria-modal, Échap et aria-labelledby", () => {
        // La modale maison locale a rejoint le socle partagé MiniGameDialog/useModalFocus.
        const dialog = codeOnly(read("src/components/games/shell/MiniGameDialog.tsx"));
        const focus = codeOnly(read("src/components/games/shell/useModalFocus.ts"));
        expect(dialog).toContain('role="dialog"');
        expect(dialog).toContain('aria-modal="true"');
        expect(dialog).toContain("aria-labelledby");
        expect(focus).toContain('event.key === "Escape"');
        expect(bomb).toContain("<MiniGameDialog");
        expect(bomb).toContain('role="dialog"');
        expect(bomb).toContain('aria-modal="true"');
        expect(bomb).toContain("aria-labelledby");
    });

    it("le game feel conserve les retours client (tampon, jauge, secousse, série)", () => {
        expect(bomb).toContain("VALIDÉ");
        expect(bomb).toContain("da-minijeux-gauge-fill");
        expect(bomb).toContain("da-minijeux-shake");
        expect(bomb).toContain("Série ×");
        expect(bomb).toContain("data-urgent");
        expect(bomb).toContain("bomb:word-success");
        expect(bomb).toContain("initialSpectate");
    });

    it("ajoute le game feel gamin sans dette visuelle ni animation pour reduced-motion / low", () => {
        expect(bomb).toContain("da-minijeux-bomb-spark");
        expect(bomb).toContain("da-minijeux-boom");
        expect(bomb).toContain("da-minijeux-stamp-star");
        expect(bomb).toContain("data-tension");
        const css = read(CSS);
        const block = css.slice(
            css.indexOf("Mini-jeux — Bomb"),
            css.indexOf("4 teintes de créneaux"),
        );
        expect(block).toContain("@keyframes da-minijeux-bomb-idle");
        expect(block).toContain("@keyframes da-minijeux-bomb-throw");
        expect(block).toContain("@keyframes da-minijeux-bomb-panic");
        expect(block).toContain("@keyframes da-minijeux-spark");
        expect(block).toContain("@keyframes da-minijeux-boom");
        expect(block).toContain("[data-quality=\"low\"] .da-minijeux-boom");
        expect(block).toContain("[data-quality=\"low\"] .da-minijeux-bomb-spark");
        expect(block).toMatch(/prefers-reduced-motion[\s\S]*da-minijeux-bomb-spark/);
        expect(block).not.toContain("gradient(");
    });

    it("la modale de réglages partage les planches Gouache et des contrôles peints (sliders/switches/choix)", () => {
        const css = read(CSS);
        const start = css.indexOf("Modale de réglages Sigil-Bomb");
        const end = css.indexOf(".da-minijeux-tutor-grid", start);
        const settings = css.slice(start, end);
        expect(settings.length).toBeGreaterThan(200);
        expect(settings).toContain(".da-minijeux-dialog-settings");
        expect(settings).toContain(".da-minijeux-settings-panel");
        expect(settings).toContain(".da-minijeux-settings-help");
        expect(settings).toContain("var(--da-amber)");
        expect(bomb).toContain("className=\"da-minijeux-dialog-settings\"");
        expect(bomb).toContain("da-minijeux-settings-panel");
        expect(bomb).toContain("da-minijeux-range-scale");
        expect(bomb).toContain("aria-valuetext");
        expect(bomb).not.toContain("handleUpdateConfig");
    });
});

describe("mini-jeux — Arène des Sigils : registre Gouache sans dette visuelle", () => {
    const ARENA = "src/components/worldmap/interactive-map-v2.tsx";
    const REGISTRY = "src/lib/games/arena-registry.ts";
    const CARD = "src/components/games/arena/ArenaGameCard.tsx";
    const raw = read(ARENA);
    const start = raw.indexOf("{/* --- GAMES TAB --- */}");
    const end = raw.indexOf("{/* --- ACTIVE SESSION LOBBY --- */}");
    const arena = codeOnly(raw.slice(start, end));

    it("la racine et les trois cartes de jeu sont en Gouache, sans halo ni dégradé", () => {
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        expect(arena).toContain('data-da="wakfu"');
        expect(arena).toContain("da-minijeux-arena-root");
        expect(arena).toContain("ARENA_GAMES");
        expect(arena).toContain("ArenaGameCard");
        const registry = codeOnly(read(REGISTRY));
        expect(registry).toContain("/mini-jeux/atelier-kerubim");
        expect(registry).toContain("Atelier de Kerubim");
        const card = codeOnly(read(CARD));
        expect(card).toContain("da-minijeux-arena-card");
        expect(card).toContain("ARENA_HELP_LABEL");
        expect(registry).toContain("Comment jouer ?");
        for (const source of [arena, registry, card]) {
            expect(source).not.toMatch(HEX_COLOR);
            expect(source).not.toMatch(PALETTE_TAILWIND);
            expect(source).not.toMatch(
                /bg-gradient|backdrop-blur|whileHover|animate-(?:pulse|bounce)|rounded-full|shadow-(?:sm|md|lg|xl|2xl)\b/,
            );
            expect(source).not.toMatch(EMOJI_ICON);
        }
    });

    it("la feuille Gouache porte le bloc .da-minijeux-arena-* tokené, sans flou ni rayon > 12 px", () => {
        const css = read(CSS);
        const block = css.slice(
            css.indexOf("MINI-JEUX — L'ARÈNE DES SIGILS"),
            css.indexOf("L'ATELIER DE KERUBIM"),
        );
        expect(block.length).toBeGreaterThan(0);
        expect(block).toContain("var(--da-");
        expect(block).not.toMatch(HEX_COLOR);
        expect(block).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1].trim());
        const tooBig = radii.filter((value) =>
            (value.match(/(\d+(?:\.\d+)?)px/g) ?? []).some((n) => parseFloat(n) > 12),
        );
        expect(tooBig).toEqual([]);
    });
});

describe("mini-jeux — sons Web Audio sans fuite de contexte", () => {
    it("garde la synthèse et ferme/suspend l'AudioContext au démontage", () => {
        const sounds = codeOnly(read(SOUNDS));
        expect(sounds).toContain("AudioContext");
        expect(sounds).toContain("useEffect");
        expect(sounds).toMatch(/ctx\.close\(|ctx\.suspend\(/);
        expect(sounds).toContain("return () =>");
        expect(read(SOUNDS)).not.toMatch(/\.mp3|\.wav|\.ogg/);
    });
});
