import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { PUBLIC_API_ROUTES, isPublicApiRoute, publicApiRateLimitPerMinute } from "@/lib/public-api-routes";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

function walk(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) walk(full, out);
        else out.push(full);
    }
    return out;
}

describe("public-api-routes — liste blanche exacte (privé par défaut)", () => {
    it("autorise les routes publiques légitimes avec la bonne méthode", () => {
        expect(isPublicApiRoute("GET", "/api/assets-dofus/items/123")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/dofusdb/search")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/dofusdb/items/123")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/dofusdb/recipes/123")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/dofusdb/quests")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/proxy-image")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/worldmap/location")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/games/geoguesser/round/v1.abc.def.ghi")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/rush/map-at")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/dj/minimap")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/og/build/abc")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/storage/guilds/123/banner.webp")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/csp-report")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/not-found-log")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/discord/interactions")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/webhooks/kofi")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/webhooks/sentry")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/cron/sync-members")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/cron/cleanup-proofs")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/game-data/ingest/snapshots")).toBe(true);
        expect(isPublicApiRoute("PUT", "/api/game-data/ingest/snapshots/snap_1/datasets/items")).toBe(true);
        expect(isPublicApiRoute("PUT", "/api/game-data/ingest/snapshots/snap_1/changes")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/game-data/ingest/snapshots/snap_1/complete")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/game-data/ingest/audit")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/health")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/health/live")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/health/maintenance")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/auth/callback/discord")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/god/notify")).toBe(true);
        // HEAD = lecture, mêmes routes que GET (jamais pour une route privée)
        expect(isPublicApiRoute("HEAD", "/api/assets-dofus/items/123")).toBe(true);
        expect(isPublicApiRoute("HEAD", "/api/god/audit-logs")).toBe(false);
    });

    it("refuse tout le reste : routes privées, uploads, préfixes élargis, méthodes indues", () => {
        for (const [method, url] of [
            ["GET", "/api/uploads/assets-dofus/items/123.webp"],
            ["GET", "/api/uploads/proofs/123/x.png"],
            ["GET", "/api/dofusdb"],
            ["GET", "/api/dofusdb/items/123/extra"],
            ["POST", "/api/dofusdb/search"],
            ["GET", "/api/og/build"],
            ["GET", "/api/og/other"],
            ["GET", "/api/worldmap/other"],
            ["GET", "/api/games/geoguesser/round/"],
            ["GET", "/api/games/geoguesser/round/v1.a.b.c/extra"],
            ["POST", "/api/games/geoguesser/round/v1.abc.def.ghi"],
            ["GET", "/api/god/audit-logs"],
            ["GET", "/api/market/items/search"],
            ["POST", "/api/upload"],
            ["GET", "/api/guild/123/server-config"],
            ["POST", "/api/assets-dofus/items/123"],
            ["GET", "/api/cron"],
            ["GET", "/api/cron/a/b"],
            ["GET", "/api/webhooks/kofi"],
            ["POST", "/api/webhooks/unknown"],
            ["GET", "/api/game-data/ingest/snapshots"],
            ["POST", "/api/game-data/ingest/snapshots/snap_1/datasets/items"],
            ["GET", "/api/not-found-log"],
            ["GET", "/api/discord/interactions"],
            ["GET", "/api/tickets/transcript/abc"],
            ["GET", "/api/route-inconnue"],
        ] as const) {
            expect(isPublicApiRoute(method, url), `${method} ${url}`).toBe(false);
        }
    });

    it("les familles publiques (cron, webhooks, ingestion) vérifient leur secret dans la route", () => {
        const routeFiles = walk(path.join(ROOT, "src/app/api")).filter((f) => f.endsWith(`${path.sep}route.ts`));
        for (const file of routeFiles) {
            const rel = path.relative(ROOT, file).replace(/\\/g, "/");
            const src = readFileSync(file, "utf8");
            if (rel.startsWith("src/app/api/cron/")) {
                expect(src, rel).toContain("verifyCronSecret");
            }
            if (rel.startsWith("src/app/api/webhooks/")) {
                expect(src, rel).toMatch(/kofi|sentry|signature|secret/i);
            }
            if (rel.startsWith("src/app/api/game-data/ingest/")) {
                expect(src, rel).toContain("guardGameDataIngest");
            }
        }
    });

    it("aucun motif public n'attrape /api/uploads, une route inconnue ou un chemin privé", () => {
        expect(PUBLIC_API_ROUTES.length).toBeGreaterThan(20);
        for (const route of PUBLIC_API_ROUTES) {
            for (const probe of [
                "/api/route-inconnue",
                "/api/uploads/x.png",
                "/api/uploads/assets-dofus/items/1.webp",
                "/api/god/audit-logs",
                "/api/market/items/search",
            ]) {
                expect(route.pattern.test(probe), `${route.note} → ${probe}`).toBe(false);
            }
        }
    });
});

