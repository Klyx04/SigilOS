import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const m = vi.hoisted(() => ({
    headersMock: vi.fn(),
    cookiesMock: vi.fn(),
    rateLimitMock: vi.fn(),
    loggerMock: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
    },
    redisMock: {
        status: "ready",
        get: vi.fn(),
        set: vi.fn(),
        del: vi.fn(),
    },
    dbMock: {
        userProfile: { findFirst: vi.fn() },
        miniGameStatus: { findUnique: vi.fn(), findMany: vi.fn() },
        platformConfig: { findUnique: vi.fn(), upsert: vi.fn() },
        geoguesserSession: { updateMany: vi.fn(), deleteMany: vi.fn() },
        geoguesserSessionPlayer: { updateMany: vi.fn() },
        geoguesserScore: { create: vi.fn(), groupBy: vi.fn() },
        geoguesserRank: { upsert: vi.fn(), update: vi.fn(), findMany: vi.fn() },
        publicGuesserScore: { create: vi.fn(), deleteMany: vi.fn() },
        publicGuesserRank: {
            upsert: vi.fn(),
            update: vi.fn(),
            deleteMany: vi.fn(),
            findMany: vi.fn(),
            findUnique: vi.fn(),
            count: vi.fn(),
        },
    },
    worldMapMock: {
        loadData: vi.fn(),
        getRandomMaps: vi.fn(),
        getMap: vi.fn(),
        calculateScore: vi.fn(),
        setBlacklist: vi.fn(),
    },
}));

vi.mock("next/headers", () => ({
    headers: m.headersMock,
    cookies: m.cookiesMock,
}));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: m.rateLimitMock }));
vi.mock("@/lib/logger", () => ({ logger: m.loggerMock }));
vi.mock("@/lib/prisma", () => ({ db: m.dbMock }));
vi.mock("@/lib/redis", () => ({ redis: m.redisMock, default: m.redisMock }));
vi.mock("@/server/games/SigilGuesser/WorldMapService", () => ({
    WorldMapService: { getInstance: () => m.worldMapMock },
}));

process.env.AUTH_SECRET =
    process.env.AUTH_SECRET || "test-secret-public-guesser-multi-0123456789";

import {
    buildPublicGuesserRoomShareUrl,
    normalizePublicRoomCode,
    sanitizeRoomParam,
} from "@/lib/mini-game-room-link";
import {
    PUBLIC_GUESSER_DEV_GUEST_SECRET_FALLBACK,
    PUBLIC_GUESSER_GUEST_COOKIE,
    PUBLIC_GUESSER_GUEST_COOKIE_TTL_SECONDS,
    generatePublicGuestId,
    generatePublicGuestPseudo,
    generatePublicRoomId,
    getPublicGuesserGuestSecret,
    isPublicRoomId,
    isValidPublicGuestId,
    normalizePublicRoomId,
    openPublicGuestCookie,
    parseGuestActorId,
    readPublicGuestCookieFromHeader,
    sanitizePublicGuestPseudo,
    sealPublicGuestCookie,
    toGuestActorId,
    validatePublicGuestPseudo,
} from "@/lib/public-guesser-guest";
import {
    PUBLIC_GUESSER_LADDER_LIMIT,
    PUBLIC_GUESSER_RETENTION_DAYS,
    clampPublicLadderLimit,
    comparePublicLadderEntries,
    publicGuesserRetentionCutoff,
    sortPublicLadderEntries,
} from "@/lib/public-guesser-ladder";
import { resolveGameIdentity } from "@/server/games/game-identity";
import {
    resolveGameActorId,
    resolvePublicGuestIdentity,
} from "@/server/games/public-guest-identity";
import { GeoguesserManager } from "@/server/games/SigilGuesser/GeoguesserManager";
import { GeoguesserRoom } from "@/server/games/SigilGuesser/GeoguesserRoom";
import { invalidateMiniGamesStatusCache } from "@/server/games/mini-games-status";
import { ensurePublicGuesserGuest } from "@/server/actions/public-guesser-guest-actions";
import { getPublicGuesserLadder } from "@/server/actions/public-guesser-ladder-actions";
import {
    clampBadgeRect,
    computeEdgeIndicator,
    placeBadgeAvoiding,
} from "@/lib/guess-map-overlay";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const codeOf = (path: string) =>
    read(path)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const GUEST_ID = "guest0123456789abcdef";
const GUEST_ID_2 = "guestfedcba9876543210";
const GUEST_USER_ID = toGuestActorId(GUEST_ID);

function logsContaining(value: string): boolean {
    const all = [
        ...m.loggerMock.error.mock.calls,
        ...m.loggerMock.warn.mock.calls,
        ...m.loggerMock.info.mock.calls,
        ...m.loggerMock.debug.mock.calls,
    ];
    return JSON.stringify(all).includes(value);
}

function makeIo() {
    return {
        to: () => ({ emit: vi.fn() }),
        emit: vi.fn(),
    } as any;
}

