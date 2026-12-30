/**
 * Petits bugs UI du 30/12/2026 — gardes de non-régression ciblées.
 *
 * Couvre : badge live sans croix, favicon Dofusbook locale + partage Discord,
 * icônes réelles (docs, sidebar, services, classes KPI), onglets sans débordement,
 * modale de recherche Gouache, changelog sans doublon résumé/contenu et éditeur God
 * par langue.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

describe("petits bugs UI — assets et icônes", () => {
    it("Dofusbook a sa favicon locale et est reconnu par brandIconForUrl", () => {
        expect(existsSync("public/assets/brands/dofusbook.png")).toBe(true);
        const icons = read("src/lib/source-icons.ts");
        expect(icons).toContain('dofusbook: { src: "/assets/brands/dofusbook.png"');
        expect(icons).toContain("dofusbook.net");
        expect(icons).toContain("d-bk.net");
    });

    it("chaque icône de catégorie et de guide de doc existe sur disque", () => {
        const meta = read("src/lib/doc-meta.ts");
        const paths = [...meta.matchAll(/iconSrc: (?:MODULE|GAME_ICON)\("([^"]+)"\)|iconSrc: "([^"]+)"/g)]
            .map((match) => match[1] ? null : match[2])
            .filter((value): value is string => Boolean(value));
        expect(paths.length).toBeGreaterThan(0);
        for (const path of paths) expect(existsSync(`public${path}`), path).toBe(true);
        for (const moduleName of [...meta.matchAll(/MODULE\("([^"]+)"\)/g)].map((m) => m[1])) {
            expect(existsSync(`public/assets/dofus/modules/${moduleName}`), moduleName).toBe(true);
        }
        for (const iconName of [...meta.matchAll(/GAME_ICON\("([^"]+)"\)/g)].map((m) => m[1])) {
            expect(existsSync(`public/assets/dofus/game-icons/${iconName}`), iconName).toBe(true);
        }
        expect(read("src/app/docs/page.tsx")).toContain("DocMetaIcon");
        expect(read("src/app/god/docs/_components/docs-library.tsx")).toContain("DocMetaIcon");
        const catalog = read("src/lib/docs-catalog.ts");
        const slugs = [...catalog.matchAll(/slug:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
        expect(slugs.length).toBeGreaterThanOrEqual(40);
        for (const slug of slugs) {
            expect(meta, `icône manquante pour ${slug}`).toMatch(new RegExp(`["']?${slug}["']?:\\s*\\{\\s*iconSrc:`));
        }
    });

    it("la galerie et la modale Dofusbook utilisent la favicon de lien et l'icône Discord", () => {
        const card = codeOnly("src/app/dashboard/[guildId]/galerie-stuff/gallery-build-card.tsx");
        expect(card).toContain("DiscordIcon");
        expect(card).toContain("SourceLinkIcon");
        expect(card).not.toContain("Share2");
        const skinCard = codeOnly("src/app/dashboard/[guildId]/galerie-stuff/gallery-skin-card.tsx");
        expect(skinCard).toContain("DiscordIcon");
        expect(skinCard).toContain("SourceLinkIcon");
        const preview = codeOnly("src/components/dofus/dofusbook-preview.tsx");
        const previewCard = codeOnly("src/components/dofus/preview/preview-card.tsx");
        const buildTab = codeOnly("src/components/dofus/preview/build-tab.tsx");
        expect(preview).toContain("url={url}");
        expect(previewCard).toContain("SourceLinkIcon");
        expect(previewCard).not.toContain("ExternalLink");
        expect(buildTab).toContain("SourceLinkIcon");
        expect(buildTab).not.toContain("ExternalLink");
    });

    it("les services, la sidebar et le partage Discord portent les vraies icônes", () => {
        const serviceCard = codeOnly("src/app/dashboard/[guildId]/services/_components/service-card.tsx");
        expect(serviceCard).toContain("<DiscordIcon");
        expect(serviceCard).toContain('src="/assets/dofus/modules/character.png"');
        expect(serviceCard).not.toContain("Gamepad2");
        const form = codeOnly("src/app/dashboard/[guildId]/services/_components/service-form.tsx");
        expect(form).toContain("<DiscordIcon");
        expect(form).toContain('src="/assets/dofus/modules/character.png"');
        const sidebar = codeOnly("src/components/layout/app-sidebar.tsx");
        expect(sidebar).toContain("<DiscordIcon");
        expect(sidebar).toContain("/assets/dofus/modules/guide.png");
        expect(sidebar).toContain("/assets/dofus/modules/timeline.png");
        expect(sidebar).toContain("/assets/dofus/game-icons/circle-warning.png");
        expect(sidebar).toContain("/assets/dofus/game-icons/gift.png");
        expect(read("src/components/ressources/NewsGrid.tsx")).toContain("DiscordIcon");
        expect(read("src/components/calendar/calendar-discord-dialog.tsx")).toContain("DiscordIcon");
    });
});

describe("petits bugs UI — layout et responsive", () => {
    it("badge live : plus de croix ni de mémorisation de masquage", () => {
        const live = codeOnly("src/components/notifications/live-stream-badge.tsx");
        expect(live).not.toContain("localStorage");
        expect(live).not.toContain("handleDismiss");
        expect(live).toContain("da-live-badge");
    });

    it("le popover Créateurs & Dofus ne coupe plus son pied (colonne flex + zone défilante)", () => {
        const bell = codeOnly("src/components/notifications/feed-bell.tsx");
        expect(bell).toMatch(/PopoverContent[\s\S]{0,500}flex[\s\S]{0,200}flex-col/);
        expect(bell).toMatch(/ScrollArea className="[^"]*min-h-0[^"]*flex-1/);
        expect(bell).toMatch(/shrink-0 border-t border-border bg-surface/);
    });

    it("les onglets ne débordent plus : Ressources et Membres défilent horizontalement", () => {
        const tabsUi = read("src/components/ui/tabs.tsx");
        expect(tabsUi).toContain("data-[state=inactive]:hidden");
        const res = read("src/components/ressources/ResourcesTabs.tsx");
        expect(res).toContain("max-w-full");
        expect(res).toContain("flex-nowrap");
        const members = read("src/components/admin/members/member-management.tsx");
        expect(members).toMatch(/overflow-x-auto[\s\S]{0,400}flex-nowrap/);
        const page = read("src/app/dashboard/[guildId]/admin/members/page.tsx");
        expect(page).toContain("flex-col gap-4 sm:flex-row");
        const css = read("src/app/da-wakfu.css");
        expect(css).toMatch(/\.da-ressources-tabs-wrap\s*\{[^}]*overflow-x:\s*auto/);
        expect(css).toMatch(/\.da-ressources-tabs\s*\{[^}]*flex-wrap:\s*nowrap/);
    });

    it("la barre des Dofus est dans le même bloc que les items de la carte build", () => {
        const css = read("src/app/da-wakfu.css");
        const gearzone = css.match(/\[data-da="wakfu"\]\.da-galerie-page \.da-galerie-gearzone\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(gearzone).toContain("border:");
        expect(gearzone).toContain("background:");
        expect(gearzone).toContain("padding:");
        const dofus = css.match(/\[data-da="wakfu"\]\.da-galerie-page \.da-galerie-dofus\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(dofus).toContain("padding: 0");
    });

    it("le menu compte distingue clairement Mon Profil et Réglages", () => {
        const nav = read("src/components/layout/top-nav.tsx");
        expect(nav).toContain("Ma fiche, mes builds et mon activité");
        expect(nav).toContain("Préférences, compte et notifications");
        expect(nav).toContain("import { User, Settings, LogOut }");
    });
});

describe("petits bugs UI — recherche, changelog et KPI", () => {
    it("la recherche globale est Gouache, validée et exhaustive (pages + docs)", () => {
        const menu = codeOnly("src/components/layout/command-menu.tsx");
        expect(menu).toContain("DA_DASHBOARD_SCOPE");
        expect(menu).toContain("da-modal da-portal");
        expect(menu).not.toContain("console.error");
        expect(menu).toContain("requestCopilot");
        const suggestions = codeOnly("src/components/search/copilot-local-suggestions.ts");
        expect(suggestions).toContain('href: "/docs"');
        const docsTool = read("src/server/search/tools/docs.ts");
        expect(docsTool).toContain("OFFICIAL_DOCS");
        expect(docsTool).toContain('domain: "docs"');
        const actions = read("src/server/actions/search-actions.ts");
        expect(actions).toContain("GlobalSearchSchema");
        expect(actions).toContain("OFFICIAL_DOCS");
        expect(actions).toContain('type: "DOC"');
        expect(actions).not.toContain('from "./doc-actions"');
        for (const route of ["/marche", "/planning", "/galerie-stuff", "/sondages", "/admin/members", "/docs"]) {
            expect(actions, route).toContain(route);
        }
    });

    it("le changelog public n'affiche plus résumé + contenu en double et stylise le HTML", () => {
        const page = read("src/app/dashboard/[guildId]/changelog/page.tsx");
        expect(page).toContain("entry.content || entry.summary");
        expect((page.match(/<ChangelogContent/g) ?? []).length).toBe(1);
        const content = read("src/components/changelog/changelog-content.tsx");
        expect(content).toContain("da-changelog-content");
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain(".da-changelog-content h2");
    });

    it("l'éditeur God sépare FR et EN par onglets et n'affiche plus le contenu en double dans l'aperçu", () => {
        const god = read("src/app/god/changelog/page.tsx");
        expect(god).toContain("editorLang");
        expect(god).toContain("Français");
        expect(god).toContain("English");
        expect(god).toContain("titleEn");
        expect(god).toContain("Summary (EN)");
        expect(god).toContain("Full content (EN)");
    });

    it("la CSS corrompue (bloc notifications dans le bloc docs) est réparée", () => {
        const css = read("src/app/da-wakfu.css");
        expect(css).not.toMatch(/\[data-da="wakfu"\]\.da-notif-page \.da-notif-panel,\s*\[data-da="wakfu"\]\.da-changelog-page \.da-changelog-entry,[\s\S]{0,120}\/\* ═══ Documentation/);
        expect(css).toContain('[data-da="wakfu"].da-notif-page .da-notif-panel,');
    });
});
