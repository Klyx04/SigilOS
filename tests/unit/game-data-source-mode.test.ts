/**
 * Mode source des données de jeu — un seul écrivain par famille.
 * Le client Dofus est propriétaire par défaut sur la bêta ; DofusDB/Dofensive restent
 * en secours dormant (réactivables par `GAME_DATA_SOURCE_ITEMS=secours`).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/dofus-asset-siphon", () => ({ siphonAndCompressImage: vi.fn(() => Promise.resolve()) }));

const mockDofusDbFetch = vi.fn();
vi.mock("@/lib/dofusdb-limiter", () => ({
    dofusDbFetch: (...args: unknown[]) => mockDofusDbFetch(...args),
}));

const mockFindUnique = vi.fn();
const mockFindMany = vi.fn();
const mockCount = vi.fn();
const mockCreate = vi.fn();
const mockUpdate = vi.fn();
vi.mock("@/lib/prisma", () => ({
    db: {
        gameItem: {
            findUnique: (...args: unknown[]) => mockFindUnique(...args),
            findMany: (...args: unknown[]) => mockFindMany(...args),
            count: (...args: unknown[]) => mockCount(...args),
            create: (...args: unknown[]) => mockCreate(...args),
            update: (...args: unknown[]) => mockUpdate(...args),
        },
        gameDataChangeLog: { createMany: vi.fn() },
        monsterFamily: {
            findMany: vi.fn(),
            upsert: vi.fn(),
            updateMany: vi.fn(),
        },
        monster: {
            findFirst: vi.fn(),
            update: vi.fn(),
            create: vi.fn(),
        },
    },
}));

import {
    isLegacyWriterDormant,
    resolveGameDataSourceOwner,
} from "@/lib/game-data-source-mode";
import {
    fillMissingItemRecipesCore,
    siphonAllGameItemsCore,
    siphonGameItemsBatchCore,
    siphonGameItemsIncrementalCore,
    siphonGameItemRecipeCore,
} from "@/lib/game-items-siphon";
import { syncMonsterFamiliesCore } from "@/lib/monster-families-siphon";

const BETA_ENV = {
    NEXT_PUBLIC_APP_URL: "https://beta.sigilos.fr",
} as Record<string, string | undefined>;
const PROD_ENV = {
    NEXT_PUBLIC_APP_URL: "https://sigilos.fr",
} as Record<string, string | undefined>;

beforeEach(() => {
    vi.clearAllMocks();
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("resolveGameDataSourceOwner", () => {
    it("donne les items au client sur la bêta, et au secours DofusDB ailleurs", () => {
        expect(resolveGameDataSourceOwner("items", BETA_ENV)).toBe("client");
        expect(resolveGameDataSourceOwner("items", PROD_ENV)).toBe("secours");
        expect(resolveGameDataSourceOwner("items", {})).toBe("secours");
        expect(isLegacyWriterDormant("items", BETA_ENV)).toBe(true);
        expect(isLegacyWriterDormant("items", PROD_ENV)).toBe(false);
    });

    it("donne aussi le bestiaire au client sur la bêta, et au secours ailleurs", () => {
        expect(resolveGameDataSourceOwner("monsters", BETA_ENV)).toBe("client");
        expect(resolveGameDataSourceOwner("monsters", PROD_ENV)).toBe("secours");
        expect(isLegacyWriterDormant("monsters", BETA_ENV)).toBe(true);
        expect(isLegacyWriterDormant("monsters", PROD_ENV)).toBe(false);
        expect(resolveGameDataSourceOwner("monsters", { ...BETA_ENV, GAME_DATA_SOURCE_MONSTERS: "secours" })).toBe(
            "secours",
        );
        expect(() =>
            resolveGameDataSourceOwner("monsters", { ...BETA_ENV, GAME_DATA_SOURCE_MONSTERS: "dofusdb" }),
        ).toThrow(/Valeur invalide pour GAME_DATA_SOURCE_MONSTERS/);
    });

    it("accepte une bascule explicite client|secours et refuse une valeur inconnue", () => {
        expect(resolveGameDataSourceOwner("items", { ...BETA_ENV, GAME_DATA_SOURCE_ITEMS: "secours" })).toBe("secours");
        expect(resolveGameDataSourceOwner("items", { ...PROD_ENV, GAME_DATA_SOURCE_ITEMS: "client" })).toBe("client");
        expect(resolveGameDataSourceOwner("items", { ...BETA_ENV, GAME_DATA_SOURCE_ITEMS: " CLIENT " })).toBe("client");
        expect(() =>
            resolveGameDataSourceOwner("items", { ...BETA_ENV, GAME_DATA_SOURCE_ITEMS: "dofusdude" }),
        ).toThrow(/Valeur invalide pour GAME_DATA_SOURCE_ITEMS/);
    });

    it("donne les sorts communs au client sur la bêta (famille spells), secours ailleurs", () => {
        expect(resolveGameDataSourceOwner("spells", BETA_ENV)).toBe("client");
        expect(resolveGameDataSourceOwner("spells", PROD_ENV)).toBe("secours");
        expect(resolveGameDataSourceOwner("spells", { ...BETA_ENV, GAME_DATA_SOURCE_SPELLS: "secours" })).toBe(
            "secours",
        );
        expect(() =>
            resolveGameDataSourceOwner("spells", { ...BETA_ENV, GAME_DATA_SOURCE_SPELLS: "dofusdb" }),
        ).toThrow(/Valeur invalide pour GAME_DATA_SOURCE_SPELLS/);
    });
});

describe("veille gardée : les écrivains DofusDB d'items sont dormants quand le client possède la famille", () => {
    function stubBetaClient() {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        vi.stubEnv("GAME_DATA_SOURCE_ITEMS", "client");
    }

    it("aucun appel réseau ni écriture en base pour lot, passe complète, incrémentale et recettes", async () => {
        stubBetaClient();

        const batch = await siphonGameItemsBatchCore(0, 100);
        expect(batch).toEqual({
            inserted: 0,
            updated: 0,
            totalProcessed: 0,
            hasMore: false,
            nextSkip: 0,
            total: 0,
            maxUpdatedAt: null,
        });

        const full = await siphonAllGameItemsCore();
        expect(full).toMatchObject({ inserted: 0, updated: 0, processed: 0, batches: 0, recipesFilled: 0, deferred: false });
        expect(full.nextSkip).toBe(0);

        const incremental = await siphonGameItemsIncrementalCore(0, "2026-12-01T00:00:00.000Z");
        expect(incremental).toMatchObject({
            inserted: 0,
            updated: 0,
            processed: 0,
            batches: 0,
            truncated: false,
            deferred: false,
            nextWatermark: null,
        });

        expect(await siphonGameItemRecipeCore(34737)).toBeNull();
        expect(await fillMissingItemRecipesCore()).toEqual({ filled: 0, remaining: 0, waitedMs: 0 });

        expect(mockDofusDbFetch).not.toHaveBeenCalled();
        expect(mockFindUnique).not.toHaveBeenCalled();
        expect(mockFindMany).not.toHaveBeenCalled();
        expect(mockCreate).not.toHaveBeenCalled();
        expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("bascule en secours : l'écrivain DofusDB redevient actif", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        vi.stubEnv("GAME_DATA_SOURCE_ITEMS", "secours");
        mockDofusDbFetch.mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({ total: 0, data: [] }),
        });
        const batch = await siphonGameItemsBatchCore(0, 50);
        expect(mockDofusDbFetch).toHaveBeenCalledTimes(1);
        expect(batch).toMatchObject({ inserted: 0, updated: 0, totalProcessed: 0, hasMore: false });
    });

    it("le siphon des familles de monstres est dormant quand le client possède le bestiaire", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "client");
        const result = await syncMonsterFamiliesCore();
        expect(result).toEqual({ synced: 0, total: 0, monstersSynced: 0 });
        expect(mockDofusDbFetch).not.toHaveBeenCalled();
    });
});
