/**
 * Lot 2 bis — réconciliation automatique bêta après clôture d'un snapshot stable :
 * garde bêta uniquement (jamais prod), stable sans anomalie avec changements, exécution
 * des passes A/B/C en apply, audit de contrôle, notifications God (succès/partiel/échec).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRunReconcile, mockRunAudit, mockWriteAudit, mockNotifyGod, mockLogger } = vi.hoisted(() => ({
    mockRunReconcile: vi.fn(),
    mockRunAudit: vi.fn(),
    mockWriteAudit: vi.fn(),
    mockNotifyGod: vi.fn(),
    mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ db: {} }));
vi.mock("@/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/server/god-notifications", () => ({
    notifyGod: (...args: unknown[]) => mockNotifyGod(...args),
}));
vi.mock("@/server/game-data-reconcile", () => ({
    runGameDataReconciliation: (...args: unknown[]) => mockRunReconcile(...args),
}));
vi.mock("@/server/game-data-audit", () => ({
    runGameDataAudit: (...args: unknown[]) => mockRunAudit(...args),
    writeGameDataAuditReport: (...args: unknown[]) => mockWriteAudit(...args),
}));

import {
    decideAutoReconcile,
    isBetaRuntime,
    maybeAutoReconcileClientSnapshot,
} from "@/server/game-data-auto-reconcile";

const SNAPSHOT = {
    id: "snap_stable",
    clientVersion: "3.8.4.10",
    environment: "release",
    anomaly: false,
    hasChanges: true,
};

const REPORT = {
    snapshot: {
        id: "snap_stable",
        clientVersion: "3.8.4.10",
        environment: "release",
        snapshotSha256: "a".repeat(64),
    },
    runId: "game-data-reconcile:auto:snap_stable:all:2026-12-24T00:00:00.000Z",
    apply: true,
    passes: [
        { pass: "a" as const, created: 1, updated: 0, skipped: 0, ignoredEffects: 0 },
        { pass: "b" as const, created: 2, updated: 1, skipped: 0, ignoredEffects: 0 },
        { pass: "c" as const, created: 3, updated: 2, skipped: 0, ignoredEffects: 0 },
    ],
    totals: { created: 6, updated: 3, skipped: 0 },
};

const AUDIT = {
    schema: 1 as const,
    generatedAt: "2026-12-24T00:01:00.000Z",
    snapshot: {
        id: "snap_stable",
        clientVersion: "3.8.4.10",
        environment: "release",
        snapshotSha256: "a".repeat(64),
        completedAt: "2026-12-24T00:00:00.000Z",
    },
    families: [],
    summary: { missingInDb: 3, orphanInDb: 4, divergent: 1 },
};

const BETA_ENV = { NEXT_PUBLIC_APP_URL: "https://beta.sigilos.fr" } as unknown as NodeJS.ProcessEnv;
const PROD_ENV = { NEXT_PUBLIC_APP_URL: "https://sigilos.fr" } as unknown as NodeJS.ProcessEnv;

beforeEach(() => {
    vi.clearAllMocks();
    mockRunReconcile.mockResolvedValue(REPORT);
    mockRunAudit.mockResolvedValue(AUDIT);
    mockWriteAudit.mockResolvedValue(undefined);
    mockNotifyGod.mockResolvedValue({ success: true });
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("decideAutoReconcile / isBetaRuntime", () => {
    it("détecte la bêta (URL, domaine ou Sentry), jamais la prod", () => {
        expect(isBetaRuntime(BETA_ENV)).toBe(true);
        expect(isBetaRuntime({ DOMAIN_NAME: "beta.sigilos.fr" } as unknown as NodeJS.ProcessEnv)).toBe(true);
        expect(isBetaRuntime({ SENTRY_ENVIRONMENT: "beta" } as unknown as NodeJS.ProcessEnv)).toBe(true);
        expect(isBetaRuntime(PROD_ENV)).toBe(false);
        expect(isBetaRuntime({} as unknown as NodeJS.ProcessEnv)).toBe(false);
    });

    it("n'autorise que la bêta, un snapshot stable sans anomalie avec changements", () => {
        expect(decideAutoReconcile(SNAPSHOT, BETA_ENV)).toEqual({ run: true });
        expect(decideAutoReconcile(SNAPSHOT, PROD_ENV)).toEqual({ run: false, reason: "prod" });
        expect(decideAutoReconcile(SNAPSHOT, { ...BETA_ENV, GAME_DATA_AUTO_RECONCILE: "off" })).toEqual({
            run: false,
            reason: "disabled",
        });
        expect(decideAutoReconcile({ ...SNAPSHOT, environment: "beta" }, BETA_ENV)).toEqual({
            run: false,
            reason: "beta-preview",
        });
        expect(decideAutoReconcile({ ...SNAPSHOT, anomaly: true }, BETA_ENV)).toEqual({
            run: false,
            reason: "anomaly",
        });
        expect(decideAutoReconcile({ ...SNAPSHOT, hasChanges: false }, BETA_ENV)).toEqual({
            run: false,
            reason: "no-changes",
        });
    });
});

describe("maybeAutoReconcileClientSnapshot", () => {
    it("ne fait rien en prod ou sur un snapshot ignoré", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://sigilos.fr");
        const result = await maybeAutoReconcileClientSnapshot(SNAPSHOT);
        expect(result).toEqual({ status: "skipped", reason: "prod" });
        expect(mockRunReconcile).not.toHaveBeenCalled();
        expect(mockNotifyGod).not.toHaveBeenCalled();
    });

    it("applique les passes A/B/C, rafraîchit l'audit et alerte God en succès", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        const result = await maybeAutoReconcileClientSnapshot(SNAPSHOT);
        expect(result).toEqual({ status: "applied", report: REPORT, auditSummary: AUDIT.summary });
        expect(mockRunReconcile).toHaveBeenCalledWith(
            expect.objectContaining({
                pass: "all",
                apply: true,
                runIdPrefix: "game-data-reconcile:auto:snap_stable",
            }),
        );
        expect(mockRunAudit).toHaveBeenCalledTimes(1);
        expect(mockWriteAudit).toHaveBeenCalledWith(AUDIT);
        expect(mockNotifyGod).toHaveBeenCalledWith(
            expect.objectContaining({
                title: "🔄 Réconciliation auto bêta — snapshot 3.8.4.10",
                type: "SYSTEM",
                success: true,
            }),
        );
    });

    it("alerte en partiel si des refus sont remontés", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        mockRunReconcile.mockResolvedValueOnce({
            ...REPORT,
            totals: { created: 6, updated: 3, skipped: 2 },
        });
        const result = await maybeAutoReconcileClientSnapshot(SNAPSHOT);
        expect(result.status).toBe("applied");
        expect(mockNotifyGod).toHaveBeenCalledWith(
            expect.objectContaining({
                title: "⚠️ Réconciliation auto bêta partielle — snapshot 3.8.4.10",
                success: false,
            }),
        );
    });

    it("alerte God si le verrou est occupé ou si la réconciliation échoue, sans lever", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        const busy = Object.assign(new Error("busy"), { name: "GameDataReconcileBusyError" });
        mockRunReconcile.mockRejectedValueOnce(busy);
        const resultBusy = await maybeAutoReconcileClientSnapshot(SNAPSHOT);
        expect(resultBusy).toEqual({ status: "failed", reason: "busy" });
        expect(mockNotifyGod).toHaveBeenCalledWith(
            expect.objectContaining({ title: expect.stringContaining("sautée"), success: false }),
        );

        mockRunReconcile.mockRejectedValueOnce(new Error("dataset absent: /app/private_uploads/x"));
        const resultError = await maybeAutoReconcileClientSnapshot(SNAPSHOT);
        expect(resultError).toEqual({ status: "failed", reason: "error" });
        expect(mockNotifyGod).toHaveBeenLastCalledWith(
            expect.objectContaining({ title: expect.stringContaining("en échec"), success: false }),
        );
        // Le message God ne relaie pas de chemin interne.
        const payload = JSON.stringify(mockNotifyGod.mock.calls.at(-1)?.[0]);
        expect(payload).not.toContain("/app/private_uploads");
        expect(mockLogger.error).toHaveBeenCalled();
    });

    it("reste en succès si l'audit de contrôle échoue (simple avertissement)", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        mockRunAudit.mockRejectedValueOnce(new Error("audit down"));
        const result = await maybeAutoReconcileClientSnapshot(SNAPSHOT);
        expect(result.status).toBe("applied");
        expect(result.auditSummary).toBeNull();
        expect(mockNotifyGod).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining("Audit de contrôle non rafraîchi"),
                success: true,
            }),
        );
    });
});
