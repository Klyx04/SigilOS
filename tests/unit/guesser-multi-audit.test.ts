import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const m = vi.hoisted(() => ({
    authMock: vi.fn(),
    getUserContextMock: vi.fn(),
    rateLimitMock: vi.fn(),
    revalidatePathMock: vi.fn(),
    loggerMock: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    redisMock: {
        status: "ready",
        get: vi.fn(),
        set: vi.fn(),
        del: vi.fn(),
    },
    dbMock: {
        userProfile: { findFirst: vi.fn(), findMany: vi.fn() },
        geoguesserSession: {
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
            findMany: vi.fn(),
            findUnique: vi.fn(),
        },
        geoguesserSessionPlayer: { updateMany: vi.fn(), deleteMany: vi.fn() },
        geoguesserRank: { findMany: vi.fn(), upsert: vi.fn(), update: vi.fn() },
        geoguesserScore: { create: vi.fn(), groupBy: vi.fn() },
        bombRank: { findMany: vi.fn(), upsert: vi.fn(), update: vi.fn() },
        bombScore: { create: vi.fn(), groupBy: vi.fn() },
        miniGameStatus: { findUnique: vi.fn(), findMany: vi.fn() },
        platformConfig: { findUnique: vi.fn(), upsert: vi.fn() },
    },
    worldMapMock: {
        loadData: vi.fn(),
        getRandomMaps: vi.fn(),
        getMap: vi.fn(),
        calculateScore: vi.fn(),
        setBlacklist: vi.fn(),
    },
}));

vi.mock("next/headers", () => ({ headers: vi.fn(), cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePathMock }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: m.rateLimitMock }));
vi.mock("@/lib/logger", () => ({ logger: m.loggerMock }));
vi.mock("@/lib/prisma", () => ({ db: m.dbMock }));
vi.mock("@/lib/redis", () => ({ redis: m.redisMock, default: m.redisMock }));
vi.mock("@/auth", () => ({ auth: m.authMock }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: m.getUserContextMock }));
vi.mock("@/server/games/SigilGuesser/WorldMapService", () => ({
    WorldMapService: { getInstance: () => m.worldMapMock },
}));

import { GeoguesserManager } from "@/server/games/SigilGuesser/GeoguesserManager";
import { GeoguesserRoom } from "@/server/games/SigilGuesser/GeoguesserRoom";
import { getActiveGeoguesserSessions } from "@/server/actions/geoguesser-multi-actions";
import { getGeoguesserLadder } from "@/server/actions/geoguesser-actions";
import { getBombLadder } from "@/server/actions/bomb-actions";
import { invalidateMiniGamesStatusCache } from "@/server/games/mini-games-status";

process.env.AUTH_SECRET =
    process.env.AUTH_SECRET || "test-secret-guesser-multi-audit-0123456789";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function makeIo() {
    const emit = vi.fn();
    return {
        io: { to: () => ({ emit }), emit } as any,
        emit,
    };
}

