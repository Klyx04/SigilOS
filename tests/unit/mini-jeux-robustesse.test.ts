import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const m = vi.hoisted(() => ({
    authMock: vi.fn(),
    getUserContextMock: vi.fn(),
    isSuperAdminMock: vi.fn(),
    rateLimitMock: vi.fn(),
    revalidatePathMock: vi.fn(),
    redisMock: {
        status: "ready",
        get: vi.fn(),
        set: vi.fn(),
        del: vi.fn(),
    },
    dbMock: {
        userProfile: { findFirst: vi.fn(), findMany: vi.fn() },
        platformConfig: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
        miniGameStatus: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn() },
        geoguesserRank: { findMany: vi.fn(), upsert: vi.fn(), update: vi.fn() },
        geoguesserScore: { groupBy: vi.fn(), create: vi.fn() },
        bombRank: { findMany: vi.fn(), upsert: vi.fn(), update: vi.fn() },
        bombScore: { groupBy: vi.fn(), create: vi.fn() },
        geoguesserSession: { updateMany: vi.fn(), deleteMany: vi.fn() },
        geoguesserSessionPlayer: { updateMany: vi.fn(), deleteMany: vi.fn() },
        guildConfig: { findUnique: vi.fn() },
        notification: { create: vi.fn() },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: m.dbMock }));
vi.mock("@/lib/redis", () => ({ redis: m.redisMock, default: m.redisMock }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: m.rateLimitMock }));
vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/auth", () => ({ auth: m.authMock }));
vi.mock("@/server/actions/super-admin-actions", () => ({ isSuperAdmin: m.isSuperAdminMock }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: m.getUserContextMock }));
vi.mock("next/cache", () => ({ revalidatePath: m.revalidatePathMock }));
vi.mock("@/server/games/SigilGuesser/WorldMapService", () => ({
    WorldMapService: {
        getInstance: () => ({
            loadData: vi.fn(),
            setBlacklist: vi.fn(),
            getMap: vi.fn(),
            getRandomMaps: vi.fn(() => []),
            calculateScore: vi.fn(() => ({ distance: 100, score: 100 })),
        }),
    },
}));

import { GeoguesserManager } from "@/server/games/SigilGuesser/GeoguesserManager";
import { GeoguesserRoom } from "@/server/games/SigilGuesser/GeoguesserRoom";
import { BombManager } from "@/server/games/SigilBomb/BombManager";
import { SigilBombRoom } from "@/server/games/SigilBomb/SigilBombRoom";
import { getGeoguesserLadder } from "@/server/actions/geoguesser-actions";
import { getBombLadder } from "@/server/actions/bomb-actions";
import {
    getMiniGamesStatus,
    updateGeoguesserConfig,
} from "@/server/actions/god-mini-games-actions";
import {
    getMiniGameAvailability,
    invalidateMiniGamesStatusCache,
    MINI_GAME_IDS,
} from "@/server/games/mini-games-status";
import { computeCumulativeAverage, sortLadderEntries } from "@/lib/mini-games-ladder";
import {
    buildGuesserRoomShareUrl,
    isSpectateParam,
    sanitizeRoomParam,
} from "@/lib/mini-game-room-link";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function makeIo() {
    return {
        to: () => ({ emit: vi.fn() }),
        emit: vi.fn(),
    } as any;
}

function makeSocket(id = "socket-secret-1", userId = "user-1", guildId = "guild-1") {
    const handlers = new Map<string, (...args: any[]) => any>();
    const socket: any = {
        id,
        data: { userId },
        handshake: { query: { guildId } },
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
    m.dbMock.userProfile.findFirst.mockResolvedValue({
        pseudoDofus: "Joueur",
        discordNickname: "Joueur",
        user: { name: "Joueur", image: null },
    });
    m.dbMock.userProfile.findMany.mockImplementation(async ({ where }: any) =>
        (where?.userId?.in ?? []).map((userId: string) => ({
            userId,
            pseudoDofus: null,
            discordNickname: null,
            user: { name: null, image: null },
        })),
    );
    m.dbMock.platformConfig.findUnique.mockResolvedValue(null);
    m.dbMock.miniGameStatus.findUnique.mockResolvedValue(null);
    m.dbMock.geoguesserSession.updateMany.mockResolvedValue({ count: 0 });
    m.dbMock.geoguesserSession.deleteMany.mockResolvedValue({ count: 0 });
    m.dbMock.geoguesserSessionPlayer.updateMany.mockResolvedValue({ count: 0 });
    m.dbMock.geoguesserSessionPlayer.deleteMany.mockResolvedValue({ count: 1 });
    m.dbMock.geoguesserScore.create.mockResolvedValue({});
    m.dbMock.geoguesserRank.update.mockResolvedValue({});
    m.dbMock.guildConfig.findUnique.mockResolvedValue(null);
});

