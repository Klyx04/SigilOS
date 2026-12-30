/**
 * Profil personnel — refonte complète DA Gouache, épurée et code-splittée.
 *
 * Gardes : portée + en-tête Gouache + illustration, coque d'onglets (un seul panneau par
 * groupe, chargement à la demande des onglets lourds), cliquet déslop à zéro, CSS Gouache.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { formatServicePrice } from "@/lib/service-price";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

const PAGE = "src/app/dashboard/[guildId]/profile/page.tsx";
const BENTO = "src/components/profile/profile-bento-grid.tsx";
const CLIENT = "src/components/profile/hero-header.tsx";
const ILLUSTRATION = "public/assets/illustrations/profil/entete-profil.webp";

describe("profil — DA Gouache et en-tête illustré", () => {
    it("la page est sous la portée Gouache avec en-tête peinte et sans fond Aurora", () => {
        const page = codeOnly(PAGE);
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal da-profil-page");
        expect(page).toContain("gouache");
        expect(page).toContain("/assets/illustrations/profil/entete-profil.webp");
        expect(page).toContain('className="da-profil-header"');
        expect(page).not.toContain("AuroraBackground");
        expect(existsSync(ILLUSTRATION)).toBe(true);
        const bytes = readFileSync(ILLUSTRATION);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(statSync(ILLUSTRATION).size).toBeGreaterThan(5_000);
    });

    it("l'en-tête du profil est une planche Gouache sans halo, verre ni violet par défaut", () => {
        const hero = codeOnly(CLIENT);
        expect(hero).toContain("da-profil-hero");
        expect(hero).toContain("da-profil-avatar");
        expect(hero).toContain("da-profil-name");
        expect(hero).not.toContain("radial-gradient");
        expect(hero).not.toContain("#8b5cf6");
        expect(hero).not.toContain("backdrop-blur");
        expect(hero).not.toContain("rounded-2xl");
    });

    it("le CSS Gouache du profil est scopé et porte les signatures de la DA", () => {
        const css = read("src/app/da-wakfu.css");
        for (const selector of [
            '[data-da="wakfu"].da-profil-header',
            '[data-da="wakfu"] .da-profil-hero',
            '[data-da="wakfu"] .da-profil-tabs',
            '[data-da="wakfu"] .da-profil-panel',
            '[data-da="wakfu"] .da-profil-tab[data-state="active"]',
            '[data-da="wakfu"] .da-profil-btn',
        ]) {
            expect(css, `sélecteur absent : ${selector}`).toContain(selector);
        }
    });
});

describe("profil — coque d'onglets épurée et performante", () => {
    it("un seul TabsContent par groupe, sans doublon ni animation d'apparition", () => {
        const bento = codeOnly(BENTO);
        const tabs = [...bento.matchAll(/TabsContent value="([a-z]+)"/g)].map((m) => m[1]);
        expect(new Set(tabs).size).toBe(tabs.length);
        expect(tabs.sort()).toEqual(
            ["dofusdex", "equipement", "ocre", "personnages", "planning", "presentation", "reglages", "skins", "synthese"].sort(),
        );
        expect(bento).not.toContain("animate-in");
        expect(bento).not.toContain("backdrop-blur");
        expect(bento).not.toContain("duration-300");
    });

    it("les onglets lourds sont chargés à la demande (code-splitting)", () => {
        const bento = codeOnly(BENTO);
        expect(bento).toContain('dynamic from "next/dynamic"');
        for (const component of ["SkinLibrary", "BuildsCard", "AltPseudos", "ProfileDofusTab", "ProfileOcreTab", "UserSettings", "SuccessSync"]) {
            expect(bento, `import dynamique absent : ${component}`).toMatch(
                new RegExp(`const ${component} = dynamic\\(\\(\\) => import\\("./(?:[a-z-]+)"\\)\\.then\\(\\(m\\) => m\\.${component}\\)`),
            );
        }
        expect((bento.match(/ssr: false/g) || []).length).toBeGreaterThanOrEqual(8);
    });

    it("la coque garde le contrat défilement + cibles du tutoriel et l'horloge montée", () => {
        const bento = codeOnly(BENTO);
        expect(bento).toContain("overflow-x-auto");
        expect(bento).toContain("min-w-max");
        expect(bento).toContain("tabsScrollRef");
        expect(bento).toContain("data-tour={`profile-tab-${tab.id}`}");
        expect(bento).toContain("const now = mounted ? new Date() : null;");
    });

    it("n'affiche plus le badge de rang contributeur (Pilier / Champion / Légende)", () => {
        const hero = codeOnly(CLIENT);
        expect(hero).not.toContain("Pilier");
        expect(hero).not.toContain("contributorTier");
        expect(hero).not.toContain("TIER_CONFIG");
        const bento = codeOnly(BENTO);
        expect(bento).not.toContain("contributorTier");
        expect(bento).not.toContain("rank={");
        const actions = codeOnly("src/server/actions/profile-actions.ts");
        expect(actions).not.toContain("contributorTier");
        expect(actions).not.toContain("rankingCache");
    });

    it("les services du profil affichent un prix texte sans NaN K et des vignettes non rognées", () => {
        expect(formatServicePrice("200")).toBe("200 K");
        expect(formatServicePrice("12,5")).toBe("12,5 K");
        expect(formatServicePrice("Prestations Tutorat")).toBe("Prestations Tutorat");
        expect(formatServicePrice("Gratuit")).toBe("Gratuit");
        expect(formatServicePrice("")).toBeNull();
        expect(formatServicePrice(null)).toBeNull();
        const services = codeOnly("src/components/profile/profile-services-tab.tsx");
        expect(services).toContain("formatServicePrice");
        expect(services).not.toContain("Number(service.price)");
        expect(services).toContain("object-contain p-1");
        expect(services).toContain("priceLabel");
    });

    it("le cliquet déslop du profil est abaissé à zéro", () => {
        const cliquet = read("tests/unit/profil-deslop-cliquet.test.ts");
        const entries = cliquet.match(/"src\/(?:components\/profile\/[^"]+|app\/dashboard\/\[guildId\]\/profile\/page\.tsx)": \{[^}]+\}/g) || [];
        expect(entries.length).toBeGreaterThanOrEqual(28);
        for (const entry of entries) {
            expect(entry, entry).toContain("palette: 0, slop: 0, rayon: 0");
        }
    });
});
