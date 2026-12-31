import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const m = vi.hoisted(() => ({
    rateLimitMock: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    db: {
        userProfile: { findFirst: vi.fn() },
        miniGameStatus: { findUnique: vi.fn() },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: m.db }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: m.rateLimitMock }));
vi.mock("@/lib/logger", () => ({ logger: m.logger }));

import {
    MAX_ACTIVE_ROOMS_PER_MEMBER,
    MAX_ROOMS_PER_GUILD,
    SKULL_KING_EMPTY_ROOM_MS,
    SkullKingManager,
} from "@/server/games/SkullKing/SkullKingManager";
import {
    MAX_SPECTATORS_PER_ROOM,
    SKULL_KING_DEFAULT_BID_REVEAL_PAUSE_MS,
    SkullKingRoom,
    maxPlayersForConfig,
    mergeRoomConfig,
} from "@/server/games/SkullKing/SkullKingRoom";
import { invalidateMiniGamesStatusCache } from "@/server/games/mini-games-status";
import {
    applyAction,
    chooseBid,
    chooseSmallestLegalPlay,
    createGame,
    createSeededRng,
    getLegalActions,
    getPlayableCardOptions,
    getPlayableCardIdsFromView,
    SkullKingError,
    viewFor,
    type GameState,
    type SkullKingAction,
} from "@/lib/games/skull-king";
import {
    SKULL_KING_ERROR_MESSAGES,
    type SkullKingStateMessage,
} from "@/lib/games/skull-king/protocol";

const MEMBERS: Record<string, string[]> = {
    "user-1": ["guild-1"],
    "user-2": ["guild-1"],
    "user-3": ["guild-1"],
    "user-9": ["guild-2"],
    "spec-1": ["guild-1"],
    ...Object.fromEntries(
        Array.from({ length: 21 }, (_, index) => [`member-${index + 1}`, ["guild-1"]]),
    ),
};

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function makeIo() {
    return {
        to: vi.fn(() => ({ emit: vi.fn() })),
        emit: vi.fn(),
    } as any;
}

function makeSocket(id: string, userId: string | null, guildId = "guild-1") {
    const handlers = new Map<string, (...args: any[]) => any>();
    const socket: any = {
        id,
        data: userId ? { userId } : {},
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

function emitted(socket: any, event: string): any[] {
    return socket.emit.mock.calls
        .filter((call: any[]) => call[0] === event)
        .map((call: any[]) => call[1]);
}

function lastState(socket: any): SkullKingStateMessage | undefined {
    return emitted(socket, "skullking:state").at(-1);
}

function lastError(socket: any): any {
    return emitted(socket, "skullking:error").at(-1);
}

async function waitForState(
    socket: any,
    predicate?: (state: SkullKingStateMessage) => boolean,
): Promise<SkullKingStateMessage> {
    await vi.waitFor(
        () => {
            const state = lastState(socket);
            expect(state).toBeTruthy();
            if (predicate) expect(predicate(state!)).toBe(true);
        },
        { timeout: 3000 },
    );
    return lastState(socket)!;
}

async function waitForError(socket: any): Promise<any> {
    await vi.waitFor(() => expect(lastError(socket)).toBeTruthy(), { timeout: 3000 });
    return lastError(socket);
}

const nextTick = () => new Promise((resolveTick) => setTimeout(resolveTick, 0));

const sleep = (ms: number) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

async function waitUntil(predicate: () => boolean, timeout = 3000): Promise<void> {
    await vi.waitFor(() => expect(predicate()).toBe(true), { timeout, interval: 5 });
}

function errorCodeOf(fn: () => unknown): string | null {
    try {
        fn();
        return null;
    } catch (error) {
        if (error instanceof SkullKingError) return error.code;
        if (error && typeof error === "object" && "code" in error) {
            return String((error as { code: unknown }).code);
        }
        return "OTHER";
    }
}

function playFromAction(room: SkullKingRoom, userId: string, state: GameState): boolean {
    const actions = getLegalActions(state, userId);
    const play = actions.find(
        (action): action is Extract<SkullKingAction, { type: "PLAY_CARD" }> =>
            action.type === "PLAY_CARD",
    );
    if (!play) return false;
    room.handlePlayCard(userId, {
        cardId: play.cardId,
        ...(play.tigress !== undefined ? { tigress: play.tigress } : {}),
        ...(play.zeroFourteen !== undefined ? { zeroFourteen: play.zeroFourteen } : {}),
        ...(play.wildSuit !== undefined ? { wildSuit: play.wildSuit } : {}),
        actionId: `play-${state.version}`,
        expectedVersion: state.version,
    });
    return true;
}

beforeEach(() => {
    vi.clearAllMocks();
    invalidateMiniGamesStatusCache();
    m.rateLimitMock.mockResolvedValue({
        success: true,
        remaining: 9,
        reset: Date.now() + 10_000,
    });
    m.db.miniGameStatus.findUnique.mockResolvedValue(null);
    m.db.userProfile.findFirst.mockImplementation(async (args: any) => {
        const userId = args?.where?.userId;
        const guildId = args?.where?.guild?.discordGuildId;
        if (!userId || !guildId) return null;
        if (!(MEMBERS[userId] ?? []).includes(guildId)) return null;
        return {
            pseudoDofus: `Pseudo-${userId}`,
            discordNickname: null,
            user: { name: `Nom-${userId}`, image: null },
        };
    });
});

describe("Skull King — garde-fous statiques serveur", () => {
    it("identité serveur, Zod strict, rate limit, maintenance et zéro console.log", () => {
        const manager = codeOnly(
            read("src/server/games/SkullKing/SkullKingManager.ts"),
        );
        for (const needle of [
            "resolveGameIdentity",
            ".strict()",
            "rateLimit",
            "getMiniGameAvailability",
            "MINI_GAME_IDS.SKULLKING",
            "skullking:room:create",
            "skullking:room:join",
            "skullking:room:config",
            "skullking:room:ready",
            "skullking:room:add-bot",
            "skullking:room:remove-bot",
            "skullking:room:start",
            "skullking:room:rematch",
            "skullking:room:tempo",
            "skullking:room:kick",
            "skullking:room:reclaim",
            "skullking:room:active",
            "skullking:bid",
            "skullking:play-card",
            "skullking:ability",
            "skullking:continue-round",
            "skullking:sync:request",
            "skullking:error",
            "socket.handshake.query.guildId",
        ]) {
            expect(manager, needle).toContain(needle);
        }
        expect(manager).not.toContain("console.log");
        expect(manager).not.toContain("Math.random");
        expect(manager).not.toContain("socket.data.guildId");

        const room = codeOnly(read("src/server/games/SkullKing/SkullKingRoom.ts"));
        for (const needle of [
            "viewFor",
            "skullking:state",
            "skullking:event",
            "skullking:private",
            ".unref?.()",
        ]) {
            expect(room, needle).toContain(needle);
        }
        expect(room).toContain("chooseMousseAction");
        expect(room).toContain("chooseCaptainAction");
        expect(room).toContain("chooseSmallestLegalPlay");
        expect(room).toContain("chooseTimeoutAbilityAction");
        expect(room).not.toContain("console.log");
        expect(room).not.toContain("Math.random");
        const server = codeOnly(read("src/server/websocket/server.ts"));
        expect(server).toContain("SkullKingManager");
        expect(server).toContain("skullKingManager.registerSocket(socket)");
        expect(server).toContain("skullKingManager.handleDisconnect(socket)");
    });
});

describe("Skull King — identité, guilde et validation des payloads", () => {
    it("refuse une session sans userId et un membre d'une autre guilde", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const anonymous = makeSocket("s-anon", null, "guild-1");
            manager.registerSocket(anonymous.socket);
            await anonymous.handlers.get("skullking:room:create")!({});
            expect(await waitForError(anonymous.socket)).toMatchObject({ code: "FORBIDDEN" });
            expect((manager as any).rooms.size).toBe(0);

            const host = makeSocket("s-host", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            const state = await waitForState(host.socket);
            expect(state.roomId).toMatch(/^SK-[A-Z0-9]{6}$/);

            const foreign = makeSocket("s-foreign", "user-9", "guild-2");
            manager.registerSocket(foreign.socket);
            await foreign.handlers.get("skullking:room:join")!({ roomId: state.roomId });
            expect(await waitForError(foreign.socket)).toMatchObject({ code: "WRONG_GUILD" });
            expect(lastState(foreign.socket)).toBeUndefined();

            const notMember = makeSocket("s-nonmember", "user-404", "guild-1");
            manager.registerSocket(notMember.socket);
            await notMember.handlers.get("skullking:room:join")!({ roomId: state.roomId });
            expect(await waitForError(notMember.socket)).toMatchObject({ code: "FORBIDDEN" });
        } finally {
            manager.destroy();
        }
    });

    it("rejette les payloads forgés (identité/guilde dans le payload, champs inconnus, bornes)", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({
                config: { includeAdvanced: false },
                userId: "user-9",
            });
            expect(await waitForError(host.socket)).toMatchObject({ code: "INVALID_PAYLOAD" });
            expect((manager as any).rooms.size).toBe(0);

            await host.handlers.get("skullking:room:create")!({});
            const state = await waitForState(host.socket);

            const guest = makeSocket("s-guest", "user-2", "guild-1");
            manager.registerSocket(guest.socket);
            await guest.handlers.get("skullking:room:join")!({
                roomId: state.roomId,
                userId: "user-1",
                guildId: "guild-2",
            });
            expect(await waitForError(guest.socket)).toMatchObject({ code: "INVALID_PAYLOAD" });

            await guest.handlers.get("skullking:room:join")!({
                roomId: state.roomId,
                spectate: false,
            });
            await waitForState(guest.socket, (payload) => payload.roomId === state.roomId);

            await guest.handlers.get("skullking:bid")!({
                value: 0,
                actionId: "act-1",
                expectedVersion: 1,
                forged: true,
            });
            await vi.waitFor(() =>
                expect(
                    emitted(guest.socket, "skullking:error").some(
                        (error: any) => error?.code === "INVALID_PAYLOAD",
                    ),
                ).toBe(true),
            );
        } finally {
            manager.destroy();
        }
    });

    it("échoue fermé en maintenance et applique le rate limit par userId", async () => {
        m.db.miniGameStatus.findUnique.mockResolvedValue({
            isEnabled: false,
            maintenanceMsg: "Roi des Crânes en maintenance",
        });
        invalidateMiniGamesStatusCache();
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-maint", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            expect(await waitForError(host.socket)).toEqual({
                code: "MAINTENANCE",
                message: "Roi des Crânes en maintenance",
            });
            expect((manager as any).rooms.size).toBe(0);
        } finally {
            manager.destroy();
        }

        m.db.miniGameStatus.findUnique.mockResolvedValue(null);
        invalidateMiniGamesStatusCache();
        m.rateLimitMock.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() });
        const limited = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-limited", "user-1", "guild-1");
            limited.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            const error = await waitForError(host.socket);
            expect(error).toMatchObject({ code: "RATE_LIMITED" });
            expect(error.message).toMatch(/Trop de requêtes/);
            expect(m.rateLimitMock).toHaveBeenCalledWith(
                "skullking:room:create:user-1",
                5,
                30_000,
            );
            expect(m.rateLimitMock.mock.calls[0][0]).not.toContain("s-limited");
            expect((limited as any).rooms.size).toBe(0);
        } finally {
            limited.destroy();
        }
    });
});

