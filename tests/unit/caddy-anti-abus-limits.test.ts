import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Lot C anti-abus — le portier Caddy ne laisse plus AUCUNE ressource publique
 * « illimitée » : plafonds hauts mais réels par famille, et règles dédiées pour
 * les routes qui échappent au matcher du proxy Next (`/api/auth`, `/api/health`,
 * `/api/god/notify`). Les fichiers statiques applicatifs restent exempts.
 *
 * La syntaxe du bloc `rate_limit { zone … match { … } }` a été validée avec la
 * vraie image Caddy compilée (`caddy validate` → Valid configuration).
 */
const caddy = readFileSync("Caddyfile", "utf8");
const start = caddy.indexOf("(rate_limit_base) {");
const end = caddy.indexOf("(error_page_429)");
const block = start >= 0 && end > start ? caddy.slice(start, end) : "";

describe("Caddy — plafonds anti-abus (Lot C)", () => {
    it("le snippet rate_limit_base existe et n'utilise plus d'exemption globale en `not path`", () => {
        expect(block, "snippet (rate_limit_base) introuvable").not.toBe("");
        expect(block).not.toContain("@rl_exempt");
        expect(block).not.toMatch(/@rl_exempt not path \/game-data/);
    });

    it("les assets et fichiers de jeu ont un plafond haut mais NON nul (1200/min/IP)", () => {
        const zone = block.match(/zone assets_ip \{[\s\S]*?\n        \}/)?.[0] ?? "";
        expect(zone).toContain("path /game-data/* /uploads/* /api/storage/* /api/assets-dofus/*");
        expect(zone).toContain("key {remote_host}");
        expect(zone).toContain("events 1200");
        expect(zone).toContain("window 1m");
    });

    it("les routes hors matcher proxy ont des plafonds dédiés (auth 120, health 120, notify 30)", () => {
        const auth = block.match(/zone auth_ip \{[\s\S]*?\n        \}/)?.[0] ?? "";
        expect(auth).toContain("path /api/auth /api/auth/*");
        expect(auth).toContain("events 120");

        const health = block.match(/zone health_ip \{[\s\S]*?\n        \}/)?.[0] ?? "";
        expect(health).toContain("path /api/health /api/health/*");
        expect(health).toContain("events 120");

        const notify = block.match(/zone notify_ip \{[\s\S]*?\n        \}/)?.[0] ?? "";
        expect(notify).toContain("path /api/god/notify");
        expect(notify).toContain("events 30");
    });

    it("le filet public général reste 3000/min + burst 500/s et garde les statiques applicatifs exempts", () => {
        const pub = block.match(/zone public_ip \{[\s\S]*?\n        \}/)?.[0] ?? "";
        expect(pub).toContain("events 3000");
        expect(pub).toContain("window 1m");
        expect(pub).toContain("/_next/*");
        expect(pub).toContain("/assets/*");
        // Les assets/fichiers sont exclus du bucket public général (ils ont leur zone dédiée assets_ip).
        expect(pub).toMatch(/not path[^\n]*\/game-data\/\*/);

        const burst = block.match(/zone burst \{[\s\S]*?\n        \}/)?.[0] ?? "";
        expect(burst).toContain("events 500");
        expect(burst).toContain("window 1s");
        expect(burst).toContain("/_next/*");
    });
});