describe("maintenance serveur des mini-jeux", () => {
    it("met en cache 30 s le statut et refuse un jeu désactivé", async () => {
        m.dbMock.miniGameStatus.findUnique.mockResolvedValue({
            isEnabled: false,
            maintenanceMsg: "Maintenance Guesser",
        });

        await expect(getMiniGameAvailability(MINI_GAME_IDS.GUESSER)).resolves.toEqual({
            isEnabled: false,
            message: "Maintenance Guesser",
        });
        expect(m.dbMock.miniGameStatus.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({ where: { gameId: "guesser" } }),
        );

        m.dbMock.miniGameStatus.findUnique.mockResolvedValue({
            isEnabled: true,
            maintenanceMsg: null,
        });
        await expect(getMiniGameAvailability(MINI_GAME_IDS.GUESSER)).resolves.toEqual({
            isEnabled: false,
            message: "Maintenance Guesser",
        });
        expect(m.dbMock.miniGameStatus.findUnique).toHaveBeenCalledTimes(1);

        invalidateMiniGamesStatusCache();
        await expect(getMiniGameAvailability(MINI_GAME_IDS.GUESSER)).resolves.toMatchObject({
            isEnabled: true,
        });
    });

    it("échoue fermé si la lecture du statut échoue", async () => {
        m.dbMock.miniGameStatus.findUnique.mockRejectedValue(new Error("db down"));
        await expect(getMiniGameAvailability(MINI_GAME_IDS.BOMB)).resolves.toMatchObject({
            isEnabled: false,
        });
    });

    it("GeoguesserManager refuse join et start quand le jeu est en maintenance", async () => {
        m.dbMock.miniGameStatus.findUnique.mockResolvedValue({
            isEnabled: false,
            maintenanceMsg: "Guesser en maintenance",
        });
        const manager = new GeoguesserManager(makeIo());
        const { socket, handlers } = makeSocket();
        manager.registerSocket(socket);
        try {
            await handlers.get("geoguesser:room:join")!({ roomId: "room-1" });
            expect(socket.emit).toHaveBeenCalledWith("geoguesser:error", {
                message: "Guesser en maintenance",
            });
            expect((manager as any).rooms.size).toBe(0);

            const room = new GeoguesserRoom(makeIo(), {
                id: "room-2",
                guildId: "guild-1",
                maxRounds: 5,
                timePerRound: 30,
            });
            room.addPlayer(socket, { userName: "Joueur", userId: "user-1" });
            (manager as any).rooms.set("room-2", room);
            m.redisMock.get.mockResolvedValue("room-2");
            socket.emit.mockClear();

            await handlers.get("geoguesser:game:start")!({});
            expect(socket.emit).toHaveBeenCalledWith("geoguesser:error", {
                message: "Guesser en maintenance",
            });
            expect(room.getState()).toBe("LOBBY");
            await room.destroy();
        } finally {
            manager.destroy();
        }
    });

    it("BombManager refuse join et start quand le jeu est en maintenance", async () => {
        m.dbMock.miniGameStatus.findUnique.mockResolvedValue({
            isEnabled: false,
            maintenanceMsg: "Bomb en maintenance",
        });
        const manager = new BombManager(makeIo());
        const { socket, handlers } = makeSocket();
        manager.registerSocket(socket);
        try {
            handlers.get("bomb:room:join")!({ roomId: "room-1" });
            await vi.waitFor(() => {
                expect(socket.emit).toHaveBeenCalledWith("bomb:word-error", {
                    message: "Bomb en maintenance",
                });
            });
            expect((manager as any).rooms.size).toBe(0);

            const room = {
                startGame: vi.fn(),
                destroy: vi.fn(),
                getGuildId: () => "guild-1",
                getPlayers: () => [],
            };
            (manager as any).rooms.set("room-1", room);
            (manager as any).socketToRoom.set(socket.id, "room-1");
            socket.emit.mockClear();

            handlers.get("bomb:start-game")!();
            await vi.waitFor(() => {
                expect(socket.emit).toHaveBeenCalledWith("bomb:word-error", {
                    message: "Bomb en maintenance",
                });
            });
            expect(room.startGame).not.toHaveBeenCalled();
        } finally {
            manager.destroy();
        }
    });
});