describe("Skull King — configuration serveur des combinaisons de cartes", () => {
    it("accepte les légendaires sans les avancées et n'autorise 9 joueurs qu'avec 93 cartes", () => {
        const base = {
            includeAdvanced: false,
            includeExtension: false,
            scoringMode: "classic" as const,
            cannonball: false,
            piratePowers: false,
        };
        const extensionOnly = mergeRoomConfig(base, { includeExtension: true });
        expect(extensionOnly.includeAdvanced).toBe(false);
        expect(extensionOnly.includeExtension).toBe(true);
        expect(maxPlayersForConfig(extensionOnly)).toBe(8);
        const both = mergeRoomConfig(extensionOnly, { includeAdvanced: true });
        expect(both.includeAdvanced).toBe(true);
        expect(maxPlayersForConfig(both)).toBe(9);
        expect(() => mergeRoomConfig(base, { cannonball: true })).toThrow();
    });

    it("passe une manche de départage (round et totalRounds > 10) via la confirmation de score", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-TIE1",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("tie-room"),
            botDelayMs: 0,
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.addBot("user-1", "mousse");
            room.start("user-1");
            const state = room.getGameState()!;
            (room as any).game = {
                ...state,
                phase: "ROUND_SCORING",
                round: 10,
                totalRounds: 10,
                roundScore: [],
                players: state.players.map((player) => ({
                    ...player,
                    score: 50,
                    bid: 0,
                    bidSubmitted: true,
                    tricksWon: 0,
                })),
            };
            room.handleContinueRound("user-1", { actionId: "tie-break-1" });
            const next = room.getGameState()!;
            expect(next.phase).toBe("BIDDING");
            expect(next.round).toBe(11);
            expect(next.totalRounds).toBe(11);
            expect(next.cardsDealt).toBe(10);
            expect(room.getActiveInfoFor("user-1")?.round).toBe(11);
            expect(room.getActiveInfoFor("user-1")?.totalRounds).toBe(11);
            expect(lastState(host.socket)?.view?.round).toBe(11);
            expect(lastState(host.socket)?.view?.totalRounds).toBe(11);
        } finally {
            room.destroy();
        }
    });
});

describe("Skull King — salons, hôte, bots, spectateur et vues filtrées", () => {
    it("crée un salon, liste, joint, limite l'hôte et laisse le spectateur muet", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            const spectator = makeSocket("s-spec", "spec-1", "guild-1");
            manager.registerSocket(host.socket);
            manager.registerSocket(guest.socket);
            manager.registerSocket(spectator.socket);

            await host.handlers.get("skullking:room:create")!({
                config: { scoringMode: "classic" },
            });
            const created = await waitForState(host.socket);
            const roomId = created.roomId;
            expect(created.status).toBe("LOBBY");
            expect(created.lobby.players).toHaveLength(1);
            expect(created.lobby.hostUserId).toBe("user-1");
            expect(created.lobby.you).toMatchObject({ isHost: true, isSpectator: false });

            await guest.handlers.get("skullking:room:list")!({});
            await vi.waitFor(() => {
                const list = emitted(guest.socket, "skullking:room:list").at(-1);
                expect(list).toHaveLength(1);
                expect(list[0].roomId).toBe(roomId);
            });

            await guest.handlers.get("skullking:room:join")!({ roomId });
            const guestState = await waitForState(
                guest.socket,
                (payload) => payload.roomId === roomId && payload.lobby.players.length === 2,
            );
            expect(guestState.lobby.you).toMatchObject({
                isHost: false,
                isSpectator: false,
                ready: false,
            });

            await guest.handlers.get("skullking:room:config")!({
                config: { includeAdvanced: true },
            });
            await vi.waitFor(() => {
                const error = lastError(guest.socket);
                expect(error).toMatchObject({ code: "NOT_HOST" });
            });

            await host.handlers.get("skullking:room:config")!({
                config: { includeAdvanced: true },
            });
            await waitForState(
                guest.socket,
                (payload) => payload.lobby.config.includeAdvanced === true,
            );

            await host.handlers.get("skullking:room:add-bot")!({ level: "capitaine" });
            await waitForState(guest.socket, (payload) => payload.lobby.players.length === 3);
            expect(lastState(guest.socket)?.lobby.players.some((p) => p.isBot)).toBe(true);

            await spectator.handlers.get("skullking:room:join")!({
                roomId,
                spectate: true,
            });
            const specState = await waitForState(
                spectator.socket,
                (payload) => payload.lobby.you?.isSpectator === true,
            );
            expect(specState.view).toBeNull();
            spectator.handlers.get("skullking:bid")!({
                value: 0,
                actionId: "spec-bid",
                expectedVersion: 1,
            });
            await vi.waitFor(() => {
                const error = lastError(spectator.socket);
                expect(error).toBeTruthy();
            });
            expect(["SPECTATOR_READONLY", "NO_GAME"]).toContain(lastError(spectator.socket).code);
        } finally {
            manager.destroy();
        }
    });

    it("démarre la partie et n'émet jamais les mains adverses ni la pioche dans la vue", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            manager.registerSocket(host.socket);
            manager.registerSocket(guest.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);
            const roomId = created.roomId;
            await guest.handlers.get("skullking:room:join")!({ roomId });
            await waitForState(guest.socket, (p) => p.lobby.players.length === 2);
            await host.handlers.get("skullking:room:add-bot")!({ level: "mousse" });
            await waitForState(guest.socket, (p) => p.lobby.players.length === 3);

            await host.handlers.get("skullking:room:start")!({});
            await vi.waitFor(() => {
                expect(lastError(host.socket)?.code).toBe("PLAYERS_NOT_READY");
            });
            await guest.handlers.get("skullking:room:ready")!({ ready: true });
            await waitForState(host.socket, (p) => p.lobby.canStart === true);
            await host.handlers.get("skullking:room:start")!({});
            const hostGame = await waitForState(host.socket, (p) => p.status === "IN_GAME");
            const guestGame = await waitForState(guest.socket, (p) => p.status === "IN_GAME");
            expect(hostGame.view?.phase).toBe("BIDDING");
            expect(hostGame.view?.self?.hand).toHaveLength(1);
            expect(guestGame.view?.self?.hand).toHaveLength(1);

            const room = (manager as any).rooms.get(roomId) as SkullKingRoom;
            const full = room.getGameState()!;
            const hostSerialized = JSON.stringify(lastState(host.socket));
            const guestSerialized = JSON.stringify(lastState(guest.socket));
            const hostHand = full.players[0].hand;
            const guestHand = full.players[1].hand;
            const botHand = full.players[2].hand;
            const secretsForHost = [...guestHand, ...botHand, ...full.drawPile];
            const secretsForGuest = [...hostHand, ...botHand, ...full.drawPile];
            for (const cardId of secretsForHost) {
                expect(hostSerialized).not.toContain(`"${cardId}"`);
            }
            for (const cardId of secretsForGuest) {
                expect(guestSerialized).not.toContain(`"${cardId}"`);
            }
            expect(hostSerialized).not.toContain('"drawPile"');
            expect(hostSerialized).not.toContain('"peeksBySeat"');
            expect(hostSerialized).not.toContain('"forcedCards"');
            expect(hostGame.view?.self?.hand).toEqual(hostHand);
            expect(guestGame.view?.self?.hand).toEqual(guestHand);
        } finally {
            manager.destroy();
        }
    });

    it("vue spectateur sans aucune main et salle isolée par guilde", async () => {
        const io = makeIo();
        const room = new SkullKingRoom(io, {
            id: "SK-SPEC1",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("spectator-leak"),
            botDelayMs: 60_000,
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            const spec = makeSocket("s-spec", "spec-1", "guild-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.addBot("user-1", "mousse");
            room.setReady("user-2", true);
            room.attachSocket(spec.socket, { userId: "spec-1", userName: "Spec" }, true);
            room.start("user-1");
            const full = room.getGameState()!;
            const specState = lastState(spec.socket)!;
            expect(specState.view?.self).toBeNull();
            const serialized = JSON.stringify(specState);
            const allSecrets = [
                ...full.players.flatMap((player) => player.hand),
                ...full.drawPile,
            ];
            expect(allSecrets.length).toBeGreaterThan(0);
            for (const cardId of allSecrets) {
                expect(serialized).not.toContain(`"${cardId}"`);
            }
            expect(() => room.handleBid("spec-1", { value: 0 })).toThrowError();
            expect(room.getGuildId()).toBe("guild-1");
        } finally {
            room.destroy();
        }
    });
});

