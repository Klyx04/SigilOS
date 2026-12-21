/**
 * Passe complète ITEMS — reprise après limite locale (21/12/2026).
 *
 * Mesure sur la bêta : `1500 / 21881`, statut Échec « Limite locale atteinte … page mise en
 * attente, reprise au prochain passage », et le prochain lancement repartait de zéro.
 * La passe complète doit désormais :
 *  · ne plus gaspiller le budget partagé avec les images (cf. market-image-versioning) ;
 *  · s'arrêter PROPREMENT en `deferred` (pas d'exception) avec le `nextSkip` à reprendre ;
 *  · reprendre au lot mémorisé via `startSkip`.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/dofus-asset-siphon", () => ({ siphonAndCompressImage: vi.fn(() => Promise.resolve()) }));

const mockDofusDbFetch = vi.fn();
vi.mock("@/lib/dofusdb-limiter", () => ({
    dofusDbFetch: (...args: unknown[]) => mockDofusDbFetch(...args),
}));

const mockFindUnique = vi.fn();
const mockCreate = vi.fn();
const mockUpdate = vi.fn();
const mockCreateMany = vi.fn();
const mockDeleteMany = vi.fn();
const mockFindMany = vi.fn();
const mockCount = vi.fn();
vi.mock("@/lib/prisma", () => ({
    db: {
        gameItem: {
            findUnique: (...args: unknown[]) => mockFindUnique(...args),
            create: (...args: unknown[]) => mockCreate(...args),
            update: (...args: unknown[]) => mockUpdate(...args),
            findMany: (...args: unknown[]) => mockFindMany(...args),
            count: (...args: unknown[]) => mockCount(...args),
        },
        gameDataChangeLog: {
            createMany: (...args: unknown[]) => mockCreateMany(...args),
            deleteMany: (...args: unknown[]) => mockDeleteMany(...args),
            findMany: (...args: unknown[]) => mockFindMany(...args),
        },
    },
}));

import { siphonAllGameItemsCore } from "@/lib/game-items-siphon";

function remoteItem(id: number) {
    return {
        id,
        name: { fr: `Item ${id}` },
        level: 1,
        typeId: 1,
        type: { id: 1, name: { fr: "Amulette" } },
        description: { fr: "desc" },
        possibleEffects: [],
        hasRecipe: false,
        updatedAt: "2026-12-15T10:00:00.000Z",
    };
}

function pageResponse(items: unknown[], total: number) {
    return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ total, data: items }),
    };
}

function localThrottle() {
    return {
        ok: false,
        status: 429,
        headers: new Headers({ "x-sigilos-throttle": "local", "retry-after": "1" }),
        json: async () => ({ error: "rate-limited (local)" }),
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.mockResolvedValue({});
    mockUpdate.mockResolvedValue({});
    mockCreateMany.mockResolvedValue({ count: 1 });
    mockDeleteMany.mockResolvedValue({ count: 0 });
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);
    mockFindUnique.mockResolvedValue(null);
});

describe("siphonAllGameItemsCore — limite locale et reprise", () => {
    it("limite locale sur un lot ⇒ résultat partiel `deferred` avec nextSkip (jamais une exception)", async () => {
        mockDofusDbFetch
            .mockResolvedValueOnce(pageResponse(Array.from({ length: 50 }, (_, i) => remoteItem(i + 1)), 200))
            .mockResolvedValue(localThrottle()); // toutes les tentatives suivantes sont refusées localement

        const res = await siphonAllGameItemsCore();

        expect(res).toMatchObject({
            deferred: true,
            nextSkip: 50,
            processed: 50,
            inserted: 50,
            updated: 0,
        });
        expect(res.retryAfterMs).toBeGreaterThan(0);
    }, 15_000);

    it("reprend au lot mémorisé (`startSkip`) et compte la progression depuis ce décalage", async () => {
        mockDofusDbFetch.mockResolvedValueOnce({
            ok: true,
            status: 200,
            headers: new Headers({ "content-type": "application/json" }),
            json: async () => ({ total: 52, data: [remoteItem(51), remoteItem(52)] }),
        });
        const seen: number[] = [];

        const res = await siphonAllGameItemsCore(
            ({ done }) => {
                seen.push(done);
            },
            { startSkip: 50 },
        );

        const url = String(mockDofusDbFetch.mock.calls[0][0]);
        expect(url).toContain("$skip=50");
        expect(res).toMatchObject({ inserted: 2, processed: 2, deferred: false });
        expect(seen.length).toBeGreaterThan(0);
        expect(seen[0]).toBeGreaterThanOrEqual(52);
    });

    it("le worker reprend au `skip` mémorisé et traite le `deferred` sans peindre en Échec (garde de câblage)", () => {
        const fs = require("node:fs") as typeof import("node:fs");
        const worker = fs.readFileSync("src/workers/game-data-worker.ts", "utf8");
        expect(worker).toContain("startSkip");
        expect(worker).toContain("result.deferred");
        // Une passe complète différée n'est pas un échec rouge.
        expect(worker).toContain("limite locale atteinte");
    });
});
