import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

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

import { SkullKingManager } from "@/server/games/SkullKing/SkullKingManager";
import { SkullKingRoom } from "@/server/games/SkullKing/SkullKingRoom";
import { invalidateMiniGamesStatusCache } from "@/server/games/mini-games-status";
import { createSeededRng } from "@/lib/games/skull-king";
import type { SkullKingStateMessage } from "@/lib/games/skull-king/protocol";
import { SkullKingVoteBar } from "@/components/games/skull-king/SkullKingVoteBar";

const MEMBERS: Record<string, string[]> = {
    "user-1": ["guild-1"],
    "user-2": ["guild-1"],
    "spec-1": ["guild-1"],
    "user-9": ["guild-2"],
};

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

function errorCodeOf(fn: () => unknown): string | null {
    try {
        fn();
        return null;
    } catch (error) {
        if (error && typeof error === "object" && "code" in error) {
            return String((error as { code: unknown }).code);
        }
        return "OTHER";
    }
}

function createRoomWithHumans({
    guestId = "user-2" as string | null,
    hostId = "user-1",
} = {}) {
    const room = new SkullKingRoom(makeIo(), {
        id: "SK-VOTE01",
        guildId: "guild-1",
        host: { userId: hostId, userName: "Alice" },
        rng: createSeededRng("skull-king-votes"),
        botDelayMs: 0,
        trickPauseMs: 0,
        bidRevealPauseMs: 0,
    });
    const host = makeSocket("s-host", hostId, "guild-1");
    room.attachSocket(host.socket, { userId: hostId, userName: "Alice" }, false);
    const guest = guestId
        ? makeSocket("s-guest", guestId, "guild-1")
        : null;
    if (guest && guestId) {
        room.attachSocket(guest.socket, { userId: guestId, userName: "Bob" }, false);
        room.setReady(guestId, true);
    }
    room.addBot(hostId, "mousse");
    room.start(hostId);
    return { room, host, guest, hostId, guestId };
}

function forceGameEnd(room: SkullKingRoom): void {
    const state = room.getGameState();
    if (!state) throw new Error("Partie attendue");
    (room as any).game = { ...state, phase: "GAME_END" };
}