describe("Skull King — tours, idempotence, version et flux complet", () => {
    it("applique les tours, refuse hors tour/carte absente, idempotence actionId, mises simultanées et version périmée sur carte", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-TURN1",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("turns"),
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            let state = room.getGameState()!;
            expect(state.phase).toBe("BIDDING");
            expect(state.cardsDealt).toBe(1);

            const versionBefore = state.version;
            room.handleBid("user-1", {
                value: 0,
                actionId: "bid-1",
                expectedVersion: versionBefore,
            });
            const versionAfter = room.getGameState()!.version;
            expect(versionAfter).toBe(versionBefore + 1);

            // Rejouer le même actionId est un no-op idempotent, même avec une version périmée.
            expect(() =>
                room.handleBid("user-1", {
                    value: 0,
                    actionId: "bid-1",
                    expectedVersion: versionBefore,
                }),
            ).not.toThrow();
            expect(room.getGameState()!.version).toBe(versionAfter);

            // Mises simultanées : user-2 mise avec la même version de vue que user-1,
            // la mise n'exige plus `expectedVersion` et réussit sans STALE_VERSION.
            room.handleBid("user-2", {
                value: 0,
                actionId: "bid-2",
                expectedVersion: versionBefore,
            });
            state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_PLAY");
            expect(state.turnSeat).toBe(0);
            const guestCard = room.getGameState()!.players[1].hand[0];
            expect(() =>
                room.handlePlayCard("user-2", { cardId: guestCard, actionId: "out-of-turn" }),
            ).toThrow(/tour/i);

            const hostHand = state.players[0].hand[0];
            const fakeCard = state.players[1].hand[0] === hostHand ? "X_SKULL_KING" : state.players[1].hand[0];
            expect(() =>
                room.handlePlayCard("user-1", { cardId: fakeCard, actionId: "not-in-hand" }),
            ).toThrow(SkullKingError);

            // Hors mise, une carte avec une version périmée est toujours refusée.
            let staleCode: string | null = null;
            try {
                room.handlePlayCard("user-1", {
                    cardId: hostHand,
                    actionId: "stale-card",
                    expectedVersion: state.version - 1,
                });
            } catch (error) {
                staleCode = error instanceof SkullKingError ? error.code : "OTHER";
            }
            expect(staleCode).toBe("STALE_VERSION");

            expect(playFromAction(room, "user-1", state)).toBe(true);
            // Le fantôme joue automatiquement en second : c'est au tour de user-2.
            state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_PLAY");
            expect(state.turnSeat).toBe(1);
            expect(playFromAction(room, "user-2", state)).toBe(true);
            state = room.getGameState()!;
            expect(state.phase).toBe("ROUND_SCORING");
            // Première confirmation partielle : la manche ne doit PAS avancer.
            room.handleContinueRound("user-1", {
                actionId: "continue-1",
                expectedVersion: state.version,
            });
            expect(room.getGameState()!.phase).toBe("ROUND_SCORING");
            expect(lastState(host.socket)?.scoreConfirmations).toContain("user-1");
            expect(lastState(guest.socket)?.scoreConfirmations).not.toContain("user-2");
            // Toutes les confirmations humaines réunies : la manche avance.
            room.handleContinueRound("user-2", {
                actionId: "continue-2",
                expectedVersion: state.version,
            });
            state = room.getGameState()!;
            expect(state.phase).toBe("BIDDING");
            expect(state.round).toBe(2);
            expect(state.cardsDealt).toBe(2);
        } finally {
            room.destroy();
        }
    });

    it("joue une partie complète contre un bot Mousse jusqu'à GAME_END, puis rematch", async () => {
        let clock = 1_000_000;
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-FULL1",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("full-game"),
            botDelayMs: 0,
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            now: () => clock,
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.addBot("user-1", "mousse");
            room.start("user-1");

            let guard = 0;
            let overrunDone = false;
            while (room.getGameState()?.phase !== "GAME_END" && guard < 2000) {
                guard += 1;
                const state = room.getGameState();
                if (!state) break;
                const hostPlayer = state.players.find((player) => player.id === "user-1")!;
                if (state.phase === "BIDDING") {
                    if (!hostPlayer.bidSubmitted) {
                        const bidAction = getLegalActions(state, "user-1").find(
                            (action) => action.type === "SUBMIT_BID",
                        );
                        const bid =
                            bidAction?.type === "SUBMIT_BID"
                                ? bidAction.bid
                                : 0;
                        room.handleBid("user-1", {
                            value: bid,
                            actionId: `bid-${state.version}`,
                            expectedVersion: state.version,
                        });
                    } else {
                        await nextTick();
                    }
                } else if (state.phase === "TRICK_PLAY" && state.turnSeat === hostPlayer.seat) {
                    // Un dépassement de 5 s consomme 5 s de réserve sur le premier tour joué.
                    if (!overrunDone) {
                        overrunDone = true;
                        clock += 25_000;
                    }
                    if (!playFromAction(room, "user-1", state)) await nextTick();
                } else if (state.phase === "ABILITY_PENDING") {
                    const prompt = state.pendingAbility;
                    if (prompt && prompt.playerId === hostPlayer.seat) {
                        const actions = getLegalActions(state, "user-1");
                        const action = actions.find((entry) => entry.type === "ABILITY_SKIP") ?? actions[0];
                        if (action?.type === "ABILITY_SKIP") {
                            room.handleAbility("user-1", {
                                kind: "skip",
                                actionId: `ability-${state.version}`,
                                expectedVersion: state.version,
                            });
                        } else if (action?.type === "ABILITY_USE") {
                            room.handleAbility("user-1", {
                                kind: "use",
                                ...(action.power !== undefined ? { power: action.power } : {}),
                                actionId: `ability-${state.version}`,
                                expectedVersion: state.version,
                            });
                        }
                    } else {
                        await nextTick();
                    }
                } else if (state.phase === "ROUND_SCORING") {
                    room.handleContinueRound("user-1", {
                        actionId: `continue-${state.version}`,
                        expectedVersion: state.version,
                    });
                } else {
                    await nextTick();
                }
            }
            const finalState = room.getGameState()!;
            expect(guard).toBeLessThan(2000);
            expect(finalState.phase).toBe("GAME_END");
            expect(finalState.round).toBe(10);
            expect(finalState.winnerIds).toBeTruthy();
            expect(finalState.winnerIds!.length).toBeGreaterThanOrEqual(1);
            // La réserve a été entamée par le dépassement de 5 s.
            expect(
                (room as any).players.find((player: any) => player.id === "user-1").reserveMs,
            ).toBe(25_000);
            const endState = lastState(host.socket)!;
            expect(endState.view?.phase).toBe("GAME_END");
            expect(endState.view?.roundHistory).toHaveLength(10);
            const ranking = [...endState.view!.players].sort((a, b) => b.score - a.score);
            expect(endState.view!.winnerSeats).toContain(ranking[0].seat);
            const endSerialized = JSON.stringify(endState);
            expect(endSerialized).not.toContain('"events"');
            expect(endSerialized.length).toBeLessThan(30_000);

            expect(() => room.rematch("user-2")).toThrow();
            room.rematch("user-1");
            expect(room.getGameState()).toBeNull();
            expect(room.getState()).toBe("LOBBY");
            const lobbyState = lastState(host.socket)!;
            expect(lobbyState.status).toBe("LOBBY");
            expect(lobbyState.lobby.players.map((player) => player.id)).toEqual([
                "user-1",
                "bot-1",
            ]);
            expect(lobbyState.lobby.canStart).toBe(true);
            expect((room as any).players.find((player: any) => player.id === "user-1").reserveMs).toBe(0);

            // Nouvelle partie : réserve et compteurs remis à zéro.
            room.start("user-1");
            expect((room as any).players.find((player: any) => player.id === "user-1").reserveMs).toBe(30_000);
            expect(
                (room as any).players.find((player: any) => player.id === "user-1").consecutiveOmissions,
            ).toBe(0);
            expect(lastState(host.socket)?.timer).toMatchObject({
                kind: "bid",
                deadlineAt: clock + 30_000,
            });
        } finally {
            room.destroy();
        }
    });

    it("le miroir client de légalité correspond exactement aux options du moteur", () => {
        let state = createGame({
            players: [
                { id: "p1", name: "P1" },
                { id: "p2", name: "P2" },
                { id: "p3", name: "P3" },
            ],
            rng: createSeededRng("mirror"),
        });
        state = applyAction(state, { type: "START_GAME", playerId: "p1" }, createSeededRng("mirror"));
        for (const id of ["p1", "p2", "p3"]) {
            state = applyAction(
                state,
                { type: "SUBMIT_BID", playerId: id, bid: 0, actionId: `bid-${id}` },
                createSeededRng("mirror"),
            );
        }
        expect(state.phase).toBe("BID_REVEAL");
        state = applyAction(state, { type: "BEGIN_TRICKS", playerId: "p1" }, createSeededRng("mirror"));
        expect(state.phase).toBe("TRICK_PLAY");
        const currentId = state.players.find((player) => player.seat === state.turnSeat)!.id;
        const view = viewFor(state, currentId);
        const fromView = new Set(getPlayableCardIdsFromView(view));
        const fromEngine = new Set(getPlayableCardOptions(state, currentId).map((option) => option.cardId));
        expect([...fromView].sort()).toEqual([...fromEngine].sort());
        const otherId = state.players.find((player) => player.id !== currentId)!.id;
        expect(getPlayableCardIdsFromView(viewFor(state, otherId))).toEqual([]);
    });
});

