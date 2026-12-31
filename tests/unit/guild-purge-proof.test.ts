/**
 * Purge définitive d'une guilde — « 0 trace » (décision user 24/12/2026) :
 * - plus de preuve `AuditLog GUILD_PURGED` conservant l'identité de la guilde ;
 * - config + cascades, whitelist, tables cloisonnées, stockage, tickets support ;
 * - images de docs partagées : seules celles que plus aucune autre doc ne référence ;
 * - un échec secondaire n'annule pas la purge DB mais alerte God.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

function deleteManyMock() {
    return { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) };
}

vi.mock("@/lib/prisma", () => ({
    db: {
        guildConfig: { findUnique: vi.fn(), delete: vi.fn() },
        allowedGuild: deleteManyMock(),
        auditLog: { create: vi.fn(), update: vi.fn() },
        docPage: { findMany: vi.fn(), deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
        supportTicket: deleteManyMock(),
        dreamRun: deleteManyMock(),
        raidLiveSession: deleteManyMock(),
        imageHash: deleteManyMock(),
        timedRoleGrant: deleteManyMock(),
        guildRecoveryClaim: deleteManyMock(),
        rushPresence: deleteManyMock(),
        bombRank: deleteManyMock(),
        bombScore: deleteManyMock(),
        atelierRank: deleteManyMock(),
        atelierScore: deleteManyMock(),
        skullKingRank: deleteManyMock(),
        skullKingScore: deleteManyMock(),
        skullKingMatchPlayer: deleteManyMock(),
        skullKingMatch: deleteManyMock(),
        geoguesserRank: deleteManyMock(),
        geoguesserScore: deleteManyMock(),
        geoguesserSession: deleteManyMock(),
        buildVote: deleteManyMock(),
        memberRegistryComment: deleteManyMock(),
        marketAuditLog: deleteManyMock(),
        telemetryEvent: deleteManyMock(),
        godDelegate: deleteManyMock(),
        godAccessGrant: deleteManyMock(),
    },
}));
vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/storage-utils", () => ({
    deleteStoredFile: vi.fn().mockResolvedValue("deleted"),
}));
vi.mock("@/server/actions/god-lifecycle-actions", () => ({ purgeGuildCaches: vi.fn() }));
vi.mock("@/server/discord", () => ({ leaveGuild: vi.fn() }));
vi.mock("@/server/god-notifications", () => ({ notifyGod: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/server/guild-purge-storage", async () => {
    const actual = await vi.importActual<any>("@/server/guild-purge-storage");
    return {
        ...actual,
        purgeGuildStorage: vi.fn().mockResolvedValue({
            ok: true,
            directoriesDeleted: 2,
            filesDeleted: 3,
            bytesFreed: 1024,
            failed: 0,
            skipped: 0,
        }),
    };
});

import { db } from "@/lib/prisma";
import { purgeGuildById } from "@/server/guild-purge-core";
import { purgeGuildStorage } from "@/server/guild-purge-storage";
import { deleteStoredFile } from "@/lib/storage-utils";
import { notifyGod } from "@/server/god-notifications";

const mockDb = db as any;
const NOW = new Date("2026-11-02T05:00:00.000Z");
const CONFIG = {
    id: "cfg-1",
    name: "Kamas & Co",
    discordGuildId: "123456789012345678",
    ownerId: "owner-1",
    createdAt: new Date("2025-01-01T00:00:00.000Z"),
    deletedAt: new Date("2026-10-01T00:00:00.000Z"),
    deletionReason: "OWNER_REQUEST",
    scheduledDeletion: new Date("2026-10-31T00:00:00.000Z"),
};

beforeEach(() => {
    vi.clearAllMocks();
    mockDb.guildConfig.findUnique.mockResolvedValue({ ...CONFIG });
    mockDb.guildConfig.delete.mockResolvedValue({});
    mockDb.allowedGuild.deleteMany.mockResolvedValue({ count: 1 });
    mockDb.supportTicket.deleteMany.mockResolvedValue({ count: 2 });
    mockDb.docPage.findMany.mockResolvedValue([]);
    mockDb.dreamRun.deleteMany.mockResolvedValue({ count: 1 });
    (purgeGuildStorage as any).mockResolvedValue({
        ok: true,
        directoriesDeleted: 2,
        filesDeleted: 3,
        bytesFreed: 1024,
        failed: 0,
        skipped: 0,
    });
    (deleteStoredFile as any).mockResolvedValue("deleted");
    (notifyGod as any).mockResolvedValue(undefined);
});

describe("purge d'une guilde — zéro trace d'identité", () => {
    it("n'écrit AUCUNE preuve d'audit plateforme (nom/snowflake/ownerId non conservés)", async () => {
        await purgeGuildById("cfg-1", { now: NOW });

        expect(mockDb.guildConfig.delete).toHaveBeenCalledWith({ where: { id: "cfg-1" } });
        expect(mockDb.auditLog.create).not.toHaveBeenCalled();
        expect(mockDb.auditLog.update).not.toHaveBeenCalled();
    });

    it("refuse une guilde non échue sans rien supprimer", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({
            ...CONFIG,
            scheduledDeletion: new Date("2027-01-01T00:00:00.000Z"),
        });

        const result = await purgeGuildById("cfg-1", { now: NOW });

        expect(result).toMatchObject({ purged: false, reason: "not_due" });
        expect(mockDb.guildConfig.delete).not.toHaveBeenCalled();
        expect(mockDb.docPage.findMany).not.toHaveBeenCalled();
    });

    it("supprime la whitelist, les tickets support et toutes les tables cloisonnées", async () => {
        await purgeGuildById("cfg-1", { now: NOW });

        expect(mockDb.allowedGuild.deleteMany).toHaveBeenCalledWith({
            where: { discordGuildId: CONFIG.discordGuildId },
        });
        expect(mockDb.supportTicket.deleteMany).toHaveBeenCalledWith({
            where: {
                OR: [
                    { guildId: { in: ["cfg-1", CONFIG.discordGuildId] } },
                    { discordGuildId: CONFIG.discordGuildId },
                    { targetGuildId: CONFIG.discordGuildId },
                ],
            },
        });
        const scope = { guildId: { in: ["cfg-1", CONFIG.discordGuildId] } };
        for (const table of [
            "dreamRun",
            "raidLiveSession",
            "imageHash",
            "timedRoleGrant",
            "guildRecoveryClaim",
            "rushPresence",
            "bombRank",
            "bombScore",
            "atelierRank",
            "atelierScore",
            "skullKingRank",
            "skullKingScore",
            "skullKingMatchPlayer",
            "skullKingMatch",
            "geoguesserRank",
            "geoguesserScore",
            "geoguesserSession",
            "buildVote",
            "memberRegistryComment",
            "marketAuditLog",
            "telemetryEvent",
            "godDelegate",
            "godAccessGrant",
        ]) {
            expect(mockDb[table].deleteMany, `${table} doit être purgée`).toHaveBeenCalledWith({ where: scope });
        }
        expect(mockDb.docPage.deleteMany).toHaveBeenCalledWith({ where: scope });
        expect(purgeGuildStorage).toHaveBeenCalledWith("cfg-1", CONFIG.discordGuildId);
    });

    it("force = true (God) purge même une guilde dont l'échéance est future", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({
            ...CONFIG,
            scheduledDeletion: new Date("2027-01-01T00:00:00.000Z"),
        });

        const result = await purgeGuildById("cfg-1", { force: true, now: NOW });

        expect(result.purged).toBe(true);
        expect(mockDb.guildConfig.delete).toHaveBeenCalledWith({ where: { id: "cfg-1" } });
    });

    it("nettoie le stockage APRÈS la suppression en base", async () => {
        await purgeGuildById("cfg-1", { now: NOW });

        const supprBase = mockDb.guildConfig.delete.mock.invocationCallOrder[0];
        const supprFichiers = (purgeGuildStorage as any).mock.invocationCallOrder[0];
        expect(supprFichiers).toBeGreaterThan(supprBase);
    });

    it("un échec de lecture des docs est compté et alerte God", async () => {
        mockDb.docPage.findMany.mockRejectedValueOnce(new Error("db down"));
        await purgeGuildById("cfg-1", { now: NOW });

        expect(notifyGod).toHaveBeenCalledWith(
            expect.objectContaining({
                metadata: expect.objectContaining({ docsFailed: 1 }),
            }),
        );
    });

    it("ne supprime que les images de docs de la guilde non référencées ailleurs", async () => {
        mockDb.docPage.findMany
            .mockResolvedValueOnce([
                { content: '<img src="/uploads/docs/guilde-a.webp"> <img src="/api/storage/docs/partagee.webp">' },
            ])
            .mockResolvedValueOnce([
                { content: '<img src="/uploads/docs/partagee.webp">' },
            ]);

        await purgeGuildById("cfg-1", { now: NOW });

        expect(deleteStoredFile).toHaveBeenCalledTimes(1);
        expect(deleteStoredFile).toHaveBeenCalledWith("/uploads/docs/guilde-a.webp");
    });

    it("un échec du stockage est alerté à God mais la purge reste acquise", async () => {
        (purgeGuildStorage as any).mockResolvedValueOnce({
            ok: false,
            directoriesDeleted: 0,
            filesDeleted: 0,
            bytesFreed: 0,
            failed: 1,
            skipped: 0,
        });

        const result = await purgeGuildById("cfg-1", { now: NOW });

        expect(result.purged).toBe(true);
        expect(notifyGod).toHaveBeenCalledWith(
            expect.objectContaining({
                title: expect.stringContaining("incomplète"),
                metadata: expect.objectContaining({ storageFailed: 1 }),
            }),
        );
    });

    it("un échec de table ou de tickets n'annule pas la purge et alerte God", async () => {
        mockDb.dreamRun.deleteMany.mockRejectedValue(new Error("table absente"));
        mockDb.supportTicket.deleteMany.mockRejectedValue(new Error("ticket lock"));

        const result = await purgeGuildById("cfg-1", { now: NOW });

        expect(result.purged).toBe(true);
        expect(mockDb.raidLiveSession.deleteMany).toHaveBeenCalledTimes(1);
        expect(notifyGod).toHaveBeenCalledWith(
            expect.objectContaining({
                metadata: expect.objectContaining({ orphanFailed: 1, ticketsFailed: true }),
            }),
        );
    });
});
