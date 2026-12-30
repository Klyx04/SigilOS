import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_REGISTRY } from "@/lib/search/page-registry";

const SEARCH_SERVER_ROOT = path.resolve(process.cwd(), "src/server/search");

function listTypeScriptFiles(directory: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            files.push(...listTypeScriptFiles(fullPath));
        } else if (entry.isFile() && entry.name.endsWith(".ts")) {
            files.push(fullPath);
        }
    }
    return files;
}

const SERVER_SEARCH_FILES = listTypeScriptFiles(SEARCH_SERVER_ROOT);

describe("frontière du socle serveur du copilote", () => {
    it("couvre les fichiers du registre serveur de recherche", () => {
        const relativeFiles = SERVER_SEARCH_FILES.map((file) =>
            path.relative(process.cwd(), file).replace(/\\/g, "/"),
        );
        expect(relativeFiles).toEqual(
            expect.arrayContaining([
                "src/server/search/execute.ts",
                "src/server/search/registry.ts",
                "src/server/search/tool.ts",
                "src/server/search/tools/members.ts",
                "src/server/search/tools/pages.ts",
            ]),
        );
    });

    it("n'importe ni God, ni VPS, ni PlatformConfig et ne référence aucun lien externe", () => {
        expect(SERVER_SEARCH_FILES.length).toBeGreaterThan(0);
        for (const file of SERVER_SEARCH_FILES) {
            const content = readFileSync(file, "utf8");
            const relative = path.relative(process.cwd(), file);
            const lower = content.toLowerCase();

            expect(lower, relative).not.toMatch(/\bgod\b/);
            expect(lower, relative).not.toContain("@/server/actions/god");
            expect(lower, relative).not.toMatch(/\bvps\b/);
            expect(lower, relative).not.toContain("platformconfig");
            expect(lower, relative).not.toContain("platform-config");
            expect(lower, relative).not.toContain("http");

            // Aucune table de profils publics / espace visiteur : un membre hors guilde
            // (même avec profil public) n'est jamais trouvable par le copilote.
            expect(lower, relative).not.toContain("publicprofile");
            expect(lower, relative).not.toContain("publicrushprogress");
            expect(lower, relative).not.toContain("publicprofession");
            expect(lower, relative).not.toContain("publicdungeonachievement");
            expect(lower, relative).not.toContain("publicbountycompletion");

            // Aucun contournement « super admin » : seuls les flags `can*` du contexte guilde décident.
            expect(lower, relative).not.toContain("issuperadmin");
            expect(lower, relative).not.toContain("isgod");
            expect(lower, relative).not.toContain("super-admin-actions");

            // Pas d'injection SQL / code / SSRF / XSS.
            expect(lower, relative).not.toContain("$queryraw");
            expect(lower, relative).not.toContain("$executeraw");
            expect(lower, relative).not.toMatch(/\beval\s*\(/);
            expect(lower, relative).not.toContain("new function");
            expect(lower, relative).not.toMatch(/\bfetch\s*\(/);
            expect(lower, relative).not.toContain("dangerouslysetinnerhtml");

            expect(content, relative).not.toMatch(/href\s*:\s*["'`]\s*(?:https?:)?\/\//i);
            expect(content, relative).not.toMatch(/["'`]https?:\/\//i);
        }
    });

    it("ne produit que des href internes dans le registre de pages (aucune page hors dashboard)", () => {
        const hrefs = PAGE_REGISTRY.flatMap((page) => [
            page.href("guild-1"),
            page.href("123456789012345678"),
        ]);
        expect(hrefs.length).toBeGreaterThan(0);
        for (const href of hrefs) {
            expect(href.startsWith("/")).toBe(true);
            expect(href.startsWith("//")).toBe(false);
            expect(href.toLowerCase()).not.toContain("http");
            expect(href).not.toMatch(/\b(god|vps|platform)\b/i);
            expect(
                href.startsWith("/dashboard/") || href === "/docs" || href.startsWith("/docs/"),
            ).toBe(true);
        }
        expect(new Set(PAGE_REGISTRY.map((page) => page.href("guild-1"))).size).toBe(PAGE_REGISTRY.length);
    });

    it("aucune page d'administration n'est visible pour un membre standard ni pour un simple drapeau super admin", () => {
        const flags = [
            "canViewDashboard",
            "canViewPresentation",
            "canViewDocs",
            "canViewResources",
            "canViewCommands",
            "canViewProfile",
            "canViewMissions",
            "canViewRoster",
            "canViewAvailability",
            "canViewSonges",
            "canViewLadder",
            "canViewQuests",
            "canViewWorldmap",
            "canViewSucces",
            "canViewEncyclopedie",
            "canViewDefis",
            "canViewServices",
            "canViewMarket",
            "canViewStuffGallery",
            "canViewMiniGames",
            "canViewPolls",
            "canViewCalendar",
        ] as const;
        const regularMember = Object.fromEntries(flags.map((flag) => [flag, true]));
        const standardVisible = PAGE_REGISTRY.filter((page) => page.visible(regularMember as never));
        const standardHrefs = standardVisible.map((page) => page.href("guild-1"));
        for (const href of standardHrefs) {
            expect(href, href).not.toContain("/admin/");
            expect(href).not.toContain("/missions/manage");
        }
        expect(standardHrefs).toContain("/dashboard/guild-1/members");
        expect(standardHrefs).not.toContain("/dashboard/guild-1/admin/permissions");
        expect(standardVisible.some((page) => page.category === "Administration")).toBe(false);

        // Un drapeau super admin isolé (sans les flags can* calculés par getUserContext) n'ouvre rien.
        const superAdminOnly = { isAuthenticated: true, isMember: true, isSuperAdmin: true } as never;
        const superAdminHrefs = PAGE_REGISTRY.filter((page) => page.visible(superAdminOnly)).map((page) =>
            page.href("guild-1"),
        );
        expect(superAdminHrefs.some((href) => href.includes("/admin/") || href.includes("/missions/manage"))).toBe(false);
    });
});