describe("Skull King — chronos serveur, rythme et réserve", () => {
    it("le rythme du salon (choisi par l'hôte seul) multiplie les échéances envoyées", () => {
        const now = () => 1_000;
        const makeRoom = (tempo?: "tranquille" | "normal" | "rapide") =>
            new SkullKingRoom(makeIo(), {
                id: "SK-TEMPO",
                guildId: "guild-1",
                host: { userId: "user-1", userName: "Alice" },
                rng: createSeededRng("tempo"),
                botDelayMs: 60_000,
                now,
                trickPauseMs: 0,
                bidRevealPauseMs: 0,
                ...(tempo ? { tempo } : {}),
            });
        for (const [tempo, expectedBid, expectedCard] of [
            ["normal", 31_000, 51_000],
            ["tranquille", 61_000, 101_000],
            ["rapide", 19_000, 31_000],
        ] as const) {
            const room = makeRoom(tempo);
            try {
                const host = makeSocket("s-h", "user-1");
                const guest = makeSocket("s-g", "user-2");
                room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
                room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
                room.setReady("user-2", true);
                room.start("user-1");
                const msg = lastState(host.socket)!;
                expect(msg.lobby.tempo).toBe(tempo);
                expect(msg.timer).toMatchObject({ kind: "bid", seat: null, deadlineAt: expectedBid });
                room.handleBid("user-1", { value: 0, actionId: `t-${tempo}-h` });
                room.handleBid("user-2", { value: 0, actionId: `t-${tempo}-g` });
                expect(room.getGameState()!.phase).toBe("TRICK_PLAY");
                // Carte : (20 s de base + 30 s de réserve) × facteur du rythme.
                expect(lastState(host.socket)?.timer).toMatchObject({
                    kind: "card",
                    seat: 0,
                    deadlineAt: expectedCard,
                });
            } finally {
                room.destroy();
            }
        }
        const room = makeRoom();
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            expect(lastState(host.socket)?.lobby.tempo).toBe("normal");
            expect(errorCodeOf(() => room.setTempo("user-2", "rapide"))).toBe("NOT_HOST");
            room.setTempo("user-1", "rapide");
            expect(lastState(guest.socket)?.lobby.tempo).toBe("rapide");
            room.setReady("user-2", true);
            room.start("user-1");
            expect(lastState(host.socket)?.timer?.deadlineAt).toBe(19_000);
            expect(errorCodeOf(() => room.setTempo("user-1", "tranquille"))).toBe("ROOM_NOT_IN_LOBBY");
        } finally {
            room.destroy();
        }
    });

    it("réserve de 30 s : incluse dans l'échéance du tour et déduite du dépassement de la base", () => {
        let clock = 1_000;
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-RESERVE",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("reserve"),
            now: () => clock,
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 60_000,
            timings: { bidMs: 60_000, cardMs: 20_000, cardReserveMs: 30_000, scoreMs: 60_000 },
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            expect(lastState(host.socket)?.timer).toMatchObject({
                kind: "bid",
                deadlineAt: 1_000 + 60_000,
            });
            room.handleBid("user-1", { value: 0, actionId: "b1-h" });
            room.handleBid("user-2", { value: 0, actionId: "b1-g" });
            let state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_PLAY");
            expect(state.turnSeat).toBe(0);
            // Tour de user-1 : 20 s de base + 30 s de réserve.
            expect(lastState(host.socket)?.timer).toMatchObject({
                kind: "card",
                seat: 0,
                deadlineAt: 1_000 + 50_000,
                reserveMs: 30_000,
            });
            // Joue dans les 20 s de base : la réserve reste intacte.
            clock = 11_000;
            expect(playFromAction(room, "user-1", state)).toBe(true);
            state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_PLAY");
            expect(state.turnSeat).toBe(1);
            expect(lastState(host.socket)?.timer).toMatchObject({
                kind: "card",
                seat: 1,
                deadlineAt: 11_000 + 50_000,
                reserveMs: 30_000,
            });
            expect(playFromAction(room, "user-2", state)).toBe(true);
            expect(room.getGameState()!.phase).toBe("ROUND_SCORING");
            room.handleContinueRound("user-1", { actionId: "c1-h" });
            room.handleContinueRound("user-2", { actionId: "c1-g" });
            state = room.getGameState()!;
            expect(state.phase).toBe("BIDDING");
            expect(state.round).toBe(2);
            room.handleBid("user-1", { value: 0, actionId: "b2-h" });
            room.handleBid("user-2", { value: 0, actionId: "b2-g" });
            state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_PLAY");
            expect(state.turnSeat).toBe(1);
            clock = 12_000;
            expect(playFromAction(room, "user-2", state)).toBe(true);
            state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_PLAY");
            expect(state.turnSeat).toBe(0);
            // Tour de user-1 : base 20 s ; il joue avec 5 s de dépassement (25 s).
            expect(lastState(host.socket)?.timer).toMatchObject({
                kind: "card",
                seat: 0,
                deadlineAt: 12_000 + 50_000,
            });
            clock = 37_000;
            const hostTurnState = state;
            if (!playFromAction(room, "user-1", hostTurnState)) {
                throw new Error("user-1 aurait dû pouvoir jouer");
            }
            expect(
                (room as any).players.find((player: any) => player.id === "user-1").reserveMs,
            ).toBe(25_000);
            // Au prochain tour de user-1 (2e pli de la manche 2), la réserve restante est de 25 s.
            let guard = 0;
            while (guard < 12) {
                guard += 1;
                state = room.getGameState()!;
                if (state.phase === "TRICK_PLAY" && state.turnSeat === 0) break;
                if (state.phase === "TRICK_PLAY" && state.turnSeat !== null) {
                    const actor = state.players.find((player) => player.seat === state.turnSeat);
                    if (!actor || !playFromAction(room, actor.id, state)) break;
                    continue;
                }
                break;
            }
            state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_PLAY");
            expect(state.turnSeat).toBe(0);
            expect(lastState(host.socket)?.timer).toMatchObject({
                kind: "card",
                seat: 0,
                deadlineAt: 37_000 + 20_000 + 25_000,
                reserveMs: 25_000,
            });
        } finally {
            room.destroy();
        }
    });

    it("délai des bots par défaut : 1,4 à 2,2 s (RNG injecté), botDelayMs explicite conservé pour les tests", () => {
        let room: SkullKingRoom | null = null;
        vi.useFakeTimers();
        try {
            room = new SkullKingRoom(makeIo(), {
                id: "SK-BOTDELAY",
                guildId: "guild-1",
                host: { userId: "user-1", userName: "Alice" },
                rng: createSeededRng("bot-delay"),
                trickPauseMs: 0,
                bidRevealPauseMs: 0,
            });
            const host = makeSocket("s-h", "user-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.addBot("user-1", "mousse");
            room.start("user-1");
            expect(room.getGameState()!.players[1].bidSubmitted).toBe(false);
            vi.advanceTimersByTime(1_399);
            expect(room.getGameState()!.players[1].bidSubmitted).toBe(false);
            vi.advanceTimersByTime(802);
            expect(room.getGameState()!.players[1].bidSubmitted).toBe(true);
        } finally {
            room?.destroy();
            vi.useRealTimers();
        }
    });

    it("met à l'échelle le délai des bots avec le tempo du salon (Rapide ×0,6, Tranquille ×2)", () => {
        let room: SkullKingRoom | null = null;
        vi.useFakeTimers();
        try {
            room = new SkullKingRoom(makeIo(), {
                id: "SK-BOTFAST",
                guildId: "guild-1",
                host: { userId: "user-1", userName: "Alice" },
                rng: createSeededRng("bot-delay"),
                trickPauseMs: 0,
                bidRevealPauseMs: 0,
                tempo: "rapide",
            });
            const host = makeSocket("s-h", "user-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.addBot("user-1", "mousse");
            room.start("user-1");
            expect(room.getGameState()!.players[1].bidSubmitted).toBe(false);
            vi.advanceTimersByTime(839);
            expect(room.getGameState()!.players[1].bidSubmitted).toBe(false);
            vi.advanceTimersByTime(482);
            expect(room.getGameState()!.players[1].bidSubmitted).toBe(true);
        } finally {
            room?.destroy();
            vi.useRealTimers();
        }
    });

    it("à l'expiration de la mise, le serveur mise pour chaque humain avec chooseBid puis lance les plis", async () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-BIDTIME",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("bid-timeout"),
            now: () => 5_000,
            timings: { bidMs: 40, cardMs: 60_000, abilityMs: 60_000, scoreMs: 60_000 },
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            const bidding = room.getGameState()!;
            expect(bidding.phase).toBe("BIDDING");
            const expectedHost = chooseBid(bidding, "user-1");
            const expectedGuest = chooseBid(bidding, "user-2");
            expect(lastState(host.socket)?.timer).toMatchObject({
                kind: "bid",
                deadlineAt: 5_000 + 40,
            });
            const game = await waitForState(host.socket, (p) => p.view?.phase === "TRICK_PLAY");
            const full = room.getGameState()!;
            expect(full.players[0].bid).toBe(expectedHost);
            expect(full.players[1].bid).toBe(expectedGuest);
            expect(full.players.every((player) => player.bidSubmitted)).toBe(true);
            expect(game.timer).toMatchObject({ kind: "card", seat: 0 });
        } finally {
            room.destroy();
        }
    });

    it("tour de carte expiré : plus petite carte légale, deux oublis = absent, bot joue, « Je reviens » reprend le contrôle", async () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-ABSENT",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("absence-flow"),
            now: () => 9_000,
            timings: {
                bidMs: 60_000,
                cardMs: 40,
                cardReserveMs: 1,
                abilityMs: 60_000,
                scoreMs: 60_000,
            },
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 0,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "b1-h" });
            room.handleBid("user-2", { value: 0, actionId: "b1-g" });
            let state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_PLAY");
            expect(state.turnSeat).toBe(0);
            const expected = chooseSmallestLegalPlay(state, "user-1");
            expect(expected?.type).toBe("PLAY_CARD");
            if (expected?.type !== "PLAY_CARD") throw new Error("action attendue");
            // 1er oubli : timeout → plus petite carte légale jouée automatiquement.
            await waitForState(host.socket, (p) => p.view?.phase === "TRICK_PLAY" && p.view.turnSeat === 1);
            let full = room.getGameState()!;
            const autoPlay = full.trick?.plays.find((play) => play.seat === 0);
            expect(autoPlay?.cardId).toBe(expected.cardId);
            expect(autoPlay?.tigress).toBe(expected.tigress);
            expect(autoPlay?.zeroFourteen).toBe(expected.zeroFourteen);
            expect(autoPlay?.wildSuit).toBe(expected.wildSuit);
            expect(
                (room as any).players.find((player: any) => player.id === "user-1").consecutiveOmissions,
            ).toBe(1);
            // Le timeout est survenu après base + réserve : la réserve est consommée.
            expect(
                (room as any).players.find((player: any) => player.id === "user-1").reserveMs,
            ).toBe(0);
            expect(lastState(host.socket)?.lobby.players.find((p) => p.id === "user-1")?.absent).toBe(false);

            // Fin manche 1 puis manche 2.
            expect(playFromAction(room, "user-2", full)).toBe(true);
            await waitForState(host.socket, (p) => p.view?.phase === "ROUND_SCORING");
            room.handleContinueRound("user-1", { actionId: "c1-h" });
            room.handleContinueRound("user-2", { actionId: "c1-g" });
            await waitForState(host.socket, (p) => p.view?.phase === "BIDDING" && p.view.round === 2);
            room.handleBid("user-1", { value: 0, actionId: "b2-h" });
            room.handleBid("user-2", { value: 0, actionId: "b2-g" });
            full = room.getGameState()!;
            expect(full.phase).toBe("TRICK_PLAY");
            expect(full.round).toBe(2);
            expect(full.turnSeat).toBe(1);
            expect(playFromAction(room, "user-2", full)).toBe(true);
            full = room.getGameState()!;
            expect(full.phase).toBe("TRICK_PLAY");
            expect(full.turnSeat).toBe(0);
            // 2e oubli consécutif : timeout → carte auto + passage « absent ».
            await waitUntil(
                () => lastState(host.socket)?.lobby.players.find((p) => p.id === "user-1")?.absent === true,
            );
            expect(
                (room as any).players.find((player: any) => player.id === "user-1").consecutiveOmissions,
            ).toBe(2);
            expect(
                errorCodeOf(() =>
                    room.handlePlayCard("user-1", { cardId: "G01", actionId: "absent-refused" }),
                ),
            ).toBe("PLAYER_ABSENT");

            // Le bot de remplacement termine la main de user-1 sans action humaine.
            let sawAbsent = false;
            let reachedScoring = false;
            const deadline = Date.now() + 3000;
            while (Date.now() < deadline) {
                if (lastState(host.socket)?.lobby.players.find((p) => p.id === "user-1")?.absent) {
                    sawAbsent = true;
                }
                const current = room.getGameState();
                if (!current) break;
                if (current.phase === "ROUND_SCORING" && current.round === 2) {
                    reachedScoring = true;
                    break;
                }
                if (current.phase === "TRICK_PLAY" && current.turnSeat === 1) {
                    playFromAction(room, "user-2", current);
                } else if (current.phase === "ROUND_SCORING" && current.round === 1) {
                    room.handleContinueRound("user-1", { actionId: "c-loop-h" });
                    room.handleContinueRound("user-2", { actionId: "c-loop-g" });
                }
                await sleep(5);
            }
            expect(sawAbsent).toBe(true);
            expect(reachedScoring).toBe(true);
            const scoring = room.getGameState()!;
            expect(scoring.players.find((player) => player.id === "user-1")?.hand).toHaveLength(0);

            // « Je reviens » rend le contrôle, idempotent.
            room.reclaim("user-1");
            expect(lastState(host.socket)?.lobby.players.find((p) => p.id === "user-1")?.absent).toBe(false);
            expect(() => room.reclaim("user-1")).not.toThrow();
            expect(
                (room as any).players.find((player: any) => player.id === "user-1").consecutiveOmissions,
            ).toBe(0);
        } finally {
            room.destroy();
        }
    });

    it("une pose manuelle remet les oublis consécutifs à zéro", async () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-RESET",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("omission-reset"),
            now: () => 3_000,
            timings: { bidMs: 60_000, cardMs: 35, cardReserveMs: 1, scoreMs: 60_000 },
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 0,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "r1-h" });
            room.handleBid("user-2", { value: 0, actionId: "r1-g" });
            // Manche 1 : oubli n°1.
            await waitForState(host.socket, (p) => p.view?.phase === "TRICK_PLAY" && p.view.turnSeat === 1);
            expect(
                (room as any).players.find((player: any) => player.id === "user-1").consecutiveOmissions,
            ).toBe(1);
            expect(playFromAction(room, "user-2", room.getGameState()!)).toBe(true);
            await waitForState(host.socket, (p) => p.view?.phase === "ROUND_SCORING");
            room.handleContinueRound("user-1", { actionId: "r1-c-h" });
            room.handleContinueRound("user-2", { actionId: "r1-c-g" });
            await waitForState(host.socket, (p) => p.view?.phase === "BIDDING" && p.view.round === 2);
            room.handleBid("user-1", { value: 0, actionId: "r2-h" });
            room.handleBid("user-2", { value: 0, actionId: "r2-g" });
            let state = room.getGameState()!;
            expect(state.turnSeat).toBe(1);
            expect(playFromAction(room, "user-2", state)).toBe(true);
            state = room.getGameState()!;
            expect(state.turnSeat).toBe(0);
            // Pose manuelle avant le timeout : le compteur retombe à 0.
            expect(playFromAction(room, "user-1", state)).toBe(true);
            expect(
                (room as any).players.find((player: any) => player.id === "user-1").consecutiveOmissions,
            ).toBe(0);
        } finally {
            room.destroy();
        }
    });

    it("la pause TRICK_RESOLVE garde le dernier pli lisible avant de résoudre", async () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-PAUSE",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("trick-pause"),
            now: () => 4_000,
            timings: { bidMs: 60_000, cardMs: 60_000, scoreMs: 60_000 },
            trickPauseMs: 50,
            bidRevealPauseMs: 0,
            botDelayMs: 60_000,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "p-h" });
            room.handleBid("user-2", { value: 0, actionId: "p-g" });
            let state = room.getGameState()!;
            expect(playFromAction(room, "user-1", state)).toBe(true);
            state = room.getGameState()!;
            expect(playFromAction(room, "user-2", state)).toBe(true);
            state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_RESOLVE");
            const held = lastState(host.socket)!;
            expect(held.view?.phase).toBe("TRICK_RESOLVE");
            expect(held.view?.trick?.plays.length).toBeGreaterThanOrEqual(2);
            expect(held.timer).toBeNull();
            const resolved = await waitForState(host.socket, (p) => p.view?.phase === "ROUND_SCORING");
            expect(resolved.view?.lastResolution).toBeTruthy();
        } finally {
            room.destroy();
        }
    });

    it("écran des scores : bots confirmés automatiquement, chrono de score écoulé = manche suivante", async () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-SCORE",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("score-timer"),
            now: () => 7_000,
            timings: { bidMs: 60_000, cardMs: 60_000, abilityMs: 60_000, scoreMs: 200 },
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 0,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.addBot("user-1", "mousse");
            room.addBot("user-1", "mousse");
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "s-h-bid" });
            await waitForState(host.socket, (p) => p.view?.phase === "TRICK_PLAY");
            const deadline = Date.now() + 3000;
            while (Date.now() < deadline) {
                const current = room.getGameState();
                if (!current) break;
                if (current.phase === "ROUND_SCORING" && current.round === 1) break;
                if (current.phase === "TRICK_PLAY" && current.turnSeat === 0) {
                    playFromAction(room, "user-1", current);
                }
                await sleep(5);
            }
            const scoringMsg = await waitForState(
                host.socket,
                (p) => p.view?.phase === "ROUND_SCORING" && p.view.round === 1,
            );
            expect(scoringMsg.scoreConfirmations).toEqual(expect.arrayContaining(["bot-1", "bot-2"]));
            expect(scoringMsg.scoreConfirmations).not.toContain("user-1");
            expect(scoringMsg.timer).toMatchObject({
                kind: "score",
                seat: null,
                deadlineAt: 7_000 + 200,
            });
            // Personne ne clique : le chrono de score avance la manche.
            const nextRound = await waitForState(
                host.socket,
                (p) => p.view?.phase === "BIDDING" && p.view.round === 2,
            );
            expect(nextRound.view?.round).toBe(2);
        } finally {
            room.destroy();
        }
    });

    it("pouvoir expiré : passe le pouvoir si possible, sinon action légale (room)", async () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-ABILITY",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("ability-room"),
            now: () => 8_000,
            timings: {
                bidMs: 60_000,
                cardMs: 60_000,
                cardReserveMs: 0,
                abilityMs: 200,
                scoreMs: 60_000,
            },
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 0,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.addBot("user-1", "mousse");
            room.setReady("user-2", true);
            room.start("user-1");
            // État de pli maîtrisé : P_ROSIE gagne le 1er pli (pas le dernier) → offre de pouvoir.
            const rng = createSeededRng("ability-custom");
            let custom = createGame({
                players: [
                    { id: "user-1", name: "Alice" },
                    { id: "user-2", name: "Bob" },
                    { id: "bot-1", name: "Mousse", isBot: true },
                ],
                config: { piratePowers: true },
                rng,
            });
            custom = applyAction(custom, { type: "START_GAME", playerId: "user-1" }, rng);
            custom.round = 1;
            custom.cardsDealt = 2;
            custom.roundTricks = [];
            custom.tricksCompleted = 0;
            custom.trick = null;
            custom.turnSeat = null;
            custom.skipFinalTrickSeats = [];
            custom.forcedCards = {};
            custom.peeksBySeat = {};
            custom.pendingAbility = null;
            custom.pendingNextLeaderSeat = null;
            custom.lastResolution = null;
            custom.roundScore = null;
            custom.roundLeaderSeat = 0;
            const hands = [
                ["P_ROSIE", "G07"],
                ["G01", "G08"],
                ["G02", "G09"],
            ];
            custom.players.forEach((player, index) => {
                player.hand = [...hands[index]];
                player.bid = null;
                player.bidSubmitted = false;
                player.tricksWon = 0;
                player.rascalBet = null;
                player.stance = null;
                player.stanceChosen = false;
                player.harryAdjusted = false;
            });
            custom.drawPile = ["K14", "Y14", "B14"];
            custom.discardPile = [];
            custom.bidsRevealed = false;
            custom.phase = "BIDDING";
            custom = applyAction(custom, { type: "SUBMIT_BID", playerId: "user-1", bid: 1 }, rng);
            custom = applyAction(custom, { type: "SUBMIT_BID", playerId: "user-2", bid: 0 }, rng);
            custom = applyAction(custom, { type: "SUBMIT_BID", playerId: "bot-1", bid: 0 }, rng);
            custom = applyAction(custom, { type: "BEGIN_TRICKS", playerId: "user-1" }, rng);
            (room as any).game = custom;
            (room as any).phaseKey = null;
            (room as any).phaseStartedAt = null;
            room.handlePlayCard("user-1", { cardId: "P_ROSIE", actionId: "ability-p1" });
            room.handlePlayCard("user-2", { cardId: "G01", actionId: "ability-p2" });
            const promptState = await waitForState(host.socket, (p) => p.view?.phase === "ABILITY_PENDING");
            expect(promptState.timer).toMatchObject({
                kind: "ability",
                seat: 0,
                deadlineAt: 8_000 + 200,
            });
            expect(promptState.view?.pendingAbility?.kind).toBe("offer");
            // À l'expiration : ABILITY_SKIP légal → pouvoir passé, pli suivant.
            const after = await waitForState(host.socket, (p) => p.view?.phase === "TRICK_PLAY");
            expect(after.view?.round).toBe(1);
            const events = emitted(host.socket, "skullking:event").map((p: any) => p.event);
            expect(events.some((event: any) => event.type === "POWER_DECLINED" && event.seat === 0)).toBe(true);
        } finally {
            room.destroy();
        }
    });
});

