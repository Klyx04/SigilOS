/**
 * Lot 2 — routes machine d'ingestion des snapshots client.
 * Secret dédié, rate-limit, corps borné, validation Zod, délégation au store.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { isPublicApiRoute } from "@/lib/public-api-routes";

const SNAPSHOT_ID = "snap_abc123";
const SECRET = "0123456789abcdef0123456789abcdef";

const mockInit = vi.fn();
const mockRecordDataset = vi.fn();
const mockRecordChanges = vi.fn();
const mockComplete = vi.fn();
const mockEnqueue = vi.fn();
const mockRateLimit = vi.fn();

vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: (...args: unknown[]) => mockRateLimit(...args) }));
vi.mock("@/lib/queue/game-data-queue", () => ({
    enqueueClientSnapshotProcessing: (...args: unknown[]) => mockEnqueue(...args),
}));
vi.mock("@/server/game-data-snapshots", async () => {
    const actual = await vi.importActual<typeof import("@/server/game-data-snapshots")>("@/server/game-data-snapshots");
    return {
        sha256Hex: actual.sha256Hex,
        initClientSnapshot: (...args: unknown[]) => mockInit(...args),
        recordClientSnapshotDataset: (...args: unknown[]) => mockRecordDataset(...args),
        recordClientSnapshotChanges: (...args: unknown[]) => mockRecordChanges(...args),
        completeClientSnapshot: (...args: unknown[]) => mockComplete(...args),
    };
});

import { POST as initRoute } from "@/app/api/game-data/ingest/snapshots/route";
import { PUT as datasetRoute } from "@/app/api/game-data/ingest/snapshots/[id]/datasets/[name]/route";
import { PUT as changesRoute } from "@/app/api/game-data/ingest/snapshots/[id]/changes/route";
import { POST as completeRoute } from "@/app/api/game-data/ingest/snapshots/[id]/complete/route";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

function validManifest() {
    return {
        transport_schema: 1,
        created_at: "2026-12-23T12:00:00Z",
        tool: { name: "client-siphon", version: "0.3.0" },
        client: {
            version: "3.8.8.17",
            build_date: null,
            config_url: null,
            environment: "release",
            unity_version: "6000.3.16f1",
        },
        snapshot_schema: 1,
        snapshot_sha256: SHA_A,
        generated_at: "2026-12-23T12:00:00Z",
        datasets: [
            {
                name: "items",
                key: "id",
                schema_version: 1,
                count: 10,
                sha256: SHA_A,
                content_sha256: SHA_A,
                gzip_sha256: SHA_B,
                gzip_bytes: 1024,
                ndjson_bytes: 2048,
            },
        ],
        diff: null,
        changes: null,
    };
}

function post(url: string, body: BodyInit, headers: Record<string, string> = {}) {
    return new NextRequest(`http://localhost${url}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body,
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    process.env.GAME_DATA_INGEST_SECRET = SECRET;
    mockRateLimit.mockResolvedValue({ success: true, remaining: 100, reset: Date.now() + 60_000 });
    mockInit.mockResolvedValue({ snapshotId: SNAPSHOT_ID, status: "receiving", missing: ["items"], changesMissing: false });
    mockRecordDataset.mockResolvedValue({ ok: true });
    mockRecordChanges.mockResolvedValue({ ok: true });
    mockComplete.mockResolvedValue({
        ok: true,
        status: "complete",
        snapshotId: SNAPSHOT_ID,
        alreadyComplete: false,
        needsProcessing: true,
        clientVersion: "3.8.8.17",
        hasChanges: true,
        anomaly: false,
    });
    mockEnqueue.mockResolvedValue({ jobId: "game-data-client-snapshot-snap_abc123", outcome: "queued" });
});

afterEach(() => {
    delete process.env.GAME_DATA_INGEST_SECRET;
});

describe("proxy — allowlist publique", () => {
    it("laisse passer les routes machine d'ingestion (secret dédié vérifié dans chaque route)", () => {
        expect(isPublicApiRoute("POST", "/api/game-data/ingest/snapshots")).toBe(true);
        expect(isPublicApiRoute("PUT", "/api/game-data/ingest/snapshots/snap_1/datasets/items")).toBe(true);
        expect(isPublicApiRoute("GET", "/api/game-data/ingest/snapshots")).toBe(false);
        const proxy = readFileSync("src/proxy.ts", "utf8");
        expect(proxy).toContain("isPublicApiRoute(req.method, nextUrl.pathname)");
    });

    it("le proxy /api/storage ne sert jamais private_uploads/game-data", () => {
        const storageRoute = readFileSync("src/app/api/storage/[...path]/route.ts", "utf8");
        expect(storageRoute).toContain('path[0] === "game-data"');
    });
});

describe("POST /api/game-data/ingest/snapshots", () => {
    it("refuse sans secret (401) et ne touche pas au store", async () => {
        const res = await initRoute(post("/api/game-data/ingest/snapshots", JSON.stringify(validManifest())));
        expect(res.status).toBe(401);
        expect(mockInit).not.toHaveBeenCalled();
    });

    it("refuse un mauvais secret (401)", async () => {
        const res = await initRoute(
            post("/api/game-data/ingest/snapshots", JSON.stringify(validManifest()), {
                "x-game-data-secret": "mauvais-secret-de-meme-longueur!!",
            }),
        );
        expect(res.status).toBe(401);
    });

    it("accepte un manifeste valide et renvoie missing + snapshotId", async () => {
        const res = await initRoute(
            post("/api/game-data/ingest/snapshots", JSON.stringify(validManifest()), {
                "x-game-data-secret": SECRET,
            }),
        );
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body).toMatchObject({ snapshotId: SNAPSHOT_ID, status: "receiving", missing: ["items"] });
        expect(mockInit).toHaveBeenCalledTimes(1);
        expect(mockInit.mock.calls[0][0].client.version).toBe("3.8.8.17");
    });

    it("refuse un manifeste invalide (400) sans appeler le store", async () => {
        const bad = { ...validManifest(), snapshot_sha256: "nope" };
        const res = await initRoute(
            post("/api/game-data/ingest/snapshots", JSON.stringify(bad), { "x-game-data-secret": SECRET }),
        );
        expect(res.status).toBe(400);
        expect(mockInit).not.toHaveBeenCalled();
    });

    it("refuse un JSON illisible (400)", async () => {
        const res = await initRoute(
            post("/api/game-data/ingest/snapshots", "{not-json", { "x-game-data-secret": SECRET }),
        );
        expect(res.status).toBe(400);
    });

    it("refuse un corps trop gros (413)", async () => {
        const res = await initRoute(
            post("/api/game-data/ingest/snapshots", "x".repeat(260 * 1024), {
                "x-game-data-secret": SECRET,
            }),
        );
        expect(res.status).toBe(413);
        expect(mockInit).not.toHaveBeenCalled();
    });

    it("renvoie 429 propre quand le rate-limit est dépassé", async () => {
        mockRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() + 5_000 });
        const res = await initRoute(
            post("/api/game-data/ingest/snapshots", JSON.stringify(validManifest()), {
                "x-game-data-secret": SECRET,
            }),
        );
        expect(res.status).toBe(429);
        expect(res.headers.get("retry-after")).toBeTruthy();
    });
});

describe("PUT /api/game-data/ingest/snapshots/[id]/datasets/[name]", () => {
    const ctx = (name: string) => ({ params: Promise.resolve({ id: SNAPSHOT_ID, name }) });
    const body = Buffer.from("gz-bytes");

    function put(path: string, headers: Record<string, string> = {}) {
        return new NextRequest(`http://localhost${path}`, {
            method: "PUT",
            headers: { "content-type": "application/gzip", "x-game-data-secret": SECRET, ...headers },
            body,
        });
    }

    it("refuse un dataset hors allowlist (400)", async () => {
        const res = await datasetRoute(put("/api/game-data/ingest/snapshots/x/datasets/dropped_dataset"), ctx("dropped_dataset"));
        expect(res.status).toBe(400);
        expect(mockRecordDataset).not.toHaveBeenCalled();
    });

    it("refuse un identifiant de snapshot invalide (400)", async () => {
        const res = await datasetRoute(
            put("/api/game-data/ingest/snapshots/../evil/datasets/items"),
            { params: Promise.resolve({ id: "../evil", name: "items" }) },
        );
        expect(res.status).toBe(400);
    });

    it("propage le refus de hash du store (400)", async () => {
        mockRecordDataset.mockResolvedValue({ ok: false, status: 400, error: "Hash ou taille du dataset invalide" });
        const res = await datasetRoute(put("/api/game-data/ingest/snapshots/x/datasets/items"), ctx("items"));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toContain("Hash");
    });

    it("refuse un x-content-sha256 déclaré différent du corps (400) avant le store", async () => {
        const res = await datasetRoute(
            put("/api/game-data/ingest/snapshots/x/datasets/items", { "x-content-sha256": "f".repeat(64) }),
            ctx("items"),
        );
        expect(res.status).toBe(400);
        expect(mockRecordDataset).not.toHaveBeenCalled();
    });

    it("accepte un dataset valide (200)", async () => {
        const res = await datasetRoute(put("/api/game-data/ingest/snapshots/x/datasets/items"), ctx("items"));
        expect(res.status).toBe(200);
        expect(mockRecordDataset).toHaveBeenCalledWith(SNAPSHOT_ID, "items", body);
    });

    it("refuse un corps de dataset > 4 Mo (413)", async () => {
        const big = Buffer.alloc(4 * 1024 * 1024 + 16, 1);
        const req = new NextRequest("http://localhost/api/game-data/ingest/snapshots/x/datasets/items", {
            method: "PUT",
            headers: { "content-type": "application/gzip", "x-game-data-secret": SECRET },
            body: big,
        });
        const res = await datasetRoute(req, ctx("items"));
        expect(res.status).toBe(413);
        expect(mockRecordDataset).not.toHaveBeenCalled();
    });
});

describe("PUT /api/game-data/ingest/snapshots/[id]/changes", () => {
    it("accepte le journal gzippé (200)", async () => {
        const body = Buffer.from("changes-gz");
        const req = new NextRequest("http://localhost/api/game-data/ingest/snapshots/x/changes", {
            method: "PUT",
            headers: { "content-type": "application/gzip", "x-game-data-secret": SECRET },
            body,
        });
        const res = await changesRoute(req, { params: Promise.resolve({ id: SNAPSHOT_ID }) });
        expect(res.status).toBe(200);
        expect(mockRecordChanges).toHaveBeenCalledWith(SNAPSHOT_ID, body);
    });

    it("refuse un x-content-sha256 déclaré différent du corps (400) avant le store", async () => {
        const req = new NextRequest("http://localhost/api/game-data/ingest/snapshots/x/changes", {
            method: "PUT",
            headers: {
                "content-type": "application/gzip",
                "x-game-data-secret": SECRET,
                "x-content-sha256": "f".repeat(64),
            },
            body: Buffer.from("changes-gz"),
        });
        const res = await changesRoute(req, { params: Promise.resolve({ id: SNAPSHOT_ID }) });
        expect(res.status).toBe(400);
        expect(mockRecordChanges).not.toHaveBeenCalled();
    });

    it("refuse un journal > 4 Mo (413)", async () => {
        const req = new NextRequest("http://localhost/api/game-data/ingest/snapshots/x/changes", {
            method: "PUT",
            headers: { "content-type": "application/gzip", "x-game-data-secret": SECRET },
            body: Buffer.alloc(4 * 1024 * 1024 + 16, 1),
        });
        const res = await changesRoute(req, { params: Promise.resolve({ id: SNAPSHOT_ID }) });
        expect(res.status).toBe(413);
        expect(mockRecordChanges).not.toHaveBeenCalled();
    });
});

describe("POST /api/game-data/ingest/snapshots/[id]/complete", () => {
    const ctx = { params: Promise.resolve({ id: SNAPSHOT_ID }) };
    function completeReq() {
        return new NextRequest("http://localhost/api/game-data/ingest/snapshots/x/complete", {
            method: "POST",
            headers: { "x-game-data-secret": SECRET },
        });
    }

    it("renvoie 409 avec missing[] si le snapshot est incomplet", async () => {
        mockComplete.mockResolvedValue({
            ok: false,
            status: 409,
            error: "Snapshot incomplet",
            missing: ["items"],
            changesMissing: true,
        });
        const res = await completeRoute(completeReq(), ctx);
        expect(res.status).toBe(409);
        const body = await res.json();
        expect(body).toMatchObject({ error: "Snapshot incomplet", missing: ["items"], changesMissing: true });
        expect(mockEnqueue).not.toHaveBeenCalled();
    });

    it("clôture, met le traitement en file et renvoie le jobId", async () => {
        const res = await completeRoute(completeReq(), ctx);
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
            status: "complete",
            snapshotId: SNAPSHOT_ID,
            queue: "queued",
            jobId: "game-data-client-snapshot-snap_abc123",
        });
        expect(mockEnqueue).toHaveBeenCalledWith(SNAPSHOT_ID);
    });

    it("ne remet rien en file si le traitement a déjà eu lieu", async () => {
        mockComplete.mockResolvedValue({
            ok: true,
            status: "complete",
            snapshotId: SNAPSHOT_ID,
            alreadyComplete: true,
            needsProcessing: false,
            clientVersion: "3.8.8.17",
            hasChanges: false,
            anomaly: false,
        });
        const res = await completeRoute(completeReq(), ctx);
        expect(res.status).toBe(200);
        expect((await res.json()).queue).toBe("skipped");
        expect(mockEnqueue).not.toHaveBeenCalled();
    });

    it("signale la file indisponible sans faire échouer la clôture", async () => {
        mockEnqueue.mockResolvedValue({ jobId: null, outcome: "unavailable" });
        const res = await completeRoute(completeReq(), ctx);
        expect(res.status).toBe(200);
        expect((await res.json()).queue).toBe("unavailable");
    });

    it("refuse sans secret (401)", async () => {
        const req = new NextRequest("http://localhost/api/game-data/ingest/snapshots/x/complete", {
            method: "POST",
        });
        const res = await completeRoute(req, ctx);
        expect(res.status).toBe(401);
        expect(mockComplete).not.toHaveBeenCalled();
    });
});
