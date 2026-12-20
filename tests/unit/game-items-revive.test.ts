/**
 * Lot 0 — un objet local marqué `isDeprecated` par erreur mais toujours présent côté
 * DofusDB est ressuscité même si son hash n'a pas changé (avant : le batch ne touchait
 * jamais la ligne ⇒ l'objet restait invisible à la recherche pour toujours).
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
vi.mock("@/lib/prisma", () => ({
    db: {
        gameItem: {
            findUnique: (...args: unknown[]) => mockFindUnique(...args),
            create: (...args: unknown[]) => mockCreate(...args),
            update: (...args: unknown[]) => mockUpdate(...args),
        },
        gameDataChangeLog: {
            createMany: (...args: unknown[]) => mockCreateMany(...args),
            deleteMany: (...args: unknown[]) => mockDeleteMany(...args),
            findMany: (...args: unknown[]) => mockFindMany(...args),
        },
    },
}));

import { siphonGameItemsBatchCore } from "@/lib/game-items-siphon";

beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.mockResolvedValue({});
    mockUpdate.mockResolvedValue({});
    mockCreateMany.mockResolvedValue({ count: 1 });
    mockDeleteMany.mockResolvedValue({ count: 0 });
    mockFindMany.mockResolvedValue([]);
});

describe("rattrapage ITEMS — résurrection d'un objet déprécié à hash inchangé", () => {
    it("réécrit isDeprecated=false et journalise la résurrection", async () => {
        mockDofusDbFetch.mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({
                total: 1,
                data: [
                    {
                        id: 34720,
                        name: { fr: "Sceau des Charbosaures" },
                        level: 13,
                        typeId: 9,
                        type: { id: 9, name: { fr: "Anneau" } },
                        description: { fr: "desc" },
                        possibleEffects: [],
                        hasRecipe: false,
                        updatedAt: "2026-12-15T10:00:00.000Z",
                    },
                ],
            }),
        });
        mockFindUnique.mockResolvedValueOnce({
            id: "db-1",
            dataHash: "hash-identique",
            isDeprecated: true,
            name: "Sceau des Charbosaures",
            level: 13,
            description: "desc",
            typeId: 9,
            typeName: "Anneau",
            category: "equipment",
            hasRecipe: false,
            recipe: null,
            realWeight: null,
            priceNpc: null,
            itemSetId: null,
            itemSetName: null,
            isLegendary: false,
            isSaleable: true,
            superTypeId: null,
            superTypeName: null,
            effects: [],
        });

        const res = await siphonGameItemsBatchCore(0, 50);

        expect(res.updated).toBe(1);
        const update = mockUpdate.mock.calls[0][0];
        expect(update.where).toEqual({ ankamaId: 34720 });
        expect(update.data.isDeprecated).toBe(false);
        expect(mockCreateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.arrayContaining([
                    expect.objectContaining({
                        dataset: "ITEMS",
                        entityType: "item",
                        entityId: "34720",
                        changeType: "MODIFIED",
                    }),
                ]),
            }),
        );
    });
});
