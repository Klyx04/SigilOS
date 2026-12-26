/**
 * Alertes Dependabot restantes (26/12/2026) — verrous de non-régression.
 *
 * Après le lot BullMQ 6 (cron-parser/semver), l'onglet Security & quality gardait 7 alertes :
 *  - `cheerio` (dev) entraînait domutils ×3 et css-what → remplacé par `html-lite` (parse5)
 *    dans son seul test et son seul script ;
 *  - `mysql2` (dev, via Prisma CLI) ≤ 3.24.6 → override ≥ 3.25.0 ;
 *  - `minimatch` 10.2.6 (dev, via Stryker) et `semver` 7.7.4 (via Stryker) → overrides.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

type LockMeta = { version?: string };
const lock = JSON.parse(read("package-lock.json")) as { packages: Record<string, LockMeta> };

function entriesNamed(name: string): Array<{ key: string; version: string }> {
    return Object.entries(lock.packages)
        .filter(([key]) => key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`))
        .map(([key, meta]) => ({ key, version: meta.version ?? "0.0.0" }));
}

function versionAtLeast(version: string, min: string): boolean {
    const parse = (value: string) => value.split("-")[0].split(".").map((part) => Number(part) || 0);
    const current = parse(version);
    const floor = parse(min);
    for (let i = 0; i < 3; i += 1) {
        if ((current[i] ?? 0) !== (floor[i] ?? 0)) return (current[i] ?? 0) > (floor[i] ?? 0);
    }
    return true;
}

describe("Dependabot — cheerio remplacé par html-lite", () => {
    it("cheerio n'est plus une dépendance et ses deux consommateurs passent par html-lite", () => {
        const pkg = JSON.parse(read("package.json")) as {
            dependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
        };
        expect(pkg.dependencies?.cheerio).toBeUndefined();
        expect(pkg.devDependencies?.cheerio).toBeUndefined();
        expect(entriesNamed("cheerio")).toEqual([]);

        const hygiene = read("tests/unit/product-docs-hygiene.test.ts");
        expect(hygiene).not.toContain('from "cheerio"');
        expect(hygiene).toContain('from "@/lib/html-lite"');

        const script = read("scripts/siphon-rush-quest-positions.ts");
        expect(script).not.toContain('from "cheerio"');
        expect(script).toContain("loadHtml");
    });
});

describe("Dependabot — dépendances dev corrigées par override", () => {
    it("mysql2 est au-dessus du correctif 3.25.0", () => {
        const entries = entriesNamed("mysql2");
        expect(entries.length).toBeGreaterThan(0);
        for (const entry of entries) {
            expect(versionAtLeast(entry.version, "3.25.0"), `${entry.key}@${entry.version}`).toBe(true);
        }
    });

    it("aucune version vulnérable de minimatch (7.x à 11.0.7)", () => {
        for (const entry of entriesNamed("minimatch")) {
            const vulnerable = versionAtLeast(entry.version, "7.0.0") && !versionAtLeast(entry.version, "11.0.8");
            expect(vulnerable, `${entry.key}@${entry.version}`).toBe(false);
        }
    });

    it("aucune version vulnérable de semver (7.x < 7.8.6)", () => {
        for (const entry of entriesNamed("semver")) {
            const vulnerable = versionAtLeast(entry.version, "7.0.0") && !versionAtLeast(entry.version, "7.8.6");
            expect(vulnerable, `${entry.key}@${entry.version}`).toBe(false);
        }
    });

    it("aucune version vulnérable d'effect (<= 3.22.0, via @prisma/config)", () => {
        const entries = entriesNamed("effect");
        expect(entries.length).toBeGreaterThan(0);
        for (const entry of entries) {
            expect(versionAtLeast(entry.version, "3.22.1"), `${entry.key}@${entry.version}`).toBe(true);
        }
    });
});
