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
    SkullKingManager,
} from "@/server/games/SkullKing/SkullKingManager";
import {
    MAX_SPECTATORS_PER_ROOM,
    SkullKingRoom,
} from "@/server/games/SkullKing/SkullKingRoom";
import { invalidateMiniGamesStatusCache } from "@/server/games/mini-games-status";
import {
    applyAction,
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
    it("applique les tours, refuse hors tour/carte absente, idempotence actionId et version périmée", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-TURN1",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("turns"),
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

            // Une nouvelle action avec une version périmée est refusée.
            expect(() =>
                room.handleBid("user-1", {
                    value: 0,
                    actionId: "bid-stale",
                    expectedVersion: versionBefore,
                }),
            ).toThrow(SkullKingError);

            room.handleBid("user-2", { value: 0, actionId: "bid-2" });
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

            expect(playFromAction(room, "user-1", state)).toBe(true);
            // Le fantôme joue automatiquement en second : c'est au tour de user-2.
            state = room.getGameState()!;
            expect(state.phase).toBe("TRICK_PLAY");
            expect(state.turnSeat).toBe(1);
            expect(playFromAction(room, "user-2", state)).toBe(true);
            state = room.getGameState()!;
            expect(state.phase).toBe("ROUND_SCORING");
            room.handleContinueRound("user-1", {
                actionId: "continue-1",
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
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-FULL1",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("full-game"),
            botDelayMs: 0,
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.addBot("user-1", "mousse");
            room.start("user-1");

            let guard = 0;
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
            (room as any).clearBotTimer();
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