function makeSocket(
    id = "socket-1",
    options: {
        userId?: string;
        guest?: { guestId: string; pseudo: string };
        guildId?: string;
        ip?: string;
    } = {},
) {
    const handlers = new Map<string, (...args: any[]) => any>();
    const socket: any = {
        id,
        data: {
            ...(options.userId ? { userId: options.userId } : {}),
            ...(options.guest ? { guest: options.guest } : {}),
        },
        handshake: {
            query: { guildId: options.guildId ?? "guild-1" },
            headers: options.ip ? { "x-real-ip": options.ip } : {},
            address: options.ip ?? undefined,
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
    m.rateLimitMock.mockResolvedValue({ success: true, remaining: 9, reset: Date.now() + 60_000 });
    m.headersMock.mockResolvedValue(new Headers({ "x-real-ip": "203.0.113.20" }));
    m.dbMock.miniGameStatus.findUnique.mockResolvedValue(null);
    m.dbMock.platformConfig.findUnique.mockResolvedValue(null);
    m.dbMock.geoguesserSession.updateMany.mockResolvedValue({ count: 1 });
    m.dbMock.geoguesserSession.deleteMany.mockResolvedValue({ count: 1 });
    m.dbMock.geoguesserSessionPlayer.updateMany.mockResolvedValue({ count: 1 });
    m.dbMock.publicGuesserScore.create.mockResolvedValue({});
    m.dbMock.publicGuesserScore.deleteMany.mockResolvedValue({ count: 0 });
    m.dbMock.publicGuesserRank.deleteMany.mockResolvedValue({ count: 0 });
});

describe("règles pures — pseudo invité (borné, filtré, sans PII)", () => {
    it("accepte un pseudo valide et le normalise", () => {
        expect(validatePublicGuestPseudo("  Explorateur  42 ")).toEqual({
            ok: true,
            value: "Explorateur 42",
        });
        expect(validatePublicGuestPseudo("Élève_Dofus-7").ok).toBe(true);
    });

    it("refuse bornes, caractères interdits, PII, noms réservés et grossièretés", () => {
        const invalid: unknown[] = [
            null,
            "",
            "ab",
            "a".repeat(21),
            "pseudo<script>",
            "test@example.com",
            "https://evil.example",
            "0612345678",
            "123456",
            "Admin",
            "SIGILOS",
            "Modérateur",
            "connard",
            "Putain de nom",
        ];
        for (const candidate of invalid) {
            const result = validatePublicGuestPseudo(candidate);
            expect(result.ok, String(candidate)).toBe(false);
        }
        expect(sanitizePublicGuestPseudo("Admin")).toBe("Joueur");
        const generated = generatePublicGuestPseudo();
        expect(validatePublicGuestPseudo(generated).ok).toBe(true);
    });
});

describe("règles pures — identité invité signée", () => {
    it("scelle et relit une identité sans exposer le pseudo ni le guestId en clair", () => {
        const sealed = sealPublicGuestCookie({ guestId: GUEST_ID, pseudo: "Explorateur" });
        expect(sealed).not.toContain(GUEST_ID);
        expect(sealed).not.toContain("Explorateur");
        expect(openPublicGuestCookie(sealed)).toEqual({
            guestId: GUEST_ID,
            pseudo: "Explorateur",
        });
    });

    it("refuse jeton falsifié, expiré ou mauvais secret (fail-closed)", () => {
        const sealed = sealPublicGuestCookie({ guestId: GUEST_ID, pseudo: "Explorateur" });
        const forged = sealed.split(".");
        forged[3] = `${forged[3].slice(0, -1)}${forged[3].endsWith("A") ? "B" : "A"}`;
        expect(openPublicGuestCookie(forged.join("."))).toBeNull();
        expect(openPublicGuestCookie("g1.a.b.c")).toBeNull();
        const expired = sealPublicGuestCookie(
            { guestId: GUEST_ID, pseudo: "Explorateur" },
            1_000,
            60,
        );
        expect(openPublicGuestCookie(expired, 1_000 + 61_000)).toBeNull();
        expect(
            openPublicGuestCookie(
                sealPublicGuestCookie({ guestId: GUEST_ID, pseudo: "Explorateur" }, 1_000),
                1_000,
                "autre-secret-de-test-0123456789",
            ),
        ).toBeNull();
    });

    it("génère des identifiants aléatoires valides", () => {
        const first = generatePublicGuestId();
        const second = generatePublicGuestId();
        expect(isValidPublicGuestId(first)).toBe(true);
        expect(first).not.toBe(second);
        expect(parseGuestActorId(toGuestActorId(first))).toBe(first);
        expect(parseGuestActorId("real-user-id")).toBeNull();
    });

    it("extrait le cookie invité d'un en-tête Cookie complet", () => {
        const sealed = sealPublicGuestCookie({ guestId: GUEST_ID, pseudo: "Explorateur" });
        const header = `theme=dark; ${PUBLIC_GUESSER_GUEST_COOKIE}=${sealed}; sigilos_locale=fr`;
        expect(readPublicGuestCookieFromHeader(header)).toEqual({
            guestId: GUEST_ID,
            pseudo: "Explorateur",
        });
        expect(readPublicGuestCookieFromHeader("theme=dark")).toBeNull();
        expect(readPublicGuestCookieFromHeader(null)).toBeNull();
    });

    it("secret : dédié puis AUTH_SECRET, repli dev explicite, échec en production", () => {
        const dedicated = "dedicated-public-guest-secret-0123456789";
        const fallback = "auth-secret-fallback-0123456789";
        expect(
            getPublicGuesserGuestSecret({
                PUBLIC_GUESSER_GUEST_SECRET: dedicated,
                AUTH_SECRET: fallback,
                NODE_ENV: "production",
            } as NodeJS.ProcessEnv),
        ).toBe(dedicated);
        expect(
            getPublicGuesserGuestSecret({
                AUTH_SECRET: fallback,
                NODE_ENV: "production",
            } as NodeJS.ProcessEnv),
        ).toBe(fallback);
        expect(
            getPublicGuesserGuestSecret({ NODE_ENV: "development" } as NodeJS.ProcessEnv),
        ).toBe(PUBLIC_GUESSER_DEV_GUEST_SECRET_FALLBACK);
        expect(() =>
            getPublicGuesserGuestSecret({ NODE_ENV: "production" } as NodeJS.ProcessEnv),
        ).toThrow();
    });
});

describe("règles pures — scope public et salons", () => {
    it("normalise et valide les identifiants de salon public", () => {
        const roomId = generatePublicRoomId();
        expect(isPublicRoomId(roomId)).toBe(true);
        expect(normalizePublicRoomId("abc123")).toBe("public:ABC123");
        expect(normalizePublicRoomId("public:abc123")).toBe("public:ABC123");
        expect(normalizePublicRoomId("bad room")).toBeNull();
        expect(normalizePublicRoomId("")).toBeNull();
        expect(isPublicRoomId("GEO-AB12")).toBe(false);
    });

    it("construit un lien de partage public sans casser le lien de guilde", () => {
        expect(sanitizeRoomParam("public:ABC123")).toBe("public:ABC123");
        expect(normalizePublicRoomCode("abc123")).toBe("public:ABC123");
        expect(buildPublicGuesserRoomShareUrl("https://sigilos.fr/", "public:ABC123")).toBe(
            "https://sigilos.fr/sigil-guesser?room=public%3AABC123",
        );
        expect(() => buildPublicGuesserRoomShareUrl("https://sigilos.fr", "GEO-AB12")).toThrow();
    });
});

describe("règles pures — classement public séparé", () => {
    it("tie-break déterministe : score desc, ancienneté asc, guestId asc", () => {
        const rows = [
            { guestId: "b", bestScore: 50, updatedAt: new Date("2027-01-02T00:00:00Z") },
            { guestId: "a", bestScore: 50, updatedAt: new Date("2027-01-02T00:00:00Z") },
            { guestId: "c", bestScore: 50, updatedAt: new Date("2027-01-01T00:00:00Z") },
            { guestId: "d", bestScore: 90, updatedAt: new Date("2027-01-03T00:00:00Z") },
        ];
        const sorted = sortPublicLadderEntries(rows, 3);
        expect(sorted.map((entry) => entry.guestId)).toEqual(["d", "c", "a"]);
        expect(comparePublicLadderEntries(rows[0], rows[1])).toBeGreaterThan(0);
    });

    it("borne le classement à 20 et calcule la rétention à 90 jours", () => {
        expect(PUBLIC_GUESSER_LADDER_LIMIT).toBe(20);
        expect(clampPublicLadderLimit(999)).toBe(20);
        expect(clampPublicLadderLimit(0)).toBe(1);
        const now = Date.parse("2027-06-01T00:00:00Z");
        expect(now - publicGuesserRetentionCutoff(now).getTime()).toBe(
            PUBLIC_GUESSER_RETENTION_DAYS * 24 * 60 * 60 * 1000,
        );
    });
});

describe("identité publique — handshake et isolation guilde", () => {
    it("accepte un invité vérifié uniquement pour le scope public", () => {
        const socket = {
            data: { guest: { guestId: GUEST_ID, pseudo: "Explorateur" } },
            handshake: { query: { guildId: "guild-1" } },
        } as any;
        expect(resolvePublicGuestIdentity(socket)).toEqual({
            guestId: GUEST_ID,
            userId: GUEST_USER_ID,
            userName: "Explorateur",
            scope: "public",
        });
        expect(resolveGameActorId(socket)).toEqual({
            actorId: GUEST_USER_ID,
            isGuest: true,
        });
    });

    it("refuse un invité sans cookie valide ou avec un champ client", async () => {
        expect(resolvePublicGuestIdentity({ data: {} } as any)).toBeNull();
        expect(
            resolvePublicGuestIdentity({ data: { userId: "client-forged" } } as any),
        ).toBeNull();
        expect(
            resolvePublicGuestIdentity({
                data: { guest: { guestId: "short", pseudo: "Explorateur" } },
            } as any),
        ).toBeNull();
        await expect(
            resolveGameIdentity({ data: { userId: "u" } } as any, "guild-1"),
        ).resolves.toBeNull();
    });

    it("privilégie la session pour la guilde, jamais l'invité", () => {
        const socket = {
            data: {
                userId: "user-42",
                guest: { guestId: GUEST_ID, pseudo: "Explorateur" },
            },
        } as any;
        expect(resolveGameActorId(socket)).toEqual({ actorId: "user-42", isGuest: false });
        expect(resolvePublicGuestIdentity(socket)?.userId).toBe(GUEST_USER_ID);
    });

    it("le handshake WS n'attribue jamais socket.data.userId à un invité", () => {
        const server = codeOf("src/server/websocket/server.ts");
        expect(server).toContain("readPublicGuestCookieFromHeader");
        expect(server).toContain("socket.data.guest =");
        expect(server).toContain("socket.data.userId = token.sub");
        expect(server).not.toMatch(/socket\.data\.userId\s*=\s*guest/);
        expect(server).not.toMatch(/socket\.data\.userId\s*=\s*.*pseudo/);
        expect(server).toContain("salon guilde refusé (scope public uniquement)");
        expect(server).not.toMatch(/isMemberOfGuild\([^)]*guest/i);
        expect(server).not.toContain("(IP: ${ip})");
        const gameIdentity = codeOf("src/server/games/game-identity.ts");
        expect(gameIdentity).not.toContain("guest");
        expect(gameIdentity).toContain("socket.data?.userId");
    });
});

describe("émission du cookie invité (action serveur)", () => {
    it("crée un cookie httpOnly chiffré, sans PII, et le réutilise", async () => {
        const store = new Map<string, string>();
        const get = vi.fn((name: string) =>
            store.has(name) ? { value: store.get(name) } : undefined,
        );
        const set = vi.fn((name: string, value: string) => {
            store.set(name, value);
        });
        m.cookiesMock.mockResolvedValue({ get, set });

        const first = await ensurePublicGuesserGuest("Explorateur");
        expect(first).toEqual({ pseudo: "Explorateur" });
        expect(set).toHaveBeenCalledWith(
            PUBLIC_GUESSER_GUEST_COOKIE,
            expect.any(String),
            expect.objectContaining({
                httpOnly: true,
                sameSite: "lax",
                path: "/",
                maxAge: PUBLIC_GUESSER_GUEST_COOKIE_TTL_SECONDS,
            }),
        );
        const sealed = String(set.mock.calls[0][1]);
        expect(sealed).not.toContain("Explorateur");
        expect(sealed).not.toContain("203.0.113.20");
        const opened = openPublicGuestCookie(sealed);
        expect(opened?.pseudo).toBe("Explorateur");
        expect(isValidPublicGuestId(opened?.guestId)).toBe(true);

        const second = await ensurePublicGuesserGuest();
        expect(second).toEqual({ pseudo: "Explorateur" });
        const sealedAgain = String(set.mock.calls.at(-1)![1]);
        expect(openPublicGuestCookie(sealedAgain)?.guestId).toBe(opened?.guestId);
        expect(sealedAgain).not.toBe(sealed);
        expect(logsContaining("203.0.113.20")).toBe(false);
    });

    it("refuse un pseudo invalide et les dépassements de quota sans poser de cookie", async () => {
        const set = vi.fn();
        m.cookiesMock.mockResolvedValue({ get: vi.fn(), set });

        const invalid = await ensurePublicGuesserGuest("Admin");
        expect(invalid).toEqual({ error: expect.any(String) });
        expect(set).not.toHaveBeenCalled();

        m.rateLimitMock.mockResolvedValueOnce({ success: false, remaining: 0, reset: Date.now() });
        const limited = await ensurePublicGuesserGuest("Explorateur");
        expect(limited).toEqual({ error: expect.any(String) });
        expect(set).not.toHaveBeenCalled();
        expect(m.rateLimitMock).toHaveBeenCalledWith(
            expect.stringContaining("203.0.113.20"),
            expect.any(Number),
            expect.any(Number),
        );
        expect(logsContaining("203.0.113.20")).toBe(false);
    });
});

describe("salons publics — accès, maintenance, quotas, capacité", () => {
    it("refuse création et join publics sans cookie invité valide", async () => {
        const manager = new GeoguesserManager(makeIo());
        const { socket, handlers } = makeSocket("socket-no-guest", { userId: "user-1" });
        manager.registerSocket(socket);
        try {
            await handlers.get("geoguesser:public:create")!({});
            expect(socket.emit).toHaveBeenCalledWith("geoguesser:error", {
                message: expect.stringContaining("Cookie invité requis"),
            });
            await handlers.get("geoguesser:room:join")!({ roomId: "public:ABC123" });
            expect(socket.emit).toHaveBeenCalledWith("geoguesser:error", {
                message: expect.stringContaining("Cookie invité requis"),
            });
            expect((manager as any).rooms.size).toBe(0);
            expect(m.rateLimitMock).not.toHaveBeenCalled();
        } finally {
            manager.destroy();
        }
    });

    it("crée un salon public avec code serveur `public:*` et quotas invité/IP fail-closed", async () => {
        const manager = new GeoguesserManager(makeIo());
        const { socket, handlers } = makeSocket("socket-guest-1", {
            guest: { guestId: GUEST_ID, pseudo: "Explorateur" },
            ip: "203.0.113.77",
        });
        manager.registerSocket(socket);
        try {
            await handlers.get("geoguesser:public:create")!({ maxRounds: 5, timePerRound: 30 });
            const joined = socket.emit.mock.calls.find(
                (call: any[]) => call[0] === "geoguesser:room:joined",
            );
            expect(joined?.[1]).toEqual({
                roomId: expect.stringMatching(/^public:[A-Z0-9]{6}$/),
                scope: "public",
            });
            const roomId = joined[1].roomId as string;
            expect((manager as any).rooms.get(roomId)?.getScope()).toBe("public");
            expect((manager as any).rooms.get(roomId)?.guildId).toBe("");
            expect(m.rateLimitMock).toHaveBeenCalledWith(
                `geo:public:create:${GUEST_USER_ID}`,
                1,
                60_000,
            );
            expect(m.rateLimitMock).toHaveBeenCalledWith(
                "geo:public:create:ip:203.0.113.77",
                5,
                60_000,
            );
            expect(logsContaining("203.0.113.77")).toBe(false);

            socket.emit.mockClear();
            m.rateLimitMock.mockResolvedValueOnce({
                success: false,
                remaining: 0,
                reset: Date.now(),
            });
            await handlers.get("geoguesser:public:create")!({});
            expect(socket.emit).toHaveBeenCalledWith("geoguesser:error", {
                message: expect.stringMatching(/Trop de requêtes/),
            });
            // Un seul salon créé : le second appel a été refusé par le quota.
            let publicRooms = 0;
            (manager as any).rooms.forEach((room: GeoguesserRoom) => {
                if (room.getScope() === "public") publicRooms++;
            });
            expect(publicRooms).toBe(1);
        } finally {
            manager.destroy();
        }
    });

    it("échoue fermé si le limiteur Redis lève une erreur", async () => {
        m.rateLimitMock.mockRejectedValueOnce(new Error("redis down"));
        const manager = new GeoguesserManager(makeIo());
        const { socket, handlers } = makeSocket("socket-guest-err", {
            guest: { guestId: GUEST_ID, pseudo: "Explorateur" },
            ip: "203.0.113.78",
        });
        manager.registerSocket(socket);
        try {
            await handlers.get("geoguesser:public:create")!({});
            expect(socket.emit).toHaveBeenCalledWith("geoguesser:error", {
                message: expect.stringMatching(/Trop de requêtes/),
            });
            expect((manager as any).rooms.size).toBe(0);
        } finally {
            manager.destroy();
        }
    });

    it("respecte la maintenance MiniGameStatus sur création et join publics", async () => {
        m.dbMock.miniGameStatus.findUnique.mockResolvedValue({
            isEnabled: false,
            maintenanceMsg: "Salons publics en maintenance",
        });
        const manager = new GeoguesserManager(makeIo());
        const { socket, handlers } = makeSocket("socket-guest-maint", {
            guest: { guestId: GUEST_ID, pseudo: "Explorateur" },
        });
        manager.registerSocket(socket);
        try {
            await handlers.get("geoguesser:public:create")!({});
            expect(socket.emit).toHaveBeenCalledWith("geoguesser:error", {
                message: "Salons publics en maintenance",
            });
            await handlers.get("geoguesser:room:join")!({ roomId: "public:ABC123" });
            expect((manager as any).rooms.size).toBe(0);
            expect(m.rateLimitMock).not.toHaveBeenCalled();
        } finally {
            manager.destroy();
        }
    });

    it("rejoint un salon public par code, y compris comme spectateur, sans dépasser 8 joueurs", async () => {
        const manager = new GeoguesserManager(makeIo());
        const host = makeSocket("socket-host", {
            guest: { guestId: GUEST_ID, pseudo: "Hôte" },
            ip: "203.0.113.80",
        });
        manager.registerSocket(host.socket);
        try {
            await host.handlers.get("geoguesser:public:create")!({});
            const roomId = host.socket.emit.mock.calls.find(
                (call: any[]) => call[0] === "geoguesser:room:joined",
            )?.[1].roomId as string;

            const second = makeSocket("socket-guest-2", {
                guest: { guestId: GUEST_ID_2, pseudo: "Invité" },
                ip: "203.0.113.81",
            });
            manager.registerSocket(second.socket);
            await second.handlers.get("geoguesser:room:join")!({ roomId });
            expect(second.socket.emit).toHaveBeenCalledWith("geoguesser:room:joined", {
                roomId,
                scope: "public",
            });
            const room = (manager as any).rooms.get(roomId) as GeoguesserRoom;
            expect(room.getPublicInfo(roomId).playerCount).toBe(2);

            const spectatorId = "guestSpectator0123456789";
            const spectator = makeSocket("socket-spec", {
                guest: { guestId: spectatorId, pseudo: "Observateur" },
                ip: "203.0.113.82",
            });
            manager.registerSocket(spectator.socket);
            await spectator.handlers.get("geoguesser:room:join")!({
                roomId,
                isSpectator: true,
            });
            expect(room.isSpectator("socket-spec")).toBe(true);

            const joinUnknown = makeSocket("socket-unknown", {
                guest: { guestId: "guestUnknown0123456789", pseudo: "Errant" },
            });
            manager.registerSocket(joinUnknown.socket);
            await joinUnknown.handlers.get("geoguesser:room:join")!({
                roomId: "public:ZZZZZZ",
            });
            expect(joinUnknown.socket.emit).toHaveBeenCalledWith("geoguesser:error", {
                message: expect.stringContaining("introuvable"),
            });
        } finally {
            manager.destroy();
        }
    });

    it("plafonne 8 joueurs + spectateurs et l'hôte reste serveur", () => {
        const room = new GeoguesserRoom(makeIo(), {
            id: "public:AB12CD",
            scope: "public",
            maxRounds: 3,
            timePerRound: 30,
        });
        const sockets = Array.from({ length: 9 }, (_, index) =>
            makeSocket(`socket-${index}`, {
                guest: {
                    guestId: `guestPlayer012345678${index}`,
                    pseudo: `Joueur${index}`,
                },
            }).socket,
        );
        for (let index = 0; index < 8; index++) {
            expect(
                room.addPlayer(sockets[index], {
                    userId: toGuestActorId(`guestPlayer012345678${index}`),
                    userName: `Joueur${index}`,
                }),
            ).toBe(true);
        }
        expect(
            room.addPlayer(sockets[8], {
                userId: toGuestActorId("guestPlayer0123456788"),
                userName: "Joueur8",
            }),
        ).toBe(false);
        expect(room.isHost("socket-0")).toBe(true);
        expect(room.isHost("socket-1")).toBe(false);

        const spectator = makeSocket("socket-spectator", {
            guest: { guestId: "guestSpec0123456789ab", pseudo: "Spec" },
        }).socket;
        expect(
            room.addPlayer(spectator, {
                userId: toGuestActorId("guestSpec0123456789ab"),
                userName: "Spec",
                isSpectator: true,
            }),
        ).toBe(true);
        expect(
            room.isHost("socket-spectator"),
        ).toBe(false);
        void room.destroy();
    });

    it("nettoie les salons publics expirés ou vides", async () => {
        const manager = new GeoguesserManager(makeIo());
        try {
            const { socket, handlers } = makeSocket("socket-sweep", {
                guest: { guestId: GUEST_ID, pseudo: "Explorateur" },
            });
            manager.registerSocket(socket);
            await handlers.get("geoguesser:public:create")!({});
            const roomId = socket.emit.mock.calls.find(
                (call: any[]) => call[0] === "geoguesser:room:joined",
            )?.[1].roomId as string;
            const room = (manager as any).rooms.get(roomId) as GeoguesserRoom;
            expect(await manager.sweepPublicRooms(Date.now())).toBe(0);
            (room as any).createdAt = Date.now() - 31 * 60 * 1000;
            expect(room.isExpired()).toBe(true);
            expect(await manager.sweepPublicRooms()).toBe(1);
            expect((manager as any).rooms.has(roomId)).toBe(false);
        } finally {
            manager.destroy();
        }
    });
});

describe("salon public — anti-triche, persistance séparée", () => {
    it("ne fuit jamais le mapId en IN_PROGRESS et n'expose ni guildId ni targetMapIds", () => {
        const emit = vi.fn();
        const io = { to: () => ({ emit }) } as any;
        const room = new GeoguesserRoom(io, {
            id: "public:AB12CD",
            scope: "public",
            maxRounds: 5,
            timePerRound: 30,
        });
        (room as any).players = [
            {
                id: "socket-guest",
                userId: GUEST_USER_ID,
                userName: "Explorateur",
                score: 0,
                hasGuessed: false,
                isConnected: true,
                isSpectator: false,
                totalDistance: 0,
                guessesCount: 0,
                lastGuess: null,
            },
        ];
        (room as any).targetMapIds = [241970192];
        (room as any).currentRound = 1;
        (room as any).currentMapToken = "jeton-opaque";
        (room as any).state = "IN_PROGRESS";
        emit.mockClear();
        room.syncState();
        const payload = emit.mock.calls.at(-1)![1];
        expect(payload.scope).toBe("public");
        expect(payload.guildId).toBeUndefined();
        expect(payload.currentMapId).toBeUndefined();
        expect(payload.targetMapIds).toBeUndefined();
        expect(payload.currentMapToken).toBe("jeton-opaque");
        expect(JSON.stringify(payload)).not.toContain("241970192");
        expect(payload.youUserId).toBe(GUEST_USER_ID);
        expect(payload.hostId).toBe(GUEST_USER_ID);
        expect(payload.currentWorldId).toBeUndefined();
        void room.destroy();
    });

    it("expose currentWorldId uniquement en SPECIAL (jamais mapId/coordonnées avant révélation)", () => {
        m.worldMapMock.getMap.mockImplementation((id: number) =>
            id === 241970192
                ? { id, x: 31, y: 65, worldMap: 43, outdoor: true, subAreaId: 1 }
                : undefined,
        );
        const emit = vi.fn();
        const io = { to: () => ({ emit }) } as any;
        const room = new GeoguesserRoom(io, {
            id: "public:SP12CD",
            scope: "public",
            maxRounds: 5,
            timePerRound: 30,
        });
        (room as any).players = [
            {
                id: "socket-guest",
                userId: GUEST_USER_ID,
                userName: "Explorateur",
                score: 0,
                hasGuessed: false,
                isConnected: true,
                isSpectator: false,
                totalDistance: 0,
                guessesCount: 0,
                lastGuess: null,
            },
        ];
        (room as any).targetMapIds = [241970192];
        (room as any).currentRound = 1;
        (room as any).currentMapToken = "jeton-opaque";
        (room as any).state = "IN_PROGRESS";

        emit.mockClear();
        room.syncState();
        const normalPayload = emit.mock.calls.at(-1)![1];
        expect(normalPayload.currentWorldId).toBeUndefined();
        expect(JSON.stringify(normalPayload)).not.toContain("241970192");

        (room as any).gameMode = "SPECIAL";
        emit.mockClear();
        room.syncState();
        const specialPayload = emit.mock.calls.at(-1)![1];
        expect(specialPayload.currentWorldId).toBe(43);
        expect(specialPayload.currentMapId).toBeUndefined();
        expect(specialPayload.currentMapToken).toBe("jeton-opaque");
        expect(specialPayload.targetMapIds).toBeUndefined();
        expect(JSON.stringify(specialPayload)).not.toContain("241970192");
        expect(JSON.stringify(specialPayload)).not.toContain('"x"');
        expect(JSON.stringify(specialPayload)).not.toContain('"y"');

        (room as any).state = "RESULT";
        emit.mockClear();
        room.syncState();
        const resultPayload = emit.mock.calls.at(-1)![1];
        expect(resultPayload.currentWorldId).toBe(43);
        expect(resultPayload.currentMapId).toBe(241970192);
        expect(resultPayload.currentMapToken).toBeUndefined();
        void room.destroy();
    });

    it("écrit uniquement dans PublicGuesserScore/Rank (jamais les tables de guilde)", async () => {
        m.dbMock.publicGuesserRank.upsert.mockResolvedValue({
            id: "pub-rank-1",
            bestScore: 100,
            gamesPlayed: 1,
            avgDistance: 150,
        });
        const room = new GeoguesserRoom(makeIo(), {
            id: "public:AB12CD",
            scope: "public",
            maxRounds: 5,
            timePerRound: 30,
        });
        (room as any).players = [
            {
                id: "socket-1",
                userId: GUEST_USER_ID,
                userName: "Explorateur",
                score: 500,
                hasGuessed: false,
                isConnected: true,
                isSpectator: false,
                totalDistance: 300,
                guessesCount: 2,
                lastGuess: { distance: 100, score: 0, x: 0, y: 0 },
            },
            {
                id: "socket-2",
                userId: toGuestActorId(GUEST_ID_2),
                userName: "Invité",
                score: 300,
                hasGuessed: false,
                isConnected: true,
                isSpectator: false,
                totalDistance: 500,
                guessesCount: 2,
                lastGuess: { distance: 250, score: 0, x: 0, y: 0 },
            },
        ];
        (room as any).state = "IN_PROGRESS";
        await (room as any).endGame();

        expect(m.dbMock.geoguesserSession.updateMany).not.toHaveBeenCalled();
        expect(m.dbMock.geoguesserSessionPlayer.updateMany).not.toHaveBeenCalled();
        expect(m.dbMock.geoguesserScore.create).not.toHaveBeenCalled();
        expect(m.dbMock.geoguesserRank.upsert).not.toHaveBeenCalled();
        expect(m.dbMock.geoguesserRank.update).not.toHaveBeenCalled();

        expect(m.dbMock.publicGuesserScore.create).toHaveBeenCalledTimes(2);
        expect(m.dbMock.publicGuesserScore.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                guestId: GUEST_ID,
                pseudo: "Explorateur",
                score: 500,
                distance: 150,
                gameMode: "NORMAL",
            }),
        });
        expect(m.dbMock.publicGuesserRank.upsert).toHaveBeenCalledWith(
            expect.objectContaining({ where: { guestId: GUEST_ID } }),
        );
        expect(m.dbMock.publicGuesserRank.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "pub-rank-1" },
                data: expect.objectContaining({ bestScore: 500 }),
            }),
        );
        expect(m.dbMock.publicGuesserScore.deleteMany).toHaveBeenCalledWith({
            where: { createdAt: { lt: expect.any(Date) } },
        });
        expect(m.dbMock.publicGuesserRank.deleteMany).toHaveBeenCalledWith({
            where: { updatedAt: { lt: expect.any(Date) } },
        });

        await room.destroy();
        expect(m.dbMock.geoguesserSession.deleteMany).not.toHaveBeenCalled();
    });

    it("ignore une partie publique solo (pas de score public sans adversaire)", async () => {
        const room = new GeoguesserRoom(makeIo(), {
            id: "public:SOLO01",
            scope: "public",
        });
        (room as any).players = [
            {
                id: "socket-1",
                userId: GUEST_USER_ID,
                userName: "Explorateur",
                score: 500,
                hasGuessed: false,
                isConnected: true,
                isSpectator: false,
                totalDistance: 0,
                guessesCount: 1,
                lastGuess: null,
            },
        ];
        await (room as any).endGame();
        expect(m.dbMock.publicGuesserScore.create).not.toHaveBeenCalled();
        expect(m.dbMock.publicGuesserRank.upsert).not.toHaveBeenCalled();
        await room.destroy();
    });

    it("garde le Host/Spectator côté serveur et laisse les managers sans IP/snowflake dans les logs", () => {
        const managerSource = codeOf("src/server/games/SigilGuesser/GeoguesserManager.ts");
        expect(managerSource).toContain("resolvePublicGuestIdentity");
        expect(managerSource).toContain("geo:public:create:");
        expect(managerSource).toContain("geo:public:join:");
        expect(managerSource).toContain("sweepPublicRooms");
        expect(managerSource).toContain("publicSweepInterval");
        expect(managerSource).toContain(".unref?.()");
        expect(managerSource).not.toContain("console.log");
        const roomSource = codeOf("src/server/games/SigilGuesser/GeoguesserRoom.ts");
        expect(roomSource).toContain("persistPublicScores");
        expect(roomSource).toContain("this.scope === \"public\"");
        expect(roomSource).toContain("db.publicGuesserScore");
        expect(roomSource).toContain("db.publicGuesserRank");
    });
});

