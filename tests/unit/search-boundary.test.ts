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
});