describe("rate limiting WebSocket par userId", () => {
    it("refuse geoguesser:room:join au-delà du quota, clé par userId", async () => {
        m.rateLimitMock.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() });
        const manager = new GeoguesserManager(makeIo());
        const { socket, handlers } = makeSocket("socket-secret-xyz", "user-42", "guild-1");
        manager.registerSocket(socket);
        try {
            await handlers.get("geoguesser:room:join")!({ roomId: "room-1" });
            expect(m.rateLimitMock).toHaveBeenCalledWith("geo:room:join:user-42", 10, 10_000);
            expect(m.rateLimitMock.mock.calls[0][0]).not.toContain("socket-secret-xyz");
            expect(socket.emit).toHaveBeenCalledWith("geoguesser:error", {
                message: expect.stringMatching(/Trop de requêtes/),
            });
            expect((manager as any).rooms.size).toBe(0);
        } finally {
            manager.destroy();
        }
    });

    it("refuse bomb:submit-word au-delà du quota sans appeler la salle", async () => {
        m.rateLimitMock.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() });
        const manager = new BombManager(makeIo());
        const { socket, handlers } = makeSocket("socket-secret-xyz", "user-42", "guild-1");
        manager.registerSocket(socket);
        try {
            const room = { submitWord: vi.fn(), destroy: vi.fn(), getPlayers: () => [] };
            (manager as any).rooms.set("room-1", room);
            (manager as any).socketToRoom.set(socket.id, "room-1");
            handlers.get("bomb:submit-word")!("MOTVALIDE");
            await vi.waitFor(() => {
                expect(socket.emit).toHaveBeenCalledWith("bomb:word-error", {
                    message: expect.stringMatching(/Trop de requêtes/),
                });
            });
            expect(m.rateLimitMock).toHaveBeenCalledWith("bomb:submit-word:user-42", 10, 5_000);
            expect(room.submitWord).not.toHaveBeenCalled();
        } finally {
            manager.destroy();
        }
    });

    it("borne aussi liste, réglages, config et guess", () => {
        const geo = codeOnly(read("src/server/games/SigilGuesser/GeoguesserManager.ts"));
        for (const key of [
            "geo:room:join",
            "geo:room:list",
            "geo:room:settings",
            "geo:guess:submit",
        ]) {
            expect(geo, key).toContain(key);
        }
        const bomb = codeOnly(read("src/server/games/SigilBomb/BombManager.ts"));
        for (const key of [
            "bomb:room:join",
            "bomb:room:list",
            "bomb:update-config",
            "bomb:submit-word",
        ]) {
            expect(bomb, key).toContain(key);
        }
        expect(geo).toContain("socket.data?.userId");
        expect(bomb).toContain("socket.data?.userId");
    });

    it("bomb:update-config : plusieurs réglages valides passent sans message de rate limit, plafond toujours actif", async () => {
        const manager = new BombManager(makeIo());
        const { socket, handlers } = makeSocket("socket-secret-xyz", "user-42", "guild-1");
        manager.registerSocket(socket);
        try {
            const room = { updateConfig: vi.fn(), destroy: vi.fn(), getPlayers: () => [] };
            (manager as any).rooms.set("room-1", room);
            (manager as any).socketToRoom.set(socket.id, "room-1");
            m.rateLimitMock.mockResolvedValue({ success: true, remaining: 39, reset: Date.now() + 10_000 });

            const patches = [
                { startingLives: 5 },
                { turnTime: 18 },
                { minTurnDuration: 4 },
                { suddenDeathExchanges: 20 },
                { dictionaryMode: "mixed" },
                { syllableDifficulty: "hard" },
                { isSoloMode: true },
            ];
            for (const patch of patches) {
                handlers.get("bomb:update-config")!(patch);
            }
            await vi.waitFor(() => {
                expect(room.updateConfig).toHaveBeenCalledTimes(patches.length);
            });
            expect(m.rateLimitMock).toHaveBeenCalledWith("bomb:update-config:user-42", 40, 10_000);
            expect(socket.emit).not.toHaveBeenCalledWith(
                "bomb:word-error",
                expect.objectContaining({ message: expect.stringMatching(/Trop de requêtes/) }),
            );

            // Un réglage hors bornes est rejeté par Zod avant tout rate limit / salle,
            // puis le plafond refuse le réglage suivant sans toucher la salle.
            room.updateConfig.mockClear();
            m.rateLimitMock.mockClear();
            handlers.get("bomb:update-config")!({ turnTime: 999 });
            m.rateLimitMock.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() });
            handlers.get("bomb:update-config")!({ startingLives: 4 });
            await vi.waitFor(() => {
                expect(socket.emit).toHaveBeenCalledWith("bomb:word-error", {
                    message: expect.stringMatching(/Trop de requêtes/),
                });
            });
            expect(m.rateLimitMock).toHaveBeenCalledTimes(1);
            expect(room.updateConfig).not.toHaveBeenCalled();
        } finally {
            manager.destroy();
        }
    });

    it("bomb:update-config puis bomb:start-game sont sérialisés : la config est appliquée avant le lancement", async () => {
        const manager = new BombManager(makeIo());
        const { socket, handlers } = makeSocket("socket-secret-xyz", "user-42", "guild-1");
        manager.registerSocket(socket);
        try {
            const order: string[] = [];
            const room = {
                updateConfig: vi.fn(() => order.push("config")),
                startGame: vi.fn(() => order.push("start")),
                destroy: vi.fn(),
                getPlayers: () => [],
            };
            (manager as any).rooms.set("room-1", room);
            (manager as any).socketToRoom.set(socket.id, "room-1");
            m.rateLimitMock.mockImplementation(async () => {
                await new Promise((resolve) => setTimeout(resolve, 10));
                return { success: true, remaining: 38, reset: Date.now() + 10_000 };
            });
            handlers.get("bomb:update-config")!({ turnTime: 20 });
            handlers.get("bomb:start-game")!();
            await vi.waitFor(() => {
                expect(order).toEqual(["config", "start"]);
            });
        } finally {
            manager.destroy();
        }
    });

    it("bomb:typing ignore les rafales hors quota sans toast et ne transmet que le texte borné", async () => {
        const manager = new BombManager(makeIo());
        const { socket, handlers } = makeSocket("socket-secret-xyz", "user-42", "guild-1");
        manager.registerSocket(socket);
        try {
            const handleTyping = vi.fn();
            const room = { handleTyping, destroy: vi.fn(), getPlayers: () => [] };
            (manager as any).rooms.set("room-1", room);
            (manager as any).socketToRoom.set(socket.id, "room-1");

            // Payload hors borne : rejeté par Zod avant rate limit tout de suite.
            handlers.get("bomb:typing")!("A".repeat(41));
            await vi.waitFor(() => {
                expect(handleTyping).not.toHaveBeenCalled();
            });

            m.rateLimitMock.mockResolvedValue({ success: true, remaining: 119, reset: Date.now() + 10_000 });
            handlers.get("bomb:typing")!("BONJOUR");
            await vi.waitFor(() => {
                expect(handleTyping).toHaveBeenCalledWith("socket-secret-xyz", "BONJOUR");
            });
            expect(m.rateLimitMock).toHaveBeenCalledWith("bomb:typing:user-42", 120, 10_000);

            handleTyping.mockClear();
            m.rateLimitMock.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() });
            handlers.get("bomb:typing")!("ENCORE");
            await vi.waitFor(() => {
                expect(m.rateLimitMock).toHaveBeenCalledTimes(2);
            });
            expect(handleTyping).not.toHaveBeenCalled();
            expect(socket.emit).not.toHaveBeenCalledWith(
                "bomb:word-error",
                expect.objectContaining({ message: expect.stringMatching(/Trop de requêtes/) }),
            );
        } finally {
            manager.destroy();
        }
    });

    it("bomb:typing et bomb:sync:request sont bornés (pas de broadcast déclenché par un seul socket)", () => {
        const bombManager = codeOnly(read("src/server/games/SigilBomb/BombManager.ts"));
        expect(bombManager).toContain('"bomb:typing"');
        expect(bombManager).toContain("bomb:typing:${userId}");
        expect(bombManager).toContain('"bomb:sync:request"');
        expect(bombManager).toContain("syncStateTo(socket)");
        expect(bombManager).toContain('"bomb:sync:request", 20, 10_000');
        const bombRoom = codeOnly(read("src/server/games/SigilBomb/SigilBombRoom.ts"));
        expect(bombRoom).toContain("public syncStateTo(");
        expect(bombRoom).toContain("current.id !== socketId");
    });
});