describe("Skull King — absences, déconnexions, reprise, exclusion et maintenance", () => {
    it("deux onglets du même joueur restent synchronisés ; la déconnexion n'est effective qu'au dernier onglet", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-TABS",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("tabs"),
            now: () => 6_000,
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 60_000,
            timings: { bidMs: 60_000, cardMs: 60_000, scoreMs: 60_000 },
        });
        try {
            const tab1 = makeSocket("s-tab1", "user-1");
            const tab2 = makeSocket("s-tab2", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(tab1.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(tab2.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "tabs-h" });
            room.handleBid("user-2", { value: 0, actionId: "tabs-g" });
            expect(lastState(tab1.socket)?.view?.phase).toBe("TRICK_PLAY");
            expect(lastState(tab2.socket)?.view?.phase).toBe("TRICK_PLAY");
            // Fermer un onglet ne déconnecte pas le joueur tant que l'autre reste attaché.
            room.detachSocket("s-tab1");
            expect(
                room.buildStateMessage("user-1", false).lobby.players.find((p) => p.id === "user-1")
                    ?.connected,
            ).toBe(true);
            expect((room as any).graceTimers.size).toBe(0);
            // Dernier onglet fermé : déconnexion visible et grâce armée.
            room.detachSocket("s-tab2");
            expect(lastState(guest.socket)?.lobby.players.find((p) => p.id === "user-1")).toMatchObject({
                connected: false,
                absent: false,
            });
            expect((room as any).graceTimers.has("user-1")).toBe(true);
            // Retour sur un nouvel onglet : la grâce est annulée.
            const tab3 = makeSocket("s-tab3", "user-1");
            room.attachSocket(tab3.socket, { userId: "user-1", userName: "Alice" }, false);
            expect((room as any).graceTimers.has("user-1")).toBe(false);
            expect(lastState(tab3.socket)?.lobby.players.find((p) => p.id === "user-1")?.connected).toBe(
                true,
            );
        } finally {
            room.destroy();
        }
    });

    it("déconnexion en partie : 60 s de grâce (configurable), tour suspendu puis bot ; le retour reprend le siège", async () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-GRACE",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("grace-flow"),
            now: () => 10_000,
            timings: {
                bidMs: 60_000,
                cardMs: 35,
                cardReserveMs: 0,
                abilityMs: 60_000,
                scoreMs: 60_000,
            },
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 0,
            disconnectGraceMs: 220,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "g-h" });
            room.handleBid("user-2", { value: 0, actionId: "g-g" });
            expect(room.getGameState()!.phase).toBe("TRICK_PLAY");
            expect(room.getGameState()!.turnSeat).toBe(0);
            // Déconnexion du joueur actif : tour suspendu pendant la grâce.
            room.detachSocket("s-h");
            expect(lastState(guest.socket)?.lobby.players.find((p) => p.id === "user-1")).toMatchObject({
                connected: false,
                absent: false,
            });
            await sleep(90);
            expect(room.getGameState()!.phase).toBe("TRICK_PLAY");
            expect(room.getGameState()!.turnSeat).toBe(0);
            expect(room.getGameState()!.trick?.plays ?? []).toHaveLength(0);
            expect(lastState(guest.socket)?.timer).toBeNull();
            // Grâce écoulée : absent, le bot joue à sa place.
            await waitUntil(
                () => lastState(guest.socket)?.lobby.players.find((p) => p.id === "user-1")?.absent === true,
            );
            await waitUntil(() => (room.getGameState()!.trick?.plays.length ?? 0) >= 1 || room.getGameState()!.turnSeat === 1);
            expect(room.getGameState()!.trick?.plays.some((play) => play.seat === 0)).toBe(true);
            expect(room.getGameState()!.turnSeat).toBe(1);

            // Retour avec une nouvelle connexion : la grâce est annulée, le siège repris.
            const host2 = makeSocket("s-h2", "user-1");
            room.attachSocket(host2.socket, { userId: "user-1", userName: "Alice" }, false);
            const back = lastState(host2.socket)!;
            expect(back.lobby.players.find((p) => p.id === "user-1")).toMatchObject({
                connected: true,
                absent: false,
            });
            expect(lastState(guest.socket)?.lobby.players.find((p) => p.id === "user-1")?.absent).toBe(false);
        } finally {
            room.destroy();
        }
    });

    it("retour dans la grâce : annule le remplacement et réarme le chrono humain (pas de bot)", async () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-GRACE2",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("grace-return"),
            now: () => 11_000,
            timings: {
                bidMs: 60_000,
                cardMs: 40,
                cardReserveMs: 0,
                abilityMs: 60_000,
                scoreMs: 60_000,
            },
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 0,
            disconnectGraceMs: 200,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "g2-h" });
            room.handleBid("user-2", { value: 0, actionId: "g2-g" });
            room.detachSocket("s-h");
            await sleep(90);
            expect(room.getGameState()!.trick?.plays ?? []).toHaveLength(0);
            const host2 = makeSocket("s-h2", "user-1");
            room.attachSocket(host2.socket, { userId: "user-1", userName: "Alice" }, false);
            expect(lastState(host2.socket)?.timer).toMatchObject({ kind: "card", seat: 0 });
            // Le chrono humain réarmé expire après 40 ms → pose automatique (oubli 1), sans passage absent.
            await waitUntil(() => (room.getGameState()!.trick?.plays.length ?? 0) >= 1);
            expect(
                (room as any).players.find((player: any) => player.id === "user-1").consecutiveOmissions,
            ).toBe(1);
            await sleep(140);
            expect(lastState(host2.socket)?.lobby.players.find((p) => p.id === "user-1")?.absent).toBe(false);
        } finally {
            room.destroy();
        }
    });

    it("reconnexion dans la grâce : conserve l'échéance d'origine et le timeout consomme la réserve", async () => {
        let clock = 20_000;
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-GRACE3",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("grace-reconnect-deadline"),
            now: () => clock,
            timings: {
                bidMs: 60_000,
                cardMs: 40,
                cardReserveMs: 20,
                abilityMs: 60_000,
                scoreMs: 60_000,
            },
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 60_000,
            disconnectGraceMs: 500,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "g3-h" });
            room.handleBid("user-2", { value: 0, actionId: "g3-g" });
            const initialDeadline = clock + 40 + 20;
            expect(lastState(host.socket)?.timer).toMatchObject({
                kind: "card",
                seat: 0,
                deadlineAt: initialDeadline,
                reserveMs: 20,
            });
            room.detachSocket("s-h");
            clock = 20_030;
            const host2 = makeSocket("s-h2", "user-1");
            room.attachSocket(host2.socket, { userId: "user-1", userName: "Alice" }, false);
            // Pas de délai plein offert par la reconnexion : l'échéance d'origine est conservée.
            expect(lastState(host2.socket)?.timer).toMatchObject({
                kind: "card",
                seat: 0,
                deadlineAt: initialDeadline,
                reserveMs: 20,
            });
            await waitUntil(() => (room.getGameState()!.trick?.plays.length ?? 0) >= 1);
            const seat = (room as any).players.find((player: any) => player.id === "user-1");
            expect(seat.reserveMs).toBe(0);
            expect(seat.consecutiveOmissions).toBe(1);
            expect(seat.absent).toBe(false);
        } finally {
            room.destroy();
        }
    });

    it("ROUND_SCORING : le reclaim d'un absent retire sa confirmation automatique", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-SCORE-RECLAIM",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("score-reclaim"),
            now: () => 30_000,
            timings: { bidMs: 60_000, cardMs: 60_000, scoreMs: 60_000 },
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 60_000,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "sr-h" });
            room.handleBid("user-2", { value: 0, actionId: "sr-g" });
            let state = room.getGameState()!;
            expect(playFromAction(room, "user-1", state)).toBe(true);
            state = room.getGameState()!;
            expect(playFromAction(room, "user-2", state)).toBe(true);
            expect(room.getGameState()!.phase).toBe("ROUND_SCORING");
            const player2 = (room as any).players.find((player: any) => player.id === "user-2");
            player2.absent = true;
            (room as any).syncScoreConfirmations(room.getGameState());
            expect(Array.from((room as any).scoreConfirmations)).toContain("user-2");
            expect((room as any).scoreConfirmations.has("user-1")).toBe(false);
            room.reclaim("user-2");
            expect(player2.absent).toBe(false);
            expect((room as any).scoreConfirmations.has("user-2")).toBe(false);
            room.handleContinueRound("user-1", { actionId: "sr-c-h" });
            expect(room.getGameState()!.phase).toBe("ROUND_SCORING");
            room.handleContinueRound("user-2", { actionId: "sr-c-g" });
            expect(room.getGameState()!.phase).toBe("BIDDING");
            expect(room.getGameState()!.round).toBe(2);
        } finally {
            room.destroy();
        }
    });

    it("ROUND_SCORING : un départ volontaire réévalue les confirmations et lance la suite", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-SCORE-LEAVE",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("score-leave"),
            now: () => 31_000,
            timings: { bidMs: 60_000, cardMs: 60_000, scoreMs: 60_000 },
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 60_000,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "sl-h" });
            room.handleBid("user-2", { value: 0, actionId: "sl-g" });
            let state = room.getGameState()!;
            expect(playFromAction(room, "user-1", state)).toBe(true);
            state = room.getGameState()!;
            expect(playFromAction(room, "user-2", state)).toBe(true);
            expect(room.getGameState()!.phase).toBe("ROUND_SCORING");
            room.handleContinueRound("user-1", { actionId: "sl-c-h" });
            expect(room.getGameState()!.phase).toBe("ROUND_SCORING");
            room.detachSocket("s-g", { voluntary: true });
            expect(room.getGameState()!.phase).toBe("BIDDING");
            expect(room.getGameState()!.round).toBe(2);
        } finally {
            room.destroy();
        }
    });

    it("départ volontaire en partie : les autres onglets du joueur sont retirés des maps du manager", async () => {
        const manager = new SkullKingManager(makeIo(), {
            roomOptions: { botDelayMs: 60_000, trickPauseMs: 0, bidRevealPauseMs: 0, now: () => 12_000 },
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const tab1 = makeSocket("s-g1", "user-2", "guild-1");
            const tab2 = makeSocket("s-g2", "user-2", "guild-1");
            manager.registerSocket(host.socket);
            manager.registerSocket(tab1.socket);
            manager.registerSocket(tab2.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);
            const roomId = created.roomId;
            await tab1.handlers.get("skullking:room:join")!({ roomId });
            await tab2.handlers.get("skullking:room:join")!({ roomId });
            await waitForState(host.socket, (p) => p.lobby.players.length === 2);
            await tab1.handlers.get("skullking:room:ready")!({ ready: true });
            await waitForState(host.socket, (p) => p.lobby.canStart === true);
            await host.handlers.get("skullking:room:start")!({});
            await waitForState(host.socket, (p) => p.status === "IN_GAME");
            await waitForState(tab2.socket, (p) => p.status === "IN_GAME");
            expect((manager as any).socketToRoom.has("s-g1")).toBe(true);
            expect((manager as any).socketToRoom.has("s-g2")).toBe(true);

            await tab1.handlers.get("skullking:room:leave")!({});
            await waitForState(
                host.socket,
                (p) => p.lobby.players.find((player) => player.id === "user-2")?.left === true,
            );
            expect((manager as any).socketToRoom.has("s-g1")).toBe(false);
            expect((manager as any).socketToRoom.has("s-g2")).toBe(false);
            expect(lastError(tab2.socket)?.code).toBe("PLAYER_LEFT");
        } finally {
            manager.destroy();
        }
    });

    it("départ volontaire en partie (room:leave) : siège tenu par un bot jusqu'à la fin, partie continue", async () => {
        const manager = new SkullKingManager(makeIo(), {
            roomOptions: { botDelayMs: 0, trickPauseMs: 0, bidRevealPauseMs: 0, now: () => 12_000 },
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            manager.registerSocket(host.socket);
            manager.registerSocket(guest.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);
            const roomId = created.roomId;
            await guest.handlers.get("skullking:room:join")!({ roomId });
            await waitForState(guest.socket, (p) => p.lobby.players.length === 2);
            await guest.handlers.get("skullking:room:ready")!({ ready: true });
            await waitForState(host.socket, (p) => p.lobby.canStart === true);
            await host.handlers.get("skullking:room:start")!({});
            await waitForState(host.socket, (p) => p.status === "IN_GAME");
            await guest.handlers.get("skullking:room:leave")!({});
            const leftState = await waitForState(
                host.socket,
                (p) => p.lobby.players.find((player) => player.id === "user-2")?.left === true,
            );
            expect(leftState.status).toBe("IN_GAME");
            expect(leftState.lobby.players.find((player) => player.id === "user-2")).toMatchObject({
                connected: false,
                absent: true,
                left: true,
            });
            const room = (manager as any).rooms.get(roomId) as SkullKingRoom;
            // Le bot de remplacement mise pour le siège quitté.
            await waitUntil(() => room.getGameState()!.players.find((p) => p.id === "user-2")!.bidSubmitted === true);
            expect(host.socket.emit.mock.calls.some((call: any[]) => call[0] === "skullking:state" && call[1].lobby.players.some((p: any) => p.id === "user-2" && p.left))).toBe(true);
            // Le joueur parti ne peut plus agir ni reprendre son siège.
            await guest.handlers.get("skullking:bid")!({ value: 0, actionId: "left-bid" });
            await vi.waitFor(() => expect(lastError(guest.socket)?.code).toBe("NOT_IN_ROOM"));
            const guest2 = makeSocket("s-guest2", "user-2", "guild-1");
            manager.registerSocket(guest2.socket);
            await guest2.handlers.get("skullking:room:join")!({ roomId });
            await vi.waitFor(() => expect(lastError(guest2.socket)?.code).toBe("PLAYER_LEFT"));
        } finally {
            manager.destroy();
        }
    });

    it("l'hôte exclut un invité humain (jamais hôte ni bot) ; le client exclu reçoit KICKED et les maps sont nettoyées", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            manager.registerSocket(host.socket);
            manager.registerSocket(guest.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);
            const roomId = created.roomId;
            await guest.handlers.get("skullking:room:join")!({ roomId });
            await waitForState(guest.socket, (p) => p.lobby.players.length === 2);
            await host.handlers.get("skullking:room:add-bot")!({ level: "mousse" });
            await waitForState(host.socket, (p) => p.lobby.players.length === 3);

            await guest.handlers.get("skullking:room:kick")!({ playerId: "user-1" });
            await vi.waitFor(() => expect(lastError(guest.socket)?.code).toBe("NOT_HOST"));

            await host.handlers.get("skullking:room:kick")!({ playerId: "user-1" });
            await vi.waitFor(() =>
                expect(
                    emitted(host.socket, "skullking:error").some((error: any) => error?.code === "INVALID_TARGET"),
                ).toBe(true),
            );

            await host.handlers.get("skullking:room:kick")!({ playerId: "bot-1" });
            await vi.waitFor(() =>
                expect(
                    emitted(host.socket, "skullking:error").filter((error: any) => error?.code === "INVALID_TARGET").length,
                ).toBeGreaterThanOrEqual(2),
            );

            await host.handlers.get("skullking:room:kick")!({ playerId: "user-2" });
            await vi.waitFor(() =>
                expect(emitted(guest.socket, "skullking:error").some((error: any) => error?.code === "KICKED")).toBe(true),
            );
            const afterKick = await waitForState(
                host.socket,
                (p) => !p.lobby.players.some((player) => player.id === "user-2"),
            );
            expect(afterKick.lobby.players.map((player) => player.id)).toEqual(["user-1", "bot-1"]);
            expect((manager as any).socketToRoom.has("s-guest")).toBe(false);
            await guest.handlers.get("skullking:room:ready")!({ ready: true });
            await vi.waitFor(() => expect(lastError(guest.socket)?.code).toBe("NOT_IN_ROOM"));

            // Payload strict : champ inconnu refusé.
            await host.handlers.get("skullking:room:kick")!({ playerId: "bot-1", forged: true });
            await vi.waitFor(() =>
                expect(
                    emitted(host.socket, "skullking:error").some((error: any) => error?.code === "INVALID_PAYLOAD"),
                ).toBe(true),
            );
        } finally {
            manager.destroy();
        }
    });

    it("room:list expose le salon actif du joueur (reprise) sans jamais exposer les autres", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            const other = makeSocket("s-other", "user-3", "guild-1");
            manager.registerSocket(host.socket);
            manager.registerSocket(guest.socket);
            manager.registerSocket(other.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);
            const roomId = created.roomId;
            await guest.handlers.get("skullking:room:join")!({ roomId });
            await waitForState(guest.socket, (p) => p.lobby.players.length === 2);

            await guest.handlers.get("skullking:room:list")!({});
            await vi.waitFor(() => {
                const active = emitted(guest.socket, "skullking:room:active").at(-1);
                expect(active).toEqual({
                    roomId,
                    status: "LOBBY",
                    round: null,
                    totalRounds: null,
                    absent: false,
                });
            });
            await other.handlers.get("skullking:room:list")!({});
            await vi.waitFor(() => {
                expect(emitted(other.socket, "skullking:room:active").at(-1)).toBeNull();
            });

            await guest.handlers.get("skullking:room:ready")!({ ready: true });
            await waitForState(host.socket, (p) => p.lobby.canStart === true);
            await host.handlers.get("skullking:room:start")!({});
            await waitForState(host.socket, (p) => p.status === "IN_GAME");
            await waitForState(guest.socket, (p) => p.status === "IN_GAME");
            manager.handleDisconnect(guest.socket);
            const guest2 = makeSocket("s-guest2", "user-2", "guild-1");
            manager.registerSocket(guest2.socket);
            await guest2.handlers.get("skullking:room:list")!({});
            await vi.waitFor(() => {
                const active = emitted(guest2.socket, "skullking:room:active").at(-1);
                expect(active).toEqual({
                    roomId,
                    status: "IN_GAME",
                    round: 1,
                    totalRounds: 10,
                    absent: false,
                });
                expect(JSON.stringify(active)).not.toContain("user-1");
                expect(JSON.stringify(active)).not.toContain("Alice");
            });

            // Reconnexion du joueur inscrit, puis reclaim idempotent + payload strict.
            await guest2.handlers.get("skullking:room:join")!({ roomId });
            await waitForState(guest2.socket, (p) => p.roomId === roomId && p.status === "IN_GAME");
            await guest2.handlers.get("skullking:room:reclaim")!({});
            await vi.waitFor(() => {
                const state = lastState(guest2.socket);
                expect(state?.lobby.players.find((player) => player.id === "user-2")?.connected).toBe(true);
            });
            await guest2.handlers.get("skullking:room:reclaim")!({ forged: true });
            await vi.waitFor(() =>
                expect(
                    emitted(guest2.socket, "skullking:error").some((error: any) => error?.code === "INVALID_PAYLOAD"),
                ).toBe(true),
            );
        } finally {
            manager.destroy();
        }
    });

    it("salon sans humain : nettoyage après 5 min par défaut (configurable), annulé au retour, réarmé au départ suivant", async () => {
        expect(SKULL_KING_EMPTY_ROOM_MS).toBe(300_000);
        const manager = new SkullKingManager(makeIo(), { emptyRoomMs: 70 });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);
            const roomId = created.roomId;
            manager.handleDisconnect(host.socket);
            await sleep(25);
            expect((manager as any).rooms.has(roomId)).toBe(true);
            // Retour avant l'échéance : le minuteur de nettoyage est annulé.
            const host2 = makeSocket("s-host2", "user-1", "guild-1");
            manager.registerSocket(host2.socket);
            await host2.handlers.get("skullking:room:join")!({ roomId });
            await waitForState(host2.socket, (p) => p.roomId === roomId);
            await sleep(110);
            expect((manager as any).rooms.has(roomId)).toBe(true);
            // Nouveau départ : un minuteur neuf est armé et détruit le salon.
            manager.handleDisconnect(host2.socket);
            await waitUntil(() => !(manager as any).rooms.has(roomId), 1500);
            expect((manager as any).cleanupTimers.has(roomId)).toBe(false);
        } finally {
            manager.destroy();
        }
    });

    it("maintenance en cours de partie : les parties en cours finissent, créations/entrées/lancement/rematch refusés", async () => {
        const manager = new SkullKingManager(makeIo(), {
            roomOptions: { botDelayMs: 0, trickPauseMs: 0, bidRevealPauseMs: 0, now: () => 13_000 },
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            const outsider = makeSocket("s-outsider", "user-3", "guild-1");
            manager.registerSocket(host.socket);
            manager.registerSocket(guest.socket);
            manager.registerSocket(outsider.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);
            const roomId = created.roomId;
            await guest.handlers.get("skullking:room:join")!({ roomId });
            await waitForState(guest.socket, (p) => p.lobby.players.length === 2);
            await guest.handlers.get("skullking:room:ready")!({ ready: true });
            await waitForState(host.socket, (p) => p.lobby.canStart === true);
            await host.handlers.get("skullking:room:start")!({});
            await waitForState(host.socket, (p) => p.status === "IN_GAME");
            await waitForState(guest.socket, (p) => p.status === "IN_GAME");

            m.db.miniGameStatus.findUnique.mockResolvedValue({
                isEnabled: false,
                maintenanceMsg: "Roi des Crânes en maintenance",
            });
            invalidateMiniGamesStatusCache();

            // Actions de jeu autorisées pour les joueurs inscrits.
            await host.handlers.get("skullking:bid")!({ value: 0, actionId: "m-bid-h" });
            await guest.handlers.get("skullking:bid")!({ value: 0, actionId: "m-bid-g" });
            const playing = await waitForState(host.socket, (p) => p.view?.phase === "TRICK_PLAY");
            const errors = emitted(host.socket, "skullking:error").map((error: any) => error?.code);
            expect(errors).not.toContain("MAINTENANCE");
            expect(playing.view?.phase).toBe("TRICK_PLAY");

            const room = (manager as any).rooms.get(roomId) as SkullKingRoom;
            let state = room.getGameState()!;
            const hostPlay = getLegalActions(state, "user-1").find((action) => action.type === "PLAY_CARD");
            expect(hostPlay?.type).toBe("PLAY_CARD");
            if (hostPlay?.type === "PLAY_CARD") {
                await host.handlers.get("skullking:play-card")!({
                    cardId: hostPlay.cardId,
                    ...(hostPlay.tigress !== undefined ? { tigress: hostPlay.tigress } : {}),
                    ...(hostPlay.zeroFourteen !== undefined ? { zeroFourteen: hostPlay.zeroFourteen } : {}),
                    ...(hostPlay.wildSuit !== undefined ? { wildSuit: hostPlay.wildSuit } : {}),
                    actionId: "m-play-h",
                });
            }
            await waitForState(host.socket, (p) => p.view?.turnSeat === 1);
            const guestState = room.getGameState()!;
            const guestPlay = getLegalActions(guestState, "user-2").find((action) => action.type === "PLAY_CARD");
            expect(guestPlay?.type).toBe("PLAY_CARD");
            if (guestPlay?.type === "PLAY_CARD") {
                await guest.handlers.get("skullking:play-card")!({
                    cardId: guestPlay.cardId,
                    ...(guestPlay.tigress !== undefined ? { tigress: guestPlay.tigress } : {}),
                    ...(guestPlay.zeroFourteen !== undefined ? { zeroFourteen: guestPlay.zeroFourteen } : {}),
                    ...(guestPlay.wildSuit !== undefined ? { wildSuit: guestPlay.wildSuit } : {}),
                    actionId: "m-play-g",
                });
            }
            await waitForState(host.socket, (p) => p.view?.phase === "ROUND_SCORING");
            await host.handlers.get("skullking:continue-round")!({ actionId: "m-cont-h" });
            await guest.handlers.get("skullking:continue-round")!({ actionId: "m-cont-g" });
            await waitForState(host.socket, (p) => p.view?.phase === "BIDDING" && p.view.round === 2);
            expect(emitted(host.socket, "skullking:error").map((error: any) => error?.code)).not.toContain(
                "MAINTENANCE",
            );

            // Pouvoir / stance ne sont pas bloqués par la maintenance (erreur métier, pas MAINTENANCE).
            await host.handlers.get("skullking:ability")!({ kind: "skip", actionId: "m-ability" });
            await vi.waitFor(() =>
                expect(
                    emitted(host.socket, "skullking:error").some(
                        (error: any) => error?.code === "INVALID_PHASE",
                    ),
                ).toBe(true),
            );
            await host.handlers.get("skullking:stance")!({ stance: "grapeshot", actionId: "m-stance" });
            await vi.waitFor(() =>
                expect(
                    emitted(host.socket, "skullking:error").filter((error: any) => error?.code === "INVALID_PHASE")
                        .length,
                ).toBeGreaterThanOrEqual(2),
            );

            // Création, nouvelle entrée, spectateur, lancement et rematch refusés fail-closed.
            await outsider.handlers.get("skullking:room:create")!({});
            await vi.waitFor(() => expect(lastError(outsider.socket)?.code).toBe("MAINTENANCE"));
            await outsider.handlers.get("skullking:room:join")!({ roomId });
            await vi.waitFor(() =>
                expect(
                    emitted(outsider.socket, "skullking:error").filter((error: any) => error?.code === "MAINTENANCE")
                        .length,
                ).toBeGreaterThanOrEqual(2),
            );
            await outsider.handlers.get("skullking:room:join")!({ roomId, spectate: true });
            await vi.waitFor(() =>
                expect(
                    emitted(outsider.socket, "skullking:error").filter((error: any) => error?.code === "MAINTENANCE")
                        .length,
                ).toBeGreaterThanOrEqual(3),
            );
            await host.handlers.get("skullking:room:start")!({});
            await vi.waitFor(() =>
                expect(
                    emitted(host.socket, "skullking:error").some((error: any) => error?.code === "MAINTENANCE"),
                ).toBe(true),
            );
            await host.handlers.get("skullking:room:rematch")!({});
            await vi.waitFor(() =>
                expect(
                    emitted(host.socket, "skullking:error").filter((error: any) => error?.code === "MAINTENANCE")
                        .length,
                ).toBeGreaterThanOrEqual(2),
            );

            // Reconnexion d'un joueur inscrit dans la partie en cours : autorisée.
            manager.handleDisconnect(guest.socket);
            const guest2 = makeSocket("s-guest2", "user-2", "guild-1");
            manager.registerSocket(guest2.socket);
            await guest2.handlers.get("skullking:room:join")!({ roomId });
            const resumed = await waitForState(guest2.socket, (p) => p.roomId === roomId && p.status === "IN_GAME");
            expect(resumed.view?.round).toBe(2);
            expect(emitted(guest2.socket, "skullking:error").map((error: any) => error?.code)).not.toContain(
                "MAINTENANCE",
            );
        } finally {
            m.db.miniGameStatus.findUnique.mockResolvedValue(null);
            invalidateMiniGamesStatusCache();
            manager.destroy();
        }
    });

    it("le rythme se règle par événement dédié (Zod strict) et le lancement/rematch restent refusés en maintenance", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            manager.registerSocket(host.socket);
            manager.registerSocket(guest.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);
            await guest.handlers.get("skullking:room:join")!({ roomId: created.roomId });
            await waitForState(guest.socket, (p) => p.lobby.players.length === 2);
            await guest.handlers.get("skullking:room:tempo")!({ tempo: "rapide" });
            await vi.waitFor(() => expect(lastError(guest.socket)?.code).toBe("NOT_HOST"));
            await host.handlers.get("skullking:room:tempo")!({ tempo: "tranquille" });
            await waitForState(guest.socket, (p) => p.lobby.tempo === "tranquille");
            await host.handlers.get("skullking:room:tempo")!({ tempo: "lent" });
            await vi.waitFor(() =>
                expect(
                    emitted(host.socket, "skullking:error").some((error: any) => error?.code === "INVALID_PAYLOAD"),
                ).toBe(true),
            );
        } finally {
            manager.destroy();
        }
    });
});

