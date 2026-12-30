import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        serviceListing: { findMany: vi.fn() },
        legendaryItem: { findMany: vi.fn() },
        guildLoan: { findMany: vi.fn() },
        guildEvent: { findMany: vi.fn() },
        mission: { findMany: vi.fn() },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import type { CopilotTool, CopilotToolInput } from "@/server/search/tool";
import type { SearchFilters } from "@/lib/search/contract";
import { servicesTool } from "@/server/search/tools/services";
import { craftsTool } from "@/server/search/tools/crafts";
import { loansTool } from "@/server/search/tools/loans";
import { eventsTool } from "@/server/search/tools/events";
import { missionsTool } from "@/server/search/tools/missions";

const GUILD_ID = "123456789012345678";

type Flags = Record<string, boolean | undefined>;

function makeCtx(flags: Flags = {}) {
    return {
        isAuthenticated: true,
        isMember: true,
        roles: [],
        roleNames: [],
        canViewServices: true,
        canViewCalendar: true,
        canViewMissions: true,
        canManageCalendar: false,
        ...flags,
    } as unknown as CopilotToolInput["scope"]["ctx"];
}

function makeInput(
    tool: CopilotTool,
    options: { filters?: SearchFilters; limit?: number; signal?: AbortSignal; guildId?: string } = {},
): CopilotToolInput {
    const query = "test";
    return {
        intent: {
            rawQuery: query,
            normalizedQuery: query,
            domains: [tool.id],
            filters: options.filters ?? {},
            confidence: 0.9,
        },
        scope: {
            userId: "user-interne",
            guildId: options.guildId ?? GUILD_ID,
            ctx: makeCtx(),
        },
        limit: options.limit ?? 8,
        ...(options.signal ? { signal: options.signal } : {}),
    };
}

function abortedSignal(): AbortSignal {
    const controller = new AbortController();
    controller.abort();
    return controller.signal;
}

function sensitiveLeak(output: unknown): boolean {
    const serialized = JSON.stringify(output);
    return (
        serialized.includes("@") ||
        serialized.includes("discordId") ||
        serialized.includes("userId") ||
        serialized.includes("secret")
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    mockDb.serviceListing.findMany.mockResolvedValue([]);
    mockDb.legendaryItem.findMany.mockResolvedValue([]);
    mockDb.guildLoan.findMany.mockResolvedValue([]);
    mockDb.guildEvent.findMany.mockResolvedValue([]);
    mockDb.mission.findMany.mockResolvedValue([]);
});

describe("outil services", () => {
    it("refuse canRun sans la permission canViewServices", () => {
        expect(servicesTool.canRun(makeCtx({ canViewServices: false }))).toBe(false);
        expect(servicesTool.canRun(makeCtx())).toBe(true);
    });

    it("filtre par guilde du scope et mappe les cartes sans donnée sensible", async () => {
        mockDb.serviceListing.findMany.mockResolvedValue([
            {
                id: "svc-1",
                title: "Ciré Momoré",
                description: "Craft de l'item sur demande",
                category: "METIER",
                status: "ACTIVE",
                price: "50 000 kamas",
                dofusItemName: "Ciré Momoré",
                questName: null,
                dungeonName: null,
                professions: ["Tailleur"],
                profile: { id: "p1", pseudoDofus: "Wylan", discordNickname: "wylan-discord" },
            },
        ]);

        const output = await servicesTool.run(
            makeInput(servicesTool, { filters: { target: "cire momore" } }),
        );

        const where = mockDb.serviceListing.findMany.mock.calls[0][0].where;
        expect(JSON.stringify(where)).toContain(GUILD_ID);
        expect(where.status).toBe("ACTIVE");
        expect(output.cards).toHaveLength(1);
        const card = output.cards[0];
        expect(card.id).toBe("services:svc-1");
        expect(card.kind).toBe("service");
        expect(card.domain).toBe("services");
        expect(card.href).toBe(`/dashboard/${GUILD_ID}/services`);
        expect(card.href.startsWith("/dashboard/")).toBe(true);
        expect(card.facts?.length).toBeLessThanOrEqual(4);
        expect(card.facts?.some((fact) => fact.value === "Métier")).toBe(true);
        expect(output.answer).toContain("1 annonce active");
        expect(sensitiveLeak(output)).toBe(false);
    });

    it("répond honnêtement quand une cible nommée n'a aucun résultat", async () => {
        const output = await servicesTool.run(
            makeInput(servicesTool, { filters: { target: "ciré momoré" } }),
        );
        expect(output.cards).toEqual([]);
        expect(output.answer).toContain("ciré momoré");
        expect(output.suggestions?.length ?? 0).toBeLessThanOrEqual(3);
    });

    it("plafonne le take et le nombre de cartes à input.limit", async () => {
        mockDb.serviceListing.findMany.mockResolvedValue(
            Array.from({ length: 10 }, (_, index) => ({
                id: `svc-${index}`,
                title: `Service ${index}`,
                description: null,
                category: "AUTRE",
                status: "ACTIVE",
                price: null,
                dofusItemName: null,
                questName: null,
                dungeonName: null,
                professions: null,
                profile: { id: `p-${index}`, pseudoDofus: `Membre ${index}`, discordNickname: null },
            })),
        );
        const output = await servicesTool.run(makeInput(servicesTool, { limit: 2 }));
        expect(mockDb.serviceListing.findMany.mock.calls[0][0].take).toBeLessThanOrEqual(2);
        expect(output.cards.length).toBeLessThanOrEqual(2);
    });

    it("n'interroge pas Prisma avec un signal déjà annulé", async () => {
        const output = await servicesTool.run(makeInput(servicesTool, { signal: abortedSignal() }));
        expect(mockDb.serviceListing.findMany).not.toHaveBeenCalled();
        expect(output.cards).toEqual([]);
    });
});

