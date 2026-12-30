import { describe, expect, it, vi } from "vitest";
import type { CopilotResponse, SearchIntent } from "@/lib/search/contract";
import { executeCopilotSearch } from "@/server/search/execute";
import { createCoalescer } from "@/server/search/coalesce";
import { createCopilotMetrics } from "@/server/search/metrics";
import { buildPublicCacheKey, createPublicResponseCache, isPublicCacheableIntent } from "@/server/search/public-cache";
import type { CopilotTool, CopilotToolOutput } from "@/server/search/tool";
import type { UserContext } from "@/server/actions/user-actions";

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((res) => {
        resolve = res;
    });
    return { promise, resolve };
}

function makeIntent(domains: SearchIntent["domains"], rawQuery = "test"): SearchIntent {
    return {
        rawQuery,
        normalizedQuery: rawQuery.toLowerCase(),
        domains,
        filters: {},
        confidence: 0.8,
    };
}

function makeResponse(overrides: Partial<CopilotResponse> = {}): CopilotResponse {
    return {
        query: "test",
        answer: "ok",
        cards: [],
        sources: [{ domain: "gameData", status: "ok", count: 1 }],
        suggestions: [],
        degraded: false,
        ...overrides,
    };
}

const MEMBER_CTX = {
    isAuthenticated: true,
    isMember: true,
    canViewEncyclopedie: true,
    canViewQuests: true,
    canViewResources: true,
} as UserContext;