describe("public-api-routes — plafonds par IP (proxy)", () => {
    it("les assets et le stockage gardent un plafond haut mais NON nul", () => {
        expect(publicApiRateLimitPerMinute("/api/assets-dofus/items/1")).toBe(1200);
        expect(publicApiRateLimitPerMinute("/api/storage/guilds/1/x.webp")).toBe(1200);
    });

    it("conserve les plafonds existants et un défaut borné", () => {
        expect(publicApiRateLimitPerMinute("/api/dofusdb/search")).toBe(120);
        expect(publicApiRateLimitPerMinute("/api/game-data/ingest/snapshots")).toBe(180);
        expect(publicApiRateLimitPerMinute("/api/discord/interactions")).toBe(30);
        expect(publicApiRateLimitPerMinute("/api/proxy-image")).toBe(60);
    });
});

describe("proxy — garde structurelle (source)", () => {
    const proxy = read("src/proxy.ts");

    it("utilise la liste exacte et n'a plus de préfixes publics en dur", () => {
        expect(proxy).toContain("isPublicApiRoute(req.method, nextUrl.pathname)");
        for (const legacy of [
            'nextUrl.pathname.startsWith("/api/dofusdb")',
            'nextUrl.pathname.startsWith("/api/assets-dofus")',
            'nextUrl.pathname.startsWith("/api/og")',
            'nextUrl.pathname.startsWith("/api/storage")',
            'nextUrl.pathname.startsWith("/api/uploads")',
        ]) {
            expect(proxy, legacy).not.toContain(legacy);
        }
    });

    it("contrôle les /api AVANT le raccourci images et n'exclut plus les images sous /api/", () => {
        const gateIndex = proxy.indexOf("isPublicApiRoute(req.method, nextUrl.pathname)");
        const perfIndex = proxy.indexOf("PERFORMANCE GAIN");
        expect(gateIndex).toBeGreaterThan(-1);
        expect(perfIndex).toBeGreaterThan(-1);
        expect(gateIndex).toBeLessThan(perfIndex);
        // Le matcher n'exclut plus les URL d'images sous /api/ (sinon /api/uploads/*.png contourne)
        expect(proxy).toMatch(/\(?!uploads\/\|api\/\)/);
    });

    it("s'appuie sur le JWT vérifié (hasSession) au lieu de req.auth", () => {
        expect(proxy).not.toContain("!!req.auth");
        expect(proxy).toContain("const isAuthenticated = hasSession");
        // Nom de cookie cohérent avec auth.config.ts selon l'environnement (dev vs prod)
        expect(proxy).toContain('"__Secure-authjs.session-token"');
        expect(proxy).toContain('"authjs.session-token"');
    });

    it("pose X-Robots-Tag noindex sur /api/* sans bloquer /api/assets-dofus/ (SEO)", () => {
        expect(proxy).toContain('!nextUrl.pathname.startsWith("/api/assets-dofus/")');
        expect(proxy).toContain('response.headers.set("X-Robots-Tag", "noindex, nofollow")');
        const perf = proxy.slice(proxy.indexOf("PERFORMANCE GAIN"), proxy.indexOf("410 GONE"));
        expect(perf).toContain("X-Robots-Tag");
    });

    it("l'alias /uploads/ partage le limiteur storage avant le rewrite", () => {
        const rewriteStart = proxy.indexOf('nextUrl.pathname.startsWith("/uploads/")');
        const limitIndex = proxy.indexOf('publicApiRateLimitPerMinute("/api/storage")');
        const rewriteIndex = proxy.indexOf("NextResponse.rewrite", rewriteStart);
        expect(limitIndex).toBeGreaterThan(rewriteStart);
        expect(limitIndex).toBeLessThan(rewriteIndex);
        expect(proxy).toContain("tooManyRequestsResponse(limit)");
    });
});
