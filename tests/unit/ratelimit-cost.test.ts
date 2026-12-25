import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `rateLimit(..., cost)` — quota pondéré (« une recherche coûte 5 points, une image 20 »).
 * Testé sur le repli mémoire (Redis non prêt) : la consommation additionne bien le coût.
 */
describe("rateLimit — coût pondéré (repli mémoire)", () => {
    beforeEach(() => {
        vi.resetModules();
        vi.doMock("@/lib/redis", () => ({
            redis: { status: "connecting" },
        }));
        vi.doMock("@/lib/logger", () => ({
            logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
        }));
    });

    it("consomme `cost` points par appel et refuse au-delà du plafond", async () => {
        const { rateLimit } = await import("@/lib/ratelimit");

        const first = await rateLimit("cost-mem", 10, 60_000, 5);
        expect(first).toMatchObject({ success: true, remaining: 5 });

        const second = await rateLimit("cost-mem", 10, 60_000, 5);
        expect(second).toMatchObject({ success: true, remaining: 0 });

        const third = await rateLimit("cost-mem", 10, 60_000, 5);
        expect(third.success).toBe(false);
        expect(third.remaining).toBe(0);
    });

    it("refuse dès le premier appel si le coût dépasse le plafond", async () => {
        const { rateLimit } = await import("@/lib/ratelimit");
        const res = await rateLimit("cost-too-big", 3, 60_000, 5);
        expect(res.success).toBe(false);
        expect(res.remaining).toBe(0);
    });

    it("un coût invalide (0, négatif, NaN) retombe sur 1", async () => {
        const { rateLimit } = await import("@/lib/ratelimit");
        const r1 = await rateLimit("cost-invalid-1", 5, 60_000, 0);
        expect(r1).toMatchObject({ success: true, remaining: 4 });
        const r2 = await rateLimit("cost-invalid-2", 5, 60_000, Number.NaN);
        expect(r2).toMatchObject({ success: true, remaining: 4 });
        const r3 = await rateLimit("cost-invalid-3", 5, 60_000, -3);
        expect(r3).toMatchObject({ success: true, remaining: 4 });
    });
});