describe("vague 4 — mutualisation des recherches simultanées", () => {
    it("deux appels concurrents avec la même clé ne calculent qu'une fois", async () => {
        const coalescer = createCoalescer();
        const gate = deferred<string>();
        const work = vi.fn(() => gate.promise);

        const first = coalescer.run("same-key", work);
        const second = coalescer.run("same-key", work);

        expect(work).toHaveBeenCalledTimes(1);
        expect(coalescer.size()).toBe(1);
        gate.resolve("done");
        expect(await Promise.all([first, second])).toEqual(["done", "done"]);
        expect(coalescer.size()).toBe(0);
    });

    it("sépare les clés distinctes et libère après résolution ou rejet", async () => {
        const coalescer = createCoalescer();
        const workA = vi.fn(async () => "a");
        const workB = vi.fn(async () => "b");
        expect(await Promise.all([coalescer.run("a", workA), coalescer.run("b", workB)])).toEqual(["a", "b"]);
        expect(workA).toHaveBeenCalledTimes(1);
        expect(workB).toHaveBeenCalledTimes(1);

        await expect(coalescer.run("boom", async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
        expect(coalescer.size()).toBe(0);
        expect(await coalescer.run("boom", async () => "retry")).toBe("retry");
    });

    it("borne la carte en vol (au-delà, exécution directe sans mutualisation)", async () => {
        const coalescer = createCoalescer({ maxEntries: 1 });
        const gate = deferred<string>();
        const first = coalescer.run("k1", () => gate.promise);
        const second = vi.fn(async () => "direct");
        expect(await coalescer.run("k2", second)).toBe("direct");
        expect(second).toHaveBeenCalledTimes(1);
        gate.resolve("one");
        expect(await first).toBe("one");
    });
});

describe("vague 4 — cache court des réponses publiques", () => {
    const NOW = new Date("2026-12-30T12:00:00Z");

    it("n'autorise que les intentions strictement publiques", () => {
        expect(isPublicCacheableIntent(makeIntent(["gameData"]))).toBe(true);
        expect(isPublicCacheableIntent(makeIntent(["almanax"]))).toBe(true);
        expect(isPublicCacheableIntent(makeIntent(["gameData", "almanax"]))).toBe(true);
        expect(isPublicCacheableIntent(makeIntent(["members"]))).toBe(false);
        expect(isPublicCacheableIntent(makeIntent(["gameData", "members"]))).toBe(false);
        expect(isPublicCacheableIntent(makeIntent([]))).toBe(false);
        expect(buildPublicCacheKey(makeIntent(["members"]), "g1", MEMBER_CTX, NOW)).toBeNull();
    });

    it("inclut requête normalisée, guilde, permissions et date (almanax) dans la clé", () => {
        const base = buildPublicCacheKey(makeIntent(["gameData"], "Stuff Eau"), "g1", MEMBER_CTX, NOW);
        expect(base).toBe(buildPublicCacheKey(makeIntent(["gameData"], "stuff eau"), "g1", MEMBER_CTX, NOW));
        expect(base).not.toBe(buildPublicCacheKey(makeIntent(["gameData"], "stuff eau"), "g2", MEMBER_CTX, NOW));
        expect(base).not.toBe(
            buildPublicCacheKey(makeIntent(["gameData"], "stuff eau"), "g1", { ...MEMBER_CTX, canViewQuests: false }, NOW),
        );
        const almanaxToday = buildPublicCacheKey(makeIntent(["almanax"], "almanax"), "g1", MEMBER_CTX, NOW);
        const almanaxOtherDay = buildPublicCacheKey(
            makeIntent(["almanax"], "almanax"),
            "g1",
            MEMBER_CTX,
            new Date("2026-12-31T12:00:00Z"),
        );
        expect(almanaxToday).not.toBe(almanaxOtherDay);
    });

    it("sert une réponse publique, expire, et refuse les réponses dégradées", () => {
        const cache = createPublicResponseCache({ ttlMs: 1_000, maxEntries: 2 });
        const response = makeResponse();
        cache.set("k", response, 100);
        expect(cache.get("k", 500)).toBe(response);
        expect(cache.get("k", 1_500)).toBeNull();
        expect(cache.size()).toBe(0);

        cache.set("degraded", makeResponse({ degraded: true }), 100);
        expect(cache.get("degraded", 200)).toBeNull();

        cache.set("a", response, 100);
        cache.set("b", response, 100);
        cache.set("c", response, 100);
        expect(cache.size()).toBeLessThanOrEqual(2);
        expect(cache.get("a", 150)).toBeNull();
    });
});

describe("vague 4 — métriques anonymes par domaine", () => {
    it("agrège par domaine sans jamais stocker requête ou utilisateur", () => {
        const metrics = createCopilotMetrics();
        metrics.record({
            response: makeResponse({
                sources: [
                    { domain: "gameData", status: "ok", count: 2 },
                    { domain: "events", status: "timeout", count: 0 },
                ],
            }),
            durationMs: 120,
        });
        metrics.record({
            response: makeResponse({
                degraded: true,
                sources: [{ domain: "gameData", status: "error", count: 0 }],
            }),
            durationMs: 450,
        });

        const snapshot = metrics.snapshot();
        expect(snapshot.totalSearches).toBe(2);
        expect(snapshot.degraded).toBe(1);
        expect(snapshot.domains.gameData).toEqual({
            calls: 2,
            ok: 1,
            empty: 0,
            timeout: 0,
            error: 1,
            totalMs: 570,
            maxMs: 450,
        });
        expect(snapshot.domains.events?.timeout).toBe(1);
        const serialized = JSON.stringify(snapshot).toLowerCase();
        for (const forbidden of ["query", "user", "guild", "secret", "http"]) {
            expect(serialized).not.toContain(forbidden);
        }
        // Le snapshot est une copie : le muter n'affecte pas les compteurs.
        snapshot.domains.gameData!.calls = 999;
        expect(metrics.snapshot().domains.gameData?.calls).toBe(2);
    });
});

describe("vague 4 — budget sous concurrence", () => {
    it("40 recherches simultanées avec outils lents restent bornées et ne lèvent jamais", async () => {
        const slowTool: CopilotTool = {
            id: "gameData",
            label: "Jeu",
            canRun: () => true,
            run: () => new Promise<CopilotToolOutput>((resolve) => setTimeout(() => resolve({ cards: [] }), 30)),
        };
        const scope = { userId: "u1", guildId: "g1", ctx: MEMBER_CTX };
        const startedAt = Date.now();
        const responses = await Promise.all(
            Array.from({ length: 40 }, () =>
                executeCopilotSearch({
                    intent: makeIntent(["gameData"]),
                    scope,
                    tools: [slowTool],
                    timeoutMs: 40,
                }),
            ),
        );
        expect(responses).toHaveLength(40);
        for (const response of responses) {
            expect(response.cards.length).toBeLessThanOrEqual(20);
            expect(response.sources.length).toBeLessThanOrEqual(1);
            expect(["ok", "empty", "timeout", "error"]).toContain(response.sources[0]?.status);
        }
        expect(Date.now() - startedAt).toBeLessThan(5_000);
    });
});
