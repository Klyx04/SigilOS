/**
 * Coque publique — **verrou de la barre de navigation** (refonte landing du 20/12/2026).
 *
 * Décision user : la barre devient lisible en un coup d'œil —
 *   Tableau de bord · Outils (menu natif riche) · Guides · Guildes · Discord
 *   (+ Visiteurs, page privée, pour les comptes connectés uniquement).
 * « Modules » (catalogue interne) et « Explorer » (qui mélangeait Guides et Guildes) sortent
 * de la barre ; la page `/modules` reste accessible depuis la landing et le pied de page.
 *
 * Les règles conservées :
 *  - chaque entrée porte un **asset Dofus réel** qui existe sur disque ;
 *  - le menu Outils reste un `<details>` **natif** (liens dans le HTML servi, indexables) ;
 *  - Visiteurs n'apparaît que pour un compte connecté ;
 *  - le menu du compte illustre chaque destination avec l'asset de la barre (F12).
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const HEADER = "src/components/layout/public-header.tsx";
const read = (path: string) => readFileSync(path, "utf8");

/** Un chemin absolu pointe `public/`, sinon `assets/dofus/game-icons/` (convention maison). */
const assetPath = (icon: string) => (icon.startsWith("/") ? `public${icon}` : `public/assets/dofus/game-icons/${icon}`);

describe("Barre publique — les entrées sont directes et illustrées", () => {
    it("Guides et Guildes sont des liens directs ; Modules et Explorer sortent de la barre", () => {
        const code = read(HEADER);
        // Plus de menu « Explorer » ni d'état associé.
        expect(code).not.toContain("explorerOpen");
        expect(code).not.toContain("{t.nav.explore}");
        expect(code).not.toContain('id: "modules"');
        // Guides et Guildes restent dans la navigation directe (desktop et mobile).
        expect(code).toContain("visibleNav.map");
        expect(code).toContain("directItems.map");
        expect(code).toContain('id: "guides"');
        expect(code).toContain('id: "guildes"');
        expect(code).toContain("t.nav.guides");
        expect(code).toContain("t.nav.guilds");
    });

    it("le menu Outils est natif : aucun état JavaScript pour l'ouvrir", () => {
        const code = read(HEADER);
        expect(code).toContain("<summary");
        expect(code).toContain("[&::-webkit-details-marker]:hidden");
        // Entrée unique « Encyclopédie » (plus deux onglets Boss + Bestiaire côte à côte).
        expect(code).toContain("t.tools.encyclopedieTitle");
        expect(code).not.toContain("t.tools.bestiaireTitle");
        expect(code).not.toContain('href: "/bestiaire"');
    });

    it("« Visiteurs » n'apparaît que pour un compte connecté", () => {
        const code = read(HEADER);
        expect(code).toMatch(/\.\.\.\(user\s*\?\s*\[/);
        expect(code).toContain('id: "visiteurs"');
    });

    it("chaque entrée porte un asset Dofus qui existe sur disque", () => {
        const icons = [...read(HEADER).matchAll(/icon: "([^"]+)"/g)].map((match) => match[1]);
        expect(icons.length).toBeGreaterThanOrEqual(8);
        for (const icon of icons) {
            expect(existsSync(assetPath(icon)), assetPath(icon)).toBe(true);
        }
    });

    it("les icônes littérales de la barre existent aussi (aucun 404 `/_next/image`)", () => {
        const literals = [...read(HEADER).matchAll(/src="(\/[^"]+)"/g)].map((match) => match[1]);
        expect(literals).toContain("/assets/nav/cog.png");
        for (const src of literals) {
            expect(existsSync(assetPath(src)), assetPath(src)).toBe(true);
        }
    });

    it("le menu Outils se ferme au clic extérieur et à Échap", () => {
        const code = read(HEADER);
        expect(code).toContain("useDismissOnOutside(toolsOpen");
    });

    it("les entrées restent des liens `<Link>` (donc des `<a href>` dans le HTML servi)", () => {
        const code = read(HEADER);
        expect(code).toContain("href={item.href}");
        expect(code).toContain("<Link");
    });

    /**
     * F12 (08/11/2026) — « Menu : assets Dofus pour “Mes guildes”, “Tableau de bord”, “Mon espace
     * visiteur” ».
     *
     * Mesure : le menu du compte affichait **deux fois la même** icône générique
     * (`LayoutDashboard` pour « Mes guildes » *et* « Tableau de bord ») et un glyphe `UserRound`
     * pour l'espace visiteur — alors que les trois assets existent déjà dans la même barre
     * (`modules/guild.png`, `game-icons/house.png`, `modules/character.png`). Une destination
     * doit se reconnaître à son icône, pas à la lecture du libellé.
     */
    it("F12 — le menu du compte illustre chaque destination avec l'asset de la barre", () => {
        const code = read(HEADER);

        expect(code).toContain('import { GameIcon } from "@/components/shared/game-icon"');
        expect(code).toMatch(/src="\/assets\/dofus\/modules\/guild\.png"[\s\S]{0,220}\{t\.nav\.myGuilds\}/);
        expect(code).toMatch(/src="\/assets\/dofus\/game-icons\/house\.png"[\s\S]{0,220}\{t\.nav\.dashboard\}/);
        expect(code).toMatch(/src="\/assets\/dofus\/modules\/character\.png"[\s\S]{0,220}\{t\.nav\.visitorSpace\}/);
        // Plus aucun glyphe générique dans ce menu.
        expect(code).not.toContain("<UserRound");
    });
});