describe("outil crafts", () => {
    it("refuse canRun sans permission", () => {
        expect(craftsTool.canRun(makeCtx({ canViewServices: false }))).toBe(false);
    });

    it("scope les artisans à la guilde et expose métier/niveau", async () => {
        mockDb.legendaryItem.findMany.mockResolvedValue([
            {
                id: "leg-1",
                name: "Coiffe du Tuteur",
                jobRequired: "Tailleur",
                category: "Chapeau",
                level: 200,
                crafters: [{ id: "p1", pseudoDofus: "Wylan", discordNickname: null }],
            },
        ]);

        const output = await craftsTool.run(
            makeInput(craftsTool, { filters: { target: "coiffe du tuteur" } }),
        );

        const call = mockDb.legendaryItem.findMany.mock.calls[0][0];
        expect(JSON.stringify(call.where)).toContain(GUILD_ID);
        expect(call.select.crafters.where.guild.discordGuildId).toBe(GUILD_ID);
        expect(call.select.crafters.where.status).toBe("ACTIVE");
        expect(output.cards).toHaveLength(1);
        expect(output.cards[0].kind).toBe("item");
        expect(output.cards[0].href).toBe(`/dashboard/${GUILD_ID}/services`);
        expect(output.cards[0].facts?.some((fact) => fact.label === "Artisans" && fact.value.includes("Wylan"))).toBe(true);
        expect(sensitiveLeak(output)).toBe(false);
    });

    it("complète par un service d'artisanat sans doublon de titre", async () => {
        mockDb.legendaryItem.findMany.mockResolvedValue([
            {
                id: "leg-1",
                name: "Coiffe du Tuteur",
                jobRequired: "Tailleur",
                category: "Chapeau",
                level: 200,
                crafters: [],
            },
        ]);
        mockDb.serviceListing.findMany.mockResolvedValue([
            {
                id: "svc-dup",
                title: "Coiffe du Tuteur",
                description: null,
                category: "METIER",
                status: "ACTIVE",
                price: null,
                dofusItemName: null,
                questName: null,
                dungeonName: null,
                professions: ["Tailleur"],
                profile: { id: "p1", pseudoDofus: "Wylan", discordNickname: null },
            },
            {
                id: "svc-2",
                title: "Craft Tailleur",
                description: "Tailleur niveau 200",
                category: "METIER",
                status: "ACTIVE",
                price: "20 000 kamas",
                dofusItemName: null,
                questName: null,
                dungeonName: null,
                professions: ["Tailleur"],
                profile: { id: "p1", pseudoDofus: "Wylan", discordNickname: null },
            },
        ]);

        const output = await craftsTool.run(
            makeInput(craftsTool, { filters: { target: "coiffe du tuteur" } }),
        );
        expect(output.cards.filter((card) => card.title === "Coiffe du Tuteur")).toHaveLength(1);
        expect(output.cards.some((card) => card.kind === "service")).toBe(true);
    });

    it("renvoie un résultat vide sans crash et respecte le signal annulé", async () => {
        const empty = await craftsTool.run(makeInput(craftsTool));
        expect(empty.cards).toEqual([]);
        expect(empty.answer).toBeTruthy();

        vi.clearAllMocks();
        await craftsTool.run(makeInput(craftsTool, { signal: abortedSignal() }));
        expect(mockDb.legendaryItem.findMany).not.toHaveBeenCalled();
        expect(mockDb.serviceListing.findMany).not.toHaveBeenCalled();
    });
});