function makeSocket(id: string, userId: string, guildId = "guild-1") {
    const handlers = new Map<string, (...args: any[]) => any>();
    const socket: any = {
        id,
        data: { userId },
        handshake: {
            query: { guildId },
            headers: { "x-real-ip": "203.0.113.50" },
            address: "203.0.113.50",
        },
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

beforeEach(() => {
    vi.clearAllMocks();
    invalidateMiniGamesStatusCache();
    m.redisMock.status = "ready";
    m.redisMock.get.mockResolvedValue(null);
    m.redisMock.set.mockResolvedValue("OK");
    m.redisMock.del.mockResolvedValue(1);
    m.rateLimitMock.mockResolvedValue({ success: true, remaining: 9, reset: Date.now() + 10_000 });
    m.authMock.mockResolvedValue({ user: { id: "user-session" } });
    m.getUserContextMock.mockResolvedValue({
        isAuthenticated: true,
        isMember: true,
        canViewMiniGames: true,
        isSuperAdmin: false,
        name: "Joueur",
        image: null,
    });
    m.dbMock.userProfile.findFirst.mockResolvedValue({
        pseudoDofus: "Joueur",
        discordNickname: "Joueur",
        user: { name: "Joueur", image: null },
    });
    m.dbMock.userProfile.findMany.mockResolvedValue([]);
    m.dbMock.miniGameStatus.findUnique.mockResolvedValue(null);
    m.dbMock.platformConfig.findUnique.mockResolvedValue(null);
    m.dbMock.geoguesserSession.updateMany.mockResolvedValue({ count: 1 });
    m.dbMock.geoguesserSession.deleteMany.mockResolvedValue({ count: 1 });
    m.dbMock.geoguesserSession.findMany.mockResolvedValue([]);
    m.dbMock.geoguesserSessionPlayer.updateMany.mockResolvedValue({ count: 1 });
    m.dbMock.geoguesserSessionPlayer.deleteMany.mockResolvedValue({ count: 1 });
    m.dbMock.geoguesserRank.findMany.mockResolvedValue([]);
    m.dbMock.geoguesserScore.groupBy.mockResolvedValue([]);
    m.dbMock.bombRank.findMany.mockResolvedValue([]);
    m.dbMock.bombScore.groupBy.mockResolvedValue([]);
    m.worldMapMock.getRandomMaps.mockReturnValue([241970192]);
    m.worldMapMock.calculateScore.mockReturnValue({ distance: 5, score: 700 });
    m.worldMapMock.getMap.mockImplementation((id: number) => {
        if (id === 241970192) return { id, x: 31, y: 65, worldMap: 1, outdoor: true, subAreaId: 1146 };
        if (id === 555) return { id, x: 99, y: 99, worldMap: 1, outdoor: true, subAreaId: 7 };
        if (id === 777) return { id, x: 10, y: 20, worldMap: 1, outdoor: true, subAreaId: 7 };
        return undefined;
    });
});

describe("salons Sigil-Guesser — nettoyage des joueurs partis (plus de fantômes)", () => {
    it("un invité qui quitte en LOBBY supprime sa ligne joueur sans toucher la session ni l'hôte", async () => {
        const { io } = makeIo();
        const room = new GeoguesserRoom(io, {
            id: "sess-1",
            guildId: "guild-1",
            maxRounds: 5,
            timePerRound: 30,
        });
        const host = makeSocket("s-host", "host").socket;
        const guest = makeSocket("s-guest", "guest").socket;
        room.addPlayer(host, { userId: "host", userName: "Alice" });
        room.addPlayer(guest, { userId: "guest", userName: "Bob" });
        m.dbMock.geoguesserSessionPlayer.deleteMany.mockClear();
        m.dbMock.geoguesserSession.deleteMany.mockClear();

        await room.removePlayer("s-guest");

        expect(m.dbMock.geoguesserSessionPlayer.deleteMany).toHaveBeenCalledWith({
            where: { sessionId: "sess-1", userId: "guest" },
        });
        expect(m.dbMock.geoguesserSession.deleteMany).not.toHaveBeenCalled();
        expect(m.dbMock.geoguesserSession.updateMany).not.toHaveBeenCalled();
        expect(room.getPublicInfo("sess-1").playerCount).toBe(1);
        expect(room.isHost("s-host")).toBe(true);
        await room.destroy();
    });

    it("si l'hôte quitte en LOBBY, l'hôte est transféré au joueur connecté suivant (mémoire + DB)", async () => {
        const { io } = makeIo();
        const room = new GeoguesserRoom(io, {
            id: "sess-2",
            guildId: "guild-1",
            maxRounds: 5,
            timePerRound: 30,
        });
        const host = makeSocket("s-host", "host").socket;
        const guest = makeSocket("s-guest", "guest").socket;
        room.addPlayer(host, { userId: "host", userName: "Alice" });
        room.addPlayer(guest, { userId: "guest", userName: "Bob" });
        m.dbMock.geoguesserSession.updateMany.mockClear();
        m.dbMock.geoguesserSession.deleteMany.mockClear();

        await room.removePlayer("s-host");

        expect(m.dbMock.geoguesserSession.updateMany).toHaveBeenCalledWith({
            where: { id: "sess-2", hostId: "host" },
            data: { hostId: "guest", hostName: "Bob" },
        });
        expect(m.dbMock.geoguesserSession.deleteMany).not.toHaveBeenCalled();
        expect(room.getEffectiveHostId()).toBe("guest");
        expect(room.isHost("s-guest")).toBe(true);
        expect(room.getPublicInfo("sess-2").hostName).toBe("Bob");
        await room.destroy();
    });

    it("si le dernier joueur quitte en LOBBY, la session DB est supprimée", async () => {
        const { io } = makeIo();
        const room = new GeoguesserRoom(io, {
            id: "sess-3",
            guildId: "guild-1",
            maxRounds: 5,
            timePerRound: 30,
        });
        const host = makeSocket("s-host", "host").socket;
        room.addPlayer(host, { userId: "host", userName: "Alice" });
        m.dbMock.geoguesserSession.deleteMany.mockClear();

        await room.removePlayer("s-host");

        expect(m.dbMock.geoguesserSession.deleteMany).toHaveBeenCalledWith({
            where: { id: "sess-3" },
        });
        expect(room.getEffectiveHostId()).toBeNull();
        await room.destroy();
    });

    it("Manager.leaveRoom retire le joueur, invalide le cache lobby et garde la salle pour l'hôte suivant", async () => {
        const { io } = makeIo();
        const manager = new GeoguesserManager(io);
        const room = new GeoguesserRoom(io, {
            id: "sess-4",
            guildId: "guild-1",
            maxRounds: 5,
            timePerRound: 30,
        });
        const { socket: host } = makeSocket("s-host-4", "host-4");
        const { socket: guest, handlers } = makeSocket("s-guest-4", "guest-4");
        room.addPlayer(host, { userId: "host-4", userName: "Alice" });
        room.addPlayer(guest, { userId: "guest-4", userName: "Bob" });
        (manager as any).rooms.set("sess-4", room);
        m.redisMock.get.mockResolvedValue("sess-4");
        m.dbMock.geoguesserSessionPlayer.deleteMany.mockClear();

        manager.registerSocket(guest);
        await handlers.get("geoguesser:room:leave")!();

        expect(m.dbMock.geoguesserSessionPlayer.deleteMany).toHaveBeenCalledWith({
            where: { sessionId: "sess-4", userId: "guest-4" },
        });
        expect((manager as any).rooms.has("sess-4")).toBe(true);
        expect(room.getPublicInfo("sess-4").playerCount).toBe(1);
        expect(m.redisMock.del).toHaveBeenCalledWith("lobby:guild:v2:guild-1");
        manager.destroy();
    });

    it("Manager.handleDisconnect en LOBBY nettoie le joueur et transfère l'hôte sans le laisser fantôme", async () => {
        const { io } = makeIo();
        const manager = new GeoguesserManager(io);
        const room = new GeoguesserRoom(io, {
            id: "sess-5",
            guildId: "guild-1",
            maxRounds: 5,
            timePerRound: 30,
        });
        const host = makeSocket("s-host-5", "host-5").socket;
        const guest = makeSocket("s-guest-5", "guest-5").socket;
        room.addPlayer(host, { userId: "host-5", userName: "Alice" });
        room.addPlayer(guest, { userId: "guest-5", userName: "Bob" });
        (manager as any).rooms.set("sess-5", room);
        m.redisMock.get.mockResolvedValue("sess-5");
        m.dbMock.geoguesserSessionPlayer.deleteMany.mockClear();
        m.dbMock.geoguesserSession.updateMany.mockClear();

        await manager.handleDisconnect(host, "transport close");

        expect(m.dbMock.geoguesserSessionPlayer.deleteMany).toHaveBeenCalledWith({
            where: { sessionId: "sess-5", userId: "host-5" },
        });
        expect(m.dbMock.geoguesserSession.updateMany).toHaveBeenCalledWith({
            where: { id: "sess-5", hostId: "host-5" },
            data: { hostId: "guest-5", hostName: "Bob" },
        });
        expect(room.getPublicInfo("sess-5").playerCount).toBe(1);
        expect(room.getPublicInfo("sess-5").hostName).toBe("Bob");
        manager.destroy();
    });

    it("getActiveGeoguesserSessions ne liste que les LOBBY, purge les fantômes et filtre le cache IN_PROGRESS", async () => {
        m.dbMock.geoguesserSession.findMany.mockResolvedValueOnce([
            {
                id: "lobby-1",
                guildId: "guild-1",
                hostId: "u1",
                hostName: "Alice",
                status: "LOBBY",
                maxRounds: 5,
                timePerRound: 30,
                createdAt: new Date(),
                participants: [{ userId: "u1", userName: "Alice", userAvatar: null }],
            },
        ]);
        const active = await getActiveGeoguesserSessions("guild-1");
        expect(active).toHaveLength(1);
        expect(active[0].id).toBe("lobby-1");
        expect(m.dbMock.geoguesserSession.deleteMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    guildId: "guild-1",
                    OR: expect.arrayContaining([
                        expect.objectContaining({ status: "LOBBY" }),
                        expect.objectContaining({ status: "IN_PROGRESS" }),
                    ]),
                }),
            }),
        );
        expect(m.dbMock.geoguesserSession.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ guildId: "guild-1", status: "LOBBY" }),
            }),
        );

        m.redisMock.get.mockResolvedValueOnce(
            JSON.stringify([
                { id: "running", guildId: "guild-1", hostId: "u1", hostName: "A", status: "IN_PROGRESS", maxRounds: 5, timePerRound: 30, createdAt: new Date().toISOString(), participants: [] },
                { id: "waiting", guildId: "guild-1", hostId: "u2", hostName: "B", status: "LOBBY", maxRounds: 5, timePerRound: 30, createdAt: new Date().toISOString(), participants: [] },
            ]),
        );
        const cached = await getActiveGeoguesserSessions("guild-1");
        expect(cached.map((s) => s.id)).toEqual(["waiting"]);
    });
});

