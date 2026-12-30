import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchIntent } from "@/lib/search/contract";
import type { UserContext } from "@/server/actions/user-actions";
import type { CopilotScope } from "@/server/search/tool";

const mockDb = vi.hoisted(() => ({
    guildConfig: { findFirst: vi.fn() },
    guildSlashCommandPermission: { findMany: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { commandsTool } from "@/server/search/tools/commands";

function makeCtx(overrides: Partial<UserContext> = {}): UserContext {
    return {
        isAuthenticated: true,
        isMember: true,
        canViewCommands: true,
        isAdmin: false,
        isSuperAdmin: false,
        canManageMembers: false,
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
        rawQuery: `commande ${target}`,
        normalizedQuery: target,
        domains: ["commands"],
        filters: { target },
        confidence: 1,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    mockDb.guildConfig.findFirst.mockResolvedValue({ id: "internal-1" });
    mockDb.guildSlashCommandPermission.findMany.mockResolvedValue([]);
});

describe("outil copilote commands", () => {
    it("est bloqué sans canViewCommands", () => {
        expect(commandsTool.id).toBe("commands");
        expect(commandsTool.canRun(makeCtx({ canViewCommands: false }))).toBe(false);
        expect(commandsTool.canRun(makeCtx({ canViewCommands: true }))).toBe(true);
        expect(commandsTool.canRun(makeCtx({ isAuthenticated: false }))).toBe(false);
    });

    it("trouve /almanax, mappe la carte et filtre les permissions par guilde interne", async () => {
        const result = await commandsTool.run({
            intent: makeIntent("/almanax"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });

        expect(mockDb.guildConfig.findFirst).toHaveBeenCalledWith({
            where: { OR: [{ id: "discord-1" }, { discordGuildId: "discord-1" }] },
            select: { id: true },
        });
        expect(mockDb.guildSlashCommandPermission.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { guildId: "internal-1" } }),
        );
        expect(result.cards).toHaveLength(1);
        const card = result.cards[0];
        expect(card).toMatchObject({
            kind: "command",
            domain: "commands",
            title: "/almanax",
            subtitle: "Utilitaires",
            href: "/dashboard/discord-1/commandes",
        });
        expect(card.facts).toEqual(
            expect.arrayContaining([
                { label: "Commande", value: "/almanax" },
                { label: "Catégorie", value: "Utilitaires" },
                expect.objectContaining({ label: "Description", value: expect.stringContaining("Almanax") }),
            ]),
        );
        expect(result.answer).toContain("/almanax");
    });

    it("masque les commandes désactivées ou réservées à un rôle absent", async () => {
        mockDb.guildSlashCommandPermission.findMany.mockResolvedValue([
            { commandName: "poll", roleIds: [], isEnabled: false },
            { commandName: "boss", roleIds: ["role-x"], isEnabled: true },
        ]);
        const scope = makeScope(makeCtx({ roles: ["role-y"] }));

        const pollResult = await commandsTool.run({
            intent: makeIntent("poll"),
            scope,
            limit: 8,
        });
        expect(pollResult.cards).toEqual([]);

        const bossResult = await commandsTool.run({
            intent: makeIntent("boss"),
            scope,
            limit: 8,
        });
        expect(bossResult.cards).toEqual([]);

        const adminBossResult = await commandsTool.run({
            intent: makeIntent("boss"),
            scope: makeScope(makeCtx({ isAdmin: true })),
            limit: 8,
        });
        expect(adminBossResult.cards.map((card) => card.title)).toContain("/boss");
    });

    it("ne propose jamais les commandes staffOnly, même à un profil admin ou super admin", async () => {
        const memberResult = await commandsTool.run({
            intent: makeIntent("recrue"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });
        expect(memberResult.cards).toEqual([]);

        const adminResult = await commandsTool.run({
            intent: makeIntent("recrue"),
            scope: makeScope(makeCtx({ canManageMembers: true, isAdmin: true, isSuperAdmin: true })),
            limit: 8,
        });
        expect(adminResult.cards).toEqual([]);
    });

    it("retourne un résultat vide sans correspondance", async () => {
        const result = await commandsTool.run({
            intent: makeIntent("/travel"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });
        expect(result.cards).toEqual([]);
    });

    it("refuse de s'exécuter sans permission", async () => {
        const result = await commandsTool.run({
            intent: makeIntent("/almanax"),
            scope: makeScope(makeCtx({ canViewCommands: false })),
            limit: 8,
        });
        expect(result.cards).toEqual([]);
        expect(mockDb.guildSlashCommandPermission.findMany).not.toHaveBeenCalled();
    });
});
