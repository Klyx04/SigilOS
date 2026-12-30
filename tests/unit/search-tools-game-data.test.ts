import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchIntent } from "@/lib/search/contract";
import type { UserContext } from "@/server/actions/user-actions";
import type { CopilotScope } from "@/server/search/tool";

const mockDb = vi.hoisted(() => ({
    gameItem: { findMany: vi.fn() },
    gameItemSet: { findMany: vi.fn() },
    monster: { findMany: vi.fn() },
    monsterStat: { findMany: vi.fn() },
    monsterFamily: { findMany: vi.fn() },
    dungeon: { findMany: vi.fn() },
    zone: { findMany: vi.fn() },
    bounty: { findMany: vi.fn() },
    dofusItem: { findMany: vi.fn() },
    gameQuest: { findMany: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { gameDataTool } from "@/server/search/tools/game-data";

function makeCtx(overrides: Partial<UserContext> = {}): UserContext {
    return {
        isAuthenticated: true,
        isMember: true,
        canViewEncyclopedie: false,
        canViewQuests: false,
        roles: [],
        roleNames: [],
        ...overrides,
    } as unknown as UserContext;
}

function makeScope(ctx: UserContext): CopilotScope {
    return { userId: "user-1", guildId: "111", ctx };
}

function makeIntent(target: string): SearchIntent {
    return {
        rawQuery: `c'est quoi ${target}`,
        normalizedQuery: target,
        domains: ["gameData"],
        filters: { target },
        confidence: 1,
    };
}

function resetDb() {
    for (const model of Object.values(mockDb)) {
        model.findMany.mockReset();
        model.findMany.mockResolvedValue([]);
    }
}

beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
});

describe("outil copilote gameData", () => {
    it("est bloqué sans canViewEncyclopedie ni canViewQuests", () => {
        expect(gameDataTool.id).toBe("gameData");
        expect(gameDataTool.canRun(makeCtx())).toBe(false);
        expect(gameDataTool.canRun(makeCtx({ canViewEncyclopedie: true }))).toBe(true);
        expect(gameDataTool.canRun(makeCtx({ canViewQuests: true }))).toBe(true);
        expect(gameDataTool.canRun(makeCtx({ isAuthenticated: false, canViewEncyclopedie: true }))).toBe(false);
    });

    it("interroge uniquement les tables couvertes par les flags (quêtes seules)", async () => {
        mockDb.dofusItem.findMany.mockResolvedValue([
            {
                id: "dofus-1",
                slug: "dofus-emeraude",
                name: "Dofus Émeraude",
                nameShort: "Émeraude",
                filterCategory: "PRIMAIRE",
                filterSubCategory: "Primaire",
                levelRecommended: 100,
                rarity: "MAJEUR",
                element: "Terre",
            },
        ]);

        const result = await gameDataTool.run({
            intent: makeIntent("dofus emeraude"),
            scope: makeScope(makeCtx({ canViewQuests: true })),
            limit: 8,
        });

        expect(mockDb.gameItem.findMany).not.toHaveBeenCalled();
        expect(mockDb.monster.findMany).not.toHaveBeenCalled();
        expect(mockDb.dungeon.findMany).not.toHaveBeenCalled();
        expect(mockDb.dofusItem.findMany).toHaveBeenCalledTimes(1);
        expect(mockDb.gameQuest.findMany).toHaveBeenCalledTimes(1);
        expect(result.cards).toHaveLength(1);
        expect(result.cards[0]).toMatchObject({
            kind: "dofus",
            domain: "gameData",
            title: "Dofus Émeraude",
            href: "/dashboard/111/quetes-dofus/dofus-emeraude",
        });
    });

    it("mappe un objet avec niveau, catégorie, effets clés et lien interne", async () => {
        mockDb.gameItem.findMany.mockResolvedValue([
            {
                id: "item-db-1",
                ankamaId: 1234,
                name: "Épée de Iop",
                level: 200,
                typeName: "Épée",
                category: "equipment",
                description: "Une épée redoutable",
                effects: [{ name: "Vitalité", from: 50, to: 60 }],
                nativeEffects: null,
                itemSetName: null,
                iconUrl: "https://external.example/icon.png",
            },
        ]);

        const result = await gameDataTool.run({
            intent: makeIntent("epee de iop"),
            scope: makeScope(makeCtx({ canViewEncyclopedie: true })),
            limit: 8,
        });

        expect(result.cards).toHaveLength(1);
        const card = result.cards[0];
        expect(card).toMatchObject({
            kind: "item",
            domain: "gameData",
            title: "Épée de Iop",
            subtitle: "Épée · Niv. 200",
            href: "/dashboard/111/ressources/encyclopedie/1234",
        });
        expect(card.facts).toEqual(
            expect.arrayContaining([
                { label: "Niveau", value: "200" },
                { label: "Type", value: "Épée" },
                { label: "Catégorie", value: "equipment" },
                expect.objectContaining({ label: "Effets", value: expect.stringContaining("Vitalité") }),
            ]),
        );
        expect(card.icon).toBeUndefined();
        expect(result.answer).toContain("Item niveau 200");
        expect(card.href.startsWith("/dashboard/")).toBe(true);
    });

    it("mappe monstre, donjon, zone et avis avec des chemins internes", async () => {
        mockDb.monster.findMany.mockResolvedValue([
            { id: "m-1", name: "Croc Goulu", level: 120, family: { name: "Crocodiles" } },
        ]);
        mockDb.dungeon.findMany.mockResolvedValue([
            {
                id: "d-1",
                name: "Donjon Croc",
                bossName: "Croc Royal",
                slug: "donjon-croc",
                level: 120,
                isAnomalyBoss: false,
                isRaidBoss: false,
            },
        ]);
        mockDb.zone.findMany.mockResolvedValue([{ id: "z-1", name: "Marais Croc", level: 110 }]);
        mockDb.bounty.findMany.mockResolvedValue([
            {
                id: "b-1",
                name: "Croc Prime",
                slug: "croc-prime",
                level: 150,
                levelMin: 140,
                levelMax: 160,
                zoneName: "Marais Croc",
                reward: "10 doplons",
            },
        ]);

        const result = await gameDataTool.run({
            intent: makeIntent("croc"),
            scope: makeScope(makeCtx({ canViewEncyclopedie: true })),
            limit: 8,
        });

        expect(result.cards.length).toBeGreaterThanOrEqual(4);
        for (const card of result.cards) {
            expect(card.domain).toBe("gameData");
            expect(card.href.startsWith("/dashboard/111/")).toBe(true);
            expect(card.href).not.toContain("http");
        }
        expect(result.cards.map((card) => card.kind)).toEqual(
            expect.arrayContaining(["monster", "dungeon"]),
        );
        expect(result.cards.find((card) => card.title === "Donjon Croc")?.href).toBe(
            "/dashboard/111/encyclopedie?onglet=boss&dungeon=donjon-croc",
        );
        expect(result.cards.find((card) => card.title === "Marais Croc")?.href).toBe(
            "/dashboard/111/worldmap",
        );
    });

    it("retourne un résultat vide sans lever d'erreur", async () => {
        const result = await gameDataTool.run({
            intent: makeIntent("inconnu-xyz"),
            scope: makeScope(makeCtx({ canViewEncyclopedie: true })),
            limit: 8,
        });
        expect(result.cards).toEqual([]);
        expect(result.answer).toBeUndefined();
    });

    it("refuse de s'exécuter si le contexte n'a pas la permission", async () => {
        const result = await gameDataTool.run({
            intent: makeIntent("epee"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });
        expect(result.cards).toEqual([]);
        expect(mockDb.gameItem.findMany).not.toHaveBeenCalled();
    });
});
