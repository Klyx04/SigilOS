/**
 * Lot F7 — routes machine d'ingestion du pack d'icônes client :
 * secret dédié, rate-limit, corps borné, validation Zod, délégation au store.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "crypto";
import { NextRequest } from "next/server";
import { isPublicApiRoute } from "@/lib/public-api-routes";

const PACK_ID = "a".repeat(64);
const SECRET = "0123456789abcdef0123456789abcdef";

const mockInit = vi.fn();
const mockRecordChunk = vi.fn();
const mockComplete = vi.fn();
const mockRateLimit = vi.fn();

vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: (...args: unknown[]) => mockRateLimit(...args) }));
vi.mock("@/server/game-data-icon-pack", () => ({
    initGameDataIconPack: (...args: unknown[]) => mockInit(...args),
    recordGameDataIconPackChunk: (...args: unknown[]) => mockRecordChunk(...args),
    completeGameDataIconPack: (...args: unknown[]) => mockComplete(...args),
}));

import { POST as initRoute } from "@/app/api/game-data/ingest/icons/route";
import { PUT as chunkRoute } from "@/app/api/game-data/ingest/icons/[id]/chunks/[index]/route";
import { POST as completeRoute } from "@/app/api/game-data/ingest/icons/[id]/complete/route";

function validManifest() {
    return {
        icon_pack_schema: 1,
        client: { version: "3.8.4.9", environment: "release", unity_version: "6000.3.16f1" },
        scale: "2x",
        chunks: [
            {
                index: 0,
                sha256: "b".repeat(64),
                gzip_bytes: 1024,
                uncompressed_bytes: 2048,
                content_sha256: "c".repeat(64),
                entries: 1,
            },
        ],
        totals: { entries: 1, bytes: 4096, chunks: 1 },
    };
}

function request(url: string, method: string, body?: BodyInit, headers: Record<string, string> = {}) {
    return new NextRequest(`http://localhost${url}`, {
        method,
        headers: { "content-type": "application/json", ...headers },
        ...(body !== undefined ? { body } : {}),
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    process.env.GAME_DATA_INGEST_SECRET = SECRET;
    mockRateLimit.mockResolvedValue({ success: true, remaining: 100, reset: Date.now() + 60_000 });
    mockInit.mockResolvedValue({ ok: true, packId: PACK_ID, status: "receiving", missing: [0] });
    mockRecordChunk.mockResolvedValue({ ok: true });
    mockComplete.mockResolvedValue({
        ok: true,
        status: "complete",
        alreadyComplete: false,
        packId: PACK_ID,
        clientVersion: "3.8.4.9",
        scale: "2x",
        totals: { entries: 1, bytes: 4096, chunks: 1 },
        families: { items: 1, monsters: 0, monster_sprites: 0, spells: 0 },
        written: 1,
        unchanged: 0,
        archived: 0,
    });
});

afterEach(() => {
    delete process.env.GAME_DATA_INGEST_SECRET;
});

describe("allowlist publique — routes F7", () => {
    it("déclare les 3 routes machine et refuse les autres méthodes", () => {
        expect(isPublicApiRoute("POST", "/api/game-data/ingest/icons")).toBe(true);
        expect(isPublicApiRoute("PUT", `/api/game-data/ingest/icons/${PACK_ID}/chunks/0`)).toBe(true);
        expect(isPublicApiRoute("POST", `/api/game-data/ingest/icons/${PACK_ID}/complete`)).toBe(true);
        expect(isPublicApiRoute("GET", "/api/game-data/ingest/icons")).toBe(false);
        expect(isPublicApiRoute("PUT", "/api/game-data/ingest/icons/pas-un-hash/chunks/0")).toBe(false);
    });
});

describe("POST /api/game-data/ingest/icons", () => {
    it("refuse sans secret et n'appelle pas le store", async () => {
        const res = await initRoute(request("/api/game-data/ingest/icons", "POST", JSON.stringify(validManifest())));
        expect(res.status).toBe(401);
        expect(mockInit).not.toHaveBeenCalled();
    });

    it("accepte un manifeste valide", async () => {
        const res = await initRoute(
            request("/api/game-data/ingest/icons", "POST", JSON.stringify(validManifest()), {
                "x-game-data-secret": SECRET,
            }),
        );
        expect(res.status).toBe(200);
        await expect(res.json()).resolves.toMatchObject({ packId: PACK_ID, status: "receiving", missing: [0] });
        expect(mockInit).toHaveBeenCalledTimes(1);
    });

    it("refuse un manifeste invalide ou illisible (400)", async () => {
        const bad = { ...validManifest(), scale: "4x" };
        const res = await initRoute(
            request("/api/game-data/ingest/icons", "POST", JSON.stringify(bad), { "x-game-data-secret": SECRET }),
        );
        expect(res.status).toBe(400);
        const malformed = await initRoute(
            request("/api/game-data/ingest/icons", "POST", "{pas-json", { "x-game-data-secret": SECRET }),
        );
        expect(malformed.status).toBe(400);
        expect(mockInit).not.toHaveBeenCalled();
    });

    it("refuse un corps trop gros (413) et renvoie 429 si le rate-limit tombe", async () => {
        const tooBig = await initRoute(
            request("/api/game-data/ingest/icons", "POST", "x".repeat(260 * 1024), {
                "x-game-data-secret": SECRET,
            }),
        );
        expect(tooBig.status).toBe(413);
        mockRateLimit.mockResolvedValueOnce({ success: false, remaining: 0, reset: Date.now() + 5000 });
        const limited = await initRoute(
            request("/api/game-data/ingest/icons", "POST", JSON.stringify(validManifest()), {
                "x-game-data-secret": SECRET,
            }),
        );
        expect(limited.status).toBe(429);
    });
});

describe("PUT /api/game-data/ingest/icons/[id]/chunks/[index]", () => {
    it("refuse sans secret (401) sans appeler le store", async () => {
        const res = await chunkRoute(
            request(`/api/game-data/ingest/icons/${PACK_ID}/chunks/0`, "PUT", Buffer.from("x")),
            { params: Promise.resolve({ id: PACK_ID, index: "0" }) },
        );
        expect(res.status).toBe(401);
        expect(mockRecordChunk).not.toHaveBeenCalled();
    });

    it("valide l'id, l'index, le hash déclaré et transmet le chunk", async () => {
        const body = Buffer.from("chunk-gzip");
        const hash = createHash("sha256").update(body).digest("hex");
        const badId = await chunkRoute(
            request(`/api/game-data/ingest/icons/nope/chunks/0`, "PUT", body, { "x-game-data-secret": SECRET }),
            { params: Promise.resolve({ id: "nope", index: "0" }) },
        );
        expect(badId.status).toBe(400);
        const badIndex = await chunkRoute(
            request(`/api/game-data/ingest/icons/${PACK_ID}/chunks/x`, "PUT", body, {
                "x-game-data-secret": SECRET,
            }),
            { params: Promise.resolve({ id: PACK_ID, index: "x" }) },
        );
        expect(badIndex.status).toBe(400);
        const badHash = await chunkRoute(
            request(`/api/game-data/ingest/icons/${PACK_ID}/chunks/0`, "PUT", body, {
                "x-game-data-secret": SECRET,
                "x-content-sha256": "f".repeat(64),
            }),
            { params: Promise.resolve({ id: PACK_ID, index: "0" }) },
        );
        expect(badHash.status).toBe(400);
        const ok = await chunkRoute(
            request(`/api/game-data/ingest/icons/${PACK_ID}/chunks/0`, "PUT", body, {
                "x-game-data-secret": SECRET,
                "x-content-sha256": hash,
            }),
            { params: Promise.resolve({ id: PACK_ID, index: "0" }) },
        );
        expect(ok.status).toBe(200);
        expect(mockRecordChunk).toHaveBeenCalledWith(PACK_ID, 0, body);
    });

    it("propage le refus du store (404/409)", async () => {
        mockRecordChunk.mockResolvedValueOnce({ ok: false, status: 409, error: "Pack déjà installé" });
        const res = await chunkRoute(
            request(`/api/game-data/ingest/icons/${PACK_ID}/chunks/0`, "PUT", Buffer.from("x"), {
                "x-game-data-secret": SECRET,
            }),
            { params: Promise.resolve({ id: PACK_ID, index: "0" }) },
        );
        expect(res.status).toBe(409);
    });
});

describe("POST /api/game-data/ingest/icons/[id]/complete", () => {
    it("refuse sans secret (401) sans appeler le store", async () => {
        const res = await completeRoute(
            request(`/api/game-data/ingest/icons/${PACK_ID}/complete`, "POST", undefined),
            { params: Promise.resolve({ id: PACK_ID }) },
        );
        expect(res.status).toBe(401);
        expect(mockComplete).not.toHaveBeenCalled();
    });

    it("refuse un id invalide puis clôture le pack", async () => {
        const bad = await completeRoute(
            request(`/api/game-data/ingest/icons/nope/complete`, "POST", undefined, {
                "x-game-data-secret": SECRET,
            }),
            { params: Promise.resolve({ id: "nope" }) },
        );
        expect(bad.status).toBe(400);
        const ok = await completeRoute(
            request(`/api/game-data/ingest/icons/${PACK_ID}/complete`, "POST", undefined, {
                "x-game-data-secret": SECRET,
            }),
            { params: Promise.resolve({ id: PACK_ID }) },
        );
        expect(ok.status).toBe(200);
        await expect(ok.json()).resolves.toMatchObject({
            status: "complete",
            written: 1,
            totals: { entries: 1 },
        });
    });

    it("renvoie 409 avec missing si le pack est incomplet", async () => {
        mockComplete.mockResolvedValueOnce({ ok: false, status: 409, error: "Pack incomplet", missing: [1, 2] });
        const res = await completeRoute(
            request(`/api/game-data/ingest/icons/${PACK_ID}/complete`, "POST", undefined, {
                "x-game-data-secret": SECRET,
            }),
            { params: Promise.resolve({ id: PACK_ID }) },
        );
        expect(res.status).toBe(409);
        await expect(res.json()).resolves.toMatchObject({ error: "Pack incomplet", missing: [1, 2] });
    });
});