describe("Skull King — sécurité serveur : stance, sièges fantômes, plafonds et maps", () => {
    it("ne diffuse jamais la stance avant que tous les joueurs aient choisi (Rascal + Cannonball)", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-STANCE1",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            config: { scoringMode: "rascal", cannonball: true },
            rng: createSeededRng("stance-leak"),
            botDelayMs: 60_000,
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            const spec = makeSocket("s-spec", "spec-1", "guild-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.attachSocket(spec.socket, { userId: "spec-1", userName: "Spec" }, true);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 1, actionId: "bid-1" });
            room.handleBid("user-2", { value: 0, actionId: "bid-2" });
            const beforeStance = room.getGameState()!;
            expect(beforeStance.phase).toBe("BID_REVEAL");

            guest.socket.emit.mockClear();
            spec.socket.emit.mockClear();
            room.handleStance("user-1", { stance: "grapeshot", actionId: "stance-1" });
            const versionAfterFirst = room.getGameState()!.version;

            for (const socket of [guest.socket, spec.socket]) {
                const calls = socket.emit.mock.calls as [string, unknown][];
                expect(calls.some(([event]) => event === "skullking:event")).toBe(true);
                expect(calls.some(([event]) => event === "skullking:state")).toBe(true);
                for (const [event, payload] of calls) {
                    const serialized = JSON.stringify(payload);
                    expect(serialized).not.toContain("grapeshot");
                    expect(serialized).not.toMatch(/"stance"\s*:\s*"(?:grapeshot|cannonball)"/);
                    if (event === "skullking:event") {
                        expect(serialized).not.toContain('"stance"');
                        expect(serialized).not.toContain("cannonball");
                    }
                }
                const state = lastState(socket)!;
                expect(state.view?.players.every((player) => player.stance === null)).toBe(true);
                expect(state.view?.self?.stance ?? null).toBeNull();
            }
            const redactedStanceEvents = emitted(guest.socket, "skullking:event")
                .map((payload: any) => payload.event)
                .filter((event: any) => event?.type === "STANCE_CHOSEN");
            expect(redactedStanceEvents.length).toBeGreaterThan(0);
            expect(redactedStanceEvents.every((event: any) => !("stance" in event))).toBe(true);

            // Rejouer le même actionId est idempotent : aucun second effet ni émission.
            guest.socket.emit.mockClear();
            room.handleStance("user-1", { stance: "grapeshot", actionId: "stance-1" });
            expect(room.getGameState()!.version).toBe(versionAfterFirst);
            expect(guest.socket.emit).not.toHaveBeenCalled();

            room.handleStance("user-2", { stance: "cannonball", actionId: "stance-2" });
            const guestView = lastState(guest.socket)!.view!;
            const specView = lastState(spec.socket)!.view!;
            expect(guestView.players.map((player) => player.stance)).toEqual([
                "grapeshot",
                "cannonball",
            ]);
            expect(guestView.self?.stance).toBe("cannonball");
            expect(specView.self).toBeNull();
            expect(specView.players.map((player) => player.stance)).toEqual([
                "grapeshot",
                "cannonball",
            ]);
        } finally {
            room.destroy();
        }
    });

    it("un même socket joueur → spectateur ne laisse aucun siège fantôme et déclenche le nettoyage", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);
            const roomId = created.roomId;
            const room = (manager as any).rooms.get(roomId) as SkullKingRoom;
            expect(room.getPlayerCount()).toBe(1);
            expect(room.hasConnectedHumans()).toBe(true);
            expect(room.hasConnectedUser("user-1")).toBe(true);

            await host.handlers.get("skullking:room:join")!({ roomId, spectate: true });
            const specState = await waitForState(
                host.socket,
                (payload) => payload.roomId === roomId && payload.lobby.you?.isSpectator === true,
            );
            expect(specState.view).toBeNull();
            expect(specState.lobby.players).toHaveLength(0);
            expect(room.getPlayerCount()).toBe(0);
            expect(room.hasConnectedHumans()).toBe(false);
            expect(room.hasConnectedUser("user-1")).toBe(false);
            expect((room as any).players.some((player: any) => player.id === "user-1")).toBe(false);

            await host.handlers.get("skullking:room:list")!({});
            await vi.waitFor(() => {
                expect(emitted(host.socket, "skullking:room:list").at(-1)).toEqual([]);
            });
            expect((manager as any).cleanupTimers.has(roomId)).toBe(true);
            expect((manager as any).socketToRoom.get("s-host")).toBe(roomId);
        } finally {
            manager.destroy();
        }
    });

    it("en partie, passer spectateur sur la même connexion déconnecte le siège sans le supprimer", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-ROLE1",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("role-change"),
            botDelayMs: 60_000,
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.addBot("user-1", "mousse");
            room.setReady("user-2", true);
            room.start("user-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, true);
            expect(room.getGameState()).not.toBeNull();
            const seat = (room as any).players.find((player: any) => player.id === "user-1");
            expect(seat).toBeTruthy();
            expect(seat.connected).toBe(false);
            expect(room.hasConnectedUser("user-1")).toBe(false);
            expect(room.hasConnectedHumans()).toBe(true);
            expect(room.isHost("user-2")).toBe(true);
            expect(lastState(host.socket)?.view?.self).toBeNull();
            expect(lastState(host.socket)?.lobby.you?.isSpectator).toBe(true);
            expect(lastState(guest.socket)?.view?.self?.id).toBe("user-2");
        } finally {
            room.destroy();
        }
    });

    it("un socket passé spectateur en partie ne peut plus agir sur son ancien siège", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            const roomId = (await waitForState(host.socket)).roomId;
            await host.handlers.get("skullking:room:add-bot")!({ level: "mousse" });
            await waitForState(host.socket, (payload) => payload.lobby.players.length === 2);
            await host.handlers.get("skullking:room:start")!({});
            await waitForState(host.socket, (payload) => payload.status === "IN_GAME");
            const room = (manager as any).rooms.get(roomId) as SkullKingRoom;
            (room as any).clearActionTimers();
            const versionBefore = room.getGameState()!.version;

            await host.handlers.get("skullking:room:join")!({ roomId, spectate: true });
            await waitForState(
                host.socket,
                (payload) => payload.roomId === roomId && payload.lobby.you?.isSpectator === true,
            );
            const seat = (room as any).players.find((player: any) => player.id === "user-1");
            expect(seat.connected).toBe(false);
            expect(room.hasConnectedHumans()).toBe(false);
            expect((manager as any).cleanupTimers.has(roomId)).toBe(true);

            await host.handlers.get("skullking:bid")!({
                value: 0,
                actionId: "spectator-bid",
                expectedVersion: versionBefore,
            });
            expect(await waitForError(host.socket)).toMatchObject({
                code: "SPECTATOR_READONLY",
                message: SKULL_KING_ERROR_MESSAGES.SPECTATOR_READONLY,
            });
            expect(room.getGameState()!.version).toBe(versionBefore);
        } finally {
            manager.destroy();
        }
    });

    it("un socket qui change de salon ou se reconnecte ne corrompt pas les maps", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const moving = makeSocket("s-move", "user-1", "guild-1");
            const other = makeSocket("s-other", "user-2", "guild-1");
            manager.registerSocket(moving.socket);
            manager.registerSocket(other.socket);
            await moving.handlers.get("skullking:room:create")!({});
            const roomA = (await waitForState(moving.socket)).roomId;
            await other.handlers.get("skullking:room:create")!({});
            const roomB = (await waitForState(other.socket)).roomId;
            expect(roomA).not.toBe(roomB);

            await moving.handlers.get("skullking:room:join")!({ roomId: roomB });
            const joined = await waitForState(
                moving.socket,
                (payload) => payload.roomId === roomB && payload.lobby.players.length === 2,
            );
            expect(joined.lobby.you).toMatchObject({ isSpectator: false });
            expect((manager as any).socketToRoom.get("s-move")).toBe(roomB);
            expect((manager as any).userToRoom.get("user-1")).toBe(roomB);
            const oldRoom = (manager as any).rooms.get(roomA) as SkullKingRoom;
            expect(oldRoom.hasConnectedHumans()).toBe(false);
            expect((manager as any).cleanupTimers.has(roomA)).toBe(true);

            await moving.handlers.get("skullking:room:leave")!({});
            expect((manager as any).socketToRoom.has("s-move")).toBe(false);
            expect((manager as any).userToRoom.has("user-1")).toBe(false);
            expect((manager as any).rooms.get(roomB)?.getPlayerCount()).toBe(1);

            const reconnect = makeSocket("s-move-2", "user-1", "guild-1");
            manager.registerSocket(reconnect.socket);
            await reconnect.handlers.get("skullking:room:join")!({ roomId: roomB });
            await waitForState(reconnect.socket, (payload) => payload.roomId === roomB);
            expect((manager as any).socketToRoom.get("s-move-2")).toBe(roomB);
            expect((manager as any).userToRoom.get("user-1")).toBe(roomB);
            expect((manager as any).rooms.get(roomB)?.getPlayerCount()).toBe(2);
        } finally {
            manager.destroy();
        }
    });

    it("limite un membre à un salon actif, laisse deux membres créer et ne monopolise plus la guilde", async () => {
        expect(MAX_ACTIVE_ROOMS_PER_MEMBER).toBe(1);
        const manager = new SkullKingManager(makeIo());
        try {
            const first = makeSocket("s-m1-a", "user-1", "guild-1");
            manager.registerSocket(first.socket);
            await first.handlers.get("skullking:room:create")!({});
            const roomA = (await waitForState(first.socket)).roomId;

            const secondTab = makeSocket("s-m1-b", "user-1", "guild-1");
            manager.registerSocket(secondTab.socket);
            await secondTab.handlers.get("skullking:room:create")!({});
            expect(await waitForError(secondTab.socket)).toMatchObject({
                code: "ROOM_LIMIT",
                message: SKULL_KING_ERROR_MESSAGES.ACTIVE_ROOM_LIMIT,
            });
            expect((manager as any).socketToRoom.has("s-m1-b")).toBe(false);
            expect((manager as any).rooms.size).toBe(1);

            const other = makeSocket("s-m2", "user-2", "guild-1");
            manager.registerSocket(other.socket);
            await other.handlers.get("skullking:room:create")!({});
            const roomB = (await waitForState(other.socket)).roomId;
            expect(roomB).not.toBe(roomA);
            expect((manager as any).rooms.size).toBe(2);

            await first.handlers.get("skullking:room:create")!({});
            const roomC = (
                await waitForState(
                    first.socket,
                    (payload) => payload.roomId !== roomA && payload.lobby.you?.isHost === true,
                )
            ).roomId;
            expect(roomC).not.toBe(roomA);
            expect((manager as any).socketToRoom.get("s-m1-a")).toBe(roomC);
            expect((manager as any).rooms.get(roomA)?.hasConnectedHumans()).toBe(false);
            expect((manager as any).cleanupTimers.has(roomA)).toBe(true);

            await first.handlers.get("skullking:room:list")!({});
            await vi.waitFor(() => {
                const list = emitted(first.socket, "skullking:room:list").at(-1) as any[];
                expect(list.map((entry) => entry.roomId).sort()).toEqual([roomB, roomC].sort());
            });
        } finally {
            manager.destroy();
        }
    });

    it("plafonne toujours les salons à MAX_ROOMS_PER_GUILD par guilde", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            for (let index = 1; index <= MAX_ROOMS_PER_GUILD; index += 1) {
                const socket = makeSocket(`s-guild-${index}`, `member-${index}`, "guild-1");
                manager.registerSocket(socket.socket);
                await socket.handlers.get("skullking:room:create")!({});
                await waitForState(socket.socket, (payload) => payload.status === "LOBBY");
            }
            expect((manager as any).rooms.size).toBe(MAX_ROOMS_PER_GUILD);

            const extra = makeSocket("s-guild-extra", "member-21", "guild-1");
            manager.registerSocket(extra.socket);
            await extra.handlers.get("skullking:room:create")!({});
            expect(await waitForError(extra.socket)).toMatchObject({
                code: "ROOM_LIMIT",
                message: SKULL_KING_ERROR_MESSAGES.ROOM_LIMIT,
            });
            expect((manager as any).rooms.size).toBe(MAX_ROOMS_PER_GUILD);
        } finally {
            manager.destroy();
        }
    });

    it("plafonne les spectateurs par salon et laisse un joueur rejoindre", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            const roomId = (await waitForState(host.socket)).roomId;

            for (let index = 0; index < MAX_SPECTATORS_PER_ROOM; index += 1) {
                const spectator = makeSocket(`s-spec-${index}`, "spec-1", "guild-1");
                manager.registerSocket(spectator.socket);
                await spectator.handlers.get("skullking:room:join")!({
                    roomId,
                    spectate: true,
                });
                await waitForState(
                    spectator.socket,
                    (payload) => payload.lobby.you?.isSpectator === true,
                );
            }
            expect(lastState(host.socket)!.lobby.spectators).toBe(MAX_SPECTATORS_PER_ROOM);

            const overflow = makeSocket("s-spec-overflow", "spec-1", "guild-1");
            manager.registerSocket(overflow.socket);
            await overflow.handlers.get("skullking:room:join")!({ roomId, spectate: true });
            expect(await waitForError(overflow.socket)).toMatchObject({
                code: "SPECTATORS_FULL",
                message: SKULL_KING_ERROR_MESSAGES.SPECTATORS_FULL,
            });
            expect(lastState(overflow.socket)).toBeUndefined();

            const player = makeSocket("s-player", "user-2", "guild-1");
            manager.registerSocket(player.socket);
            await player.handlers.get("skullking:room:join")!({ roomId });
            const joined = await waitForState(
                player.socket,
                (payload) => payload.lobby.players.length === 2,
            );
            expect(joined.lobby.players.some((entry) => entry.id === "user-2")).toBe(true);
            expect(joined.lobby.spectators).toBe(MAX_SPECTATORS_PER_ROOM);
        } finally {
            manager.destroy();
        }
    });

    it("rejoue une action de jeu avec le même actionId sans second effet ni émission", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-IDEM1",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("idem-play"),
            botDelayMs: 60_000,
            bidRevealPauseMs: 0,
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "bid-1" });
            room.handleBid("user-2", { value: 0, actionId: "bid-2" });
            let state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_PLAY");
            const play = getLegalActions(state, "user-1").find(
                (action): action is Extract<SkullKingAction, { type: "PLAY_CARD" }> =>
                    action.type === "PLAY_CARD",
            );
            expect(play).toBeTruthy();
            const input = {
                cardId: play!.cardId,
                ...(play!.tigress !== undefined ? { tigress: play!.tigress } : {}),
                ...(play!.zeroFourteen !== undefined ? { zeroFourteen: play!.zeroFourteen } : {}),
                ...(play!.wildSuit !== undefined ? { wildSuit: play!.wildSuit } : {}),
                actionId: "play-idem",
            };
            room.handlePlayCard("user-1", input);
            state = room.getGameState()!;
            const versionAfter = state.version;
            const playsAfter = state.trick?.plays.length ?? 0;
            guest.socket.emit.mockClear();
            host.socket.emit.mockClear();
            room.handlePlayCard("user-1", input);
            expect(room.getGameState()!.version).toBe(versionAfter);
            expect(room.getGameState()!.trick?.plays.length ?? 0).toBe(playsAfter);
            expect(guest.socket.emit).not.toHaveBeenCalled();
            expect(host.socket.emit).not.toHaveBeenCalled();
        } finally {
            room.destroy();
        }
    });
});

