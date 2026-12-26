/**
 * Garde DA Gouache du module Pilotage (console propriétaire).
 *
 * Toute la surface Pilotage (État & Gouvernance, Modules, Accès & Rôles,
 * Commandes, Diagnostic Discord, Zone sensible) et la page Rôles & Permissions
 * vivent sous la portée DA (`DA_DASHBOARD_SCOPE`, bloc Émeraude) avec l'en-tête
 * Gouache, les onglets peints et la matière du pilote. Les motifs hors DA
 * mesurés (palettes en dur, noir/blanc, `font-black`, majuscules et
 * interlettrage décoratifs, rayons > 8 px, ombres, flou, dégradés, animations
 * gratuites) sont interdits. Cette garde couvre l'habillage : la logique RBAC,
 * modules et diagnostic est verrouillée par `pilotage-revue`, `rbac-clarte`,
 * `module-lock` et `discord-guild-audit`.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const PAGE = "src/app/dashboard/[guildId]/admin/pilotage/page.tsx";
const PERMISSIONS_PAGE = "src/app/dashboard/[guildId]/admin/permissions/page.tsx";
const CSS = "src/app/da-wakfu.css";
const SCENE = "public/assets/landing/modules-qg.webp";

const SURFACES = [
    ["page Pilotage", read(PAGE)],
    ["Diagnostic Discord", read("src/app/dashboard/[guildId]/admin/pilotage/pilotage-discord-diagnostic.tsx")],
    ["Zone sensible", read("src/app/dashboard/[guildId]/admin/pilotage/pilotage-danger-zone.tsx")],
    ["Section commandes", read("src/app/dashboard/[guildId]/admin/pilotage/pilotage-commands-section.tsx")],
    ["ModulesClient", read("src/app/dashboard/[guildId]/admin/modules/_components/modules-client.tsx")],
    ["GovernanceWidget", read("src/components/admin/governance-widget.tsx")],
    ["SlashCommandsRbacPanel", read("src/components/admin/SlashCommandsRbacPanel.tsx")],
    ["PermissionsManager", read("src/app/dashboard/[guildId]/admin/_components/permissions-manager.tsx")],
    ["PermissionTargetView", read("src/app/dashboard/[guildId]/admin/_components/permission-target-view.tsx")],
    ["Page permissions", read(PERMISSIONS_PAGE)],
    ["AdminConsoleNav", read("src/components/admin/admin-console-nav.tsx")],
] as const;

const FORBIDDEN = [
    ["palette en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline|decoration|accent|caret)-(?:[a-z]+-)?(?:zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}\b/],
    ["noir/blanc en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline)-(?:black|white)(?:\/[0-9]+)?\b/],
    ["hex en dur", /\[#[0-9a-fA-F]{3,8}\]/],
    ["font-black", /\bfont-black\b|\bfont-extrabold\b/],
    ["majuscules décoratives", /\buppercase\b/],
    ["rayon > 8 px", /\brounded-(?:xl|2xl|3xl)\b/],
    ["flou d'arrière-plan", /\bbackdrop-blur(?:-\w+)?\b|\bblur-(?:sm|md|lg|xl|2xl|3xl|\[)/],
    ["dégradé décoratif", /\bbg-gradient-to-/],
    ["ombre", /\bshadow(?:-\S+)?\b/],
    ["interlettrage décoratif", /\btracking-(?:widest|wider|wide|\[[^\]]+\])/],
    ["animation gratuite", /\banimate-(?:in|out|pulse|bounce|ping)\b/],
    ["filtre coûteux", /\b(?:grayscale|drop-shadow)/],
    ["zoom au survol", /\bhover:scale-/],
] as const;

describe("DA Gouache — Pilotage", () => {
    it("la page pilotage porte la portée DA, l'en-tête Gouache, la scène et les onglets peints", () => {
        const page = codeOnly(read(PAGE));
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal da-pilotage-page");
        expect(page).toContain("<UnifiedModuleHeader");
        expect(page).toMatch(/<UnifiedModuleHeader[\s\S]*?\bgouache\b[\s\S]*?\/>/);
        expect(page).toContain('className="da-pilotage-header"');
        expect(page).toContain('sceneSrc="/assets/landing/modules-qg.webp"');
        expect(page).toContain('className="da-pilotage-tabs"');
        expect(page).toContain('className="da-pilotage-tab"');
        expect(page).toContain("da-pilotage-panel");
        expect(page).not.toContain("getRbacUsersMappingEnabled().catch(() => true)");
        expect(existsSync(SCENE), "scène de l'en-tête absente").toBe(true);
        expect(statSync(SCENE).size).toBeGreaterThan(5_000);
    });

    it("la page Rôles & Permissions est migrée sous la même portée DA", () => {
        const page = codeOnly(read(PERMISSIONS_PAGE));
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal da-pilotage-page");
        expect(page).toMatch(/<UnifiedModuleHeader[\s\S]*?\bgouache\b[\s\S]*?\/>/);
        expect(page).toContain("da-pilotage-panel");
    });

    it("les sous-surfaces portent les crochets de matière (modules, gouvernance, diagnostic, commandes, RBAC)", () => {
        expect(codeOnly(read("src/app/dashboard/[guildId]/admin/modules/_components/modules-client.tsx"))).toContain("da-pilotage-card");
        expect(codeOnly(read("src/components/admin/governance-widget.tsx"))).toContain("da-pilotage-panel");
        expect(codeOnly(read("src/app/dashboard/[guildId]/admin/pilotage/pilotage-discord-diagnostic.tsx"))).toContain("da-pilotage-panel");
        expect(codeOnly(read("src/components/admin/SlashCommandsRbacPanel.tsx"))).toContain("DA_DASHBOARD_SCOPE");
        expect(codeOnly(read("src/app/dashboard/[guildId]/admin/_components/permissions-manager.tsx"))).toContain("PermissionTargetView");
        expect(codeOnly(read("src/app/dashboard/[guildId]/admin/_components/permission-target-view.tsx"))).toContain("DA_DASHBOARD_SCOPE");
    });

    it("aucun motif hors DA mesuré ne subsiste sur les surfaces Pilotage", () => {
        for (const [name, source] of SURFACES) {
            const src = codeOnly(source);
            for (const [label, pattern] of FORBIDDEN) {
                expect(src, `${name} : ${label}`).not.toMatch(pattern);
            }
        }
    });

    it("le bloc CSS Pilotage reste en jetons --da-* et rayons ≤ 12 px", () => {
        const css = read(CSS);
        expect(css).toContain(".da-pilotage-header");
        const marker = "PILOTAGE — console propriétaire";
        const start = css.indexOf(marker);
        expect(start, "bloc CSS Pilotage absent").toBeGreaterThan(-1);
        const block = css.slice(start);
        expect(block).toContain(".da-pilotage-tabs");
        expect(block).toContain(".da-pilotage-panel");
        expect(block).toContain(".da-pilotage-card");
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].flatMap((m) =>
            [...m[1].matchAll(/(\d+(?:\.\d+)?)px/g)].map((n) => parseFloat(n[1])),
        );
        expect(Math.max(0, ...radii)).toBeLessThanOrEqual(12);
    });
});
