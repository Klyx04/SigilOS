import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revokeDiscordOAuthToken } from "@/lib/discord-token-revoke";

describe("revokeDiscordOAuthToken — révocation best-effort", () => {
    const originalFetch = global.fetch;
    const originalId = process.env.AUTH_DISCORD_ID;
    const originalSecret = process.env.AUTH_DISCORD_SECRET;

    beforeEach(() => {
        process.env.AUTH_DISCORD_ID = "client-id";
        process.env.AUTH_DISCORD_SECRET = "client-secret";
    });

    afterEach(() => {
        global.fetch = originalFetch;
        if (originalId === undefined) delete process.env.AUTH_DISCORD_ID;
        else process.env.AUTH_DISCORD_ID = originalId;
        if (originalSecret === undefined) delete process.env.AUTH_DISCORD_SECRET;
        else process.env.AUTH_DISCORD_SECRET = originalSecret;
    });

    it("appelle l'endpoint RFC 7009 avec le refresh token et l'authentification Basic", async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
        global.fetch = fetchMock as any;

        const ok = await revokeDiscordOAuthToken({ accessToken: "access", refreshToken: "refresh" });

        expect(ok).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://discord.com/api/v10/oauth2/token/revoke");
        expect(init.method).toBe("POST");
        expect(init.body).toContain("token=refresh");
        expect(init.headers.Authorization).toBe(
            `Basic ${Buffer.from("client-id:client-secret").toString("base64")}`,
        );
    });

    it("sans token, n'appelle pas Discord", async () => {
        const fetchMock = vi.fn();
        global.fetch = fetchMock as any;
        expect(await revokeDiscordOAuthToken({ accessToken: null, refreshToken: null })).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("un échec réseau ne throw jamais (best-effort)", async () => {
        global.fetch = vi.fn().mockRejectedValue(new Error("network")) as any;
        expect(await revokeDiscordOAuthToken({ accessToken: "access" })).toBe(false);
    });

    it("un refus Discord renvoie false sans throw", async () => {
        global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 400 })) as any;
        expect(await revokeDiscordOAuthToken({ accessToken: "access" })).toBe(false);
    });
});
