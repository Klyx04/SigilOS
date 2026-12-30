import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        playerDofusProgress: { findMany: vi.fn() },
        playerGuideProgress: { findMany: vi.fn() },
        guideMilestone: { count: vi.fn() },
        djSearchPost: { findMany: vi.fn() },
        playerDofusQuestProgress: { findMany: vi.fn() },
        userDungeonProgress: { findMany: vi.fn() },
        userDungeonAchievement: { findMany: vi.fn() },
        guildConfig: { findUnique: vi.fn() },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import type { CopilotTool, CopilotToolInput } from "@/server/search/tool";
import type { SearchFilters } from "@/lib/search/contract";
import { dofusProgressTool } from "@/server/search/tools/dofus-progress";
import { rushProgressTool } from "@/server/search/tools/rush-progress";
import { dungeonsTool } from "@/server/search/tools/dungeons";
import { achievementsTool } from "@/server/search/tools/achievements";
import { guildRulesTool } from "@/server/search/tools/guild-rules";

const GUILD_ID = "123456789012345678";

type Flags = Record<string, boolean | undefined>;

function makeCtx(flags: Flags = {}) {
    return {
        isAuthenticated: true,
        isMember: true,
        roles: [],
        roleNames: [],
        canViewQuests: true,
        canViewRoster: true,
        canViewSucces: true,
        canViewPresentation: true,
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
        scope: {
            userId: "user-interne",
            guildId: GUILD_ID,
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
    return serialized.includes("@") || serialized.includes("discordId") || serialized.includes("userId");
}

beforeEach(() => {
    vi.clearAllMocks();
    mockDb.playerDofusProgress.findMany.mockResolvedValue([]);
    mockDb.playerGuideProgress.findMany.mockResolvedValue([]);
    mockDb.guideMilestone.count.mockResolvedValue(0);
    mockDb.djSearchPost.findMany.mockResolvedValue([]);
    mockDb.playerDofusQuestProgress.findMany.mockResolvedValue([]);
    mockDb.userDungeonProgress.findMany.mockResolvedValue([]);
    mockDb.userDungeonAchievement.findMany.mockResolvedValue([]);
    mockDb.guildConfig.findUnique.mockResolvedValue(null);
});

describe("outil dofusProgress", () => {
    it("refuse canRun sans canViewQuests ni canViewRoster", () => {
        expect(dofusProgressTool.canRun(makeCtx({ canViewQuests: false, canViewRoster: false }))).toBe(false);
        expect(dofusProgressTool.canRun(makeCtx({ canViewQuests: false, canViewRoster: true }))).toBe(true);
    });

    it("agrège par Dofus avec les pseudos et un href interne réel", async () => {
        mockDb.playerDofusProgress.findMany.mockResolvedValue([
            {
                id: "prog-1",
                isObtained: true,
                obtainedAt: new Date("2026-12-01T10:00:00Z"),
                completionPercent: 100,
                characterName: "PRINCIPAL",
                profile: { id: "p1", pseudoDofus: "Wylan", discordNickname: "wylan-d" },
                dofus: { id: "d1", slug: "dofus-emeraude", name: "Dofus Émeraude", nameShort: "Émeraude" },
            },
            {
                id: "prog-2",
                isObtained: false,
                obtainedAt: null,
                completionPercent: 40,
                characterName: "PRINCIPAL",
                profile: { id: "p2", pseudoDofus: "Azra", discordNickname: null },
                dofus: { id: "d1", slug: "dofus-emeraude", name: "Dofus Émeraude", nameShort: "Émeraude" },
            },
        ]);

        const output = await dofusProgressTool.run(makeInput(dofusProgressTool));
        const call = mockDb.playerDofusProgress.findMany.mock.calls[0][0];
        expect(call.where.profile.guild.discordGuildId).toBe(GUILD_ID);
        expect(call.take).toBeLessThanOrEqual(8);
        expect(output.cards).toHaveLength(1);
        const card = output.cards[0];
        expect(card.id).toBe("dofusProgress:dofus:d1");
        expect(card.kind).toBe("dofus");
        expect(card.href).toBe(`/dashboard/${GUILD_ID}/quetes-dofus/dofus-emeraude`);
        expect(card.facts?.length).toBeLessThanOrEqual(4);
        expect(card.facts?.some((fact) => fact.value.includes("Wylan"))).toBe(true);
        expect(card.facts?.some((fact) => fact.label === "En cours" && fact.value.includes("Azra"))).toBe(true);
        expect(sensitiveLeak(output)).toBe(false);
    });

    it("par membre filtré (author) expose obtenu/date/personnage et le profil", async () => {
        mockDb.playerDofusProgress.findMany.mockResolvedValue([
            {
                id: "prog-1",
                isObtained: true,
                obtainedAt: new Date("2026-12-01T10:00:00Z"),
                completionPercent: 100,
                characterName: "PRINCIPAL",
                profile: { id: "p1", pseudoDofus: "Wylan", discordNickname: "wylan-d" },
                dofus: { id: "d1", slug: "dofus-emeraude", name: "Dofus Émeraude", nameShort: "Émeraude" },
            },
        ]);
        const output = await dofusProgressTool.run(
            makeInput(dofusProgressTool, { filters: { author: "wylan" } }),
        );
        expect(output.cards).toHaveLength(1);
        expect(output.cards[0].href).toBe(`/dashboard/${GUILD_ID}/members/Wylan`);
        const facts = output.cards[0].facts ?? [];
        expect(facts.some((fact) => fact.label === "Statut" && fact.value.includes("Obtenu le"))).toBe(true);
        expect(facts.some((fact) => fact.label === "Personnage" && fact.value === "PRINCIPAL")).toBe(true);
    });

    it("gère le vide, le plafond et le signal annulé", async () => {
        const empty = await dofusProgressTool.run(makeInput(dofusProgressTool));
        expect(empty.cards).toEqual([]);
        expect(empty.answer).toBeTruthy();

        vi.clearAllMocks();
        await dofusProgressTool.run(makeInput(dofusProgressTool, { signal: abortedSignal() }));
        expect(mockDb.playerDofusProgress.findMany).not.toHaveBeenCalled();
    });
});

describe("outil rushProgress", () => {
    it("refuse canRun sans canViewQuests ni canViewRoster", () => {
        expect(rushProgressTool.canRun(makeCtx({ canViewQuests: false, canViewRoster: false }))).toBe(false);
    });

    it("borne le guide rush-sylvestre, scope la guilde et expose le bloc courant", async () => {
        mockDb.guideMilestone.count.mockResolvedValue(12);
        mockDb.playerGuideProgress.findMany.mockResolvedValue([
            {
                id: "pgp-1",
                isCompleted: true,
                completedAt: new Date("2026-12-01T10:00:00Z"),
                characterSlot: "PRINCIPAL",
                currentStep: null,
                completedSteps: ["s1", "s2"],
                profile: { id: "p1", pseudoDofus: "Wylan", discordNickname: null },
                milestone: { id: "m1", title: "Incarnam", chapterLabel: "Chapitre 1", chapter: 1, order: 1 },
            },
            {
                id: "pgp-2",
                isCompleted: false,
                completedAt: null,
                characterSlot: "PRINCIPAL",
                currentStep: "GP1-5",
                completedSteps: ["s3"],
                profile: { id: "p1", pseudoDofus: "Wylan", discordNickname: null },
                milestone: { id: "m2", title: "Astrub", chapterLabel: "Chapitre 1", chapter: 1, order: 2 },
            },
        ]);

        const output = await rushProgressTool.run(makeInput(rushProgressTool));
        const call = mockDb.playerGuideProgress.findMany.mock.calls[0][0];
        expect(call.where.profile.guild.discordGuildId).toBe(GUILD_ID);
        expect(call.where.milestone.guide.slug).toBe("rush-sylvestre");
        expect(call.take).toBeLessThanOrEqual(8);
        expect(output.cards).toHaveLength(1);
        const card = output.cards[0];
        expect(card.id).toBe("rushProgress:p1");
        expect(card.kind).toBe("member");
        expect(card.href).toBe(`/dashboard/${GUILD_ID}/quetes-dofus/guide/rush-sylvestre`);
        expect(card.facts?.some((fact) => fact.label === "Bloc courant" && fact.value.includes("Astrub"))).toBe(true);
        expect(card.facts?.some((fact) => fact.label === "Progression" && fact.value.includes("1/12"))).toBe(true);
        expect(sensitiveLeak(output)).toBe(false);
    });

    it("gère le vide et le signal annulé", async () => {
        const empty = await rushProgressTool.run(makeInput(rushProgressTool));
        expect(empty.cards).toEqual([]);

        vi.clearAllMocks();
        await rushProgressTool.run(makeInput(rushProgressTool, { signal: abortedSignal() }));
        expect(mockDb.playerGuideProgress.findMany).not.toHaveBeenCalled();
    });
});

describe("outil dungeons", () => {
    it("refuse canRun sans canViewQuests", () => {
        expect(dungeonsTool.canRun(makeCtx({ canViewQuests: false }))).toBe(false);
    });

    it("expose les deux sections (recherches DJ et progression de quête)", async () => {
        mockDb.djSearchPost.findMany.mockResolvedValue([
            {
                id: "dj-1",
                mode: "DONJON",
                questName: null,
                message: "On cherche un heal",
                targetDate: new Date("2026-12-31T20:00:00Z"),
                status: "OPEN",
                maxMembers: 4,
                defiName: null,
                titanName: null,
                dungeon: { name: "Donjon du Bouftou", bossName: "Bouftou Royal" },
                profile: { id: "p1", pseudoDofus: "Wylan", discordNickname: null },
                _count: { participants: 2 },
            },
        ]);
        mockDb.playerDofusQuestProgress.findMany.mockResolvedValue([
            {
                id: "qp-1",
                status: "IN_PROGRESS",
                completedAt: null,
                characterName: "PRINCIPAL",
                profile: { id: "p2", pseudoDofus: "Azra", discordNickname: null },
                quest: {
                    id: "q1",
                    name: "Les larmes d'Émeraude",
                    chain: { dofus: { name: "Dofus Émeraude", slug: "dofus-emeraude" } },
                },
            },
        ]);

        const output = await dungeonsTool.run(makeInput(dungeonsTool));
        const djCall = mockDb.djSearchPost.findMany.mock.calls[0][0];
        expect(djCall.where.guild.discordGuildId).toBe(GUILD_ID);
        expect(djCall.where.status).toEqual({ in: ["OPEN", "FULL"] });
        expect(djCall.select.maxMembers).toBe(true);
        expect(djCall.select.maxParticipants).toBeUndefined();
        expect(djCall.take).toBeLessThanOrEqual(8);
        expect(output.cards[0].facts?.some((fact) => fact.label === "Participants" && fact.value === "2/4")).toBe(true);
        const questCall = mockDb.playerDofusQuestProgress.findMany.mock.calls[0][0];
        expect(questCall.where.profile.guild.discordGuildId).toBe(GUILD_ID);
        expect(output.cards).toHaveLength(2);
        expect(output.cards[0].kind).toBe("dungeon");
        expect(output.cards[0].href).toBe(`/dashboard/${GUILD_ID}/donjons-et-quetes`);
        expect(output.cards[1].kind).toBe("quest");
        expect(output.cards[1].href).toBe(`/dashboard/${GUILD_ID}/quetes-dofus/dofus-emeraude`);
        expect(sensitiveLeak(output)).toBe(false);
    });

    it("plafonne le total à input.limit et gère le vide / signal annulé", async () => {
        mockDb.djSearchPost.findMany.mockResolvedValue([
            {
                id: "dj-1",
                mode: "DONJON",
                questName: null,
                message: null,
                targetDate: null,
                status: "OPEN",
                maxMembers: 4,
                defiName: null,
                titanName: null,
                dungeon: { name: "Donjon A", bossName: "Boss A" },
                profile: { id: "p1", pseudoDofus: "Wylan", discordNickname: null },
                _count: { participants: 1 },
            },
            {
                id: "dj-2",
                mode: "DONJON",
                questName: null,
                message: null,
                targetDate: null,
                status: "OPEN",
                maxMembers: 4,
                defiName: null,
                titanName: null,
                dungeon: { name: "Donjon B", bossName: "Boss B" },
                profile: { id: "p1", pseudoDofus: "Wylan", discordNickname: null },
                _count: { participants: 1 },
            },
        ]);
        const output = await dungeonsTool.run(makeInput(dungeonsTool, { limit: 1 }));
        expect(output.cards).toHaveLength(1);
        expect(mockDb.djSearchPost.findMany.mock.calls[0][0].take).toBe(1);
        expect(mockDb.playerDofusQuestProgress.findMany).not.toHaveBeenCalled();

        vi.clearAllMocks();
        mockDb.djSearchPost.findMany.mockResolvedValue([]);
        mockDb.playerDofusQuestProgress.findMany.mockResolvedValue([]);
        mockDb.userDungeonProgress.findMany.mockResolvedValue([]);
        const empty = await dungeonsTool.run(makeInput(dungeonsTool));
        expect(empty.cards).toEqual([]);

        vi.clearAllMocks();
        await dungeonsTool.run(makeInput(dungeonsTool, { signal: abortedSignal() }));
        expect(mockDb.djSearchPost.findMany).not.toHaveBeenCalled();
        expect(mockDb.playerDofusQuestProgress.findMany).not.toHaveBeenCalled();
        expect(mockDb.userDungeonProgress.findMany).not.toHaveBeenCalled();
    });
});

describe("outil achievements", () => {
    it("refuse canRun sans canViewSucces", () => {
        expect(achievementsTool.canRun(makeCtx({ canViewSucces: false }))).toBe(false);
    });

    it("agrège les membres sur un succès de boss d'anomalie et scope la guilde", async () => {
        mockDb.userDungeonAchievement.findMany.mockResolvedValue([
            {
                id: "ua-1",
                completedAt: new Date("2026-12-01T10:00:00Z"),
                characterSlot: "PRINCIPAL",
                user: { id: "p1", pseudoDofus: "Wylan", discordNickname: null },
                dungeonAchievement: {
                    id: "da-1",
                    points: 30,
                    description: "Vaincre le boss",
                    challenge: { name: "Sans dégâts" },
                    dungeon: { id: "d1", name: "Anomalie de X", bossName: "Xélor", isAnomalyBoss: true, slug: "anomalie-x" },
                },
            },
            {
                id: "ua-2",
                completedAt: new Date("2026-12-02T10:00:00Z"),
                characterSlot: "PRINCIPAL",
                user: { id: "p2", pseudoDofus: "Azra", discordNickname: null },
                dungeonAchievement: {
                    id: "da-1",
                    points: 30,
                    description: "Vaincre le boss",
                    challenge: { name: "Sans dégâts" },
                    dungeon: { id: "d1", name: "Anomalie de X", bossName: "Xélor", isAnomalyBoss: true, slug: "anomalie-x" },
                },
            },
        ]);

        const output = await achievementsTool.run(
            makeInput(achievementsTool, { filters: { target: "xelor" } }),
        );
        const call = mockDb.userDungeonAchievement.findMany.mock.calls[0][0];
        expect(call.where.user.guild.discordGuildId).toBe(GUILD_ID);
        expect(call.take).toBeLessThanOrEqual(8);
        expect(output.cards).toHaveLength(1);
        const card = output.cards[0];
        expect(card.id).toBe("achievements:da-1");
        expect(card.kind).toBe("dungeon");
        expect(card.href).toBe(`/dashboard/${GUILD_ID}/succes`);
        expect(card.facts?.some((fact) => fact.label === "Membres" && fact.value.includes("Wylan") && fact.value.includes("Azra"))).toBe(true);
        expect(card.facts?.some((fact) => fact.label === "Type" && fact.value === "Boss d'anomalie")).toBe(true);
        expect(sensitiveLeak(output)).toBe(false);
    });

    it("gère le vide et le signal annulé", async () => {
        const empty = await achievementsTool.run(makeInput(achievementsTool));
        expect(empty.cards).toEqual([]);

        vi.clearAllMocks();
        await achievementsTool.run(makeInput(achievementsTool, { signal: abortedSignal() }));
        expect(mockDb.userDungeonAchievement.findMany).not.toHaveBeenCalled();
    });
});

describe("outil guildRules", () => {
    it("refuse canRun sans membre authentifié ou sans module présentation", () => {
        expect(guildRulesTool.canRun(makeCtx({ isAuthenticated: false }))).toBe(false);
        expect(guildRulesTool.canRun(makeCtx({ isMember: false }))).toBe(false);
        expect(guildRulesTool.canRun(makeCtx({ canViewPresentation: false }))).toBe(false);
        expect(guildRulesTool.canRun(makeCtx())).toBe(true);
    });

    it("lit le règlement, retire le HTML/script, décode les entités et borne l'extrait", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({
            name: "Guilde Test",
            presentationInternalRules: "<h2>Règles</h2><p>Respect &amp; entraide.</p><script>alert(1)</script>",
        });

        const output = await guildRulesTool.run(makeInput(guildRulesTool));
        const call = mockDb.guildConfig.findUnique.mock.calls[0][0];
        expect(call.where).toEqual({ discordGuildId: GUILD_ID });
        expect(output.cards).toHaveLength(1);
        const card = output.cards[0];
        expect(card.id).toBe(`guildRules:${GUILD_ID}`);
        expect(card.kind).toBe("page");
        expect(card.href).toBe(`/dashboard/${GUILD_ID}/guild-hub?tab=reglement`);
        expect(card.subtitle).toContain("Règles Respect & entraide.");
        expect(card.subtitle).not.toContain("<");
        expect(card.subtitle).not.toContain("alert");
        expect((card.subtitle ?? "").length).toBeLessThanOrEqual(600);
        expect(sensitiveLeak(output)).toBe(false);
    });

    it("borne un très long règlement et gère l'absence de règlement", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({
            name: "Guilde Test",
            presentationInternalRules: `<p>${"a".repeat(5000)}</p>`,
        });
        const longOutput = await guildRulesTool.run(makeInput(guildRulesTool));
        expect((longOutput.cards[0].subtitle ?? "").length).toBeLessThanOrEqual(600);

        mockDb.guildConfig.findUnique.mockResolvedValue({ name: "Guilde Test", presentationInternalRules: "<p> </p>" });
        const empty = await guildRulesTool.run(makeInput(guildRulesTool));
        expect(empty.cards).toEqual([]);
        expect(empty.answer).toBeTruthy();
    });

    it("n'interroge pas Prisma avec un signal annulé", async () => {
        await guildRulesTool.run(makeInput(guildRulesTool, { signal: abortedSignal() }));
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
    });
});
