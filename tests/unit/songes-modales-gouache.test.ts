/**
 * Garde DA Gouache des modales et actions Songes (vague 2).
 *
 * Constats user : la modale « Modifier la Run » et la modale de progression
 * restaient hors DA, les boutons d'action étaient d'anciens boutons majuscules,
 * et le Guide des Boss passait SOUS les cartes (fixed dans un contexte
 * d'empilement isolé). Toutes les surfaces Radix sont sous portée DA, les deux
 * modales custom sont portées dans document.body avec un z-index supérieur.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const RADIX_MODALS = [
    "src/components/songes/CreateRunButton.tsx",
    "src/components/songes/RunCard.tsx",
    "src/components/songes/RunEditModal.tsx",
    "src/components/songes/RunLeaderActions.tsx",
    "src/components/songes/RunProgressModal.tsx",
    "src/components/songes/SongesRunDetailModal.tsx",
] as const;

const ALL_ACTIVE = [
    ...RADIX_MODALS,
    "src/components/songes/BossGuide.tsx",
    "src/components/songes/RunCloseModal.tsx",
    "src/components/songes/RunCardGrid.tsx",
] as const;

describe("Songes — modales et actions en DA Gouache", () => {
    it("chaque DialogContent Radix porte la portée DA, le voile DA et l'enveloppe da-modal", () => {
        for (const file of RADIX_MODALS) {
            const source = read(file);
            const chunks = source.split("<DialogContent").slice(1);
            expect(chunks.length, `${file} : aucun DialogContent`).toBeGreaterThan(0);
            for (const chunk of chunks) {
                const opening = chunk.split(">")[0] + ">";
                expect(opening, `${file} : DA_DASHBOARD_SCOPE manquant`).toContain("DA_DASHBOARD_SCOPE");
                expect(opening, `${file} : da-modal manquant`).toContain("da-modal");
                expect(opening, `${file} : da-portal manquant`).toContain("da-portal");
                expect(opening, `${file} : da-modal-scrim manquant`).toContain("da-modal-scrim");
            }
        }
    });

    it("le Guide des Boss est porté dans document.body au-dessus des cartes", () => {
        const guide = read("src/components/songes/BossGuide.tsx");
        expect(guide).toContain("createPortal");
        expect(guide).toContain("document.body");
        expect(guide).toContain("z-[100]");
        expect(guide).not.toContain("fixed inset-0 z-50");
        expect(guide).toContain("DA_DASHBOARD_SCOPE");
    });

    it("la clôture de run est portée dans document.body et stylée DA", () => {
        const close = read("src/components/songes/RunCloseModal.tsx");
        expect(close).toContain("createPortal");
        expect(close).toContain("document.body");
        expect(close).toContain("z-[100]");
        expect(close).toContain("DA_DASHBOARD_SCOPE");
        expect(close).toContain("da-modal");
        expect(close).not.toContain("z-50");
    });

    it("la gestion leader n'utilise plus GlassPanel ni select natif", () => {
        const actions = codeOnly(read("src/components/songes/RunLeaderActions.tsx"));
        expect(actions).not.toContain("GlassPanel");
        expect(actions).not.toMatch(/<select\b/);
        expect(actions).toContain("da-songes-action-panel");
    });

    it("plus de libellés majuscules décoratifs dans les modales actives", () => {
        for (const file of ALL_ACTIVE) {
            expect(codeOnly(read(file)), `${file} contient encore uppercase`).not.toMatch(/\buppercase\b/);
        }
    });

    it("plus de palette en dur ni de placeholder slate dans les modales", () => {
        const forbidden = /\b(?:bg|text|border|placeholder|ring|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/;
        for (const file of ALL_ACTIVE) {
            expect(forbidden.test(codeOnly(read(file))), `${file} contient une couleur de palette`).toBe(false);
        }
    });
});