describe("Sigil-Bomb — salons publics sans fantômes et nettoyage", () => {
    function makeBombRoomOnPrototype(players: any[], state = "LOBBY") {
        const room = Object.create(SigilBombRoom.prototype) as any;
        room.id = "room-ghost";
        room.guildId = "guild-1";
        room.state = state;
        room.hostId = "s1";
        room.players = players;
        room.botTimeout = null;
        room.botTimeouts = [];
        room.tickInterval = null;
        return room as SigilBombRoom;
    }

    it("filtre les salons sans humain connecté et getPublicInfo ne compte pas les fantômes", () => {
        const manager = new BombManager(makeIo());
        try {
            const room = makeBombRoomOnPrototype([
                { id: "s1", userId: "u1", userName: "Alice", isConnected: false, isSpectator: false, isBot: false },
                { id: "bot-1", userId: "bot", userName: "Bot", isConnected: true, isSpectator: false, isBot: true },
            ]);
            (manager as any).rooms.set("room-ghost", room);

            // Tous les humains sont déconnectés : le salon n'est plus listé,
            // même si le bot (ou un timer de grâce) est encore présent.
            expect((manager as any).publicRoomsForGuild("guild-1")).toEqual([]);
            const ghostInfo = room.getPublicInfo();
            expect(ghostInfo.playerCount).toBe(1);
            expect(ghostInfo.hostName).toBe("Inconnu");

            // L'humain revient : le salon réapparaît avec son hôte et son compte réel.
            (room as any).players[0].isConnected = true;
            (room as any).players.push(
                { id: "s2", userId: "u2", userName: "Bob", isConnected: true, isSpectator: true, isBot: false },
                { id: "s3", userId: "u3", userName: "Carol", isConnected: false, isSpectator: false, isBot: false },
            );
            const list = (manager as any).publicRoomsForGuild("guild-1");
            expect(list).toHaveLength(1);
            expect(list[0]).toMatchObject({ roomId: "room-ghost", playerCount: 2, hostName: "Alice" });
        } finally {
            manager.destroy();
        }
    });

    it("détruit une salle vide après le délai de grâce (sans bot fantôme)", () => {
        const manager = new BombManager(makeIo());
        vi.useFakeTimers();
        try {
            const leave = vi.fn();
            const destroy = vi.fn();
            const room = {
                getGuildId: () => "guild-1",
                getState: () => "LOBBY",
                getPlayers: () => [],
                leave,
                destroy,
            };
            (manager as any).rooms.set("room-empty", room);
            (manager as any).socketToRoom.set("s-left", "room-empty");

            (manager as any).cleanupRoom("room-empty", "s-left");
            expect(leave).toHaveBeenCalledWith("s-left");
            expect(destroy).not.toHaveBeenCalled();

            vi.advanceTimersByTime(10_000);
            expect(destroy).toHaveBeenCalledTimes(1);
            expect((manager as any).rooms.has("room-empty")).toBe(false);
        } finally {
            manager.destroy();
            vi.useRealTimers();
        }
    });

    it("désenregistre les timers de jeu Sigil-Bomb (unref) en plus de destroy()", () => {
        const bombRoom = codeOnly(read("src/server/games/SigilBomb/SigilBombRoom.ts"));
        expect(bombRoom).toContain("this.tickInterval.unref?.()");
        expect(bombRoom).toContain("this.botTimeout.unref?.()");
        expect(bombRoom).toContain("typingTimeout.unref?.()");
        expect(bombRoom).toContain("submitTimeout.unref?.()");
        expect(bombRoom).toContain("public destroy()");
    });
});