describe("salons Sigil-Guesser — anti-triche et garde-fous", () => {
    it("un guess ne peut pas usurper un mapId incohérent avec ses coordonnées/monde", async () => {
        const { io } = makeIo();
        const room = new GeoguesserRoom(io, {
            id: "sess-guess",
            guildId: "guild-1",
            maxRounds: 5,
            timePerRound: 30,
        });
        const socket = makeSocket("s-player", "player").socket;
        room.addPlayer(socket, { userId: "player", userName: "Alice" });
        (room as any).targetMapIds = [241970192];
        (room as any).currentRound = 1;
        (room as any).state = "IN_PROGRESS";

        room.handleGuess(socket, { x: 10, y: 20, worldId: 1, mapId: 555 });

        const player = (room as any).players[0];
        expect(player.score).toBe(700);
        expect(player.hasGuessed).toBe(true);
        expect(player.lastGuess.mapId).toBeUndefined();
        expect(m.worldMapMock.calculateScore).toHaveBeenCalledWith(241970192, 10, 20, 1);

        (room as any).stopTimer();
        (room as any).state = "IN_PROGRESS";
        player.hasGuessed = false;
        player.score = 0;
        room.handleGuess(socket, { x: 10, y: 20, worldId: 1, mapId: 777 });
        expect((room as any).players[0].lastGuess.mapId).toBe(777);
        await room.destroy();
    });

    it("refuse un second Geoguesser:game:start pendant une partie en cours", async () => {
        const { io } = makeIo();
        const manager = new GeoguesserManager(io);
        const room = new GeoguesserRoom(io, {
            id: "sess-start",
            guildId: "guild-1",
            maxRounds: 5,
            timePerRound: 30,
        });
        const host = makeSocket("s-host-start", "host-start").socket;
        room.addPlayer(host, { userId: "host-start", userName: "Alice" });
        (room as any).state = "IN_PROGRESS";
        (manager as any).rooms.set("sess-start", room);
        m.redisMock.get.mockResolvedValue("sess-start");
        const handlers = registerAndGetHandlers(manager, host);

        await handlers.get("geoguesser:game:start")!({});

        expect(host.emit).toHaveBeenCalledWith("geoguesser:error", {
            message: "La partie est déjà en cours.",
        });
        expect(room.getState()).toBe("IN_PROGRESS");
        manager.destroy();
    });

    it("rate-limite next-round par identité serveur (et laisse une clé dédiée à leave)", async () => {
        const manager = new GeoguesserManager(makeIo().io);
        const room = new GeoguesserRoom(makeIo().io, {
            id: "sess-rate",
            guildId: "guild-1",
            maxRounds: 5,
            timePerRound: 30,
        });
        const { socket: host } = makeSocket("s-host-rate", "host-rate");
        room.addPlayer(host, { userId: "host-rate", userName: "Alice" });
        (room as any).state = "RESULT";
        (manager as any).rooms.set("sess-rate", room);
        m.redisMock.get.mockResolvedValue("sess-rate");
        const handlers = registerAndGetHandlers(manager, host);
        m.rateLimitMock.mockResolvedValueOnce({ success: false, remaining: 0, reset: Date.now() });

        await handlers.get("geoguesser:game:next-round")!();

        expect(m.rateLimitMock).toHaveBeenCalledWith(
            "geo:game:next-round:host-rate",
            10,
            10_000,
        );
        expect(host.emit).toHaveBeenCalledWith("geoguesser:error", {
            message: expect.stringMatching(/Trop de requêtes/),
        });
        expect(room.getState()).toBe("RESULT");
        const source = codeOnly(read("src/server/games/SigilGuesser/GeoguesserManager.ts"));
        expect(source).toContain("geo:room:leave");
        expect(source).toContain("geo:game:next-round");
        manager.destroy();
    });
});

