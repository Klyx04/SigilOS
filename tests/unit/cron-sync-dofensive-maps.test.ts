/**
 * Cron `/api/cron/sync-dofensive-maps` — notification honnête (20/12/2026).
 *
 * Demande user : « je n'y comprends rien : quel intérêt d'envoyer tous les jours cette notif
 * qui n'a aucune nouveauté ? dofensive ne met pas souvent à jour son site ». Règle :
 * silence total quand 0 carte mise à jour et 0 erreur (le journal garde la trace), alerte
 * verte seulement sur vraie mise à jour, alerte rouge sur erreur.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockSyncDofensiveMaps = vi.fn();
const mockCreateSystemAuditLog = vi.fn();
vi.mock("@/lib/dofensive-sync", () => ({
    syncDofensiveMaps: (...args: any[]) => mockSyncDofensiveMaps(...args),
    createSystemAuditLog: (...args: any[]) => mockCreateSystemAuditLog(...args),
}));

const mockNotifyGod = vi.fn();
vi.mock("@/server/god-notifications", () => ({
    notifyGod: (...args: any[]) => mockNotifyGod(...args),
}));

const mockRecordCronExecution = vi.fn();
vi.mock("@/lib/cron-telemetry", () => ({
    recordCronExecution: (...args: any[]) => mockRecordCronExecution(...args),
}));

vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const mockIsLegacyWriterDormant = vi.fn();
vi.mock("@/lib/game-data-source-mode", () => ({
    isLegacyWriterDormant: (...args: any[]) => mockIsLegacyWriterDormant(...args),
}));

import { GET } from "@/app/api/cron/sync-dofensive-maps/route";

function authedReq() {
    return new Request("http://localhost:3000/api/cron/sync-dofensive-maps", {
        headers: { "x-cron-secret": "test-cron-secret" },
    });
}

const baseResult = {
    synced: 0,
    unchanged: 703,
    skippedFresh: 133,
    syncedMaps: [] as any[],
    dungeonsCount: 133,
    errors: [] as string[],
};

beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";
    mockIsLegacyWriterDormant.mockReturnValue(false);
    mockNotifyGod.mockResolvedValue({ success: true });
    mockRecordCronExecution.mockResolvedValue(true);
    mockCreateSystemAuditLog.mockResolvedValue(undefined);
    mockSyncDofensiveMaps.mockResolvedValue({ ...baseResult });
});

afterEach(() => {
    delete process.env.CRON_SECRET;
});

describe("GET /api/cron/sync-dofensive-maps — notification", () => {
    it("rien de neuf (0 mise à jour, 0 erreur) : AUCUNE notification, télémétrie écrite", async () => {
        const res = await GET(authedReq());
        expect(res.status).toBe(200);
        expect(mockNotifyGod).not.toHaveBeenCalled();
        expect(mockRecordCronExecution).toHaveBeenCalledTimes(1);
        const summary = mockRecordCronExecution.mock.calls[0][1].summary as string;
        expect(summary).toContain("0 maps synchronisées");
        expect(summary).toContain("703 inchangées");
    });

    it("cartes mises à jour : notification verte avec le détail des cartes", async () => {
        mockSyncDofensiveMaps.mockResolvedValue({
            ...baseResult,
            synced: 2,
            unchanged: 701,
            syncedMaps: [
                { mapId: 1, name: "Salle 1", dungeonName: "Donjon A", isBoss: false },
                { mapId: 2, name: "Salle boss", dungeonName: "Donjon A", isBoss: true },
            ],
        });
        const res = await GET(authedReq());
        expect(res.status).toBe(200);
        expect(mockNotifyGod).toHaveBeenCalledTimes(1);
        const payload = mockNotifyGod.mock.calls[0][0];
        expect(payload.success).toBe(true);
        expect(payload.title).toContain("2 carte(s)");
        expect(payload.fields.some((f: any) => String(f.value).includes("Donjon A"))).toBe(true);
    });

    it("erreurs seules : notification rouge (jamais silencieuse)", async () => {
        mockSyncDofensiveMaps.mockResolvedValue({
            ...baseResult,
            errors: ["Dofensive dungeons/preview indisponible"],
        });
        const res = await GET(authedReq());
        expect(res.status).toBe(200);
        expect(mockNotifyGod).toHaveBeenCalledTimes(1);
        const payload = mockNotifyGod.mock.calls[0][0];
        expect(payload.success).toBe(false);
        expect(payload.message).toContain("1 erreur(s)");
    });

    it("cartes au client (bêta) : cron en veille, aucun appel Dofensive ni notification", async () => {
        mockIsLegacyWriterDormant.mockImplementation((family: string) => family === "maps");
        const res = await GET(authedReq());
        const body = await res.json();
        expect(res.status).toBe(200);
        expect(body).toMatchObject({ success: true, skipped: true, reason: "source-client" });
        expect(mockIsLegacyWriterDormant).toHaveBeenCalledWith("maps");
        expect(mockSyncDofensiveMaps).not.toHaveBeenCalled();
        expect(mockNotifyGod).not.toHaveBeenCalled();
        expect(mockRecordCronExecution).toHaveBeenCalledWith(
            "sync_dofensive_maps",
            expect.objectContaining({ summary: expect.stringContaining("En veille") }),
        );
    });
});