describe("outil loans", () => {
    it("refuse canRun sans permission", () => {
        expect(loansTool.canRun(makeCtx({ canViewServices: false }))).toBe(false);
    });

    it("filtre les prêts ACTIVE de la guilde et mappe prêteur/emprunteur/type", async () => {
        mockDb.guildLoan.findMany.mockResolvedValue([
            {
                id: "loan-1",
                type: "STUFF",
                status: "ACTIVE",
                description: "Prêt pour donjon",
                amount: null,
                linkedItemName: "Épée du jugement",
                dueDate: null,
                lender: { id: "p1", pseudoDofus: "Wylan", discordNickname: null },
                borrower: { id: "p2", pseudoDofus: "Azra", discordNickname: null },
            },
        ]);

        const output = await loansTool.run(
            makeInput(loansTool, { filters: { target: "epee du jugement" } }),
        );
        const where = mockDb.guildLoan.findMany.mock.calls[0][0].where;
        expect(where.guild.discordGuildId).toBe(GUILD_ID);
        expect(where.status).toBe("ACTIVE");
        expect(output.cards).toHaveLength(1);
        expect(output.cards[0].kind).toBe("loan");
        expect(output.cards[0].id).toBe("loans:loan-1");
        expect(output.cards[0].href).toBe(`/dashboard/${GUILD_ID}/services`);
        expect(output.cards[0].facts?.some((fact) => fact.label === "Prêteur" && fact.value === "Wylan")).toBe(true);
        expect(output.cards[0].facts?.some((fact) => fact.label === "Emprunteur" && fact.value === "Azra")).toBe(true);
        expect(sensitiveLeak(output)).toBe(false);
    });

    it("gère le vide, le plafond et le signal annulé", async () => {
        const empty = await loansTool.run(makeInput(loansTool));
        expect(empty.cards).toEqual([]);

        vi.clearAllMocks();
        await loansTool.run(makeInput(loansTool, { signal: abortedSignal() }));
        expect(mockDb.guildLoan.findMany).not.toHaveBeenCalled();
    });
});

