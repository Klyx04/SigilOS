import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { CopilotResponse } from "@/lib/search/contract";
import type { UserContext } from "@/server/actions/user-actions";

const { mockAuth, mockGetUserContext, mockRateLimit, mockExecute, mockToolRun, mockTools, mockLogger } = vi.hoisted(
    () => {
        const mockToolRun = vi.fn();
        const mockTools = [
            {
                id: "pages",
                label: "Pages",
                canRun: () => true,
                run: mockToolRun,
            },
        ];
        return {
            mockAuth: vi.fn(),
            mockGetUserContext: vi.fn(),
            mockRateLimit: vi.fn(),
            mockExecute: vi.fn(),
            mockToolRun,
            mockTools,
            mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
        };
    },
);

vi.mock("@/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: mockRateLimit }));
vi.mock("@/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));
vi.mock("@/server/search/execute", () => ({ executeCopilotSearch: mockExecute }));
vi.mock("@/server/search/registry", () => ({
    SEARCH_TOOLS: mockTools,
    getCopilotTools: () => mockTools,
}));

import { POST } from "@/app/api/search/copilot/route";
import { copilotMetrics } from "@/server/search/metrics";
import { publicResponseCache } from "@/server/search/public-cache";

const GUILD_ID = "123456789012345678";
const OTHER_GUILD_ID = "999999999999999999";
const QUERY = "les membres du staff";

const MEMBER_CTX = {
    id: "user-1",
    isAuthenticated: true,
    isMember: true,
    canViewDashboard: true,
    canViewRoster: true,
} as unknown as UserContext;

const OK_RESPONSE: CopilotResponse = {
    query: QUERY,
    answer: "2 membres trouvés.",
    cards: [
        {
            id: "member:1",
            kind: "member",
            domain: "members",
            title: "Wylan",
            href: `/dashboard/${GUILD_ID}/members/Wylan`,
        },
    ],
    sources: [{ domain: "members", status: "ok", count: 2 }],
    suggestions: [],
    degraded: false,
};

function makeRequest(body: unknown, headers: Record<string, string> = {}): NextRequest {
    return new NextRequest("http://localhost/api/search/copilot", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
}

async function post(body: unknown, headers: Record<string, string> = {}) {
    return POST(makeRequest(body, headers));
}

beforeEach(() => {
    vi.clearAllMocks();
    publicResponseCache.clear();
    copilotMetrics.reset();
    mockAuth.mockResolvedValue({ user: { id: "user-1" } });
    mockGetUserContext.mockResolvedValue(MEMBER_CTX);
    mockRateLimit.mockResolvedValue({ success: true, remaining: 39, reset: Date.now() + 60_000 });
    mockExecute.mockResolvedValue(OK_RESPONSE);
});

describe("POST /api/search/copilot — authentification et autorisation", () => {
    it("refuse sans session (401 UNAUTHENTICATED) sans rien exécuter", async () => {
        mockAuth.mockResolvedValueOnce(null);
        const res = await post({ query: QUERY, guildId: GUILD_ID });
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: "UNAUTHENTICATED" });
        expect(mockGetUserContext).not.toHaveBeenCalled();
        expect(mockRateLimit).not.toHaveBeenCalled();
        expect(mockExecute).not.toHaveBeenCalled();
        expect(mockToolRun).not.toHaveBeenCalled();
    });

    it("refuse une session sans identifiant utilisateur (401 UNAUTHENTICATED)", async () => {
        mockAuth.mockResolvedValueOnce({ user: {} });
        const res = await post({ query: QUERY, guildId: GUILD_ID });
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: "UNAUTHENTICATED" });
        expect(mockExecute).not.toHaveBeenCalled();
    });

    it("refuse un non-membre de la guilde (403 FORBIDDEN) sans révéler d'information", async () => {
        mockGetUserContext.mockResolvedValueOnce({
            id: "user-1",
            isAuthenticated: true,
            isMember: false,
        } as unknown as UserContext);
        const res = await post({ query: QUERY, guildId: OTHER_GUILD_ID });
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: "FORBIDDEN" });
        expect(mockGetUserContext).toHaveBeenCalledWith(OTHER_GUILD_ID);
        expect(mockRateLimit).toHaveBeenCalledTimes(1);
        expect(mockExecute).not.toHaveBeenCalled();
        expect(mockToolRun).not.toHaveBeenCalled();
    });

    it("refuse un guildId d'une autre guilde quand le contexte n'est pas authentifié (401)", async () => {
        mockGetUserContext.mockResolvedValueOnce({
            isAuthenticated: false,
            isMember: false,
        } as unknown as UserContext);
        const res = await post({ query: QUERY, guildId: OTHER_GUILD_ID });
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: "UNAUTHENTICATED" });
        expect(mockGetUserContext).toHaveBeenCalledWith(OTHER_GUILD_ID);
        expect(mockExecute).not.toHaveBeenCalled();
    });

    it("refuse un membre en timeout Discord (403 FORBIDDEN)", async () => {
        mockGetUserContext.mockResolvedValueOnce({
            ...MEMBER_CTX,
            isTimedOut: true,
        } as UserContext);
        const res = await post({ query: QUERY, guildId: GUILD_ID });
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: "FORBIDDEN" });
        expect(mockExecute).not.toHaveBeenCalled();
    });

    it("refuse une requête navigateur d'une autre origine (403 FORBIDDEN)", async () => {
        const res = await post(
            { query: QUERY, guildId: GUILD_ID },
            { origin: "https://site-malveillant.example" },
        );
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: "FORBIDDEN" });
        expect(mockGetUserContext).not.toHaveBeenCalled();
        expect(mockExecute).not.toHaveBeenCalled();
    });
});