describe("getMiniGamesStatus et configuration God protégés", () => {
    it("refuse un visiteur non authentifié et un membre sans accès mini-jeux", async () => {
        m.authMock.mockResolvedValue(null);
        await expect(getMiniGamesStatus("guild-1")).resolves.toEqual([]);
        expect(m.dbMock.miniGameStatus.findMany).not.toHaveBeenCalled();

        m.authMock.mockResolvedValue({ user: { id: "u1" } });
        m.getUserContextMock.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            canViewMiniGames: false,
        });
        await expect(getMiniGamesStatus("guild-1")).resolves.toEqual([]);
        expect(m.dbMock.miniGameStatus.findMany).not.toHaveBeenCalled();
    });

    it("refuse l'appel sans guildId hors super-admin et autorise membre / God", async () => {
        m.authMock.mockResolvedValue({ user: { id: "u1" } });
        m.isSuperAdminMock.mockResolvedValue(false);
        await expect(getMiniGamesStatus()).resolves.toEqual([]);

        m.getUserContextMock.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            canViewMiniGames: true,
        });
        m.dbMock.miniGameStatus.findMany.mockResolvedValue([
            { gameId: "guesser", isEnabled: false, maintenanceMsg: "stop" },
        ]);
        await expect(getMiniGamesStatus("guild-1")).resolves.toHaveLength(1);

        m.isSuperAdminMock.mockResolvedValue(true);
        await expect(getMiniGamesStatus()).resolves.toHaveLength(1);
    });

    it("updateGeoguesserConfig reste super-admin et valide les entrées", async () => {
        m.isSuperAdminMock.mockResolvedValue(false);
        await expect(updateGeoguesserConfig({ blacklist: [1] })).rejects.toThrow("Unauthorized");

        m.isSuperAdminMock.mockResolvedValue(true);
        await expect(updateGeoguesserConfig({ blacklist: [-1] })).rejects.toThrow(
            "Configuration Geoguesser invalide",
        );
        await expect(
            updateGeoguesserConfig({
                blacklist: Array.from({ length: 5001 }, (_, i) => i + 1),
            }),
        ).rejects.toThrow("Configuration Geoguesser invalide");
    });
});

