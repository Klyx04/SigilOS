import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const caddyfile = readFileSync(path.join(process.cwd(), "Caddyfile"), "utf8");

function siteBlock(host: string): string {
    const startMarker = `\n${host} {`;
    const start = caddyfile.indexOf(startMarker);
    if (start < 0) return "";
    const end = caddyfile.indexOf("\n}", start);
    return end < 0 ? caddyfile.slice(start) : caddyfile.slice(start, end + 2);
}

const beta = siteBlock("beta.sigilos.fr");

const GENERAL = 'header /game-data/* Cache-Control "no-cache, must-revalidate"';
const IMAGES_MATCHER =
    "@gameDataImages path /game-data/hd_maps/* /game-data/tiles/* /game-data/harvest-icons/* /game-data/monsters/* /game-data/dungeons/* /game-data/achievements/* /game-data/legendary/* /game-data/invader/*";
const IMAGES_HEADER =
    'header @gameDataImages Cache-Control "public, max-age=604800, stale-while-revalidate=86400"';

describe("Caddy — cache des assets /game-data", () => {
    it("garde no-cache, must-revalidate pour les JSON et le reste de /game-data/*", () => {
        expect(beta).not.toBe("");
        expect(beta).toContain(GENERAL);
    });

    it("cache long les images de jeu via un matcher nommé multi-chemins placé APRÈS la règle générale", () => {
        expect(beta).toContain(IMAGES_MATCHER);
        expect(beta).toContain(IMAGES_HEADER);

        // Un matcher nommé à plusieurs chemins garde l'ordre du Caddyfile : la règle
        // spécifique doit être APRÈS la règle générale pour écraser le `no-cache`.
        const generalPos = beta.indexOf(GENERAL);
        const matcherPos = beta.indexOf(IMAGES_MATCHER);
        const imagesPos = beta.indexOf(IMAGES_HEADER);
        expect(generalPos).toBeGreaterThan(-1);
        expect(matcherPos).toBeGreaterThan(generalPos);
        expect(imagesPos).toBeGreaterThan(matcherPos);

        const paths = IMAGES_MATCHER.split("path ")[1].split(/\s+/);
        expect(paths.length).toBeGreaterThan(1);
        expect(paths.some((p) => p.endsWith(".json"))).toBe(false);

        expect(IMAGES_HEADER).not.toContain("immutable");
        const maxAge = Number(IMAGES_HEADER.match(/max-age=(\d+)/)?.[1] ?? "0");
        expect(maxAge).toBeGreaterThan(0);
    });

    it("couvre les huit familles d'images de jeu", () => {
        for (const dir of [
            "hd_maps",
            "tiles",
            "harvest-icons",
            "monsters",
            "dungeons",
            "achievements",
            "legendary",
            "invader",
        ]) {
            expect(IMAGES_MATCHER).toContain(`/game-data/${dir}/*`);
        }
    });

    it("garde la compression zstd/gzip et la route statique publique /game-data/* inchangée", () => {
        expect(caddyfile).toMatch(/\(compression\)\s*\{\s*encode zstd gzip\s*\}/);
        expect(beta).toContain("import compression");
        expect(beta).toMatch(
            /handle \/game-data\/\* \{\s*root \* \/srv\/game-data\s*uri strip_prefix \/game-data\s*file_server\s*\}/,
        );
    });
});
