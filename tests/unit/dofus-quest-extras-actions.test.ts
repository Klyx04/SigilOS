import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    getUserContext: vi.fn(),
    getDofusDetailWithChains: vi.fn(),
}));

vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mocks.getUserContext }));
vi.mock("@/server/actions/dofus-quest-actions", () => ({
    getDofusDetailWithChains: mocks.getDofusDetailWithChains,
}));
vi.mock("@/lib/prisma", () => ({
    db: {
        guildConfig: { findFirst: vi.fn() },
        dungeon: { findFirst: vi.fn() },
        dofusItem: { findUnique: vi.fn() },
        dofusQuestEntry: { findUnique: vi.fn(), findMany: vi.fn() },
        playerDofusQuestProgress: { findMany: vi.fn() },
    },
}));

import { db } from "@/lib/prisma";
import {
    buildDofusdexOverlayPayload,
    getDofusBossFiche,
    getDofusEntryMembers,
} from "@/server/actions/dofus-quest-extras-actions";

const { getUserContext, getDofusDetailWithChains } = mocks;

const mockDb = db as unknown as {
    guildConfig: { findFirst: ReturnType<typeof vi.fn> };
    dungeon: { findFirst: ReturnType<typeof vi.fn> };
    dofusItem: { findUnique: ReturnType<typeof vi.fn> };
    dofusQuestEntry: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
    playerDofusQuestProgress: { findMany: ReturnType<typeof vi.fn> };
};

const viewer = {
    isAuthenticated: true,
    isMember: true,
    canViewQuests: true,
    profileId: "profile-1",
    id: "user-1",
};

describe("actions extras DofusDex — validation et cloisonnement", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getUserContext.mockResolvedValue(viewer);
    });

    it("refuse une entrée malformée avant toute lecture (Zod borné strict)", async () => {
        const invalid = await getDofusBossFiche({ guildId: "", dungeonId: 12 as unknown as string });
        expect(invalid.success).toBe(false);
        expect(invalid.error).toBe("Requête invalide");
        expect(getUserContext).not.toHaveBeenCalled();

        const invalidMembers = await getDofusEntryMembers({ guildId: "g", entryId: "x", extra: true } as never);
        expect(invalidMembers.success).toBe(false);
        expect(invalidMembers.error).toBe("Requête invalide");
    });

    it("refuse un visiteur sans droit quêtes (fail-closed)", async () => {
        getUserContext.mockResolvedValue({ ...viewer, isMember: false });
        expect((await getDofusBossFiche({ guildId: "g", fallbackName: "Test" })).error).toBe("Accès refusé");
        expect((await getDofusEntryMembers({ guildId: "g", entryId: "e" })).error).toBe("Accès refusé");
        expect(
            (await buildDofusdexOverlayPayload({ guildId: "g", dofusSlug: "emeraude" })).error,
        ).toBe("Accès refusé");
        expect(mockDb.dungeon.findFirst).not.toHaveBeenCalled();
    });

    it("renvoie les boss et monstres locaux pour la modale donjon", async () => {
        mockDb.dungeon.findFirst.mockResolvedValue({
            id: "dun-138",
            slug: "directeur-grunob",
            name: "Akadémie des Gobs",
            bossName: "Directeur Grunob",
            level: 40,
            imageUrl: "/game-data/dungeons/akad-mie-des-gobs.webp",
            dofusdbId: 138,
        });
        const res = await getDofusBossFiche({ guildId: "g", dungeonId: "dun-138" });
        expect(res.success).toBe(true);
        if (!res.success) return;
        expect(res.data.dungeon.name).toBe("Akadémie des Gobs");
        expect(res.data.bosses.some((boss) => boss.name === "Directeur Grunob")).toBe(true);
        expect(res.data.monsters.length).toBeGreaterThan(0);
    });

    it("liste les membres d'un jalon avec classe et progression, filtré par guilde", async () => {
        mockDb.guildConfig.findFirst.mockResolvedValue({ id: "internal-guild" });
        mockDb.dofusQuestEntry.findUnique.mockResolvedValue({
            id: "jalon-1",
            name: "Succès test",
            entryKind: "ACHIEVEMENT",
            questType: "ACHIEVEMENT",
            chainId: "chain-1",
            chain: { sectionType: "DOFUSDEX_MAIN" },
        });
        mockDb.dofusQuestEntry.findMany.mockResolvedValue([
            { id: "q1", name: "Quête 1", parentEntryId: "jalon-1", entryKind: "QUEST", questType: "principale" },
            { id: "q2", name: "Quête 2", parentEntryId: "jalon-1", entryKind: "QUEST", questType: "principale" },
            { id: "npc", name: "PNJ", parentEntryId: "jalon-1", entryKind: "QUEST", questType: "NPC" },
        ]);
        mockDb.playerDofusQuestProgress.findMany.mockResolvedValue([
            {
                questId: "q1",
                status: "COMPLETED",
                profileId: "p1",
                profile: {
                    id: "p1",
                    pseudoDofus: "Alys",
                    discordNickname: "alys-discord",
                    classe: "iop",
                    user: { image: null, name: "Alys" },
                },
            },
            {
                questId: "q2",
                status: "IN_PROGRESS",
                profileId: "p1",
                profile: {
                    id: "p1",
                    pseudoDofus: "Alys",
                    discordNickname: "alys-discord",
                    classe: "iop",
                    user: { image: null, name: "Alys" },
                },
            },
            {
                questId: "q2",
                status: "COMPLETED",
                profileId: "p2",
                profile: {
                    id: "p2",
                    pseudoDofus: "Bram",
                    discordNickname: null,
                    classe: "cra",
                    user: { image: "https://cdn.example/avatar.png", name: "Bram" },
                },
            },
        ]);

        const res = await getDofusEntryMembers({ guildId: "g", entryId: "jalon-1" });
        expect(res.success).toBe(true);
        if (!res.success) return;
        expect(res.data.totalQuests).toBe(2);
        expect(res.data.members).toHaveLength(2);
        expect(res.data.members.map((member) => member.pseudo)).toEqual(["Alys", "Bram"]);
        expect(res.data.members.find((member) => member.pseudo === "Bram")).toMatchObject({
            classe: "cra",
            completed: 1,
            inProgress: 0,
            total: 2,
        });
        expect(res.data.members.find((member) => member.pseudo === "Alys")).toMatchObject({
            classe: "iop",
            completed: 1,
            inProgress: 1,
            currentQuestName: "Quête 2",
        });
        const where = mockDb.playerDofusQuestProgress.findMany.mock.calls[0][0].where;
        expect(where.guildId).toBe("internal-guild");
        expect(where.questId.in).toEqual(["q1", "q2"]);
    });

    it("refuse une entrée hors chaîne DofusDex officielle pour les membres", async () => {
        mockDb.guildConfig.findFirst.mockResolvedValue({ id: "internal-guild" });
        mockDb.dofusQuestEntry.findUnique.mockResolvedValue({
            id: "old",
            name: "Ancien",
            entryKind: "ACHIEVEMENT",
            questType: "ACHIEVEMENT",
            chainId: "chain-old",
            chain: { sectionType: "MAIN_CHAIN" },
        });
        const res = await getDofusEntryMembers({ guildId: "g", entryId: "old" });
        expect(res.success).toBe(false);
        expect(mockDb.playerDofusQuestProgress.findMany).not.toHaveBeenCalled();
    });
});
