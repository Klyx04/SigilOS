import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const css = read("src/app/da-wakfu.css");

const blockStart = css.indexOf("LE ROI DES CR");
const qaStart = css.indexOf("QA responsive (390 portrait", blockStart);
const refonteStart = css.indexOf("Refonte hybride", qaStart);
const sigilStart = css.indexOf("Sigil-Guesser interne", refonteStart);
const block = css.slice(blockStart, sigilStart > blockStart ? sigilStart : undefined);
const qa = css.slice(qaStart, refonteStart > qaStart ? refonteStart : undefined);

function mediaSlice(source: string, opener: string, closer: string): string {
    const start = source.indexOf(opener);
    if (start < 0) return "";
    const end = source.indexOf(closer, start + opener.length);
    return source.slice(start, end > start ? end : undefined);
}

describe("Le Chouque — cadre responsive QA (390, tablette, 1024×768, paysage court)", () => {
    it("isole un bloc QA dans le bloc Skull King, sans hex, dégradé, flou ni rayon > 12 px", () => {
        expect(blockStart).toBeGreaterThan(-1);
        expect(qaStart).toBeGreaterThan(blockStart);
        expect(refonteStart).toBeGreaterThan(qaStart);
        expect(sigilStart).toBeGreaterThan(refonteStart);
        expect(qa.length).toBeGreaterThan(3000);
        expect(qa).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(qa).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(block).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1]);
        for (const radius of radii) {
            for (const px of radius.match(/(\d+(?:\.\d+)?)px/g) ?? []) {
                expect(parseFloat(px), `rayon ${radius}`).toBeLessThanOrEqual(12);
            }
        }
    });

    it("compacte le chrome mobile 390 : en-tête en icônes 44 px, HUD sur deux rangées", () => {
        const mobile = mediaSlice(
            qa,
            "@media (max-width: 767px) {",
            "@media (max-width: 767px) and (max-height: 720px)",
        );
        expect(mobile.length).toBeGreaterThan(3000);
        expect(mobile).toMatch(
            /\.da-sk-root \.da-mg-header-actions \.da-sk-hdr-btn\s*\{[^}]*width:\s*44px/,
        );
        expect(mobile).toMatch(
            /\.da-sk-root \.da-sk-hdr-btn \.da-sk-btn-label\s*\{[^}]*display:\s*none/,
        );
        expect(mobile).toMatch(
            /\.da-sk-hud-actions \.da-sk-hud-room,\s*\[data-da="wakfu"\] \.da-sk-hud-actions \.da-sk-hud-config\s*\{[^}]*display:\s*none/,
        );
        expect(mobile).toMatch(/\.da-sk-feed-toggle-rest\s*\{[^}]*display:\s*none/);
        expect(mobile).toMatch(/\.da-sk-hud-actions\s*\{[^}]*width:\s*100%/);
        expect(mobile).toMatch(
            /\.da-sk-hud-meta \.da-minijeux-chip:nth-child\(n\+3\)\s*\{[^}]*display:\s*none/,
        );
        expect(mobile).toMatch(
            /\.da-sk-timer-kind,\s*\[data-da="wakfu"\] \.da-sk-timer-total,\s*\[data-da="wakfu"\] \.da-sk-timer-reserve\s*\{[^}]*display:\s*none/,
        );
    });

    it("rend le plateau mobile compact : sièges compacts, centre borné, main horizontale", () => {
        const mobile = mediaSlice(
            qa,
            "@media (max-width: 767px) {",
            "@media (max-width: 767px) and (max-height: 720px)",
        );
        expect(mobile).toMatch(
            /\.da-sk-playfield \.da-sk-seat \.da-sk-seat-meta\s*\{[^}]*display:\s*none/,
        );
        expect(mobile).toMatch(
            /\.da-sk-seat-stats \.da-sk-stat\[data-tone="tricks"\],[\s\S]{0,160}\.da-sk-seat-stats \.da-sk-stat\[data-tone="cards"\]\s*\{[^}]*display:\s*none/,
        );
        expect(mobile).toMatch(
            /\.da-sk-playfield \.da-sk-hand-dock\s*\{[^}]*max-height:\s*min\(32dvh,\s*9\.75rem,\s*42%\)/,
        );
        expect(mobile).toMatch(
            /\.da-sk-playfield \.da-sk-hand-dock \.da-sk-hand\s*\{[^}]*flex:\s*none/,
        );
        expect(mobile).toMatch(
            /\.da-sk-playfield \.da-sk-hand-dock \.da-sk-hand-card\s*\{[^}]*width:\s*clamp\(2\.75rem,\s*11\.5vw,\s*3\.4rem\)/,
        );
        expect(mobile).toMatch(
            /\.da-sk-playfield \.da-sk-trick-card\s*\{[^}]*max-width:\s*3\.5rem/,
        );
        expect(mobile).toMatch(
            /\.da-sk-playfield \.da-sk-center \.da-sk-pile \.da-sk-card-img\s*\{[^}]*display:\s*none/,
        );
    });

    it("ancre la validation de carte au bas de la main mobile et masque le plateau en mise", () => {
        const mobile = mediaSlice(
            qa,
            "@media (max-width: 767px) {",
            "@media (max-width: 767px) and (max-height: 720px)",
        );
        expect(mobile).toMatch(
            /\.da-sk-hand-dock \.da-sk-declare\s*\{[^}]*position:\s*absolute[^}]*bottom:\s*0/,
        );
        expect(mobile).toMatch(
            /\.da-sk-playfield > \.da-sk-stage\[data-phase="BIDDING"\],[\s\S]{0,120}\.da-sk-playfield > \.da-sk-stage\[data-phase="BID_REVEAL"\]\s*\{[^}]*display:\s*none/,
        );
        expect(mobile).toMatch(
            /\.da-sk-playfield > \.da-sk-action-panel\s*\{[^}]*max-height:\s*min\(48dvh,\s*62%\)/,
        );
    });

    it("compacte la main sous 720 px de haut sans couper les cartes", () => {
        const short = mediaSlice(
            qa,
            "@media (max-width: 767px) and (max-height: 720px) {",
            "Écrans desktop peu hauts",
        );
        expect(short).toMatch(/\.da-sk-hand-dock\s*\{[^}]*max-height:\s*8\.6rem/);
        expect(short).toMatch(/\.da-sk-hand-dock \.da-sk-hand-head\s*\{[^}]*display:\s*none/);
        expect(short).toMatch(/\.da-sk-playfield \.da-sk-center \.da-sk-trick-card\s*\{[^}]*max-width:\s*3\.1rem/);
    });

    it("passe la table en deux colonnes sur les écrans desktop peu hauts (1024×768)", () => {
        const desktopShort = mediaSlice(
            qa,
            "@media (min-width: 768px) and (max-height: 820px) {",
            "Paysage mobile et hauteurs courtes",
        );
        expect(desktopShort).toMatch(
            /\.da-sk-playfield\s*\{[^}]*flex-direction:\s*row/,
        );
        expect(desktopShort).toMatch(
            /\.da-sk-playfield > \.da-sk-hand-dock\s*\{[^}]*flex:\s*0 0 clamp\(11rem,\s*24vw,\s*16rem\)/,
        );
        expect(desktopShort).toMatch(
            /\.da-sk-playfield > \.da-sk-action-panel\s*\{[^}]*flex:\s*1 1 0/,
        );
        expect(desktopShort).toMatch(
            /\.da-sk-playfield > \.da-sk-stage\[data-phase="BIDDING"\],[\s\S]{0,160}\.da-sk-playfield > \.da-sk-stage\[data-phase="BID_REVEAL"\]\s*\{[^}]*display:\s*none/,
        );
        expect(desktopShort).toMatch(
            /\.da-sk-playfield \.da-sk-seat \.da-sk-seat-meta\s*\{[^}]*display:\s*none/,
        );
    });

    it("rend les sièges desktop sur une rangée dès que la largeur le permet (8 joueurs)", () => {
        expect(qa).toMatch(
            /@media \(min-width: 768px\)[\s\S]*?\.da-sk-playfield \.da-sk-seats\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(6rem,\s*calc\(50% - \.3rem\)\),\s*1fr\)\)/,
        );
        expect(qa).toMatch(
            /@media \(max-width: 1100px\)[\s\S]*?\.da-sk-playfield \.da-sk-seat \.da-sk-seat-meta\s*\{[^}]*display:\s*none/,
        );
    });

    it("compacte le paysage mobile (max-height 560) : statut masqué aux yeux, sièges défilants, mise complète", () => {
        const short = mediaSlice(
            qa,
            "@media (max-height: 560px) {",
            "LE ROI DES CRÂNES — Refonte hybride",
        );
        expect(short.length).toBeGreaterThan(2500);
        expect(short).toMatch(
            /\.da-sk-root\[data-mode="game"\] > \.da-sk-status-row\s*\{[^}]*position:\s*absolute[^}]*clip-path:\s*inset\(50%\)/,
        );
        expect(short).toMatch(
            /\.da-sk-playfield \.da-sk-seats\s*\{[^}]*display:\s*flex[^}]*overflow-x:\s*auto/,
        );
        expect(short).toMatch(
            /\.da-sk-playfield > \.da-sk-action-panel \.da-sk-section-head \.da-sk-kicker,\s*\[data-da="wakfu"\] \.da-sk-root \.da-sk-playfield > \.da-sk-action-panel \.da-sk-section-head \.da-minijeux-chip\s*\{[^}]*display:\s*none/,
        );
        expect(short).toMatch(/\.da-sk-hud-meta \.da-minijeux-chip:nth-child\(n\+3\)\s*\{[^}]*display:\s*none/);
    });

    it("garde le centre du pli sans chevauchement, même quand data-display vaut current", () => {
        expect(qa).toMatch(
            /\.da-sk-playfield \.da-sk-center \.da-sk-trick-empty\s*\{[^}]*min-height:\s*0/,
        );
        expect(qa).toMatch(
            /\.da-sk-playfield \.da-sk-trick-card\s*\{[^}]*max-width:\s*3\.5rem/,
        );
        expect(block).toMatch(
            /\.da-sk-playfield \.da-sk-stage-fit > \.da-sk-center > \*\s*\{[^}]*flex:\s*0 0 auto/,
        );
    });

    it("applique le plein écran à la page qui porte elle-même data-da (règle :fullscreen réelle)", () => {
        expect(block).toMatch(
            /\[data-da="wakfu"\] #skull-king-page:fullscreen,\s*\[data-da="wakfu"\]#skull-king-page:fullscreen\s*\{[^}]*width:\s*100vw[^}]*height:\s*100dvh[^}]*border:\s*0[^}]*border-radius:\s*0/,
        );
    });

    it("porte les hooks d'en-tête et de HUD dans SkullKingGame et des onglets de chat à 44 px", () => {
        const game = read("src/components/games/skull-king/SkullKingGame.tsx");
        for (const needle of [
            'className="da-sk-hdr-btn"',
            'className="da-sk-btn-label"',
            'className="da-sk-hud-scores-label"',
            'className="da-sk-feed-toggle-rest"',
            'aria-label="Aide et référence du jeu"',
            'aria-label="Aide et tutoriel"',
            'aria-label="Quitter la partie"',
            "Quitter la partie",
            "Le Chouque",
        ]) {
            expect(game, needle).toContain(needle);
        }
        const chatCss = read("src/components/games/skull-king/skull-king-chat.module.css");
        expect(chatCss).toMatch(/\.tab\s*\{[^}]*min-height:\s*44px/);
    });
});