function registerAndGetHandlers(manager: GeoguesserManager, socket: any) {
    const handlers = new Map<string, (...args: any[]) => any>();
    socket.on = vi.fn((event: string, handler: (...args: any[]) => any) => {
        handlers.set(event, handler);
        return socket;
    });
    manager.registerSocket(socket);
    return handlers;
}

describe("Panthéon — membres partis filtrés et avatars Discord courants", () => {
    it("getGeoguesserLadder all-time filtre les partis, enrichit pseudo/avatar et garde l'ordre", async () => {
        m.dbMock.geoguesserRank.findMany.mockResolvedValueOnce([
            { userId: "u-active", userName: "Ancien", userAvatar: "stale.png", bestScore: 900 },
            { userId: "u-gone", userName: "Parti", userAvatar: "gone.png", bestScore: 500 },
        ]);
        m.dbMock.userProfile.findMany.mockResolvedValueOnce([
            {
                userId: "u-active",
                pseudoDofus: "Alice",
                discordNickname: "AliceD",
                user: { name: "Compte", image: "https://media.example/avatars/alice.webp" },
            },
        ]);

        const result = await getGeoguesserLadder("guild-1", "all_time");

        expect(result).toEqual([
            {
                userId: "u-active",
                userName: "Alice",
                userAvatar: "https://media.example/avatars/alice.webp",
                bestScore: 900,
            },
        ]);
        expect(m.dbMock.userProfile.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    status: "ACTIVE",
                    userId: { in: ["u-active", "u-gone"] },
                    guild: { discordGuildId: "guild-1" },
                },
            }),
        );
    });

    it("getBombLadder mensuel filtre les partis et rafraîchit le pseudo/avatar courant", async () => {
        m.dbMock.bombScore.groupBy.mockResolvedValueOnce([
            { userId: "u1", userName: "Ancien", userAvatar: "old.png", _max: { score: 50 } },
            { userId: "u-gone", userName: "Parti", userAvatar: null, _max: { score: 999 } },
            { userId: "u2", userName: "Bob", userAvatar: null, _max: { score: 10 } },
        ]);
        m.dbMock.userProfile.findMany.mockResolvedValueOnce([
            { userId: "u1", pseudoDofus: "Alice", discordNickname: null, user: { name: null, image: "https://media.example/avatars/a.webp" } },
            { userId: "u2", pseudoDofus: null, discordNickname: "BobD", user: { name: "Bob", image: null } },
        ]);

        const result = await getBombLadder("guild-1", "month");

        expect(result).toEqual([
            { userId: "u1", userName: "Alice", userAvatar: "https://media.example/avatars/a.webp", bestScore: 50 },
            { userId: "u2", userName: "BobD", userAvatar: null, bestScore: 10 },
        ]);
    });

    it("garde le RBAC : sans session ou sans accès mini-jeux, aucune lecture du ladder", async () => {
        m.authMock.mockResolvedValueOnce(null);
        await expect(getGeoguesserLadder("guild-1", "all_time")).resolves.toEqual([]);
        expect(m.dbMock.geoguesserRank.findMany).not.toHaveBeenCalled();

        m.getUserContextMock.mockResolvedValueOnce({
            isAuthenticated: true,
            isMember: true,
            canViewMiniGames: false,
        });
        await expect(getBombLadder("guild-1", "month")).resolves.toEqual([]);
        expect(m.dbMock.bombScore.groupBy).not.toHaveBeenCalled();
    });
});