describe("classement public — action bornée et isolée des ladders de guilde", () => {
    it("retourne le top 20 sans guestId et le rang personnel via cookie, tie-break déterministe", async () => {
        const sealed = sealPublicGuestCookie({ guestId: GUEST_ID, pseudo: "Moi" });
        m.cookiesMock.mockResolvedValue({
            get: (name: string) => (name === PUBLIC_GUESSER_GUEST_COOKIE ? { value: sealed } : undefined),
        });
        m.dbMock.publicGuesserRank.findMany.mockResolvedValue([
            { guestId: "g-top", pseudo: "Top", bestScore: 900, gamesPlayed: 2 },
        ]);
        const updatedAt = new Date("2027-01-02T00:00:00Z");
        m.dbMock.publicGuesserRank.findUnique.mockResolvedValue({
            guestId: GUEST_ID,
            pseudo: "Moi",
            bestScore: 400,
            gamesPlayed: 3,
            updatedAt,
        });
        m.dbMock.publicGuesserRank.count.mockResolvedValue(4);

        const result = await getPublicGuesserLadder();
        expect(result).toEqual({
            entries: [{ rank: 1, pseudo: "Top", bestScore: 900, gamesPlayed: 2 }],
            me: { rank: 5, pseudo: "Moi", bestScore: 400, gamesPlayed: 3 },
        });
        expect(result.entries[0]).not.toHaveProperty("guestId");
        expect(m.dbMock.publicGuesserRank.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                orderBy: [
                    { bestScore: "desc" },
                    { updatedAt: "asc" },
                    { guestId: "asc" },
                ],
                take: 20,
            }),
        );
        expect(m.dbMock.publicGuesserRank.count).toHaveBeenCalledWith({
            where: {
                OR: [
                    { bestScore: { gt: 400 } },
                    { bestScore: 400, updatedAt: { lt: updatedAt } },
                    { bestScore: 400, updatedAt, guestId: { lt: GUEST_ID } },
                ],
            },
        });
        expect(logsContaining("203.0.113.20")).toBe(false);
    });

    it("reste lisible sans cookie (pas de rang personnel) et échoue proprement si la DB tombe", async () => {
        m.cookiesMock.mockResolvedValue({ get: () => undefined });
        m.dbMock.publicGuesserRank.findMany.mockResolvedValue([]);
        const anonymous = await getPublicGuesserLadder();
        expect(anonymous).toEqual({ entries: [], me: null });
        expect(m.dbMock.publicGuesserRank.findUnique).not.toHaveBeenCalled();

        m.dbMock.publicGuesserRank.findMany.mockRejectedValueOnce(new Error("db down"));
        const down = await getPublicGuesserLadder();
        expect(down).toEqual({ entries: [], me: null, unavailable: true });
    });

    it("garde-fous de source : action publique sans guilde ni lecture des ladders de guilde", () => {
        const ladderSource = codeOf("src/server/actions/public-guesser-ladder-actions.ts");
        expect(ladderSource).not.toContain("geoguesserRank");
        expect(ladderSource).not.toContain("geoguesserScore");
        expect(ladderSource).not.toMatch(/\bguildId\b/);
        expect(ladderSource).toContain("PUBLIC_GUESSER_LADDER_LIMIT");
        const guestSource = codeOf("src/server/actions/public-guesser-guest-actions.ts");
        expect(guestSource).toContain("httpOnly: true");
        expect(guestSource).toContain("sameSite:");
        expect(guestSource).not.toContain("console.log");
        expect(guestSource).not.toMatch(/\bdb\./);
    });
});