function eventTypes(socket: any): string[] {
    return emitted(socket, "skullking:event").map((payload: any) => payload?.event?.type);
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

describe("Le Roi des Crânes — votes de fin de partie (room)", () => {
    it("refuse les votes hors GAME_END, les spectateurs, les bots et les joueurs inconnus", () => {
        const { room, host, guest } = createRoomWithHumans();
        try {
            expect(errorCodeOf(() => room.voteRematch("user-1", true))).toBe("GAME_NOT_ENDED");
            expect(errorCodeOf(() => room.voteAbort("user-1", true))).toBe("GAME_NOT_ENDED");

            forceGameEnd(room);
            const spec = makeSocket("s-spec", "spec-1", "guild-1");
            room.attachSocket(spec.socket, { userId: "spec-1", userName: "Spec" }, true);

            expect(errorCodeOf(() => room.voteRematch("spec-1", true))).toBe(
                "SPECTATOR_READONLY",
            );
            expect(errorCodeOf(() => room.voteAbort("user-9", true))).toBe(
                "SPECTATOR_READONLY",
            );
            expect(errorCodeOf(() => room.voteRematch("bot-1", true))).toBe(
                "SPECTATOR_READONLY",
            );
            expect(errorCodeOf(() => room.rematch("user-2"))).toBe("NOT_HOST");
            expect(errorCodeOf(() => room.rematch("spec-1"))).toBe("NOT_HOST");
            expect(guest).not.toBeNull();
            expect(lastState(host.socket)?.status).toBe("IN_GAME");
        } finally {
            room.destroy();
        }
    });

    it("exige tous les votes humains pour lancer la revanche, puis remet les votes à zéro", () => {
        const { room, host, guest } = createRoomWithHumans();
        try {
            forceGameEnd(room);

            room.voteRematch("user-1", true);
            let state = lastState(host.socket)!;
            expect(state.status).toBe("IN_GAME");
            expect(state.rematchVotes).toEqual(["user-1"]);
            expect(state.abortVotes).toEqual([]);

            // L'hôte ne peut pas forcer la revanche tant que l'autre humain n'a pas voté.
            expect(errorCodeOf(() => room.rematch("user-1"))).toBe("REMATCH_VOTES_REQUIRED");
            expect(room.getGameState()?.phase).toBe("GAME_END");

            guest!.socket.emit.mockClear();
            room.voteRematch("user-2", true);
            state = lastState(guest!.socket)!;
            expect([...(state.rematchVotes ?? [])].sort()).toEqual(["user-1", "user-2"]);

            // Un invité ne peut jamais déclencher la revanche, même si tous ont voté.
            expect(errorCodeOf(() => room.rematch("user-2"))).toBe("NOT_HOST");

            room.rematch("user-1");
            expect(room.getGameState()).toBeNull();
            expect(room.getState()).toBe("LOBBY");
            state = lastState(host.socket)!;
            expect(state.status).toBe("LOBBY");
            expect(state.rematchVotes).toEqual([]);
            expect(state.abortVotes).toEqual([]);
            expect(state.lobby.players.map((player) => player.id)).toEqual([
                "user-1",
                "user-2",
                "bot-1",
            ]);
            expect(eventTypes(host.socket)).toContain("REMATCH_STARTED");
        } finally {
            room.destroy();
        }
    });

    it("un hôte seul face à un bot peut relancer directement (compatibilité comportement existant)", () => {
        const { room, host } = createRoomWithHumans({ guestId: null });
        try {
            forceGameEnd(room);
            room.rematch("user-1");
            expect(room.getGameState()).toBeNull();
            expect(room.getState()).toBe("LOBBY");
            expect(lastState(host.socket)?.lobby.players.map((player) => player.id)).toEqual([
                "user-1",
                "bot-1",
            ]);
            expect(eventTypes(host.socket)).toContain("REMATCH_STARTED");
        } finally {
            room.destroy();
        }
    });

    it("déclenche l'arrêt collectif quand tous les humains actifs ont voté, et gère le toggle", () => {
        const { room, host, guest } = createRoomWithHumans();
        try {
            forceGameEnd(room);

            room.voteRematch("user-1", true);
            room.voteRematch("user-1", false);
            expect(lastState(host.socket)?.rematchVotes).toEqual([]);

            room.voteRematch("user-1", true);
            room.voteAbort("user-1", true);
            let state = lastState(host.socket)!;
            expect(state.rematchVotes).toEqual([]);
            expect(state.abortVotes).toEqual(["user-1"]);
            expect(room.getGameState()?.phase).toBe("GAME_END");
            expect(eventTypes(host.socket)).not.toContain("GAME_ABORTED");

            guest!.socket.emit.mockClear();
            room.voteAbort("user-2", true);
            expect(room.getGameState()).toBeNull();
            expect(room.getState()).toBe("LOBBY");
            state = lastState(guest!.socket)!;
            expect(state.status).toBe("LOBBY");
            expect(state.abortVotes).toEqual([]);
            expect(state.rematchVotes).toEqual([]);
            expect(eventTypes(guest!.socket)).toContain("GAME_ABORTED");
        } finally {
            room.destroy();
        }
    });

    it("réinitialise les votes quand l'hôte quitte, transfère l'hôte avec avis, et préserve les droits", () => {
        const { room, host, guest } = createRoomWithHumans();
        try {
            forceGameEnd(room);
            room.voteRematch("user-1", true);
            room.voteAbort("user-2", true);
            expect(lastState(host.socket)?.rematchVotes).toEqual(["user-1"]);
            expect(lastState(host.socket)?.abortVotes).toEqual(["user-2"]);

            guest!.socket.emit.mockClear();
            room.detachSocket("s-host", { voluntary: true });
            const state = lastState(guest!.socket)!;
            expect(state.lobby.hostUserId).toBe("user-2");
            expect(state.lobby.you?.isHost).toBe(true);
            expect(state.notice).toEqual({ kind: "HOST_TRANSFERRED", hostName: "Bob" });
            expect(state.rematchVotes).toEqual([]);
            expect(state.abortVotes).toEqual([]);
            const oldHost = state.lobby.players.find((player) => player.id === "user-1");
            expect(oldHost?.left).toBe(true);

            // Le nouveau hôte récupère tous les droits (ici la revanche en fin de partie).
            room.rematch("user-2");
            expect(room.getState()).toBe("LOBBY");
            expect(lastState(guest!.socket)?.notice).toBeNull();
            expect(lastState(guest!.socket)?.lobby.players.map((player) => player.id)).toEqual([
                "user-2",
                "bot-1",
            ]);
        } finally {
            room.destroy();
        }
    });

    it("transfère l'hôte en salon, affiche un avis et laisse le nouveau hôte agir", () => {
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-LOBBY1",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice" },
            rng: createSeededRng("host-transfer"),
        });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            const guest = makeSocket("s-guest", "user-2", "guild-1");
            room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
            room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);

            room.detachSocket("s-host", { voluntary: true });
            const state = lastState(guest.socket)!;
            expect(state.status).toBe("LOBBY");
            expect(state.lobby.hostUserId).toBe("user-2");
            expect(state.notice).toEqual({ kind: "HOST_TRANSFERRED", hostName: "Bob" });
            expect(state.lobby.players.map((player) => player.id)).toEqual(["user-2"]);

            room.addBot("user-2", "mousse");
            expect(lastState(guest.socket)?.lobby.players.map((player) => player.id)).toEqual([
                "user-2",
                "bot-1",
            ]);
            expect(errorCodeOf(() => room.addBot("user-1", "mousse"))).toBe("NOT_HOST");
        } finally {
            room.destroy();
        }
    });

    it("réinitialise les votes quand un joueur est remplacé par un bot (grâce expirée)", () => {
        const { room, host, guest } = createRoomWithHumans();
        try {
            forceGameEnd(room);
            room.voteAbort("user-1", true);
            expect(lastState(host.socket)?.abortVotes).toEqual(["user-1"]);

            room.detachSocket("s-guest");
            (room as any).handleGraceExpired("user-2");
            const state = lastState(host.socket)!;
            expect(state.abortVotes).toEqual([]);
            expect(state.rematchVotes).toEqual([]);
            expect(state.lobby.players.find((player) => player.id === "user-2")?.absent).toBe(true);

            // Seul l'hôte reste humain actif : son vote d'arrêt suffit désormais.
            room.voteAbort("user-1", true);
            expect(room.getState()).toBe("LOBBY");
            expect(lastState(host.socket)?.status).toBe("LOBBY");
            expect(guest).not.toBeNull();
        } finally {
            room.destroy();
        }
    });
});

