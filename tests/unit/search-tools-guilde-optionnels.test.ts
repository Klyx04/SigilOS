import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        poll: { findMany: vi.fn() },
        miniGameStatus: { findMany: vi.fn() },
        changelogEntry: { findMany: vi.fn() },
        guildConfig: { findUnique: vi.fn() },
        supportTicket: { findMany: vi.fn() },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import type { CopilotTool, CopilotToolInput } from "@/server/search/tool";
import type { SearchFilters } from "@/lib/search/contract";
import { pollsTool } from "@/server/search/tools/polls";
import { minigamesTool } from "@/server/search/tools/minigames";
import { changelogTool } from "@/server/search/tools/changelog";
import { trackerTool } from "@/server/search/tools/tracker";

const GUILD_ID = "123456789012345678";

function makeCtx(flags: Record<string, boolean | undefined> = {}) {
    return {
        isAuthenticated: true,
        isMember: true,
        roles: [],
        roleNames: [],
        canViewPolls: true,
        canViewMiniGames: true,
        ...flags,
    } as unknown as CopilotToolInput["scope"]["ctx"];
}

function makeInput(
    tool: CopilotTool,
    options: { filters?: SearchFilters; limit?: number; signal?: AbortSignal } = {},
): CopilotToolInput {
    return {
        intent: {
            rawQuery: "test",
            normalizedQuery: "test",
            domains: [tool.id],
            filters: options.filters ?? {},
            confidence: 0.9,
        },
        scope: { userId: "user-interne", guildId: GUILD_ID, ctx: makeCtx() },
        limit: options.limit ?? 8,
        ...(options.signal ? { signal: options.signal } : {}),
    };
}

function abortedSignal(): AbortSignal {
    const controller = new AbortController();
    controller.abort();
    return controller.signal;
}

beforeEach(() => {
    vi.clearAllMocks();
    mockDb.poll.findMany.mockResolvedValue([]);
    mockDb.miniGameStatus.findMany.mockResolvedValue([]);
    mockDb.changelogEntry.findMany.mockResolvedValue([]);
    mockDb.guildConfig.findUnique.mockResolvedValue(null);
    mockDb.supportTicket.findMany.mockResolvedValue([]);
});

describe("outil polls", () => {
    it("refuse canRun sans canViewPolls", () => {
        expect(pollsTool.canRun(makeCtx({ canViewPolls: false }))).toBe(false);
    });

    it("scope la guilde, mappe un sondage actif et gère le vide", async () => {
        mockDb.poll.findMany.mockResolvedValue([
            {
                id: "poll-1",
                title: "Quel donjon ce week-end ?",
                description: "Votez avant vendredi",
                category: "EVENT",
                status: "ACTIVE",
                expiresAt: new Date("2027-01-02T18:00:00Z"),
                isScheduled: false,
                _count: { options: 3 },
            },
        ]);
        const output = await pollsTool.run(makeInput(pollsTool));
        const where = mockDb.poll.findMany.mock.calls[0][0].where;
        expect(where.guild.discordGuildId).toBe(GUILD_ID);
        expect(where.status).toBe("ACTIVE");
        expect(mockDb.poll.findMany.mock.calls[0][0].take).toBeLessThanOrEqual(8);
        expect(output.cards).toHaveLength(1);
        expect(output.cards[0].id).toBe("polls:poll-1");
        expect(output.cards[0].kind).toBe("poll");
        expect(output.cards[0].href).toBe(`/dashboard/${GUILD_ID}/sondages`);
        expect(output.cards[0].facts?.length).toBeLessThanOrEqual(4);
        expect(JSON.stringify(output)).not.toContain("@");

        mockDb.poll.findMany.mockResolvedValue([]);
        const empty = await pollsTool.run(makeInput(pollsTool));
        expect(empty.cards).toEqual([]);

        vi.clearAllMocks();
        await pollsTool.run(makeInput(pollsTool, { signal: abortedSignal() }));
        expect(mockDb.poll.findMany).not.toHaveBeenCalled();
    });
});

describe("outil minigames", () => {
    it("refuse canRun sans canViewMiniGames", () => {
        expect(minigamesTool.canRun(makeCtx({ canViewMiniGames: false }))).toBe(false);
    });

    it("liste les jeux actifs, plafonne et gère le vide / signal annulé", async () => {
        mockDb.miniGameStatus.findMany.mockResolvedValue([
            { gameId: "guesser", maintenanceMsg: null },
            { gameId: "bomb", maintenanceMsg: null },
        ]);
        const output = await minigamesTool.run(makeInput(minigamesTool, { limit: 1 }));
        const call = mockDb.miniGameStatus.findMany.mock.calls[0][0];
        expect(call.where).toEqual({ isEnabled: true });
        expect(call.take).toBeLessThanOrEqual(1);
        expect(output.cards).toHaveLength(1);
        expect(output.cards[0].kind).toBe("minigame");
        expect(output.cards[0].href).toBe(`/dashboard/${GUILD_ID}/mini-jeux`);

        mockDb.miniGameStatus.findMany.mockResolvedValue([]);
        const empty = await minigamesTool.run(makeInput(minigamesTool));
        expect(empty.cards).toEqual([]);

        vi.clearAllMocks();
        await minigamesTool.run(makeInput(minigamesTool, { signal: abortedSignal() }));
        expect(mockDb.miniGameStatus.findMany).not.toHaveBeenCalled();
    });
});

