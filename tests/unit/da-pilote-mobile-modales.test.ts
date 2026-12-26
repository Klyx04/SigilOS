/**
 * Pilote DA — corrections mobile + modales.
 *
 * Verrouille :
 *  - la barre du haut ne pousse plus le profil hors écran sur mobile
 *    (outils secondaires masqués sous md/lg) ;
 *  - le tiroir mobile occupe toute la largeur du Sheet, sans gap ni chevau-
 *    chement avec la croix de fermeture ;
 *  - les modales DA reçoivent la même matière que la page (cadre, en-tête,
 *    pied, champs et boutons peints), sans hex ni rayon > 12 px.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const TOPNAV = "src/components/layout/top-nav.tsx";
const CSS = "src/app/da-wakfu.css";

describe("Pilote DA — responsive barre du haut et tiroir", () => {
    it("les outils secondaires sont masqués sur mobile pour garder le profil visible", () => {
        const src = codeOnly(read(TOPNAV));
        // RBAC admin : desktop seulement.
        expect(src).toMatch(/className="[^"]*hidden lg:flex[^"]*da-topnav-tool[^"]*"/);
        // Flux : à partir de md.
        expect(src).toContain("da-topnav-feed hidden md:flex");
        // Cloche et profil restent accessibles sur mobile.
        expect(src).toContain("<NotificationBell");
        expect(src).toContain("da-topnav-userbtn");
    });

    it("le tiroir mobile a sa largeur, sans gap, et laisse la place à la croix", () => {
        const css = read(CSS);
        const block = css.slice(css.indexOf("PILOTE DA — CARNET DE GUILDE"));
        expect(block).toMatch(/\.da-topnav-sheet\s*\{[^}]*width:\s*min\(320px,\s*calc\(100vw - 2rem\)\)/s);
        expect(block).toMatch(/\.da-topnav-sheet\s*\{[^}]*gap:\s*0/s);
        expect(block).toContain(".da-topnav-sheet .da-side-brandrow");
        expect(block).toContain(".da-topnav-sheet > button[aria-label=\"Fermer\"]");
    });
});

describe("Pilote DA — modales", () => {
    const css = read(CSS);
    const block = css.slice(css.indexOf("PILOTE DA — CARNET DE GUILDE"));

    it("les modales DA reçoivent le cadre, l'en-tête, le corps et le pied peints", () => {
        expect(block).toContain(".da-modal");
        expect(block).toMatch(/\[data-da="wakfu"\]\.da-modal[\s\S]*?da-modal-head/);
        expect(block).toMatch(/\[data-da="wakfu"\]\.da-modal[\s\S]*?da-modal-body/);
        expect(block).toMatch(/\[data-da="wakfu"\]\.da-modal[\s\S]*?da-modal-foot/);
        expect(block).toMatch(/\[data-da="wakfu"\]\.da-modal[\s\S]*?bg-accent/);
    });

    it("le bloc modales reste en jetons, rayons ≤ 12 px et sans flou", () => {
        const start = block.indexOf("MODALES");
        expect(start).toBeGreaterThan(-1);
        const modalBlock = block.slice(start);
        expect(modalBlock).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(modalBlock).not.toMatch(/backdrop-filter/);
        const radii = [...modalBlock.matchAll(/border-radius:\s*([^;]+);/g)].flatMap((m) =>
            [...m[1].matchAll(/(\d+(?:\.\d+)?)px/g)].map((n) => parseFloat(n[1]))
        );
        expect(Math.max(0, ...radii)).toBeLessThanOrEqual(12);
    });
});