describe("Le Roi des Crânes — votes via Socket.IO (manager)", () => {
    it("valide Zod strict, l'identité, la guilde, le salon et le rôle avant de compter un vote", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);

            const outsider = makeSocket("s-out", "user-9", "guild-2");
            manager.registerSocket(outsider.socket);
            await outsider.handlers.get("skullking:room:join")!({ roomId: created.roomId });
            expect(await waitForError(outsider.socket)).toMatchObject({ code: "WRONG_GUILD" });

            const spec = makeSocket("s-spec", "spec-1", "guild-1");
            manager.registerSocket(spec.socket);
            await spec.handlers.get("skullking:room:join")!({
                roomId: created.roomId,
                spectate: true,
            });
            await waitForState(spec.socket);

            const guest = makeSocket("s-guest", "user-2", "guild-1");
            manager.registerSocket(guest.socket);
            await guest.handlers.get("skullking:room:join")!({ roomId: created.roomId });
            await waitForState(guest.socket);
            await guest.handlers.get("skullking:room:ready")!({ ready: true });
            await host.handlers.get("skullking:room:add-bot")!({ level: "mousse" });
            await waitForState(host.socket, (state) => state.lobby.canStart === true);
            await host.handlers.get("skullking:room:start")!({});
            await waitForState(host.socket, (state) => state.status === "IN_GAME");

            const room = (manager as any).rooms.get(created.roomId) as SkullKingRoom;
            forceGameEnd(room);

            // Payloads invalides (Zod strict).
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:vote-rematch")!({});
            expect(await waitForError(host.socket)).toMatchObject({ code: "INVALID_PAYLOAD" });
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:vote-abort")!({ vote: "oui" });
            expect(await waitForError(host.socket)).toMatchObject({ code: "INVALID_PAYLOAD" });
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:vote-rematch")!({ vote: true, extra: 1 });
            expect(await waitForError(host.socket)).toMatchObject({ code: "INVALID_PAYLOAD" });

            // Spectateur muet et salon forgé.
            spec.socket.emit.mockClear();
            await spec.handlers.get("skullking:vote-rematch")!({ vote: true });
            expect(await waitForError(spec.socket)).toMatchObject({
                code: "SPECTATOR_READONLY",
            });
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:vote-rematch")!({
                vote: true,
                roomId: "SK-OTHER1",
            });
            expect(await waitForError(host.socket)).toMatchObject({ code: "NOT_IN_ROOM" });
            expect((room as any).rematchVotes.size).toBe(0);

            // Vote valide diffusé aux joueurs (jamais au spectateur en tant que joueur).
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:vote-rematch")!({
                vote: true,
                roomId: created.roomId,
            });
            const voted = await waitForState(host.socket, (state) =>
                (state.rematchVotes ?? []).includes("user-1"),
            );
            expect(voted.abortVotes).toEqual([]);

            guest.socket.emit.mockClear();
            await guest.handlers.get("skullking:vote-rematch")!({ vote: true });
            await waitForState(guest.socket, (state) =>
                (state.rematchVotes ?? []).length === 2,
            );

            // L'hôte lance la revanche une fois tous les votes humains réunis.
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:room:rematch")!({});
            await waitForState(host.socket, (state) => state.status === "LOBBY");
        } finally {
            manager.destroy();
        }
    });

    it("applique le rate limit existant et refuse un vote sans identité", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);

            const anonymous = makeSocket("s-anon", null, "guild-1");
            manager.registerSocket(anonymous.socket);
            await anonymous.handlers.get("skullking:vote-rematch")!({ vote: true });
            expect(await waitForError(anonymous.socket)).toMatchObject({ code: "FORBIDDEN" });

            m.rateLimitMock.mockResolvedValueOnce({
                success: false,
                remaining: 0,
                reset: Date.now() + 5_000,
            });
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:vote-abort")!({ vote: true });
            expect(await waitForError(host.socket)).toMatchObject({ code: "RATE_LIMITED" });
            expect(created.roomId).toMatch(/^SK-/);
        } finally {
            manager.destroy();
        }
    });
});

