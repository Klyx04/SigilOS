import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ counts: new Map<string, number>() }));

vi.mock("@/lib/redis", () => ({
    redis: {
        status: "ready",
        multi: () => {
            let key = "";
            const incrValues: number[] = [];
            const tx: Record<string, unknown> = {
                set: (k: string) => {
                    key = k;
                    if (!state.counts.has(k)) state.counts.set(k, 0);
                    return tx;
                },
                incr: (k?: string) => {
                    const target = typeof k === "string" ? k : key;
                    const next = (state.counts.get(target) ?? 0) + 1;
                    state.counts.set(target, next);
                    incrValues.push(next);
                    return tx;
                },
                pttl: () => tx,
                exec: async () => [
                    [null, 1],
                    ...incrValues.map((v) => [null, v]),
                    [null, 60_000],
                ],
            };
            return tx;
        },
    },
}));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

describe("rateLimit — coût pondéré (branche Redis)", () => {
    beforeEach(() => {
        vi.resetModules();
        state.counts.clear();
    });

    it("incrémente le compteur du coût exact et calcule le restant", async () => {
        const { rateLimit } = await import("@/lib/ratelimit");

        const first = await rateLimit("redis-cost", 10, 60_000, 5);
        expect(first).toMatchObject({ success: true, remaining: 5 });
        expect(state.counts.get("ratelimit:redis-cost")).toBe(5);

        const second = await rateLimit("redis-cost", 10, 60_000, 5);
        expect(second).toMatchObject({ success: true, remaining: 0 });
        expect(state.counts.get("ratelimit:redis-cost")).toBe(10);

        const third = await rateLimit("redis-cost", 10, 60_000, 1);
        expect(third.success).toBe(false);
    });

    it("un coût de 1 garde le comportement historique", async () => {
        const { rateLimit } = await import("@/lib/ratelimit");
        const first = await rateLimit("redis-cost-1", 3, 60_000);
        expect(first).toMatchObject({ success: true, remaining: 2 });
        expect(state.counts.get("ratelimit:redis-cost-1")).toBe(1);
    });
});
