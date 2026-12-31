/**
 * Notification Discord à la création d'un salon Skull King — manager + envoi brut.
 * Le manager reste best-effort (jamais bloquant, jamais d'exception propagée) et
 * `sendDiscordRawMessage` passe par l'API Discord centralisée, sans jamais lever.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
    rateLimit: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    findUnique: vi.fn(),
    userProfileFindFirst: vi.fn(),
    guildConfigFindUnique: vi.fn(),
}));

vi.mock("@/lib/ratelimit", () => ({ rateLimit: (...args: unknown[]) => m.rateLimit(...args) }));
vi.mock("@/lib/logger", () => ({ logger: m.logger }));
vi.mock("@/lib/prisma", () => ({
    db: {
        userProfile: { findFirst: (...args: unknown[]) => m.userProfileFindFirst(...args) },
        miniGameStatus: { findUnique: (...args: unknown[]) => m.findUnique(...args) },
        guildConfig: { findUnique: (...args: unknown[]) => m.guildConfigFindUnique(...args) },
    },
}));

import { SkullKingManager } from "@/server/games/SkullKing/SkullKingManager";
import { buildSkullKingInviteMessage } from "@/lib/games/skull-king/invite";
import { sendDiscordRawMessage } from "@/server/discord";

const GUILD_ID = "guild-1";
const CHANNEL_ID = "200000000000000009";

const MEMBERS: Record<string, string[]> = {
    "user-1": [GUILD_ID],
    "user-2": [GUILD_ID],
};

const originalToken = process.env.DISCORD_BOT_TOKEN;
const originalBaseUrl = process.env.NEXT_PUBLIC_APP_URL;

function makeIo() {
    return {
        to: vi.fn(() => ({ emit: vi.fn() })),
        emit: vi.fn(),
    } as any;
}

function makeSocket(id: string, userId: string) {
    const handlers = new Map<string, (...args: any[]) => any>();
    const socket: any = {
        id,
        data: { userId },
        handshake: { query: { guildId: GUILD_ID } },
        emit: vi.fn(),
        join: vi.fn(),
        leave: vi.fn(),
        on: vi.fn((event: string, handler: (...args: any[]) => any) => {
            handlers.set(event, handler);
            return socket;
        }),
        once: vi.fn(),
        off: vi.fn(),
    };
    return { socket, handlers };
}

const emitted = (socket: any, event: string): any[] =>
    socket.emit.mock.calls.filter((call: any[]) => call[0] === event).map((call: any[]) => call[1]);

async function waitForState(socket: any): Promise<any> {
    await vi.waitFor(
        () => {
            const states = emitted(socket, "skullking:state");
            expect(states.length).toBeGreaterThan(0);
        },
        { timeout: 3000 },
    );
    return emitted(socket, "skullking:state").at(-1);
}

const flush = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

const okJson = (body: unknown, status = 200) =>
    ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

const errorResponse = (status: number) =>
    ({
        ok: false,
        status,
        text: async () => JSON.stringify({ message: "nope" }),
        json: async () => ({ message: "nope" }),
        headers: new Headers(),
    }) as Response;

let manager: SkullKingManager | null = null;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
    vi.clearAllMocks();
    m.rateLimit.mockResolvedValue({ success: true, remaining: 9, reset: 0 });
    m.findUnique.mockResolvedValue(null);
    m.userProfileFindFirst.mockImplementation(async (args: any) => {
        const userId = args?.where?.userId;
        const guildId = args?.where?.guild?.discordGuildId;
        if (!userId || !guildId) return null;
        if (!(MEMBERS[userId] ?? []).includes(guildId)) return null;
        return { pseudoDofus: `Pseudo-${userId}`, discordNickname: null, user: { name: null, image: null } };
    });
    m.guildConfigFindUnique.mockResolvedValue({
        skullKingNotifyChannelId: CHANNEL_ID,
        name: "Les Pirates",
    });
    process.env.DISCORD_BOT_TOKEN = "test-token";
    process.env.NEXT_PUBLIC_APP_URL = "https://beta.sigilos.fr/";
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
    manager?.destroy();
    manager = null;
    vi.unstubAllGlobals();
    if (originalToken === undefined) delete process.env.DISCORD_BOT_TOKEN;
    else process.env.DISCORD_BOT_TOKEN = originalToken;
    if (originalBaseUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = originalBaseUrl;
});

describe("Skull King — notification de salon (manager)", () => {
    it("publie une seule invitation dans le salon configuré, avec bouton lien vers ?room=", async () => {
        fetchMock.mockResolvedValue(okJson({ id: "msg-1" }));
        manager = new SkullKingManager(makeIo());
        const host = makeSocket("socket-host", "user-1");
        const guest = makeSocket("socket-guest", "user-2");
        manager.registerSocket(host.socket);
        manager.registerSocket(guest.socket);

        await host.handlers.get("skullking:room:create")!({});
        const state = await waitForState(host.socket);

        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        expect(m.guildConfigFindUnique).toHaveBeenCalledWith({
            where: { discordGuildId: GUILD_ID },
            select: { skullKingNotifyChannelId: true, name: true },
        });

        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe(`https://discord.com/api/v10/channels/${CHANNEL_ID}/messages`);
        expect(init.method).toBe("POST");
        const body = JSON.parse(String(init.body));
        expect(body.content).toBe("");
        expect(body.allowed_mentions).toEqual({ parse: [] });
        expect(body.embeds[0].title).toBe("Le Roi des Crânes — salon ouvert");
        expect(body.embeds[0].description).toContain("Les Pirates");
        expect(body.components[0].type).toBe(1);
        expect(body.components[0].components[0]).toMatchObject({
            type: 2,
            style: 5,
            label: "Rejoindre le salon",
            url: `https://beta.sigilos.fr/dashboard/${GUILD_ID}/mini-jeux/skull-king?room=${encodeURIComponent(state.roomId)}`,
        });
        expect(JSON.stringify(body)).not.toMatch(/@everyone|@here/i);

        // Un joueur qui rejoint ensuite ne redéclenche aucune notification (une par salon créé).
        await guest.handlers.get("skullking:room:join")!({ roomId: state.roomId });
        await waitForState(guest.socket);
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("n'envoie rien si aucun salon n'est configuré", async () => {
        m.guildConfigFindUnique.mockResolvedValue({
            skullKingNotifyChannelId: null,
            name: "Les Pirates",
        });
        manager = new SkullKingManager(makeIo());
        const host = makeSocket("socket-host", "user-1");
        manager.registerSocket(host.socket);

        await host.handlers.get("skullking:room:create")!({});
        await waitForState(host.socket);
        await vi.waitFor(() => expect(m.guildConfigFindUnique).toHaveBeenCalled());
        await flush();

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("ignore la notification quand DISCORD_BOT_TOKEN est absent", async () => {
        delete process.env.DISCORD_BOT_TOKEN;
        manager = new SkullKingManager(makeIo());
        const host = makeSocket("socket-host", "user-1");
        manager.registerSocket(host.socket);

        await host.handlers.get("skullking:room:create")!({});
        await waitForState(host.socket);
        await flush();

        expect(m.guildConfigFindUnique).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("avale une erreur de lecture config sans casser la création du salon", async () => {
        m.guildConfigFindUnique.mockRejectedValue(new Error("db down"));
        manager = new SkullKingManager(makeIo());
        const host = makeSocket("socket-host", "user-1");
        manager.registerSocket(host.socket);

        await host.handlers.get("skullking:room:create")!({});
        const state = await waitForState(host.socket);
        expect(state.roomId).toMatch(/^SK-/);
        await vi.waitFor(() =>
            expect(m.logger.warn).toHaveBeenCalledWith(
                "[SkullKing] Notification Discord du salon impossible",
                expect.objectContaining({ roomId: state.roomId }),
            ),
        );
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("avale un refus Discord (403) sans casser la création du salon", async () => {
        fetchMock.mockResolvedValue(errorResponse(403));
        manager = new SkullKingManager(makeIo());
        const host = makeSocket("socket-host", "user-1");
        manager.registerSocket(host.socket);

        await host.handlers.get("skullking:room:create")!({});
        const state = await waitForState(host.socket);
        expect(state.roomId).toMatch(/^SK-/);
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        await vi.waitFor(() =>
            expect(m.logger.warn).toHaveBeenCalledWith(
                "[Discord] Envoi du message brut impossible",
                expect.objectContaining({ status: 403 }),
            ),
        );
    });
});

describe("sendDiscordRawMessage — envoi brut fail-open", () => {
    it("renvoie l'ID du message créé via l'API Discord centralisée", async () => {
        fetchMock.mockResolvedValue(okJson({ id: "msg-42" }));
        const message = buildSkullKingInviteMessage({
            guildId: GUILD_ID,
            roomId: "SK-ABC234",
            baseUrl: "https://beta.sigilos.fr",
        });

        const id = await sendDiscordRawMessage(CHANNEL_ID, message as unknown as Record<string, unknown>);

        expect(id).toBe("msg-42");
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect(url).toBe(`https://discord.com/api/v10/channels/${CHANNEL_ID}/messages`);
        expect((init.headers as Headers).get("Authorization")).toBe("Bot test-token");
        expect(JSON.parse(String(init.body)).components[0].components[0].style).toBe(5);
    });

    it("renvoie null sans appeler Discord si le token ou le salon est absent/invalide", async () => {
        expect(await sendDiscordRawMessage("pas-un-snowflake", { content: "x" })).toBeNull();
        delete process.env.DISCORD_BOT_TOKEN;
        expect(await sendDiscordRawMessage(CHANNEL_ID, { content: "x" })).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("ne lève jamais sur un refus Discord (renvoie null et log warning)", async () => {
        fetchMock.mockResolvedValue(errorResponse(403));
        const result = await sendDiscordRawMessage(CHANNEL_ID, { content: "x" });
        expect(result).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(m.logger.warn).toHaveBeenCalledWith(
            "[Discord] Envoi du message brut impossible",
            expect.objectContaining({ status: 403 }),
        );
    });
});