describe("POST /api/search/copilot — validation de la requête", () => {
    it("refuse un JSON invalide ou trop volumineux (400 INVALID_QUERY)", async () => {
        const badJson = await post("{");
        expect(badJson.status).toBe(400);
        expect(await badJson.json()).toEqual({ error: "INVALID_QUERY" });

        const oversized = await post(`{"query":"${"a".repeat(5_000)}","guildId":"${GUILD_ID}"}`);
        expect(oversized.status).toBe(400);
        expect(await oversized.json()).toEqual({ error: "INVALID_QUERY" });

        expect(mockGetUserContext).not.toHaveBeenCalled();
        expect(mockExecute).not.toHaveBeenCalled();
    });

    it.each([
        ["query vide", { query: "   ", guildId: GUILD_ID }],
        ["query trop longue", { query: "a".repeat(121), guildId: GUILD_ID }],
        ["caractère de contrôle", { query: "stuff\u0007", guildId: GUILD_ID }],
        ["guildId invalide", { query: QUERY, guildId: "abc" }],
        ["guildId trop long", { query: QUERY, guildId: "1".repeat(21) }],
        ["champ manquant", { query: QUERY }],
    ])("refuse %s (400 INVALID_QUERY)", async (_label, payload) => {
        const res = await post(payload);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: "INVALID_QUERY" });
        expect(mockGetUserContext).not.toHaveBeenCalled();
        expect(mockExecute).not.toHaveBeenCalled();
    });
});

describe("POST /api/search/copilot — quota et exécution", () => {
    it("renvoie 429 RATE_LIMITED au-delà du quota sans exécuter les outils", async () => {
        mockRateLimit.mockResolvedValueOnce({
            success: false,
            remaining: 0,
            reset: Date.now() + 30_000,
        });
        const res = await post({ query: QUERY, guildId: GUILD_ID });
        expect(res.status).toBe(429);
        expect(await res.json()).toEqual({ error: "RATE_LIMITED" });
        expect(Number(res.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
        expect(mockRateLimit).toHaveBeenCalledWith(`copilot:user-1:${GUILD_ID}`, 40, 60_000, 1);
        // Le quota est consommé AVANT getUserContext : aucun appel Discord/DB au-delà du quota.
        expect(mockGetUserContext).not.toHaveBeenCalled();
        expect(mockExecute).not.toHaveBeenCalled();
        expect(mockToolRun).not.toHaveBeenCalled();
    });

    it("reste fail-closed quand le limiteur est en panne (429 RATE_LIMITED)", async () => {
        mockRateLimit.mockResolvedValueOnce({
            success: false,
            remaining: 0,
            reset: Date.now() + 60_000,
            error: true,
        });
        const res = await post({ query: QUERY, guildId: GUILD_ID });
        expect(res.status).toBe(429);
        expect(await res.json()).toEqual({ error: "RATE_LIMITED" });
        expect(mockExecute).not.toHaveBeenCalled();
    });

    it("répond 200 avec le CopilotResponse JSON nominal et le contexte serveur", async () => {
        const res = await post({ query: `  ${QUERY}  `, guildId: GUILD_ID });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(OK_RESPONSE);
        expect(mockRateLimit).toHaveBeenCalledWith(`copilot:user-1:${GUILD_ID}`, 40, 60_000, 1);
        expect(mockExecute).toHaveBeenCalledTimes(1);
        const call = mockExecute.mock.calls[0]?.[0] as {
            intent: { rawQuery: string; domains: string[] };
            scope: { userId: string; guildId: string; ctx: UserContext };
            tools: unknown[];
        };
        expect(call.intent.rawQuery).toBe(QUERY);
        expect(call.intent.domains).toEqual(["members"]);
        expect(call.scope).toEqual({ userId: "user-1", guildId: GUILD_ID, ctx: MEMBER_CTX });
        expect(call.tools).toBe(mockTools);
        expect(mockToolRun).not.toHaveBeenCalled();
        expect(mockLogger.error).not.toHaveBeenCalled();
    });

    it("met en cache une réponse strictement publique et jamais une requête privée", async () => {
        const gameResponse: CopilotResponse = {
            ...OK_RESPONSE,
            query: "c'est quoi cet item",
            sources: [{ domain: "gameData", status: "ok", count: 1 }],
        };
        mockExecute.mockResolvedValue(gameResponse);
        const first = await post({ query: "c'est quoi cet item", guildId: GUILD_ID });
        const second = await post({ query: "c'est quoi cet item", guildId: GUILD_ID });
        expect(first.status).toBe(200);
        expect(second.status).toBe(200);
        expect(await second.json()).toEqual(gameResponse);
        expect(mockExecute).toHaveBeenCalledTimes(1);

        mockExecute.mockClear();
        mockExecute.mockResolvedValue(OK_RESPONSE);
        await post({ query: QUERY, guildId: GUILD_ID });
        await post({ query: QUERY, guildId: GUILD_ID });
        expect(mockExecute).toHaveBeenCalledTimes(2);
    });

    it("renvoie 500 INTERNAL générique sans journaliser le texte de la requête", async () => {
        mockExecute.mockRejectedValueOnce(new Error("panne contenant un secret de requête"));
        const res = await post({ query: QUERY, guildId: GUILD_ID });
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: "INTERNAL" });
        expect(mockLogger.error).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain(QUERY);
        expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain("secret de requête");
    });
});
