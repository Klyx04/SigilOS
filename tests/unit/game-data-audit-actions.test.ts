/**
 * Lot 2 bis — actions God de l'audit d'obsolescence : RBAC fail-closed, rate-limit,
 * lecture seule (aucune écriture hors rapport JSON), erreurs bornées.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
    mockIsSuperAdmin,
    mockCanAccessBrick,
    mockAuth,
    mockRateLimit,
    mockRevalidate,
    mockRunAudit,
    mockReadReport,
    mockWriteReport,
    mockLoggerError,
} = vi.hoisted(() => ({
    mockIsSuperAdmin: vi.fn(),
    mockCanAccessBrick: vi.fn(),
    mockAuth: vi.fn(),
    mockRateLimit: vi.fn(),
    mockRevalidate: vi.fn(),
    mockRunAudit: vi.fn(),
    mockReadReport: vi.fn(),
    mockWriteReport: vi.fn(),
    mockLoggerError: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: (...args: unknown[]) => mockAuth(...args) }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: (...args: unknown[]) => mockRateLimit(...args) }));
vi.mock("@/server/actions/super-admin-actions", () => ({
    isSuperAdmin: (...args: unknown[]) => mockIsSuperAdmin(...args),
    canAccessBrick: (...args: unknown[]) => mockCanAccessBrick(...args),
}));
vi.mock("@/server/game-data-audit", () => ({
    runGameDataAudit: (...args: unknown[]) => mockRunAudit(...args),
    readGameDataAuditReport: (...args: unknown[]) => mockReadReport(...args),
    writeGameDataAuditReport: (...args: unknown[]) => mockWriteReport(...args),
}));
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => mockRevalidate(...args) }));
vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: (...args: unknown[]) => mockLoggerError(...args) },
}));

import {
    getGameDataAuditReportAction,
    runGameDataAuditAction,
} from "@/server/actions/game-data-audit-actions";

const REPORT = {
    schema: 1 as const,
    generatedAt: "2026-12-23T19:00:00.000Z",
    snapshot: {
        id: "snap_1",
        clientVersion: "3.8.4.9",
        environment: "release",
        snapshotSha256: "a".repeat(64),
        completedAt: "2026-12-23T12:05:00.000Z",
    },
    families: [],
    summary: { missingInDb: 0, orphanInDb: 0, divergent: 0 },
};

beforeEach(() => {
    vi.clearAllMocks();
    mockIsSuperAdmin.mockResolvedValue(true);
    mockCanAccessBrick.mockResolvedValue(false);
    mockAuth.mockResolvedValue({ user: { id: "admin_1" } });
    mockRateLimit.mockResolvedValue({ success: true, remaining: 3, reset: Date.now() + 60_000 });
    mockRunAudit.mockResolvedValue(REPORT);
    mockReadReport.mockResolvedValue(null);
    mockWriteReport.mockResolvedValue(undefined);
});

describe("getGameDataAuditReportAction", () => {
    it("refuse sans accès game-data (fail-closed)", async () => {
        mockIsSuperAdmin.mockResolvedValue(false);
        const res = await getGameDataAuditReportAction();
        expect(res.success).toBe(false);
        expect(mockReadReport).not.toHaveBeenCalled();
    });

    it("accepte un délégué de la brique game-data", async () => {
        mockIsSuperAdmin.mockResolvedValue(false);
        mockCanAccessBrick.mockResolvedValue(true);
        mockReadReport.mockResolvedValue(REPORT);
        const res = await getGameDataAuditReportAction();
        expect(res).toEqual({ success: true, data: REPORT });
        expect(mockCanAccessBrick).toHaveBeenCalledWith("game-data");
    });
});

describe("runGameDataAuditAction", () => {
    it("refuse sans accès ou sans session", async () => {
        mockIsSuperAdmin.mockResolvedValue(false);
        expect((await runGameDataAuditAction()).success).toBe(false);
        mockIsSuperAdmin.mockResolvedValue(true);
        mockAuth.mockResolvedValue(null);
        expect((await runGameDataAuditAction()).success).toBe(false);
        expect(mockRunAudit).not.toHaveBeenCalled();
    });

    it("rate-limit : refuse au-delà du quota (clé par admin God)", async () => {
        mockRateLimit.mockResolvedValueOnce({ success: false, remaining: 0, reset: Date.now() + 30_000 });
        const res = await runGameDataAuditAction();
        expect(res.success).toBe(false);
        expect(res.error).toContain("Trop d'audits");
        expect(mockRateLimit).toHaveBeenCalledWith("god-game-data-audit:admin_1", 4, 60_000);
        expect(mockRunAudit).not.toHaveBeenCalled();
    });

    it("exécute l'audit, écrit le rapport JSON et revalide God", async () => {
        const res = await runGameDataAuditAction();
        expect(res).toEqual({ success: true, data: REPORT });
        expect(mockRunAudit).toHaveBeenCalledTimes(1);
        expect(mockWriteReport).toHaveBeenCalledWith(REPORT);
        expect(mockRevalidate).toHaveBeenCalledWith("/god");
    });

    it("ne fuit pas le message d'erreur interne si l'audit échoue", async () => {
        mockRunAudit.mockRejectedValueOnce(new Error("Aucun snapshot COMPLETE : envoyer un snapshot d'abord."));
        const res = await runGameDataAuditAction();
        expect(res.success).toBe(false);
        expect(res.error).toBe("Audit impossible");
        expect(res.error).not.toContain("snapshot");
        expect(mockWriteReport).not.toHaveBeenCalled();
        expect(mockLoggerError).toHaveBeenCalled();
    });

    it("signale un audit déjà en cours (verrou) avec un message dédié", async () => {
        const busy = Object.assign(new Error("Audit déjà en cours"), { name: "GameDataAuditBusyError" });
        mockRunAudit.mockRejectedValueOnce(busy);
        const res = await runGameDataAuditAction();
        expect(res.success).toBe(false);
        expect(res.error).toContain("Audit déjà en cours");
        expect(mockWriteReport).not.toHaveBeenCalled();
    });
});