describe("liens de partage et spectateur", () => {
    it("valide et construit les liens de salon", () => {
        expect(sanitizeRoomParam("GEO-AB12")).toBe("GEO-AB12");
        expect(sanitizeRoomParam("bad room")).toBeNull();
        expect(sanitizeRoomParam(["room-123"])).toBe("room-123");
        expect(isSpectateParam("true")).toBe(true);
        expect(isSpectateParam("1")).toBe(true);
        expect(isSpectateParam("false")).toBe(false);
        expect(buildGuesserRoomShareUrl("https://sigilos.fr/", "guild-1", "GEO-AB12")).toBe(
            "https://sigilos.fr/dashboard/guild-1/mini-jeux?room=GEO-AB12",
        );
        expect(() => buildGuesserRoomShareUrl("https://sigilos.fr", "guild-1", "x")).toThrow();
    });

    it("câble ?room= Guesser et spectate=true Bomb côté pages/composants", () => {
        const miniJeuxPage = codeOnly(read("src/app/dashboard/[guildId]/mini-jeux/page.tsx"));
        expect(miniJeuxPage).toContain("searchParams");
        expect(miniJeuxPage).toContain("initialRoomId");
        expect(miniJeuxPage).toContain("getMiniGamesStatus(guildId)");
        expect(codeOnly(read("src/components/worldmap/map-viewer.tsx"))).toContain("initialRoomId");

        const map = codeOnly(read("src/components/worldmap/interactive-map-v2.tsx"));
        expect(map).toContain("initialRoomId");
        expect(map).toContain("joinGeoguesserSession(initialRoomId");
        expect(map).toContain(
            "buildGuesserRoomShareUrl(window.location.origin, guildId, activeSession.id)",
        );
        expect(map).not.toContain("window.location.pathname}#mini-jeux");

        const bombPage = codeOnly(
            read("src/app/dashboard/[guildId]/mini-jeux/sigil-bomb/page.tsx"),
        );
        expect(bombPage).toContain("spectate");
        expect(bombPage).toContain("initialSpectate");
        expect(bombPage).toContain("isSpectateParam");

        const bombGame = codeOnly(read("src/components/bomb/BombGame.tsx"));
        expect(bombGame).toContain("initialSpectate");
        expect(bombGame).toContain("isSpectator: initialSpectate === true");
        expect(bombGame).toContain("!myPlayer?.isSpectator && (");
    });

    it("le widget live envoie les credentials et affiche aussi Bomb", () => {
        const widget = codeOnly(read("src/components/shared/GamesLiveWidget.tsx"));
        expect(widget).toContain("withCredentials: true");
        expect(widget).toContain("bomb:room:list");
        expect(widget).toContain("handleRoomUpdate('bomb')");
        expect(widget).toContain("'guesser' | 'bomb'");
        expect(widget).toContain("spectate=true");
    });
});

