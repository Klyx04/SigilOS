/**
 * Phase 5.1b — Le cron ne re-fetch que les fiches manquantes/périmées.
 * Frais < 24 h → skippedFresh, zéro appel réseau pour eux. Le bouton God
 * par ligne (forceRefresh direct) n'est pas concerné.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockDungeonFindMany = vi.fn();
const mockMonsterStatFindMany = vi.fn();
const mockTitanFindMany = vi.fn();
vi.mock("@/lib/prisma", () => ({
    db: {
        dungeon: { findMany: (...args: any[]) => mockDungeonFindMany(...args) },
        monsterStat: { findMany: (...args: any[]) => mockMonsterStatFindMany(...args) },
        titan: { findMany: (...args: any[]) => mockTitanFindMany(...args) },
    },
}));

const mockGetDungeons = vi.fn();
const mockGetMonsterStats = vi.fn();
vi.mock("@/server/actions/game-data-actions", () => ({
    getDungeonsWithAchievements: (...args: any[]) => mockGetDungeons(...args),
    getMonsterStats: (...args: any[]) => mockGetMonsterStats(...args),
}));

const mockGetBossSpells = vi.fn();
vi.mock("@/server/actions/dofensive-actions", () => ({
    getBossDofensiveSpells: (...args: any[]) => mockGetBossSpells(...args),
}));

const mockPersist = vi.fn();
const mockAudit = vi.fn();
vi.mock("@/lib/dofensive-sync", () => ({
    persistMonsterStat: (...args: any[]) => mockPersist(...args),
    createSystemAuditLog: (...args: any[]) => mockAudit(...args),
}));

const mockSiphonImage = vi.fn();
vi.mock("@/lib/dofus-asset-siphon", () => ({
    siphonAndCompressImage: (...args: any[]) => mockSiphonImage(...args),
}));

vi.mock("@/lib/dungeon-monsters-siphon", () => ({
    siphonDungeonMonstersDataset: vi.fn().mockResolvedValue({ totalDungeons: 2, totalMonsters: 2 }),
}));

// Phase 3 du cron : le siphon des boss d'ANOMALIE (DofusDB race 191 + Dofensive) est
// mocké ici — ce fichier teste uniquement la règle « frais < 24 h ignorés » des fiches
// de donjon, et le siphon d'anomalie ne doit donc effectuer AUCUN appel réseau.
const mockSyncAnomalies = vi.fn();
vi.mock("@/lib/anomaly-boss-siphon", () => ({
    syncAnomalyBosses: (...args: any[]) => mockSyncAnomalies(...args),
}));

// Phase 4 du cron : le siphon des AVIS DE RECHERCHE (DofusDB `monster-races` + Dofensive)
// est mocké pour la même raison — aucun appel réseau, aucune écriture `Bounty`.
const mockSyncBounties = vi.fn();
vi.mock("@/lib/bounty-siphon", () => ({
    syncBounties: (...args: any[]) => mockSyncBounties(...args),
}));

vi.mock("@/server/actions/super-admin-actions", () => ({
    isSuperAdmin: vi.fn().mockResolvedValue(true),
    canAccessBrick: vi.fn().mockResolvedValue(true),
}));

const mockNotifyGod = vi.fn();
vi.mock("@/server/god-notifications", () => ({
    notifyGod: (...args: any[]) => mockNotifyGod(...args),
}));

const mockRecord = vi.fn();
vi.mock("@/lib/cron-telemetry", () => ({
    recordCronExecution: (...args: any[]) => mockRecord(...args),
}));

vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { GET } from "@/app/api/cron/sync-monster-stats/route";

const H = 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString();

function authedReq() {
    return new Request("http://localhost:3000/api/cron/sync-monster-stats", {
        headers: { "x-cron-secret": "test-cron-secret" },
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";
    mockNotifyGod.mockResolvedValue({ success: true });
    mockRecord.mockResolvedValue(true);
    mockPersist.mockResolvedValue(undefined);
    mockAudit.mockResolvedValue(undefined);
    mockGetBossSpells.mockResolvedValue({ success: false });
    mockSiphonImage.mockResolvedValue({ success: true });
    mockTitanFindMany.mockResolvedValue([]);
    mockSyncAnomalies.mockResolvedValue({
        synced: 0,
        unchanged: 0,
        errors: [],
        imagesSiphoned: 0,
        guardians: [],
        companions: [],
    });
    mockSyncBounties.mockResolvedValue({
        synced: 0,
        unchanged: 0,
        errors: [],
        imagesSiphoned: 0,
        unproven: 0,
        nonBounty: 0,
        nonBountyRemoved: 0,
        perRace: {},
        defaultMap: 0,
        entries: [],
    });
    vi.unstubAllGlobals();
});

afterEach(() => {
    delete process.env.CRON_SECRET;
});

describe("GET /api/cron/sync-monster-stats — skip frais", () => {
    function mockBosses() {
        mockGetDungeons.mockResolvedValue({
            success: true,
            data: [
                { bossName: "Frais", name: "Donjon Frais" },
                { bossName: "Vieux", name: "Donjon Vieux" },
            ],
        });
        const now = Date.now();
        mockMonsterStatFindMany.mockResolvedValue([
            { monsterName: "frais", monsterId: 1, lastSyncedAt: iso(now - H), stats: { drops: [{ id: 1 }] } },
            { monsterName: "vieux", monsterId: 2, lastSyncedAt: iso(now - 30 * H), stats: { drops: [{ id: 2 }] } },
        ]);
        mockGetMonsterStats.mockResolvedValue({
            success: true,
            data: { id: 999, name: "Vieux", imageUrl: "https://api.dofusdb.fr/img/monsters/999.png" },
        });
    }

    it("frais < 24 h ignoré : zéro fetch pour lui, skippedFresh compté", async () => {
        mockBosses();
        const res = await GET(authedReq());
        const data = await res.json();

        expect(res.status).toBe(200);
        expect(data.synced).toBe(1);
        expect(data.skippedFresh).toBe(1);
        expect(mockGetMonsterStats).toHaveBeenCalledTimes(1);
        expect(mockGetMonsterStats.mock.calls[0][0]).toBe("Vieux");
        expect(mockSiphonImage).toHaveBeenCalledTimes(1);
        expect(mockRecord).toHaveBeenCalledWith(
            "sync_monster_stats",
            expect.objectContaining({ success: true })
        );
        const summary = mockRecord.mock.calls[0][1].summary as string;
        expect(summary).toContain("frais ignorés");
    });

    it("rien de frais → tout est re-fetch comme avant", async () => {
        mockGetDungeons.mockResolvedValue({
            success: true,
            data: [{ bossName: "Vieux", name: "Donjon Vieux" }],
        });
        mockMonsterStatFindMany.mockResolvedValue([]);
        mockGetMonsterStats.mockResolvedValue({ success: true, data: { id: 1, name: "Vieux" } });

        const res = await GET(authedReq());
        const data = await res.json();

        expect(data.synced).toBe(1);
        expect(data.skippedFresh).toBe(0);
    });

    it("régime établi (tout frais, rien à écrire, 0 erreur) : AUCUNE notification God", async () => {
        mockGetDungeons.mockResolvedValue({
            success: true,
            data: [{ bossName: "Frais", name: "Donjon Frais" }],
        });
        const now = Date.now();
        mockMonsterStatFindMany.mockResolvedValue([
            { monsterName: "frais", monsterId: 1, lastSyncedAt: iso(now - H), stats: { drops: [{ id: 1 }] } },
        ]);

        const res = await GET(authedReq());
        const data = await res.json();

        expect(res.status).toBe(200);
        expect(data.synced).toBe(0);
        expect(data.skippedFresh).toBe(1);
        expect(mockNotifyGod).not.toHaveBeenCalled();
        expect(mockRecord).toHaveBeenCalledTimes(1);
    });

    it("image déjà en cache (`skipped`) : pas comptée comme « téléchargée », pas de notif pour rien", async () => {
        mockGetDungeons.mockResolvedValue({
            success: true,
            data: [{ bossName: "Vieux", name: "Donjon Vieux" }],
        });
        mockMonsterStatFindMany.mockResolvedValue([]);
        mockGetMonsterStats.mockResolvedValue({
            success: true,
            data: { id: 999, name: "Vieux", imageUrl: "https://api.dofusdb.fr/img/monsters/999.png" },
        });
        mockSiphonImage.mockResolvedValue({ success: true, skipped: true, localUrl: "/uploads/assets-dofus/monsters/999.webp" });

        const res = await GET(authedReq());
        const data = await res.json();

        expect(data.synced).toBe(1);
        expect(mockNotifyGod).toHaveBeenCalledTimes(1);
        const notif = mockNotifyGod.mock.calls[0][0];
        expect(notif.metadata.imagesSiphoned).toBe(0);
        expect((notif.fields ?? []).some((f: any) => f.name === "Images téléchargées")).toBe(false);
        const details = mockRecord.mock.calls[0][1].details;
        expect(details.images).toBe(0);
    });

    it("repli Unity non écrit : compté et expliqué (jamais « synchronisé »)", async () => {
        mockGetDungeons.mockResolvedValue({
            success: true,
            data: [{ bossName: "Vieux", name: "Donjon Vieux" }],
        });
        mockMonsterStatFindMany.mockResolvedValue([]);
        mockGetMonsterStats.mockResolvedValue({ success: true, data: { id: 1, name: "Vieux", source: "unity" } });

        const res = await GET(authedReq());
        const data = await res.json();

        expect(data.synced).toBe(0);
        expect(mockPersist).not.toHaveBeenCalled();
        const details = mockRecord.mock.calls[0][1].details;
        expect(details.skippedUnityWrites).toBe(1);
        expect(details.images).toBe(0);
    });

    it("échec de source (success=false) : compté en erreur et notifié (plus de « 0 erreur » mensonger)", async () => {
        mockGetDungeons.mockResolvedValue({
            success: true,
            data: [{ bossName: "Casse", name: "Donjon Casse" }],
        });
        mockMonsterStatFindMany.mockResolvedValue([]);
        mockGetMonsterStats.mockResolvedValue({ success: false, error: "indisponible" });

        const res = await GET(authedReq());
        const data = await res.json();

        expect(res.status).toBe(200);
        expect(data.synced).toBe(0);
        expect(data.errors).toBe(1);
        expect(mockNotifyGod).toHaveBeenCalledTimes(1);
        const notif = mockNotifyGod.mock.calls[0][0];
        expect(notif.success).toBe(false);
        expect(notif.message).toContain("1 erreur(s)");
        expect(notif.message).toContain("Casse");
    });

    it("source client propriétaire : le cron entier est dormant (zéro accès base, zéro réseau, télémétrie skipped)", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        vi.stubEnv("GAME_DATA_SOURCE_MONSTERS", "client");
        try {
            const res = await GET(authedReq());
            const data = await res.json();

            expect(res.status).toBe(200);
            expect(data).toMatchObject({ success: true, skipped: true, reason: "source-client", synced: 0, errors: 0 });
            expect(mockGetDungeons).not.toHaveBeenCalled();
            expect(mockMonsterStatFindMany).not.toHaveBeenCalled();
            expect(mockGetMonsterStats).not.toHaveBeenCalled();
            expect(mockPersist).not.toHaveBeenCalled();
            expect(mockNotifyGod).not.toHaveBeenCalled();
            expect(mockRecord).toHaveBeenCalledWith(
                "sync_monster_stats",
                expect.objectContaining({
                    success: true,
                    summary: expect.stringContaining("En veille"),
                    details: expect.objectContaining({ skipped: true, reason: "source-client" }),
                }),
            );
        } finally {
            vi.unstubAllEnvs();
        }
    });
});
