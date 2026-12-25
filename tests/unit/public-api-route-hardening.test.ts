import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({
    queryRaw: vi.fn(),
    ping: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    db: { $queryRaw: (...args: unknown[]) => m.queryRaw(...args) },
}));
vi.mock("@/lib/redis", () => ({
    redis: { status: "ready", ping: (...args: unknown[]) => m.ping(...args) },
}));
vi.mock("@/lib/logger", () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/llm-ocr", () => ({
    checkOcrHealth: () => ({ available: true }),
}));

import { GET as healthGET } from "@/app/api/health/route";
import { GET as proxyImageGET } from "@/app/api/proxy-image/route";
import { GET as searchGET } from "@/app/api/dofusdb/search/route";

function req(url: string, ip = "203.0.113.9") {
    return new NextRequest(url, { headers: { "x-real-ip": ip } });
}

describe("GET /api/health — limiteur IP (route hors matcher du proxy)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        m.queryRaw.mockResolvedValue([{ "?column?": 1 }]);
        m.ping.mockResolvedValue("PONG");
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200 }));
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("renvoie 429 au-delà de 60 requêtes/min pour une même IP", async () => {
        let last: Response | undefined;
        for (let i = 0; i < 61; i++) {
            last = await healthGET(req("http://localhost/api/health", "198.51.100.77"));
        }
        expect(last?.status).toBe(429);
        expect(last?.headers.get("retry-after")).toBe("60");
    });
});

describe("GET /api/proxy-image — URL bornée", () => {
    it("refuse une URL de plus de 2048 caractères sans toucher au cache ni au réseau", async () => {
        const res = await proxyImageGET(req("http://localhost/api/proxy-image?url=" + "https://api.dofusdb.fr/" + "a".repeat(2100)));
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: "URL too long" });
    });
});

describe("GET /api/dofusdb/search — recherche bornée", () => {
    it("refuse une recherche de plus de 100 caractères sans requête base", async () => {
        const res = await searchGET(req("http://localhost/api/dofusdb/search?q=" + encodeURIComponent("a".repeat(101))));
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ data: [], error: "Requête trop longue" });
    });
});