describe("Skull King — spectacle serveur : révélation des mises et durée des chronos", () => {
    it("retient les mises révélées avant d'ouvrir les plis et publie la durée totale du chrono", async () => {
        expect(SKULL_KING_DEFAULT_BID_REVEAL_PAUSE_MS).toBe(1_900);
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-REVEAL",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("bid-reveal-pause"),
            now: () => 5_000,
            timings: { bidMs: 60_000, cardMs: 60_000, scoreMs: 60_000 },
            bidRevealPauseMs: 60,
            trickPauseMs: 0,
            botDelayMs: 60_000,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            const bidding = lastState(host.socket)!;
            expect(bidding.timer).toMatchObject({
                kind: "bid",
                seat: null,
                deadlineAt: 65_000,
                durationMs: 60_000,
            });

            room.handleBid("user-1", { value: 0, actionId: "rev-h" });
            room.handleBid("user-2", { value: 0, actionId: "rev-g" });
            const revealedState = room.getGameState()!;
            expect(revealedState.phase).toBe("BID_REVEAL");
            const revealedMsg = lastState(host.socket)!;
            expect(revealedMsg.view?.phase).toBe("BID_REVEAL");
            expect(revealedMsg.view?.bidsRevealed).toBe(true);
            expect(revealedMsg.view?.players.map((player) => player.bid)).toEqual([0, 0]);

            const play = await waitForState(
                host.socket,
                (payload) => payload.view?.phase === "TRICK_PLAY",
            );
            expect(play.timer).toMatchObject({
                kind: "card",
                seat: 0,
                durationMs: 90_000,
            });
        } finally {
            room.destroy();
        }
    });

    it("passe immédiatement aux plis quand la pause de révélation est désactivée", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-REVEAL0",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("bid-reveal-zero"),
            trickPauseMs: 0,
            bidRevealPauseMs: 0,
            botDelayMs: 60_000,
        });
        try {
            const host = makeSocket("s-h", "user-1");
            const guest = makeSocket("s-g", "user-2");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
            room.setReady("user-2", true);
            room.start("user-1");
            room.handleBid("user-1", { value: 0, actionId: "rev0-h" });
            room.handleBid("user-2", { value: 0, actionId: "rev0-g" });
            expect(room.getGameState()!.phase).toBe("TRICK_PLAY");
        } finally {
            room.destroy();
        }
    });
});