describe("Sigil-Guesser interne — quitter à tout moment et monde Spécial automatique", () => {
    it("rend Quitter la partie visible en jeu, en résultat et au countdown, même hors plein écran", () => {
        const map = codeOnly(read("src/components/worldmap/interactive-map-v2.tsx"));
        expect(map).toContain("handleLeaveSession");
        expect(map).toContain("Quitter la partie");
        const occurrences = map.match(/Quitter la partie/g)?.length ?? 0;
        expect(occurrences).toBeGreaterThanOrEqual(5);

        // Repli hors portail header (mode non plein écran / mobile).
        expect(map).toContain("sigil-geoguesser-header-actions");
        expect(map).toMatch(/absolute top-4 left-4[\s\S]{0,900}Quitter la partie/);
        // Overlay de résultat et overlay de countdown.
        const resultIndex = map.indexOf("gamePhase === 'result' && activeSession");
        const summaryIndex = map.indexOf("gamePhase === 'summary' && activeSession");
        expect(resultIndex).toBeGreaterThan(-1);
        expect(summaryIndex).toBeGreaterThan(resultIndex);
        expect(map.slice(resultIndex, summaryIndex)).toContain("Quitter la partie");
        const countdownIndex = map.indexOf("gamePhase === 'countdown' && (");
        expect(countdownIndex).toBeGreaterThan(-1);
        expect(map.slice(countdownIndex, countdownIndex + 2500)).toContain("Quitter la partie");

        // L'abandon nettoie la partie (solo interne inclus).
        const leaveStart = map.indexOf("const handleLeaveSession");
        expect(leaveStart).toBeGreaterThan(-1);
        const leaveFn = map.slice(leaveStart, map.indexOf("const handleReportMap", leaveStart));
        expect(leaveFn).toContain('setGamePhase(\'idle\')');
        expect(leaveFn).toContain("setActiveSession(null)");
        expect(leaveFn).toContain("setGuessResult(null)");
        expect(leaveFn).toContain("setSelectedPosition(null)");
        expect(leaveFn).toContain("leaveGeoguesserSession(roomId)");
    });

    it("en Spécial, cale selectedWorldId sur currentWorldId du serveur et affiche le monde courant", () => {
        const map = codeOnly(read("src/components/worldmap/interactive-map-v2.tsx"));
        expect(map).toContain("state.currentWorldId !== stateRef.currentWorldId");
        expect(map).toContain("activeSession.gameMode !== 'SPECIAL'");
        expect(map).toContain("Number(activeSession.currentWorldId)");
        expect(map).toContain("setSelectedWorldId(worldId)");
        expect(map).toContain("setSelectedPosition(null)");
        expect(map).toContain("if (isNewRound) setSelectedPosition(null)");
        expect(map).toContain("Monde : {activeWorld?.name?.fr");
        expect(map).toContain("Monde de la carte cible (fourni automatiquement)");
    });
});

