/**
 * Relais Dofusbook — classification fail-closed des réponses (un 403 challenge
 * n'est JAMAIS une suppression ; seuls 404/410 sont `notFound`).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchDofusbookRawFromRelay } from "@/lib/dofusbook-relay";

function mockResponse(status: number, body: string, headers: Record<string, string> = { "content-type": "application/json" }) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: new Headers(headers),
        text: async () => body,
    } as any;
}

describe("dofusbook-relay — 404/410 ≠ blocage", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
    });

    it("404 et 410 sont `notFound` (build supprimé)", async () => {
        vi.stubEnv("DOFUSBOOK_CF_WORKER_URL", "https://relay.example");
        vi.stubEnv("DOFUSBOOK_WORKER_SECRET", "secret");
        for (const status of [404, 410]) {
            vi.stubGlobal("fetch", vi.fn(async () => mockResponse(status, '{"error":"not found"}')));
            const res = await fetchDofusbookRawFromRelay("22594189");
            expect(res).toMatchObject({ ok: false, notFound: true });
        }
    });

    it("403 challenge / 429 / 5xx sont `blocked` et jamais `notFound`", async () => {
        vi.stubEnv("DOFUSBOOK_CF_WORKER_URL", "https://relay.example");
        vi.stubEnv("DOFUSBOOK_WORKER_SECRET", "secret");
        for (const status of [403, 429, 500]) {
            vi.stubGlobal("fetch", vi.fn(async () => mockResponse(status, "<html>Attention Required!</html>", { "content-type": "text/html" })));
            const res = await fetchDofusbookRawFromRelay("22594189");
            expect(res).toMatchObject({ ok: false, blocked: true });
            expect(res.ok === false && res.notFound).not.toBe(true);
        }
    });

    it("200 JSON valide → ok + payload", async () => {
        vi.stubEnv("DOFUSBOOK_CF_WORKER_URL", "https://relay.example");
        vi.stubEnv("DOFUSBOOK_WORKER_SECRET", "secret");
        vi.stubGlobal("fetch", vi.fn(async () => mockResponse(200, '{"stuff":{"id":22329570}}')));
        const res = await fetchDofusbookRawFromRelay("22329570");
        expect(res).toEqual({ ok: true, raw: { stuff: { id: 22329570 } } });
    });

    it("configuration absente → erreur config, aucune requête", async () => {
        vi.stubEnv("DOFUSBOOK_CF_WORKER_URL", "");
        vi.stubEnv("DOFUSBOOK_WORKER_SECRET", "");
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        expect(await fetchDofusbookRawFromRelay("22329570")).toEqual({ ok: false, error: "config" });
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