describe("outil events", () => {
    it("refuse canRun sans permission calendrier", () => {
        expect(eventsTool.canRun(makeCtx({ canViewCalendar: false }))).toBe(false);
    });

    it("filtre par guilde, période et statut visible, et mappe le nombre de participants", async () => {
        mockDb.guildEvent.findMany.mockResolvedValue([
            {
                id: "evt-1",
                title: "Raid du week-end",
                description: "On part à 21h",
                type: "RAID_OFFICIAL",
                status: "PUBLISHED",
                startDate: new Date("2026-12-31T20:00:00Z"),
                endDate: new Date("2026-12-31T23:00:00Z"),
                location: "Discord",
                maxParticipants: 8,
                _count: { participants: 5 },
            },
        ]);

        const output = await eventsTool.run(
            makeInput(eventsTool, { filters: { period: "weekend" } }),
        );
        const call = mockDb.guildEvent.findMany.mock.calls[0][0];
        expect(call.where.guild.discordGuildId).toBe(GUILD_ID);
        expect(call.where.status).toEqual({ in: ["PUBLISHED", "COMPLETED"] });
        expect(call.where.endDate).toBeTruthy();
        expect(call.where.startDate).toBeTruthy();
        expect(call.take).toBeLessThanOrEqual(8);
        expect(output.cards).toHaveLength(1);
        expect(output.cards[0].kind).toBe("event");
        expect(output.cards[0].id).toBe("events:evt-1");
        expect(output.cards[0].href).toBe(`/dashboard/${GUILD_ID}/calendar`);
        expect(output.cards[0].facts?.some((fact) => fact.label === "Participants" && fact.value === "5/8")).toBe(true);
        expect(output.answer).toContain("1 événement");
        expect(sensitiveLeak(output)).toBe(false);
    });

    it("trie les événements passés en ordre décroissant et gère le vide", async () => {
        const output = await eventsTool.run(makeInput(eventsTool, { filters: { period: "past" } }));
        const call = mockDb.guildEvent.findMany.mock.calls[0][0];
        expect(call.orderBy).toEqual({ startDate: "desc" });
        expect(output.cards).toEqual([]);
        expect(output.answer).toContain("passé");
    });

    it("tolère une cible approximative (préfixe/faute) par repli borné sans filtre SQL", async () => {
        mockDb.guildEvent.findMany
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([
                {
                    id: "evt-krala",
                    title: "Ouverture Kralamoure (Draconiros)",
                    description: "Soirée donjon",
                    type: "EVENT_GUILD",
                    status: "PUBLISHED",
                    startDate: new Date("2026-12-30T17:00:00Z"),
                    endDate: new Date("2026-12-30T18:00:00Z"),
                    location: null,
                    maxParticipants: null,
                    _count: { participants: 3 },
                },
            ]);

        const output = await eventsTool.run(
            makeInput(eventsTool, { filters: { period: "week", target: "krala" } }),
        );

        const firstCall = mockDb.guildEvent.findMany.mock.calls[0][0];
        expect(firstCall.where.OR).toEqual([
            { title: { contains: "krala", mode: "insensitive" } },
            { description: { contains: "krala", mode: "insensitive" } },
        ]);
        const fallbackCall = mockDb.guildEvent.findMany.mock.calls[1][0];
        expect(fallbackCall.where.OR).toBeUndefined();
        expect(fallbackCall.where.guild.discordGuildId).toBe(GUILD_ID);
        expect(fallbackCall.take).toBeLessThanOrEqual(120);
        expect(output.cards.map((card) => card.id)).toEqual(["events:evt-krala"]);
        expect(output.answer).toContain("1 événement");
    });

    it("n'interroge pas Prisma avec un signal annulé", async () => {
        await eventsTool.run(makeInput(eventsTool, { signal: abortedSignal() }));
        expect(mockDb.guildEvent.findMany).not.toHaveBeenCalled();
    });
});

describe("outil missions", () => {
    it("refuse canRun sans permission missions", () => {
        expect(missionsTool.canRun(makeCtx({ canViewMissions: false }))).toBe(false);
    });

    it("filtre la semaine Dofus courante, scope guilde, et expose les compteurs", async () => {
        mockDb.mission.findMany.mockResolvedValue([
            {
                id: "mission-1",
                title: "Donjon du jour",
                category: "DONJON",
                status: "ACTIVE",
                tier: 2,
                xpReward: 500,
                guildatonsReward: 3,
                weekNumber: 1,
                year: 2027,
                slotIndex: 0,
                _count: { submissions: 4, interests: 2 },
            },
        ]);

        const output = await missionsTool.run(makeInput(missionsTool));
        const call = mockDb.mission.findMany.mock.calls[0][0];
        expect(call.where.guild.discordGuildId).toBe(GUILD_ID);
        expect(call.where.status).toBe("ACTIVE");
        expect(typeof call.where.weekNumber).toBe("number");
        expect(typeof call.where.year).toBe("number");
        expect(call.take).toBeLessThanOrEqual(8);
        expect(output.cards).toHaveLength(1);
        expect(output.cards[0].kind).toBe("mission");
        expect(output.cards[0].id).toBe("missions:mission-1");
        expect(output.cards[0].href).toBe(`/dashboard/${GUILD_ID}/missions`);
        expect(output.cards[0].facts?.length).toBeLessThanOrEqual(4);
        expect(output.cards[0].facts?.some((fact) => fact.label === "Catégorie" && fact.value === "Donjon")).toBe(true);
        expect(output.cards[0].facts?.some((fact) => fact.value.includes("500 XP"))).toBe(true);
        expect(sensitiveLeak(output)).toBe(false);
    });

    it("accepte un filtre catégorie/titre et gère le vide", async () => {
        const output = await missionsTool.run(
            makeInput(missionsTool, { filters: { target: "donjon" } }),
        );
        const where = mockDb.mission.findMany.mock.calls[0][0].where;
        expect(where.OR).toBeTruthy();
        expect(JSON.stringify(where.OR)).toContain("DONJON");
        expect(output.cards).toEqual([]);
        expect(output.answer).toBeTruthy();
    });

    it("n'interroge pas Prisma avec un signal annulé", async () => {
        await missionsTool.run(makeInput(missionsTool, { signal: abortedSignal() }));
        expect(mockDb.mission.findMany).not.toHaveBeenCalled();
    });
});