describe("classements et finitions serveur", () => {
    it("trie les ex æquo de façon déterministe", () => {
        const sorted = sortLadderEntries(
            [
                { userId: "b", bestScore: 50 },
                { userId: "c", bestScore: 10 },
                { userId: "a", bestScore: 50 },
            ],
            10,
        );
        expect(sorted.map((e) => e.userId)).toEqual(["a", "b", "c"]);
    });

    it("all-time : orderBy départage par updatedAt/userId, mensuel : tri JS stable", async () => {
        m.authMock.mockResolvedValue({ user: { id: "u1" } });
        m.getUserContextMock.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            canViewMiniGames: true,
        });
        m.dbMock.geoguesserRank.findMany.mockResolvedValue([]);
        m.dbMock.bombRank.findMany.mockResolvedValue([]);

        await getGeoguesserLadder("guild-1", "all_time");
        await getBombLadder("guild-1", "all_time");
        for (const fn of [m.dbMock.geoguesserRank.findMany, m.dbMock.bombRank.findMany]) {
            expect(fn).toHaveBeenCalledWith(
                expect.objectContaining({
                    orderBy: [
                        { bestScore: "desc" },
                        { updatedAt: "asc" },
                        { userId: "asc" },
                    ],
                    take: 10,
                }),
            );
        }

        const monthlyRows = Array.from({ length: 12 }, (_, i) => ({
            userId: `u-${String(i).padStart(2, "0")}`,
            userName: `U${i}`,
            userAvatar: null,
            _max: { score: i < 2 ? 50 : 10 },
        })).reverse();
        m.dbMock.geoguesserScore.groupBy.mockResolvedValue(monthlyRows);
        m.dbMock.bombScore.groupBy.mockResolvedValue(monthlyRows);

        const geoMonth = await getGeoguesserLadder("guild-1", "month");
        const bombMonth = await getBombLadder("guild-1", "month");
        for (const result of [geoMonth, bombMonth]) {
            expect(result).toHaveLength(10);
            expect(result[0]).toMatchObject({ userId: "u-00", bestScore: 50 });
            expect(result[1]).toMatchObject({ userId: "u-01", bestScore: 50 });
        }
        expect(m.dbMock.geoguesserScore.groupBy.mock.calls[0][0].take).toBeUndefined();
        expect(m.dbMock.bombScore.groupBy.mock.calls[0][0].take).toBeUndefined();
    });

    it("moyenne cumulative avgDistance et persistance Geoguesser", async () => {
        expect(computeCumulativeAverage(0, 0, 300)).toBe(300);
        expect(computeCumulativeAverage(150, 2, 300)).toBe(200);

        const io = makeIo();
        const room = new GeoguesserRoom(io, {
            id: "room-avg",
            guildId: "guild-1",
            maxRounds: 3,
            timePerRound: 30,
        });
        (room as any).players = [
            {
                id: "socket-1",
                userId: "user-1",
                userName: "Alice",
                score: 50,
                hasGuessed: false,
                isConnected: true,
                isSpectator: false,
                totalDistance: 900,
                guessesCount: 3,
                lastGuess: { distance: 100, score: 0, x: 0, y: 0 },
            },
            {
                id: "socket-2",
                userId: "user-2",
                userName: "Bob",
                score: 10,
                hasGuessed: false,
                isConnected: true,
                isSpectator: false,
                totalDistance: 100,
                guessesCount: 1,
                lastGuess: { distance: 100, score: 0, x: 0, y: 0 },
            },
        ];
        (room as any).state = "IN_PROGRESS";
        (room as any).currentRound = 1;
        (room as any).targetMapIds = [12345];
        m.dbMock.geoguesserSession.updateMany.mockResolvedValue({ count: 1 });
        m.dbMock.geoguesserRank.upsert.mockImplementation(async ({ where }: any) => {
            if (where.guildId_userId.userId === "user-1") {
                return {
                    id: "rank-1",
                    bestScore: 20,
                    gamesPlayed: 3,
                    avgDistance: 150,
                };
            }
            return {
                id: "rank-2",
                bestScore: 10,
                gamesPlayed: 1,
                avgDistance: 0,
            };
        });

        await (room as any).endGame();

        expect(m.dbMock.geoguesserScore.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ userId: "user-1", distance: 300 }),
            }),
        );
        expect(m.dbMock.geoguesserRank.update).toHaveBeenCalledWith({
            where: { id: "rank-1" },
            data: { avgDistance: 200, bestScore: 50 },
        });
        expect(m.dbMock.geoguesserRank.update).toHaveBeenCalledWith({
            where: { id: "rank-2" },
            data: { avgDistance: 100 },
        });

        await room.destroy();
    });

    it("aligne event-actions sur le cache lobby réel et nettoie les timers", () => {
        const events = codeOnly(read("src/server/actions/event-actions.ts"));
        expect(events).toContain("lobby:guild:v2:${guildId}");
        expect(events).not.toContain(":geoguesser:rooms");
        expect(events).not.toContain(":skribbl:rooms");

        const geoRoom = codeOnly(read("src/server/games/SigilGuesser/GeoguesserRoom.ts"));
        expect(geoRoom).toContain("endGameTimeout");
        expect(geoRoom).toContain("clearTimeout(this.endGameTimeout)");
        expect(geoRoom).toContain("computeCumulativeAverage");

        const geoManager = codeOnly(read("src/server/games/SigilGuesser/GeoguesserManager.ts"));
        expect(geoManager).toContain("public destroy()");
        expect(geoManager).toContain(".unref?.()");
        expect(geoManager).toContain("clearInterval(this.syncInterval)");

        const bombManager = codeOnly(read("src/server/games/SigilBomb/BombManager.ts"));
        expect(bombManager).toContain("public destroy()");
        expect(bombManager).toContain("r.destroy()");

        const bombRoom = codeOnly(read("src/server/games/SigilBomb/SigilBombRoom.ts"));
        expect(bombRoom).toContain("public destroy()");
    });

    it("Sigil-Bomb construit les index de dictionnaire à la demande et préchauffe au boot", () => {
        const engine = codeOnly(read("src/server/games/SigilBomb/BombDictionary.ts"));
        expect(engine).toContain("getSyllableIndex");
        expect(engine).toContain("getHintIndex");
        expect(engine).toContain("getDeconstructions");
        expect(engine).toContain("public prewarmIndex(mode: DictionaryMode)");
        expect(engine).not.toContain("this.indices = {");
        expect(engine).not.toContain("this.hintIndices = {");
        // Le mode par défaut (Dofus) est construit sans forcer fr/mixed au constructeur.
        expect(engine).toContain("private readonly syllableIndices = new Map<DictionaryMode");

        const bombRoom = codeOnly(read("src/server/games/SigilBomb/SigilBombRoom.ts"));
        expect(bombRoom).toContain("public static prewarmDictionary()");
        expect(bombRoom).toContain('prewarmIndex("dofus")');
        expect(bombRoom).toContain("unref?.()");

        const bombManager = codeOnly(read("src/server/games/SigilBomb/BombManager.ts"));
        expect(bombManager).toContain("SigilBombRoom.prewarmDictionary()");
    });
});
