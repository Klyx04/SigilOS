/**
 * Lot 2 bis — route machine `POST /api/game-data/ingest/audit` : secret dédié, rate-limit,
 * lecture seule (écriture du rapport JSON uniquement), réponse résumée bornée.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const SECRET = "0123456789abcdef0123456789abcdef";

const { mockRateLimit, mockRunAudit, mockWriteReport } = vi.hoisted(() => ({
    mockRateLimit: vi.fn(),
    mockRunAudit: vi.fn(),
    mockWriteReport: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: (...args: unknown[]) => mockRateLimit(...args) }));
vi.mock("@/server/game-data-audit", () => ({
    runGameDataAudit: (...args: unknown[]) => mockRunAudit(...args),
    writeGameDataAuditReport: (...args: unknown[]) => mockWriteReport(...args),
}));

import { POST as auditRoute } from "@/app/api/game-data/ingest/audit/route";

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
    families: [
        {
            dataset: "items",
            label: "Objets & ressources",
            table: "GameItem",
            snapshotCount: 10,
            databaseCount: 12,
            snapshotFreshness: "2026-12-23T12:00:00Z",
            databaseFreshness: "2026-10-26T10:00:00.000Z",
            missingInDb: 1,
            missingSample: [],
            orphanInDb: 2,
            orphanSample: [],
            divergent: 1,
            divergentSample: [],
        },
    ],
    summary: { missingInDb: 1, orphanInDb: 2, divergent: 1 },
};

function post(headers: Record<string, string> = {}) {
    return new NextRequest("http://localhost/api/game-data/ingest/audit", {
        method: "POST",
        headers,
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    process.env.GAME_DATA_INGEST_SECRET = SECRET;
    mockRateLimit.mockResolvedValue({ success: true, remaining: 3, reset: Date.now() + 60_000 });
    mockRunAudit.mockResolvedValue(REPORT);
    mockWriteReport.mockResolvedValue(undefined);
});

afterEach(() => {
    delete process.env.GAME_DATA_INGEST_SECRET;
});

describe("POST /api/game-data/ingest/audit", () => {
    it("refuse sans secret ou avec un mauvais secret (401) sans lancer l'audit", async () => {
        const without = await auditRoute(post());
        expect(without.status).toBe(401);
        const wrongSameLength = await auditRoute(post({ "x-game-data-secret": "f".repeat(SECRET.length) }));
        expect(wrongSameLength.status).toBe(401);
        const wrongLength = await auditRoute(post({ "x-game-data-secret": "abc" }));
        expect(wrongLength.status).toBe(401);
        expect(mockRateLimit).not.toHaveBeenCalled();
        expect(mockRunAudit).not.toHaveBeenCalled();
        expect(mockWriteReport).not.toHaveBeenCalled();
    });

    it("refuse au-delà du quota (429 + Retry-After numérique)", async () => {
        mockRateLimit.mockResolvedValueOnce({ success: false, remaining: 0, reset: Date.now() + 30_000 });
        const res = await auditRoute(post({ "x-game-data-secret": SECRET }));
        expect(res.status).toBe(429);
        const retryAfter = Number(res.headers.get("Retry-After"));
        expect(Number.isFinite(retryAfter) && retryAfter >= 1).toBe(true);
        expect(mockRunAudit).not.toHaveBeenCalled();
        expect(mockRateLimit).toHaveBeenCalledWith("game-data-ingest:audit", 4, 60_000);
    });

    it("exécute l'audit, écrit le rapport JSON et renvoie le résumé", async () => {
        const res = await auditRoute(post({ "x-game-data-secret": SECRET }));
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json).toEqual({
            ok: true,
            snapshot: REPORT.snapshot,
            summary: REPORT.summary,
            families: [
                {
                    dataset: "items",
                    table: "GameItem",
                    label: "Objets & ressources",
                    snapshotCount: 10,
                    databaseCount: 12,
                    missingInDb: 1,
                    orphanInDb: 2,
                    divergent: 1,
                },
            ],
        });
        expect(mockWriteReport).toHaveBeenCalledWith(REPORT);
    });

    it("répond 500 borné si l'audit échoue", async () => {
        mockRunAudit.mockRejectedValueOnce(new Error("Aucun snapshot COMPLETE"));
        const res = await auditRoute(post({ "x-game-data-secret": SECRET }));
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: "Audit impossible" });
        expect(mockWriteReport).not.toHaveBeenCalled();
    });

    it("répond 409 si un audit est déjà en cours", async () => {
        const busy = Object.assign(new Error("Audit déjà en cours"), { name: "GameDataAuditBusyError" });
        mockRunAudit.mockRejectedValueOnce(busy);
        const res = await auditRoute(post({ "x-game-data-secret": SECRET }));
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({ error: "Audit déjà en cours" });
        expect(mockWriteReport).not.toHaveBeenCalled();
    });
});