describe("UI publique — salons, classement, DA Gouache et SEO/RGPD", () => {
    it("la page inclut la communauté (salons + classement), sans régression SEO", () => {
        const page = read("src/app/sigil-guesser/page.tsx");
        expect(page).toContain("PublicGuesserCommunity");
        expect(page).toContain("robots:");
        expect({
            sitemap: read("src/app/sitemap.ts").includes("${baseUrl}/sigil-guesser"),
            publics: read("src/lib/public-routes.ts").includes('"/sigil-guesser"'),
        }).toEqual({ sitemap: true, publics: true });
        const community = read(
            "src/app/sigil-guesser/_components/PublicGuesserCommunity.tsx",
        );
        expect(community).toContain("parties publiques");
        expect(community).toContain("sans compte");
        expect(community).toContain("classement public");
        expect(community).toContain("PublicGuesserLadder");
        expect(community).toContain("PublicGuesserRooms");
    });

    it("les composants publics respectent la DA Gouache (aucune palette/hex/flou/emoji)", () => {
        const PALETTE =
            /\b(?:slate|gray|zinc|emerald|amber|sky|rose|teal|indigo|red|yellow|cyan|purple|orange|green|lime|blue|violet|pink|fuchsia|neutral|stone)-\d{2,3}\b/;
        const HEX = /#[0-9a-fA-F]{3,8}\b/;
        const BLUR = /(?:backdrop-blur|(?<![\w-])blur-)/;
        const ROUNDED = /rounded-(?:2xl|3xl)|rounded-\[[^\]]*rem[^\]]*\]/;
        const SHADOW = /\bshadow-(?:sm|md|lg|xl|2xl)\b/;
        const ITALIC = /(?<![\w-])italic(?![\w-])/;
        const EMOJI = /\p{Extended_Pictographic}/u;
        const files = [
            "src/app/sigil-guesser/_components/PublicGuesserRooms.tsx",
            "src/app/sigil-guesser/_components/PublicGuesserLadder.tsx",
            "src/app/sigil-guesser/_components/PublicGuesserCommunity.tsx",
        ];
        for (const path of files) {
            const code = codeOf(path);
            expect(code, `${path} palette`).not.toMatch(PALETTE);
            expect(code, `${path} hex`).not.toMatch(HEX);
            expect(code, `${path} flou`).not.toMatch(BLUR);
            expect(code, `${path} rayon`).not.toMatch(ROUNDED);
            expect(code, `${path} ombre`).not.toMatch(SHADOW);
            expect(code, `${path} font-black`).not.toMatch(/\bfont-black\b/);
            expect(code, `${path} tracking-widest`).not.toMatch(/\btracking-widest\b/);
            expect(code, `${path} italique`).not.toMatch(ITALIC);
            expect(code, `${path} emoji`).not.toMatch(EMOJI);
            expect(code, `${path} 100vh`).not.toContain("100vh");
            expect(code, `${path} h-screen`).not.toContain("h-screen");
            expect(code, `${path} localStorage`).not.toContain("localStorage");
        }
        const rooms = codeOf("src/app/sigil-guesser/_components/PublicGuesserRooms.tsx");
        expect(rooms).toContain("ensurePublicGuesserGuest");
        expect(rooms).toContain("geoguesser:public:create");
        expect(rooms).toContain("geoguesser:room:join");
        expect(rooms).toContain("isSpectator");
        expect(rooms).toContain("/api/games/geoguesser/round/");
        expect(rooms).toContain('serverState !== "RESULT"');
        expect(rooms).not.toContain("targetMapId");
    });

    it("salons publics — Quitter la partie toujours visible et monde Spécial automatique", () => {
        const rooms = codeOf("src/app/sigil-guesser/_components/PublicGuesserRooms.tsx");
        expect(rooms).toContain('socketRef.current?.emit("geoguesser:room:leave")');
        expect(rooms).toContain("Quitter la partie");
        expect(rooms).toContain("da-guesser-room-bar-sticky");
        expect(rooms).toContain("const handleLeave");
        expect(rooms).toContain("setRoomState(null)");
        expect(rooms).toContain("setSelectedGuess(null)");

        // Monde Spécial : lecture seule, sélectionné depuis currentWorldId du serveur.
        expect(rooms).toContain("currentWorldId?: number");
        expect(rooms).toContain("roomState.currentWorldId");
        expect(rooms).toContain('roomState.gameMode !== "SPECIAL"');
        expect(rooms).toContain("setSelectedWorldId(specialServerWorldId)");
        expect(rooms).toContain("da-guesser-world-readonly");
        expect(rooms).toContain("Monde fourni automatiquement");
        expect(rooms).toContain("Monde de la carte :");
        expect(rooms).not.toContain("Choisir le monde à explorer");

        // Carte de résultat explorable (pan/zoom + recentrer) sans sélection de tuile.
        expect(rooms).toContain('phase === "RESULT" ||');
    });

    it("écran de résultat — badge borné, indicateur de bord et cadrage sans zoom plancher", () => {
        const viewport = { width: 420, height: 320 };
        const clamped = clampBadgeRect({ x: -500, y: 900 }, 90, 28, viewport, 8);
        expect(clamped.x).toBeGreaterThanOrEqual(8);
        expect(clamped.y).toBeGreaterThanOrEqual(8);
        expect(clamped.x + clamped.width).toBeLessThanOrEqual(viewport.width - 8);
        expect(clamped.y + clamped.height).toBeLessThanOrEqual(viewport.height - 8);

        const marker = { x: 200, y: 150, width: 40, height: 40 };
        const placed = placeBadgeAvoiding(
            { x: 200, y: 150 },
            90,
            28,
            viewport,
            [marker],
            8,
        );
        expect(placed.x + placed.width <= marker.x || placed.x >= marker.x + marker.width || placed.y + placed.height <= marker.y || placed.y >= marker.y + marker.height).toBe(true);
        expect(placed.x).toBeGreaterThanOrEqual(8);
        expect(placed.y).toBeGreaterThanOrEqual(8);

        expect(computeEdgeIndicator({ x: 200, y: 150 }, viewport)).toBeNull();
        const edge = computeEdgeIndicator({ x: 900, y: 150 }, viewport);
        expect(edge).not.toBeNull();
        expect(edge!.x).toBe(viewport.width - 22);
        expect(edge!.y).toBe(150);
        expect(edge!.angle).toBeCloseTo(0, 5);
        const edgeTop = computeEdgeIndicator({ x: 200, y: -200 }, viewport);
        expect(edgeTop).not.toBeNull();
        expect(edgeTop!.y).toBe(22);

        const core = codeOf("src/components/worldmap/leaflet-map-core.tsx");
        expect(core).not.toContain("map.setZoom(-4)");
        expect(core).not.toContain("if (curZoom < -4)");
        expect(core).toContain("map.getBoundsZoom(bounds");
        expect(core).toContain("placeBadgeAvoiding");
        expect(core).toContain("computeEdgeIndicator");
        expect(core).toContain("resultRecenterTrigger");
        expect(core).toContain("Recentrer");
        expect(core).toContain("isMiniMap && interactive && showGameOverlays");
        expect(core).not.toContain("console.log");

        const mapV2 = codeOf("src/components/worldmap/interactive-map-v2.tsx");
        expect(mapV2).toMatch(/isSpectator=\{true\}[\s\S]{0,400}interactive=\{true\}/);
    });

    it("ajoute les styles --da-* des salons/classement sans hex ni rayon hors DA", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("Sigil-Guesser public");
        const section = css.slice(start);
        for (const selector of [
            ".da-guesser-community",
            ".da-guesser-community-grid",
            ".da-guesser-rooms",
            ".da-guesser-ladder",
            ".da-guesser-room-form",
            ".da-guesser-input",
            ".da-guesser-room-players",
            ".da-guesser-ladder-row",
        ]) {
            expect(section, selector).toContain(selector);
        }
        expect(section).toContain("var(--da-");
        expect(section).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(section).not.toMatch(/backdrop-filter:\s*(?!none)/);
        expect(section).not.toMatch(/border-radius:\s*[^.0-9]*1[3-9]px/);
    });
});
