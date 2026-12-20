/**
 * Lot 0 — Ressources 100 % locales : la recherche et les fiches ne retombent
 * plus sur DofusDB/DofusDude quand la base locale répond, et exposent les
 * métadonnées encyclopédie (recette, panoplie, updatedAt, conditions, isSaleable).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const mockSearchLocal = vi.fn();
const mockLocalDetails = vi.fn();
vi.mock("@/server/actions/game-item-actions", () => ({
    searchLocalGameItems: (...args: unknown[]) => mockSearchLocal(...args),
    getLocalGameItemDetails: (...args: unknown[]) => mockLocalDetails(...args),
}));

import { GET as searchGET } from "@/app/api/dofusdb/search/route";
import { GET as itemGET } from "@/app/api/dofusdb/items/[id]/route";
import { GET as recipeGET } from "@/app/api/dofusdb/recipes/[id]/route";

const RECIPE = {
    job: { name: { fr: "Bijoutier" } },
    resultLevel: 13,
    ingredients: [{ id: 11, name: { fr: "Or" } }],
    quantities: [5],
};

function localSearchItem(patch: Record<string, unknown> = {}) {
    return {
        id: "db-1",
        ankamaId: 34720,
        name: "Sceau des Charbosaures",
        level: 13,
        typeName: "Anneau",
        category: "equipment",
        description: "Un sceau",
        effects: [],
        nativeEffects: [],
        recipe: RECIPE,
        hasRecipe: true,
        iconUrl: "/uploads/assets-dofus/items/34720.webp",
        realWeight: 1,
        itemSetId: 1107,
        itemSetName: "Panoplie des Charbosaures",
        conditions: { relation: "and", children: [] },
        isSaleable: true,
        updatedAt: "2026-12-15T10:00:00.000Z",
        ...patch,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("réseau interdit dans ce test")));
});

describe("GET /api/dofusdb/search — local d'abord, sans repli réseau", () => {
    it("expose recipe, itemSet (id + nom), updatedAt, conditions et isSaleable", async () => {
        mockSearchLocal.mockResolvedValue({ success: true, data: [localSearchItem()] });

        const res = await searchGET(
            new NextRequest("http://localhost/api/dofusdb/search?q=sceau&limit=10"),
        );
        const body = await res.json();

        expect(res.status).toBe(200);
        expect(mockSearchLocal).toHaveBeenCalledWith("sceau", "all", 10);
        expect(body.data).toHaveLength(1);
        expect(body.data[0]).toMatchObject({
            id: 34720,
            recipe: RECIPE,
            itemSet: { id: 1107, name: { fr: "Panoplie des Charbosaures" } },
            updatedAt: "2026-12-15T10:00:00.000Z",
            conditions: { relation: "and", children: [] },
            isSaleable: true,
        });
        expect(fetch).not.toHaveBeenCalled();
    });

    it("local répond vide ⇒ vide, aucun appel DofusDB ni DofusDude", async () => {
        mockSearchLocal.mockResolvedValue({ success: true, data: [] });

        const res = await searchGET(
            new NextRequest("http://localhost/api/dofusdb/search?q=inconnu"),
        );
        const body = await res.json();

        expect(body.data).toEqual([]);
        expect(fetch).not.toHaveBeenCalled();
    });

    it("base locale en erreur ⇒ pas de repli si le provider DofusDB est désactivé", async () => {
        mockSearchLocal.mockRejectedValue(new Error("db down"));
        process.env.GAME_DATA_PROVIDER_DOFUSDB = "off";
        try {
            const res = await searchGET(
                new NextRequest("http://localhost/api/dofusdb/search?q=sceau"),
            );
            const body = await res.json();
            expect(body.data).toEqual([]);
            expect(fetch).not.toHaveBeenCalled();
        } finally {
            delete process.env.GAME_DATA_PROVIDER_DOFUSDB;
        }
    });
});

describe("GET /api/dofusdb/items/[id] — fiche locale complète", () => {
    it("renvoie la fiche locale avec recette/panoplie/updatedAt/conditions sans réseau", async () => {
        mockLocalDetails.mockResolvedValue({
            success: true,
            data: {
                ...localSearchItem(),
                effects: [],
                recipe: RECIPE,
            },
        });

        const res = await itemGET(new NextRequest("http://localhost/api/dofusdb/items/34720"), {
            params: Promise.resolve({ id: "34720" }),
        });
        const body = await res.json();

        expect(body).toMatchObject({
            id: 34720,
            recipe: RECIPE,
            itemSet: { id: 1107, name: { fr: "Panoplie des Charbosaures" } },
            updatedAt: "2026-12-15T10:00:00.000Z",
            conditions: { relation: "and", children: [] },
            isSaleable: true,
        });
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe("GET /api/dofusdb/recipes/[id] — recette locale sans repli", () => {
    it("recette locale présente ⇒ la renvoie sans réseau", async () => {
        mockLocalDetails.mockResolvedValue({
            success: true,
            data: { ...localSearchItem(), recipe: RECIPE },
        });

        const res = await recipeGET(new NextRequest("http://localhost/api/dofusdb/recipes/34720"), {
            params: Promise.resolve({ id: "34720" }),
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(RECIPE);
        expect(fetch).not.toHaveBeenCalled();
    });

    it("objet local connu sans recette ⇒ 404, jamais d'appel DofusDB", async () => {
        mockLocalDetails.mockResolvedValue({
            success: true,
            data: { ...localSearchItem({ recipe: null, hasRecipe: false }) },
        });

        const res = await recipeGET(new NextRequest("http://localhost/api/dofusdb/recipes/34721"), {
            params: Promise.resolve({ id: "34721" }),
        });
        expect(res.status).toBe(404);
        expect(fetch).not.toHaveBeenCalled();
    });
});
