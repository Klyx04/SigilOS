import { afterEach, describe, expect, it, vi } from "vitest";
import { COPILOT_ENDPOINT, type CopilotResponse } from "@/lib/search/contract";
import { requestCopilot } from "@/lib/search/copilot-client";

const GUILD_ID = "123456789012345678";

const VALID_RESPONSE: CopilotResponse = {
    query: "stuff eau 200 Iop",
    answer: "1 build trouvé dans la galerie.",
    cards: [
        {
            id: "build:b1",
            kind: "build",
            domain: "builds",
            title: "Stuff eau 200 Iop",
            subtitle: "Wylan",
            facts: [
                { label: "Niveau", value: "200" },
                { label: "Élément", value: "Eau" },
            ],
            href: "/dashboard/123456789012345678/galerie-stuff",
            icon: "/assets/dofus/modules/cosmetics.png",
        },
    ],
    sources: [{ domain: "builds", status: "ok", count: 1 }],
    suggestions: ["Stuff air 200"],
    degraded: false,
};

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

function stubFetch(implementation: typeof fetch) {
    const mock = vi.fn(implementation);
    vi.stubGlobal("fetch", mock);
    return mock;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("requestCopilot — appel réseau", () => {
    it("envoie un POST JSON borné à l'endpoint du contrat et renvoie la réponse 200", async () => {
        const fetchMock = stubFetch(async () => jsonResponse(VALID_RESPONSE));
        const controller = new AbortController();

        const result = await requestCopilot({
            query: "  stuff eau 200 Iop  ",
            guildId: GUILD_ID,
            signal: controller.signal,
        });

        expect(result).toEqual({ ok: true, response: VALID_RESPONSE });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe(COPILOT_ENDPOINT);
        expect(init.method).toBe("POST");
        expect(init.credentials).toBe("same-origin");
        expect(init.headers).toEqual({ "Content-Type": "application/json" });
        expect(init.body).toBe(JSON.stringify({ query: "stuff eau 200 Iop", guildId: GUILD_ID }));
        expect(init.signal).toBe(controller.signal);
    });

    it("refuse une question vide ou trop longue sans appeler le réseau", async () => {
        const fetchMock = stubFetch(async () => jsonResponse(VALID_RESPONSE));

        const empty = await requestCopilot({ query: "   ", guildId: GUILD_ID });
        const tooLong = await requestCopilot({ query: "a".repeat(121), guildId: GUILD_ID });

        expect(empty).toEqual({ ok: false, reason: "invalid-query" });
        expect(tooLong).toEqual({ ok: false, reason: "invalid-query" });
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe("requestCopilot — erreurs HTTP", () => {
    it.each([
        [400, "invalid-query"],
        [401, "unauthenticated"],
        [403, "forbidden"],
        [429, "rate-limited"],
        [500, "server"],
    ] as const)("traduit le statut %i en état %s", async (status, reason) => {
        stubFetch(async () => new Response(null, { status }));

        const result = await requestCopilot({ query: "staff", guildId: GUILD_ID });

        expect(result).toEqual({ ok: false, reason, status });
    });

    it("traite un statut inattendu comme indisponible", async () => {
        stubFetch(async () => new Response(null, { status: 418 }));

        const result = await requestCopilot({ query: "staff", guildId: GUILD_ID });

        expect(result).toEqual({ ok: false, reason: "server", status: 418 });
    });
});

describe("requestCopilot — réseau, abort et payload invalide", () => {
    it("renvoie network quand fetch échoue", async () => {
        stubFetch(async () => {
            throw new TypeError("Failed to fetch");
        });

        const result = await requestCopilot({ query: "staff", guildId: GUILD_ID });

        expect(result).toEqual({ ok: false, reason: "network" });
    });

    it("renvoie aborted sans appeler le réseau si le signal est déjà annulé", async () => {
        const fetchMock = stubFetch(async () => jsonResponse(VALID_RESPONSE));
        const controller = new AbortController();
        controller.abort();

        const result = await requestCopilot({
            query: "staff",
            guildId: GUILD_ID,
            signal: controller.signal,
        });

        expect(result).toEqual({ ok: false, reason: "aborted" });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("renvoie aborted quand fetch rejette avec AbortError", async () => {
        stubFetch(async () => {
            throw new DOMException("The operation was aborted.", "AbortError");
        });

        const result = await requestCopilot({ query: "staff", guildId: GUILD_ID });

        expect(result).toEqual({ ok: false, reason: "aborted" });
    });

    it("renvoie invalid-response quand le JSON est illisible", async () => {
        stubFetch(async () => new Response("pas du json", { status: 200 }));

        const result = await requestCopilot({ query: "staff", guildId: GUILD_ID });

        expect(result).toEqual({ ok: false, reason: "invalid-response", status: 200 });
    });

    it("renvoie invalid-response quand la réponse 200 n'a pas la forme du contrat", async () => {
        stubFetch(async () => jsonResponse({ hello: "world" }));

        const result = await requestCopilot({ query: "staff", guildId: GUILD_ID });

        expect(result).toEqual({ ok: false, reason: "invalid-response", status: 200 });
    });
});
