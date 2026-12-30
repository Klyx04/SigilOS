/**
 * Encyclopédie — audit perf P1.
 *
 * Gardes de comportement : index inverse caractéristique → ankamaIds (requête slim,
 * cache TTL + single-flight), filtre combiné sans scan JS, single-flight des facettes,
 * calcul des icônes de panoplie préservé et contrat de la fiche objet intact.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
    mockDb,
    mockGetUserContext,
    mockResolveLocalItemIconUrl,
    mockListGuildArtisansForMetier,
    mockLoadMarketReferential,
    mockToMarketStatReferentialInput,
} = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        gameItem: { findMany: vi.fn(), findUnique: vi.fn(), groupBy: vi.fn(), count: vi.fn() },
        gameItemSet: { findMany: vi.fn(), findUnique: vi.fn() },
        gameCharacteristic: { findMany: vi.fn() },
        monsterStat: { findMany: vi.fn() },
    },
    mockGetUserContext: vi.fn(),
    mockResolveLocalItemIconUrl: vi.fn(),
    mockListGuildArtisansForMetier: vi.fn(),
    mockLoadMarketReferential: vi.fn(),
    mockToMarketStatReferentialInput: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));
vi.mock("@/server/actions/module-actions", () => ({ isModuleEnabled: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/market/referential", () => ({
    loadMarketReferential: mockLoadMarketReferential,
    toMarketStatReferentialInput: mockToMarketStatReferentialInput,
}));
vi.mock("@/lib/ressources/item-icon-url", () => ({
    FALLBACK_ITEM_ICON_URL: "/fallback.png",
    resolveLocalItemIconUrl: mockResolveLocalItemIconUrl,
}));
vi.mock("@/server/game/encyclopedia-obtention-catalog", () => ({
    getItemAchievementRewards: vi.fn().mockResolvedValue([]),
    getItemNpcShops: vi.fn().mockResolvedValue([]),
    getItemQuestRewards: vi.fn().mockResolvedValue([]),
    getRecipeCatalogEntry: vi.fn().mockResolvedValue(null),
    getRecipeCatalogIndex: vi.fn().mockResolvedValue(new Map()),
}));
vi.mock("@/server/game/guild-artisans", () => ({
    listGuildArtisansForMetier: mockListGuildArtisansForMetier,
}));

const MEMBER = {
    isAuthenticated: true,
    isMember: true,
    isAdmin: false,
    isSuperAdmin: false,
    canViewResources: true,
    id: "user-1",
};

const loadActions = () => import("@/server/actions/encyclopedia-actions");

beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mockGetUserContext.mockResolvedValue(MEMBER);
    mockResolveLocalItemIconUrl.mockImplementation(
        (ankamaId: number, updatedAt?: Date | string | null) =>
            `/uploads/assets-dofus/items/${ankamaId}.webp${updatedAt ? "?v=1" : ""}`,
    );
    mockListGuildArtisansForMetier.mockResolvedValue([]);
    mockLoadMarketReferential.mockResolvedValue(new Map());
    mockToMarketStatReferentialInput.mockReturnValue({});
    mockDb.gameItem.findMany.mockResolvedValue([]);
    mockDb.gameItem.count.mockResolvedValue(0);
    mockDb.gameItem.groupBy.mockResolvedValue([]);
    mockDb.gameCharacteristic.findMany.mockResolvedValue([]);
    mockDb.gameItemSet.findMany.mockResolvedValue([]);
    mockDb.monsterStat.findMany.mockResolvedValue([]);
});

describe("encyclopédie — index inverse caractéristique", () => {
    it("construit l'index slim puis combine le filtre avec q/catégorie/niveau/panoplie via Prisma", async () => {
        mockDb.gameItem.findMany.mockImplementation((args: { where?: Record<string, unknown>; select?: Record<string, unknown> }) => {
            if (args.select?.nativeEffects) {
                return Promise.resolve([
                    { ankamaId: 101, nativeEffects: [{ characteristic: 7 }, { characteristic: 7 }] },
                    { ankamaId: 102, nativeEffects: [{ characteristic: 7 }] },
                    { ankamaId: 103, nativeEffects: [{ characteristic: 8 }] },
                    { ankamaId: 104, nativeEffects: null },
                ]);
            }
            if (args.select?.name) {
                return Promise.resolve([
                    {
                        ankamaId: 102,
                        name: "Épée test",
                        level: 40,
                        typeName: "Épée",
                        category: "equipment",
                        iconUrl: null,
                        itemSetId: 50,
                        itemSetName: "Panoplie test",
                        realWeight: 5,
                        priceNpc: 100,
                        hasRecipe: true,
                        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
                    },
                ]);
            }
            return Promise.resolve([]);
        });
        mockDb.gameItem.count.mockResolvedValue(30);
        const { searchEncyclopediaItems } = await loadActions();

        const res = await searchEncyclopediaItems("123456789012345678", {
            q: "épée",
            category: "equipment",
            levelMin: 10,
            levelMax: 100,
            itemSetId: 50,
            characteristicId: 7,
            sort: "price-desc",
            page: 2,
            pageSize: 12,
        });

        expect(res.success).toBe(true);
        const indexCall = mockDb.gameItem.findMany.mock.calls.find(
            (call) => call[0]?.select?.nativeEffects === true,
        );
        expect(indexCall).toBeTruthy();
        expect(indexCall![0].where).toEqual({ isDeprecated: false });
        expect(indexCall![0].select).toEqual({ ankamaId: true, nativeEffects: true });
        expect(indexCall![0].take).toBeUndefined();

        const expectedWhere = {
            isDeprecated: false,
            category: "equipment",
            name: { contains: "épée", mode: "insensitive" },
            itemSetId: 50,
            level: { gte: 10, lte: 100 },
            ankamaId: { in: [101, 102] },
        };
        expect(mockDb.gameItem.count).toHaveBeenCalledWith({ where: expectedWhere });
        const searchCall = mockDb.gameItem.findMany.mock.calls.find(
            (call) => call[0]?.select?.name === true,
        );
        expect(searchCall![0]).toMatchObject({
            where: expectedWhere,
            orderBy: [{ priceNpc: { sort: "desc", nulls: "last" } }, { name: "asc" }],
            skip: 12,
            take: 12,
        });
        expect(searchCall![0].select.nativeEffects).toBeUndefined();
        expect(res.data).toMatchObject({ total: 30, page: 2, pageSize: 12, totalPages: 3 });
        expect(res.data!.items[0].ankamaId).toBe(102);

        // Deuxième recherche : l'index est déjà en cache, aucune reconstruction.
        await searchEncyclopediaItems("123456789012345678", {
            characteristicId: 7,
            sort: "name-asc",
            page: 1,
            pageSize: 24,
        });
        const indexCalls = mockDb.gameItem.findMany.mock.calls.filter(
            (call) => call[0]?.select?.nativeEffects === true,
        );
        expect(indexCalls).toHaveLength(1);
    });

    it("caractéristique sans objet : retourne un résultat vide paginé sans interroger count/findMany", async () => {
        mockDb.gameItem.findMany.mockImplementation((args: { select?: Record<string, unknown> }) =>
            args.select?.nativeEffects
                ? Promise.resolve([{ ankamaId: 101, nativeEffects: [{ characteristic: 7 }] }])
                : Promise.resolve([]),
        );
        const { searchEncyclopediaItems } = await loadActions();

        const res = await searchEncyclopediaItems("123456789012345678", { characteristicId: 9, page: 4 });
        expect(res.success).toBe(true);
        expect(res.data).toMatchObject({ items: [], total: 0, page: 1, totalPages: 1 });
        expect(mockDb.gameItem.count).not.toHaveBeenCalled();
        expect(
            mockDb.gameItem.findMany.mock.calls.some((call) => call[0]?.select?.name === true),
        ).toBe(false);
    });

    it("single-flight : deux recherches concurrentes ne construisent l'index et les facettes qu'une fois", async () => {
        let resolveIndex!: (rows: unknown[]) => void;
        const indexPromise = new Promise<unknown[]>((resolve) => {
            resolveIndex = resolve;
        });
        let indexCalls = 0;
        mockDb.gameItem.findMany.mockImplementation((args: { select?: Record<string, unknown> }) => {
            if (args.select?.nativeEffects) {
                indexCalls += 1;
                return indexPromise;
            }
            return Promise.resolve([]);
        });
        const { searchEncyclopediaItems } = await loadActions();

        const first = searchEncyclopediaItems("123456789012345678", { characteristicId: 7 });
        const second = searchEncyclopediaItems("123456789012345678", { characteristicId: 8 });
        resolveIndex([
            { ankamaId: 101, nativeEffects: [{ characteristic: 7 }] },
            { ankamaId: 102, nativeEffects: [{ characteristic: 8 }] },
        ]);
        const [resA, resB] = await Promise.all([first, second]);

        expect(resA.success).toBe(true);
        expect(resB.success).toBe(true);
        expect(indexCalls).toBe(1);
        expect(mockDb.gameItem.groupBy).toHaveBeenCalledTimes(1);
        expect(mockDb.gameCharacteristic.findMany).toHaveBeenCalledTimes(1);
        expect(mockDb.gameItemSet.findMany).toHaveBeenCalledTimes(1);
    });

    it("échec DB de l'index : pas de cache vide, la requête suivante retente (single-flight libéré)", async () => {
        let indexCalls = 0;
        mockDb.gameItem.findMany.mockImplementation((args: { select?: Record<string, unknown> }) => {
            if (args.select?.nativeEffects) {
                indexCalls += 1;
                if (indexCalls === 1) return Promise.reject(new Error("DB down"));
                return Promise.resolve([{ ankamaId: 101, nativeEffects: [{ characteristic: 7 }] }]);
            }
            return Promise.resolve([]);
        });
        mockDb.gameItem.count.mockResolvedValue(1);
        const { searchEncyclopediaItems } = await loadActions();

        const failed = await searchEncyclopediaItems("123456789012345678", { characteristicId: 7 });
        expect(failed.success).toBe(true);
        expect(failed.data).toMatchObject({ total: 0, items: [] });
        expect((failed.data as { error?: string }).error).toBeUndefined();
        expect(mockDb.gameItem.count).not.toHaveBeenCalled();

        const retried = await searchEncyclopediaItems("123456789012345678", { characteristicId: 7 });
        expect(retried.success).toBe(true);
        expect(indexCalls).toBe(2);
        expect(mockDb.gameItem.count).toHaveBeenCalledWith({
            where: { isDeprecated: false, ankamaId: { in: [101] } },
        });
    });

    it("caractéristique très commune (> 5000 ids) : lots bornés de 2000, tri/pagination conservés", async () => {
        const rows = Array.from({ length: 5001 }, (_, index) => ({
            ankamaId: index + 1,
            nativeEffects: [{ characteristic: 9 }],
        }));
        mockDb.gameItem.findMany.mockImplementation((args: { select?: Record<string, unknown>; where?: Record<string, unknown> }) => {
            if (args.select?.nativeEffects) return Promise.resolve(rows);
            if (args.select?.name) {
                const ids = (args.where as { ankamaId?: { in?: number[] } } | undefined)?.ankamaId?.in ?? [];
                return Promise.resolve(
                    ids.map((id) => ({
                        ankamaId: id,
                        name: `Objet ${String(id).padStart(5, "0")}`,
                        level: 1,
                        typeName: "Épée",
                        category: "equipment",
                        iconUrl: null,
                        itemSetId: null,
                        itemSetName: null,
                        realWeight: null,
                        priceNpc: null,
                        hasRecipe: false,
                        updatedAt: null,
                    })),
                );
            }
            return Promise.resolve([]);
        });
        mockDb.gameItem.count.mockImplementation((args: { where?: { ankamaId?: { in?: number[] } } }) =>
            Promise.resolve(args.where?.ankamaId?.in?.length ?? 0),
        );
        const { searchEncyclopediaItems } = await loadActions();

        const res = await searchEncyclopediaItems("123456789012345678", {
            characteristicId: 9,
            sort: "name-asc",
            page: 2,
            pageSize: 12,
        });

        expect(res.success).toBe(true);
        expect(res.data).toMatchObject({ total: 5001, page: 2, pageSize: 12, totalPages: 417 });
        expect(res.data!.items.map((item) => item.ankamaId)).toEqual(
            Array.from({ length: 12 }, (_, index) => index + 13),
        );
        const countCalls = mockDb.gameItem.count.mock.calls;
        expect(countCalls).toHaveLength(3);
        for (const call of countCalls) {
            expect(call[0].where.ankamaId.in.length).toBeLessThanOrEqual(2000);
        }
        const searchCalls = mockDb.gameItem.findMany.mock.calls.filter(
            (call) => call[0]?.select?.name === true,
        );
        expect(searchCalls).toHaveLength(3);
        for (const call of searchCalls) {
            expect(call[0].where.ankamaId.in.length).toBeLessThanOrEqual(2000);
            expect(call[0].orderBy).toEqual([{ name: "asc" }]);
            expect(call[0].take).toBe(24);
        }
    });
});

describe("encyclopédie — facettes et icônes de panoplie", () => {
    it("garde le calcul des icônes (6 pièces max, repli filtré) et le cache TTL", async () => {
        mockDb.gameItem.groupBy.mockResolvedValue([{ typeName: "Épée", _count: { _all: 3 } }]);
        mockDb.gameCharacteristic.findMany.mockResolvedValue([
            { id: 1, name: "Vitalité", keyword: "vi", iconKey: null },
        ]);
        mockDb.gameItemSet.findMany.mockResolvedValue([
            { id: 50, name: "Panoplie test", itemsIds: [10, 11, 12, 13, 14, 15, 16] },
        ]);
        mockResolveLocalItemIconUrl.mockImplementation((ankamaId: number) =>
            ankamaId === 11 ? "/fallback.png" : `/uploads/assets-dofus/items/${ankamaId}.webp`,
        );
        mockDb.gameItem.findMany.mockImplementation((args: { where?: { ankamaId?: { in?: number[] } }; select?: Record<string, unknown> }) => {
            const ids = args.where?.ankamaId?.in ?? [];
            if (args.select?.updatedAt && !args.select?.name && !args.select?.nativeEffects) {
                return Promise.resolve(ids.map((id) => ({ ankamaId: id, updatedAt: new Date("2026-01-01T00:00:00.000Z") })));
            }
            return Promise.resolve([]);
        });
        const { searchEncyclopediaItems } = await loadActions();

        const res = await searchEncyclopediaItems("123456789012345678", {});
        expect(res.success).toBe(true);
        expect(res.data!.facets.types).toEqual([{ name: "Épée", count: 3 }]);
        expect(res.data!.facets.characteristics).toEqual([
            { id: 1, name: "Vitalité", keyword: "vi", iconKey: null },
        ]);
        expect(res.data!.facets.itemSets).toEqual([
            {
                id: 50,
                name: "Panoplie test",
                icons: [10, 12, 13, 14, 15].map((id) => `/uploads/assets-dofus/items/${id}.webp`),
            },
        ]);
        const pieceCall = mockDb.gameItem.findMany.mock.calls.find(
            (call) => call[0]?.select?.updatedAt === true && call[0]?.where?.ankamaId?.in,
        );
        expect(pieceCall![0].where.ankamaId.in).toEqual([10, 11, 12, 13, 14, 15]);

        await searchEncyclopediaItems("123456789012345678", {});
        expect(mockDb.gameItem.groupBy).toHaveBeenCalledTimes(1);
        expect(mockDb.gameItemSet.findMany).toHaveBeenCalledTimes(1);
    });
});

describe("encyclopédie — fiche objet", () => {
    it("conserve le contrat et résout la panoplie dans la salve parallèle", async () => {
        mockDb.gameItem.findUnique.mockResolvedValue({
            ankamaId: 999,
            name: "Épée test",
            level: 40,
            typeName: "Épée",
            category: "equipment",
            description: null,
            iconUrl: null,
            effects: null,
            nativeEffects: [],
            recipe: null,
            hasRecipe: false,
            realWeight: 5,
            priceNpc: 100,
            itemSetId: 50,
            itemSetName: "Panoplie test",
            isLegendary: false,
            isSaleable: true,
            twoHanded: false,
            criterions: null,
            conditions: null,
            updatedAt: new Date("2026-01-01T00:00:00.000Z"),
            isDeprecated: false,
        });
        mockDb.gameItemSet.findUnique.mockResolvedValue({
            id: 50,
            name: "Panoplie test",
            itemCount: 2,
            itemsIds: [999, 1000],
            tiers: [],
        });
        mockDb.gameItem.findMany.mockImplementation((args: { where?: Record<string, unknown>; select?: Record<string, unknown> }) => {
            if (args.where && (args.where as { hasRecipe?: boolean }).hasRecipe === true) return Promise.resolve([]);
            if (args.select?.typeName) {
                return Promise.resolve([
                    { ankamaId: 999, name: "Épée test", level: 40, iconUrl: null, typeName: "Épée", updatedAt: null },
                    { ankamaId: 1000, name: "Bouclier test", level: 40, iconUrl: null, typeName: "Bouclier", updatedAt: null },
                ]);
            }
            return Promise.resolve([]);
        });
        const { getEncyclopediaItemDetail } = await loadActions();

        const res = await getEncyclopediaItemDetail("123456789012345678", 999);
        expect(res.success).toBe(true);
        expect(res.data).toMatchObject({ ankamaId: 999, name: "Épée test", recipe: null });
        expect(mockLoadMarketReferential).toHaveBeenCalledTimes(1);
        expect(res.data!.itemSet).toMatchObject({
            id: 50,
            name: "Panoplie test",
            itemCount: 2,
            pieces: [
                { ankamaId: 999, name: "Épée test", typeName: "Épée" },
                { ankamaId: 1000, name: "Bouclier test", typeName: "Bouclier" },
            ],
        });
    });

    it("objet absent ou déprécié : data null sans charger le référentiel (même s'il échoue)", async () => {
        mockLoadMarketReferential.mockRejectedValue(new Error("référentiel indisponible"));
        mockDb.gameItem.findUnique.mockResolvedValueOnce(null);
        const { getEncyclopediaItemDetail } = await loadActions();
        const missing = await getEncyclopediaItemDetail("123456789012345678", 999);
        expect(missing).toEqual({ success: true, data: null });
        expect(mockLoadMarketReferential).not.toHaveBeenCalled();

        mockDb.gameItem.findUnique.mockResolvedValueOnce({
            ankamaId: 999,
            isDeprecated: true,
        });
        const deprecated = await getEncyclopediaItemDetail("123456789012345678", 999);
        expect(deprecated).toEqual({ success: true, data: null });
        expect(mockLoadMarketReferential).not.toHaveBeenCalled();
    });

    it("refuse toujours un membre sans canViewResources avant toute lecture", async () => {
        mockGetUserContext.mockResolvedValue({ ...MEMBER, canViewResources: false });
        const { getEncyclopediaItemDetail } = await loadActions();
        const res = await getEncyclopediaItemDetail("123456789012345678", 999);
        expect(res.success).toBe(false);
        expect(mockDb.gameItem.findUnique).not.toHaveBeenCalled();
    });
});
