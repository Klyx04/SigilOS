/**
 * Garde DA Gouache du module Songes (vague 1 : page, cartes et filtres).
 *
 * Le module reste « dark-locked » sur ses accents sémantiques (info/warning/danger)
 * mais passe sous la portée DA du dashboard : en-tête Gouache + scène peinte
 * originale, cartes et filtres au socle Gouache, aucune icône IA ni emoji-icône.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const PAGE = "src/app/dashboard/[guildId]/songes/page.tsx";
const CARD = "src/components/songes/RunCard.tsx";
const GRID = "src/components/songes/RunCardGrid.tsx";
const CREATE = "src/components/songes/CreateRunButton.tsx";
const CSS = "src/app/da-wakfu.css";
const SCENE = "public/assets/illustrations/songes/entete-songes.webp";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

describe("DA Gouache — Songes", () => {
    it("la page vit sous la portée DA avec en-tête Gouache, icône officielle et scène peinte", () => {
        const page = codeOnly(read(PAGE));
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("da-songes-page");
        expect(page).toMatch(/<UnifiedModuleHeader[\s\S]*?\bgouache\b[\s\S]*?\/>/);
        expect(page).toContain('sceneSrc="/assets/illustrations/songes/entete-songes.webp"');
        expect(page).toContain('imageSrc="/assets/dofus/modules/songes_run.png"');
        expect(page).toContain('className="da-songes-header"');
        expect(page).not.toMatch(/iconColor="#/);
    });

    it("la scène peinte existe en WebP léger et propre", () => {
        expect(existsSync(SCENE)).toBe(true);
        const bytes = readFileSync(SCENE);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(bytes.length).toBeLessThan(100_000);
    });

    it("les cartes et filtres portent les crochets Gouache", () => {
        expect(read(CARD)).toContain("da-songes-card");
        expect(read(GRID)).toContain("da-songes-filter");
        const css = read(CSS);
        expect(css).toContain(".da-songes-header");
        expect(css).toContain(".da-songes-card");
        expect(css).toContain(".da-songes-filter");
        expect(css).toMatch(/\.da-defis-header[^{]*\.da-songes-header|\.da-songes-header[^{]*\.da-defis-header/);
    });

    it("la modale de création passe sous la portée DA (Radix hors arbre)", () => {
        const create = read(CREATE);
        expect(create).toContain("DA_DASHBOARD_SCOPE");
        expect(create).toMatch(/<DialogContent[\s\S]*?DA_DASHBOARD_SCOPE[\s\S]*?da-modal[\s\S]*?da-portal/);
    });

    it("aucun emoji-icône dans les composants Songes", () => {
        const dir = "src/components/songes";
        const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
        for (const file of readdirSync(dir).filter((name) => name.endsWith(".tsx"))) {
            const source = codeOnly(read(join(dir, file)));
            expect(emoji.test(source), `${file} contient un emoji`).toBe(false);
        }
    });
});
