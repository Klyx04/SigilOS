/**
 * `getDataWatchRemoteTotals` / `setDataWatchRemoteTotals` — round-trip Redis.
 *
 * Bug attrapé en revue (20/12/2026) : `Number(null) === 0`. Un total explicitement `null`
 * (source injoignable ce dimanche-là) était relu `0` le dimanche suivant ⇒ fausse alerte
 * « 21 881 nouveaux items ». On vérifie aussi l'écriture d'un `null`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGet = vi.fn();
const mockSet = vi.fn();
vi.mock("@/lib/redis", () => ({
    redis: {
        get: (...args: any[]) => mockGet(...args),
        set: (...args: any[]) => mockSet(...args),
        mget: vi.fn(),
    },
}));

import { getDataWatchRemoteTotals, setDataWatchRemoteTotals } from "@/server/game-data-sync-state-store";

beforeEach(() => {
    vi.clearAllMocks();
    mockSet.mockResolvedValue("OK");
});

describe("game-data:watch:remote-totals — round-trip Redis", () => {
    it("relit un total `null` comme `null` (jamais 0)", async () => {
        mockGet.mockResolvedValue(JSON.stringify({
            items: null,
            dungeons: 207,
            updatedAt: "2026-12-13T05:00:00.000Z",
        }));
        await expect(getDataWatchRemoteTotals()).resolves.toEqual({
            items: null,
            dungeons: 207,
            updatedAt: "2026-12-13T05:00:00.000Z",
        });
    });

    it("absent ou illisible ⇒ `null` (pas de faux zéro)", async () => {
        mockGet.mockResolvedValue(null);
        await expect(getDataWatchRemoteTotals()).resolves.toBeNull();
        mockGet.mockResolvedValue("{ pas du json");
        await expect(getDataWatchRemoteTotals()).resolves.toBeNull();
    });

    it("écrit `null` quand la source est injoignable, sans le transformer en 0", async () => {
        await setDataWatchRemoteTotals({ items: null, dungeons: 207 });
        const key = mockSet.mock.calls[0][0];
        const payload = JSON.parse(mockSet.mock.calls[0][1]);
        expect(key).toBe("game-data:watch:remote-totals");
        expect(payload.items).toBeNull();
        expect(payload.dungeons).toBe(207);
    });

    it("écrit les totaux numériques bornés (entiers positifs)", async () => {
        await setDataWatchRemoteTotals({ items: 21881, dungeons: 207.9 });
        const payload = JSON.parse(mockSet.mock.calls[0][1]);
        expect(payload.items).toBe(21881);
        expect(payload.dungeons).toBe(207);
    });
});
