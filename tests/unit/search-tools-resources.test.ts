import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchIntent } from "@/lib/search/contract";
import type { UserContext } from "@/server/actions/user-actions";
import type { CopilotScope } from "@/server/search/tool";

const mockDb = vi.hoisted(() => ({
    guildConfig: { findFirst: vi.fn() },
    resourceCategory: { findMany: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { resourcesTool } from "@/server/search/tools/resources";

function makeCtx(overrides: Partial<UserContext> = {}): UserContext {
    return {
        isAuthenticated: true,
        isMember: true,
        canViewResources: true,
        roles: [],
        roleNames: [],
        ...overrides,
    } as unknown as UserContext;
}

function makeScope(ctx: UserContext): CopilotScope {
    return { userId: "user-1", guildId: "discord-1", ctx };
}

function makeIntent(target: string): SearchIntent {
    return {
        rawQuery: `ressources ${target}`,
        normalizedQuery: target,
        domains: ["resources"],
        filters: { target },
        confidence: 1,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    mockDb.guildConfig.findFirst.mockResolvedValue({ id: "internal-1" });
    mockDb.resourceCategory.findMany.mockResolvedValue([]);
});

describe("outil copilote resources", () => {
    it("est bloqué sans canViewResources", () => {
        expect(resourcesTool.id).toBe("resources");
        expect(resourcesTool.canRun(makeCtx({ canViewResources: false }))).toBe(false);
        expect(resourcesTool.canRun(makeCtx({ canViewResources: true }))).toBe(true);
        expect(resourcesTool.canRun(makeCtx({ isAuthenticated: false }))).toBe(false);
    });

    it("filtre par identifiant interne de guilde et ne divulgue aucune URL externe", async () => {
        mockDb.resourceCategory.findMany.mockResolvedValue([
            {
                id: "cat-1",
                label: "Référence & Quêtes",
                color: "#10b981",
                order: 0,
                links: [
                    {
                        id: "link-1",
                        title: "DofusDB",
                        description: "Base complète pour objets et quêtes",
                        url: "https://dofusdb.fr/",
                        emoji: "📚",
                        isOfficial: false,
                        order: 0,
                    },
                ],
            },
        ]);

        const result = await resourcesTool.run({
            intent: makeIntent("objets"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });

        expect(mockDb.guildConfig.findFirst).toHaveBeenCalledWith({
            where: { OR: [{ id: "discord-1" }, { discordGuildId: "discord-1" }] },
            select: { id: true },
        });
        expect(mockDb.resourceCategory.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { guildId: "internal-1" } }),
        );
        expect(result.cards).toHaveLength(1);
        const card = result.cards[0];
        expect(card).toMatchObject({
            kind: "resource",
            domain: "resources",
            title: "DofusDB",
            subtitle: "Référence & Quêtes",
            href: "/dashboard/discord-1/ressources?tab=links",
        });
        expect(card.facts).toEqual(
            expect.arrayContaining([
                { label: "Catégorie", value: "Référence & Quêtes" },
                expect.objectContaining({ label: "Description", value: expect.stringContaining("objets") }),
            ]),
        );
        const serialized = JSON.stringify(card);
        expect(serialized).not.toContain("https://dofusdb.fr");
        expect(card.href.startsWith("/dashboard/")).toBe(true);
    });

    it("retourne un résultat vide si la guilde est introuvable (fail-closed)", async () => {
        mockDb.guildConfig.findFirst.mockResolvedValue(null);
        const result = await resourcesTool.run({
            intent: makeIntent("dofusdb"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });
        expect(result.cards).toEqual([]);
        expect(mockDb.resourceCategory.findMany).not.toHaveBeenCalled();
    });

    it("retourne un résultat vide sans correspondance", async () => {
        mockDb.resourceCategory.findMany.mockResolvedValue([
            {
                id: "cat-1",
                label: "Référence & Quêtes",
                color: "#10b981",
                order: 0,
                links: [
                    {
                        id: "link-1",
                        title: "DofusDB",
                        description: "Base complète pour objets et quêtes",
                        url: "https://dofusdb.fr/",
                        emoji: "📚",
                        isOfficial: false,
                        order: 0,
                    },
                ],
            },
        ]);
        const result = await resourcesTool.run({
            intent: makeIntent("zzzzz"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });
        expect(result.cards).toEqual([]);
    });

    it("refuse de s'exécuter sans permission", async () => {
        const result = await resourcesTool.run({
            intent: makeIntent("dofusdb"),
            scope: makeScope(makeCtx({ canViewResources: false })),
            limit: 8,
        });
        expect(result.cards).toEqual([]);
        expect(mockDb.resourceCategory.findMany).not.toHaveBeenCalled();
    });
});