describe("Le Roi des Crânes — barre de votes SSR", () => {
    function voteButton(html: string, label: string): string {
        const buttons = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map(
            (match) => match[0],
        );
        const button = buttons.find((entry) => entry.includes(label));
        if (!button) throw new Error(`Bouton introuvable : ${label}`);
        return button;
    }

    it("affiche les compteurs, aria-pressed et désactive le lancement tant que les votes sont partiels", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingVoteBar, {
                activeHumanIds: ["user-1", "user-2"],
                rematchVotes: ["user-1"],
                abortVotes: [],
                viewerId: "user-1",
                isHost: true,
                canVote: true,
                busy: false,
                onVoteRematch: () => undefined,
                onVoteAbort: () => undefined,
                onRematch: () => undefined,
            }),
        );
        expect(html).toContain("Revanche 1/2");
        expect(html).toContain("Arrêter 0/2");
        expect(html).toContain('role="status"');
        const rematchBtn = voteButton(html, "Vote revanche enregistré");
        expect(rematchBtn).toContain('aria-pressed="true"');
        const abortBtn = voteButton(html, "Voter pour arrêter");
        expect(abortBtn).toContain('aria-pressed="false"');
        const launch = voteButton(html, "Lancer la revanche");
        expect(launch).toContain("disabled");
    });

    it("active le lancement de l'hôte quand tous les humains ont voté et signale l'arrêt collectif", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingVoteBar, {
                activeHumanIds: ["user-1", "user-2"],
                rematchVotes: ["user-1", "user-2"],
                abortVotes: ["user-2"],
                viewerId: "user-2",
                isHost: true,
                canVote: true,
                busy: false,
                onVoteRematch: () => undefined,
                onVoteAbort: () => undefined,
                onRematch: () => undefined,
            }),
        );
        expect(html).toContain("Revanche 2/2");
        expect(html).toContain("Arrêter 1/2");
        const launch = voteButton(html, "Lancer la revanche");
        expect(launch).not.toContain("disabled");
        const abortBtn = voteButton(html, "arrêt enregistré");
        expect(abortBtn).toContain('aria-pressed="true"');

        const allAbort = renderToStaticMarkup(
            React.createElement(SkullKingVoteBar, {
                activeHumanIds: ["user-1", "user-2"],
                rematchVotes: [],
                abortVotes: ["user-1", "user-2"],
                viewerId: "user-1",
                isHost: false,
                canVote: true,
                busy: false,
                onVoteRematch: () => undefined,
                onVoteAbort: () => undefined,
                onRematch: () => undefined,
            }),
        );
        expect(allAbort).toContain("Arrêter 2/2");
        expect(allAbort).toContain("Tous les joueurs ont voté l&#x27;arrêt");
        expect(allAbort).not.toContain("Lancer la revanche");
    });

    it("désactive les votes pour un spectateur ou une action en cours", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingVoteBar, {
                activeHumanIds: ["user-1", "user-2"],
                rematchVotes: [],
                abortVotes: [],
                viewerId: null,
                isHost: false,
                canVote: false,
                busy: false,
                onVoteRematch: () => undefined,
                onVoteAbort: () => undefined,
                onRematch: () => undefined,
            }),
        );
        expect(voteButton(html, "Voter pour la revanche")).toContain("disabled");
        expect(voteButton(html, "Voter pour arrêter")).toContain("disabled");
        expect(html).toContain("Seuls les joueurs humains actifs de la partie peuvent voter.");
        expect(html).not.toContain("Lancer la revanche");

        const busyHost = renderToStaticMarkup(
            React.createElement(SkullKingVoteBar, {
                activeHumanIds: ["user-1", "user-2"],
                rematchVotes: ["user-1", "user-2"],
                abortVotes: [],
                viewerId: "user-1",
                isHost: true,
                canVote: true,
                busy: true,
                onVoteRematch: () => undefined,
                onVoteAbort: () => undefined,
                onRematch: () => undefined,
            }),
        );
        expect(voteButton(busyHost, "Lancer la revanche")).toContain("disabled");
    });
});