describe("outil changelog", () => {
    it("refuse canRun sans membre authentifié", () => {
        expect(changelogTool.canRun(makeCtx({ isMember: false }))).toBe(false);
    });

    it("filtre les entrées publiques, mappe et gère le vide / signal annulé", async () => {
        mockDb.changelogEntry.findMany.mockResolvedValue([
            {
                id: "ch-1",
                version: "2.4.0",
                title: "Copilote de recherche",
                summary: "Recherche conversationnelle dans le dashboard.",
                category: "FEATURE",
                publishedAt: new Date("2026-12-30T10:00:00Z"),
            },
        ]);
        const output = await changelogTool.run(makeInput(changelogTool));
        const call = mockDb.changelogEntry.findMany.mock.calls[0][0];
        expect(call.where.isInternal).toBe(false);
        expect(call.take).toBeLessThanOrEqual(8);
        expect(output.cards).toHaveLength(1);
        expect(output.cards[0].kind).toBe("changelog");
        expect(output.cards[0].href).toBe(`/dashboard/${GUILD_ID}/changelog`);
        expect(output.cards[0].facts?.some((fact) => fact.label === "Version" && fact.value === "2.4.0")).toBe(true);

        mockDb.changelogEntry.findMany.mockResolvedValue([]);
        const empty = await changelogTool.run(makeInput(changelogTool));
        expect(empty.cards).toEqual([]);

        vi.clearAllMocks();
        await changelogTool.run(makeInput(changelogTool, { signal: abortedSignal() }));
        expect(mockDb.changelogEntry.findMany).not.toHaveBeenCalled();
    });
});

describe("outil tracker", () => {
    it("refuse canRun sans membre authentifié", () => {
        expect(trackerTool.canRun(makeCtx({ isMember: false }))).toBe(false);
    });

    it("résout la guilde puis scope les signalements FEEDBACK de cette guilde", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-interne" });
        mockDb.supportTicket.findMany.mockResolvedValue([
            {
                id: "ticket-1",
                publicRef: "SIG-ABC123",
                category: "BUG_REPORT",
                trackerStatus: "EN_COURS",
                description: "Le bouton ne répond pas",
                createdAt: new Date("2026-12-29T10:00:00Z"),
            },
        ]);
        const output = await trackerTool.run(makeInput(trackerTool));
        const guildCall = mockDb.guildConfig.findUnique.mock.calls[0][0];
        expect(guildCall.where).toEqual({ discordGuildId: GUILD_ID });
        const ticketCall = mockDb.supportTicket.findMany.mock.calls[0][0];
        expect(ticketCall.where.guildId).toBe("guild-interne");
        expect(ticketCall.where.origin).toBe("FEEDBACK");
        expect(ticketCall.where.publicRef).toEqual({ not: null });
        expect(ticketCall.take).toBeLessThanOrEqual(8);
        expect(output.cards).toHaveLength(1);
        expect(output.cards[0].kind).toBe("tracker");
        expect(output.cards[0].href).toBe(`/dashboard/${GUILD_ID}/tracker?bug=SIG-ABC123`);
        expect(output.cards[0].facts?.some((fact) => fact.label === "Statut" && fact.value === "En cours")).toBe(true);

        mockDb.guildConfig.findUnique.mockResolvedValue(null);
        const empty = await trackerTool.run(makeInput(trackerTool));
        expect(empty.cards).toEqual([]);

        vi.clearAllMocks();
        await trackerTool.run(makeInput(trackerTool, { signal: abortedSignal() }));
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
        expect(mockDb.supportTicket.findMany).not.toHaveBeenCalled();
    });

    it("exige toujours une référence publique même avec une recherche par mot-clé", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-interne" });
        mockDb.supportTicket.findMany.mockResolvedValue([]);
        await trackerTool.run(makeInput(trackerTool, { filters: { target: "bouton" } }));
        const ticketCall = mockDb.supportTicket.findMany.mock.calls[0][0];
        expect(ticketCall.where.publicRef).toEqual({ not: null });
        expect(ticketCall.where.OR).toBeDefined();
    });
});
