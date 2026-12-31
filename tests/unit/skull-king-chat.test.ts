// @vitest-environment jsdom
import React, { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

const socketMock = vi.hoisted(() => {
    type Handler = (...args: unknown[]) => void;
    const handlers = new Map<string, Set<Handler>>();
    const emitted: Array<{ event: string; payload: unknown }> = [];
    const socket = {
        on(event: string, handler: Handler) {
            const set = handlers.get(event) ?? new Set<Handler>();
            set.add(handler);
            handlers.set(event, set);
            return socket;
        },
        emit(event: string, payload?: unknown) {
            emitted.push({ event, payload });
            return socket;
        },
        disconnect() {},
        removeAllListeners() {
            handlers.clear();
            return socket;
        },
    };
    return { socket, handlers, emitted };
});

vi.mock("socket.io-client", () => ({ io: () => socketMock.socket }));

import { SkullKingManager } from "@/server/games/SkullKing/SkullKingManager";
import { SkullKingRoom } from "@/server/games/SkullKing/SkullKingRoom";
import { invalidateMiniGamesStatusCache } from "@/server/games/mini-games-status";
import { createSeededRng } from "@/lib/games/skull-king";
import {
    SKULL_KING_CHAT_MAX_LENGTH,
    SKULL_KING_CHAT_MAX_MESSAGES,
    SKULL_KING_CHAT_MIN_INTERVAL_MS,
    mergeSkullKingChatMessages,
    normalizeSkullKingChatName,
    normalizeSkullKingChatText,
    type SkullKingChatMessage,
    type SkullKingStateMessage,
} from "@/lib/games/skull-king/protocol";
import {
    SkullKingChat,
    parseChatHistoryPayload,
    parseChatMessagePayload,
} from "@/components/games/skull-king/SkullKingChat";
import { SkullKingFeed } from "@/components/games/skull-king/SkullKingFeed";
import SkullKingGame from "@/components/games/skull-king/SkullKingGame";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}]/u;
const PALETTE_TAILWIND =
    /\b(?:text|bg|border|ring|from|to|via|fill|stroke|decoration|shadow|accent|caret|divide)-(?:rose|amber|emerald|zinc|indigo|red|blue|green|yellow|slate|gray|neutral|stone|orange|lime|teal|cyan|sky|violet|purple|fuchsia|pink|white|black)(?:-\d+)?(?:\/\d+)?\b/;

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

function makeRoom(nowRef: { value: number }) {
    return new SkullKingRoom(makeIo(), {
        id: "SK-CHAT01",
        guildId: "guild-1",
        host: { userId: "user-1", userName: "Alice" },
        rng: createSeededRng("skull-king-chat"),
        now: () => nowRef.value,
    });
}

function attachThree(room: SkullKingRoom) {
    const host = makeSocket("s-host", "user-1");
    const guest = makeSocket("s-guest", "user-2");
    const spec = makeSocket("s-spec", "spec-1");
    room.attachSocket(host.socket, { userId: "user-1", userName: "Alice" }, false);
    room.attachSocket(guest.socket, { userId: "user-2", userName: "Bob" }, false);
    room.attachSocket(spec.socket, { userId: "spec-1", userName: "Spec" }, true);
    return { host, guest, spec };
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

describe("Le Roi des Crânes — chat de salon (room)", () => {
    it("diffuse un message valide (trim, pseudo, id serveur) aux seuls sockets de la salle", () => {
        const nowRef = { value: 1_700_000_000_000 };
        const room = makeRoom(nowRef);
        const other = new SkullKingRoom(makeIo(), {
            id: "SK-CHAT02",
            guildId: "guild-1",
            host: { userId: "user-2", userName: "Bob" },
            rng: createSeededRng("skull-king-chat-b"),
            now: () => nowRef.value,
        });
        try {
            const { host, guest, spec } = attachThree(room);
            const otherHost = makeSocket("s-other", "user-2");
            other.attachSocket(otherHost.socket, { userId: "user-2", userName: "Bob" }, false);

            const message = room.postChat("s-host", "  Salut la table  ");
            expect(message).toMatchObject({
                id: "chat-1",
                senderId: "user-1",
                name: "Alice",
                avatar: null,
                text: "Salut la table",
                at: 1_700_000_000_000,
            });
            for (const socket of [host.socket, guest.socket, spec.socket]) {
                const payloads = emitted(socket, "skullking:chat-message");
                expect(payloads).toHaveLength(1);
                expect(payloads[0]).toEqual({ message });
            }
            expect(emitted(host.socket, "skullking:chat-history")[0]).toEqual({
                messages: [],
            });
            expect(emitted(spec.socket, "skullking:chat-history")[0]).toEqual({
                messages: [],
            });

            // Aucune fuite vers l'autre salon, qui garde un historique vide.
            expect(emitted(otherHost.socket, "skullking:chat-message")).toHaveLength(0);
            expect(other.getChatHistory()).toEqual([]);

            // Un arrivant reçoit l'historique à l'attache, et la synchro le renvoie.
            const late = makeSocket("s-late", "user-1");
            room.attachSocket(late.socket, { userId: "user-1", userName: "Alice" }, false);
            expect(emitted(late.socket, "skullking:chat-history").at(-1)).toEqual({
                messages: [message],
            });
            late.socket.emit.mockClear();
            room.emitSyncTo("s-late");
            expect(emitted(late.socket, "skullking:chat-history")).toHaveLength(1);
        } finally {
            room.destroy();
            other.destroy();
        }
    });

    it("transporte l'avatar d'identité (joueur/spectateur) et rejette les URL invalides", () => {
        const nowRef = { value: 1_700_000_000_000 };
        const room = new SkullKingRoom(makeIo(), {
            id: "SK-CHATAV",
            guildId: "guild-1",
            host: { userId: "user-1", userName: "Alice", userAvatar: "https://cdn.discordapp.com/avatars/1/a.png" },
            rng: createSeededRng("skull-king-chat-avatar"),
            now: () => nowRef.value,
        });
        try {
            const host = makeSocket("s-host", "user-1");
            const spec = makeSocket("s-spec", "spec-1");
            room.attachSocket(
                host.socket,
                {
                    userId: "user-1",
                    userName: "Alice",
                    userAvatar: "https://cdn.discordapp.com/avatars/1/a.png",
                },
                false,
            );
            room.attachSocket(
                spec.socket,
                { userId: "spec-1", userName: "Spec", userAvatar: "/assets/dofus/classes/2.png" },
                true,
            );
            const hostMessage = room.postChat("s-host", "Bonjour");
            expect(hostMessage.avatar).toBe("https://cdn.discordapp.com/avatars/1/a.png");
            nowRef.value += SKULL_KING_CHAT_MIN_INTERVAL_MS;
            const specMessage = room.postChat("s-spec", "Coucou");
            expect(specMessage.senderId).toBeNull();
            expect(specMessage.avatar).toBe("/assets/dofus/classes/2.png");
            expect(room.getChatHistory().map((entry) => entry.avatar)).toEqual([
                "https://cdn.discordapp.com/avatars/1/a.png",
                "/assets/dofus/classes/2.png",
            ]);
        } finally {
            room.destroy();
        }

        const invalidRoom = new SkullKingRoom(makeIo(), {
            id: "SK-CHATAV2",
            guildId: "guild-1",
            host: { userId: "user-2", userName: "Bob", userAvatar: "javascript:alert(1)" },
            rng: createSeededRng("skull-king-chat-avatar-b"),
            now: () => nowRef.value,
        });
        try {
            const host = makeSocket("s-host2", "user-2");
            invalidRoom.attachSocket(
                host.socket,
                { userId: "user-2", userName: "Bob", userAvatar: "javascript:alert(1)" },
                false,
            );
            expect(invalidRoom.postChat("s-host2", "Test").avatar).toBeNull();
        } finally {
            invalidRoom.destroy();
        }
    });

    it("autorise les spectateurs (senderId anonymisé) et borne pseudo et texte", () => {
        const nowRef = { value: 1_700_000_000_000 };
        const room = makeRoom(nowRef);
        try {
            const { host } = attachThree(room);
            const message = room.postChat("s-spec", "Coucou depuis les gradins");
            expect(message.senderId).toBeNull();
            expect(message.name).toBe("Spec");
            expect(emitted(host.socket, "skullking:chat-message").at(-1)?.message).toEqual(message);

            nowRef.value += SKULL_KING_CHAT_MIN_INTERVAL_MS;
            const maxed = room.postChat("s-host", "a".repeat(SKULL_KING_CHAT_MAX_LENGTH));
            expect(maxed.text).toHaveLength(SKULL_KING_CHAT_MAX_LENGTH);

            nowRef.value += SKULL_KING_CHAT_MIN_INTERVAL_MS;
            expect(
                errorCodeOf(() => room.postChat("s-host", "a".repeat(SKULL_KING_CHAT_MAX_LENGTH + 1))),
            ).toBe("INVALID_MESSAGE");
            expect(errorCodeOf(() => room.postChat("s-host", "   "))).toBe("INVALID_MESSAGE");
            expect(errorCodeOf(() => room.postChat("s-host", ""))).toBe("INVALID_MESSAGE");
            expect(errorCodeOf(() => room.postChat("s-host", "a\u0007b"))).toBe("INVALID_MESSAGE");
            expect(errorCodeOf(() => room.postChat("s-inconnu", "test"))).toBe("NOT_IN_ROOM");
        } finally {
            room.destroy();
        }
    });

    it("applique le délai par socket (800 ms) sans bloquer les autres sockets", () => {
        const nowRef = { value: 1_700_000_000_000 };
        const room = makeRoom(nowRef);
        try {
            attachThree(room);
            room.postChat("s-host", "premier");
            expect(errorCodeOf(() => room.postChat("s-host", "trop vite"))).toBe("RATE_LIMITED");
            // Le guest n'est pas affecté par le délai du host.
            expect(room.postChat("s-guest", "salut").text).toBe("salut");
            nowRef.value += SKULL_KING_CHAT_MIN_INTERVAL_MS - 1;
            expect(errorCodeOf(() => room.postChat("s-host", "encore trop vite"))).toBe(
                "RATE_LIMITED",
            );
            nowRef.value += 1;
            expect(room.postChat("s-host", "ok après délai").text).toBe("ok après délai");
        } finally {
            room.destroy();
        }
    });

    it("borne l'historique à 60 messages, le purge à la destruction et ne journalise jamais le texte", () => {
        const nowRef = { value: 1_700_000_000_000 };
        const room = makeRoom(nowRef);
        try {
            const { host } = attachThree(room);
            const secretText = "secret-chat-token-ne-doit-pas-fuiter";
            for (let i = 1; i <= 65; i += 1) {
                nowRef.value += SKULL_KING_CHAT_MIN_INTERVAL_MS;
                room.postChat("s-host", i === 1 ? secretText : `message ${i}`);
            }
            const history = room.getChatHistory();
            expect(history).toHaveLength(SKULL_KING_CHAT_MAX_MESSAGES);
            expect(history).toHaveLength(60);
            expect(history[0].id).toBe("chat-6");
            expect(history[history.length - 1].id).toBe("chat-65");
            expect(history.find((message) => message.text === secretText)).toBeUndefined();

            const logs = JSON.stringify([
                m.logger.info.mock.calls,
                m.logger.warn.mock.calls,
                m.logger.error.mock.calls,
                m.logger.debug.mock.calls,
            ]);
            expect(logs).not.toContain(secretText);
            expect(emitted(host.socket, "skullking:chat-message")).toHaveLength(65);

            room.destroy();
            expect(room.getChatHistory()).toEqual([]);
            expect(errorCodeOf(() => room.postChat("s-host", "après destruction"))).toBe(
                "ROOM_NOT_FOUND",
            );
        } finally {
            room.destroy();
        }
    });

    it("valide les aides pures (texte, pseudo, fusion bornée, payloads)", () => {
        expect(normalizeSkullKingChatText("  bonjour  ")).toBe("bonjour");
        expect(normalizeSkullKingChatText("ligne 1\r\nligne 2")).toBe("ligne 1\nligne 2");
        expect(normalizeSkullKingChatText("   ")).toBeNull();
        expect(normalizeSkullKingChatText("a".repeat(181))).toBeNull();
        expect(normalizeSkullKingChatText("a\u0000b")).toBeNull();
        expect(normalizeSkullKingChatText("a\u0007b")).toBeNull();
        expect(normalizeSkullKingChatText("ok\n")).toBe("ok");
        expect(normalizeSkullKingChatText(null)).toBeNull();
        expect(normalizeSkullKingChatName("  Bob  ")).toBe("Bob");
        expect(normalizeSkullKingChatName("\u0007")).toBe("Joueur");
        expect(normalizeSkullKingChatName("x".repeat(80))).toHaveLength(40);

        const message = (id: number): SkullKingChatMessage => ({
            id: `chat-${id}`,
            senderId: "user-1",
            name: "Alice",
            avatar: "https://cdn.discordapp.com/avatars/1/a.png",
            text: `msg ${id}`,
            at: 1_700_000_000_000 + id,
        });
        expect(parseChatMessagePayload({ message: { ...message(1), avatar: "https://evil.example/x.png" } })).toMatchObject({
            avatar: null,
        });
        let merged: SkullKingChatMessage[] = [];
        for (let i = 1; i <= 70; i += 1) {
            merged = mergeSkullKingChatMessages(merged, [message(i)]);
        }
        expect(merged).toHaveLength(60);
        expect(merged[0].id).toBe("chat-11");
        expect(merged[merged.length - 1].id).toBe("chat-70");
        expect(mergeSkullKingChatMessages(merged, [message(70)])).toHaveLength(60);

        expect(parseChatMessagePayload({ message: message(1) })).toEqual(message(1));
        expect(parseChatMessagePayload({ message: { ...message(1), text: "  " } })).toBeNull();
        expect(parseChatMessagePayload({ message: { ...message(1), id: "" } })).toBeNull();
        expect(parseChatMessagePayload({ message: { ...message(1), at: Number.NaN } })).toBeNull();
        expect(parseChatMessagePayload(null)).toBeNull();
        const historyPayload = parseChatHistoryPayload({
            messages: Array.from({ length: 70 }, (_, index) => message(index + 1)),
        });
        expect(historyPayload).toHaveLength(60);
        expect(historyPayload[0].id).toBe("chat-11");
        expect(parseChatHistoryPayload({ messages: "non" })).toEqual([]);
    });
});

describe("Le Roi des Crânes — chat via Socket.IO (manager)", () => {
    it("valide Zod strict, l'identité, la guilde, le salon et le rôle avant de diffuser", async () => {
        const nowRef = { value: 1_700_000_000_000 };
        const manager = new SkullKingManager(makeIo(), { roomOptions: { now: () => nowRef.value } });
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);
            const roomId = created.roomId;
            expect(roomId).toMatch(/^SK-/);

            const guest = makeSocket("s-guest", "user-2", "guild-1");
            manager.registerSocket(guest.socket);
            await guest.handlers.get("skullking:room:join")!({ roomId });
            await waitForState(guest.socket);

            const spec = makeSocket("s-spec", "spec-1", "guild-1");
            manager.registerSocket(spec.socket);
            await spec.handlers.get("skullking:room:join")!({ roomId, spectate: true });
            await waitForState(spec.socket);

            // Payloads invalides (Zod strict).
            for (const payload of [
                {},
                { text: "" },
                { text: "   " },
                { text: "a".repeat(SKULL_KING_CHAT_MAX_LENGTH + 1) },
                { text: "ok", extra: 1 },
                { text: "ok", roomId: "bad id!" },
                { text: "a\u0007b" },
                { text: 42 },
            ]) {
                host.socket.emit.mockClear();
                await host.handlers.get("skullking:chat")!(payload);
                expect(await waitForError(host.socket)).toMatchObject({ code: "INVALID_PAYLOAD" });
            }

            // Hors guilde : l'identité de guilde-2 ne peut pas rejoindre, donc jamais chat.
            const outsider = makeSocket("s-out", "user-9", "guild-2");
            manager.registerSocket(outsider.socket);
            await outsider.handlers.get("skullking:room:join")!({ roomId });
            expect(await waitForError(outsider.socket)).toMatchObject({ code: "WRONG_GUILD" });
            outsider.socket.emit.mockClear();
            await outsider.handlers.get("skullking:chat")!({ text: "intrus" });
            expect(await waitForError(outsider.socket)).toMatchObject({ code: "NOT_IN_ROOM" });

            // Sans identité : fail-closed FORBIDDEN.
            const anonymous = makeSocket("s-anon", null, "guild-1");
            manager.registerSocket(anonymous.socket);
            await anonymous.handlers.get("skullking:chat")!({ text: "bonjour" });
            expect(await waitForError(anonymous.socket)).toMatchObject({ code: "FORBIDDEN" });

            // Mauvais roomId forgé : NOT_IN_ROOM, rien n'est diffusé.
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:chat")!({ roomId: "SK-AUTRE1", text: "forgé" });
            expect(await waitForError(host.socket)).toMatchObject({ code: "NOT_IN_ROOM" });
            expect(emitted(guest.socket, "skullking:chat-message")).toHaveLength(0);

            // Message valide du joueur : trim, pseudo résolu serveur, diffusé à tous.
            host.socket.emit.mockClear();
            guest.socket.emit.mockClear();
            spec.socket.emit.mockClear();
            await host.handlers.get("skullking:chat")!({
                roomId,
                text: "  Salut l'équipe  ",
            });
            await vi.waitFor(
                () => expect(emitted(host.socket, "skullking:chat-message")).toHaveLength(1),
                { timeout: 3000 },
            );
            const hostMessage = emitted(host.socket, "skullking:chat-message").at(-1);
            expect(hostMessage?.message).toMatchObject({
                senderId: "user-1",
                name: "Pseudo-user-1",
                text: "Salut l'équipe",
                id: "chat-1",
            });
            await vi.waitFor(
                () =>
                    expect(emitted(spec.socket, "skullking:chat-message").at(-1)).toEqual(
                        hostMessage,
                    ),
                { timeout: 3000 },
            );
            expect(emitted(guest.socket, "skullking:chat-message").at(-1)).toEqual(hostMessage);

            // Spectateur : autorisé, senderId anonymisé, pseudo de l'identité.
            await spec.handlers.get("skullking:chat")!({ text: "Bien joué !" });
            await vi.waitFor(
                () => expect(emitted(host.socket, "skullking:chat-message")).toHaveLength(2),
                { timeout: 3000 },
            );
            const specMessage = emitted(host.socket, "skullking:chat-message").at(-1);
            expect(specMessage?.message).toMatchObject({
                senderId: null,
                name: "Pseudo-spec-1",
                text: "Bien joué !",
            });

            // Délai par socket du salon (800 ms) : refus propre RATE_LIMITED.
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:chat")!({ text: "trop vite" });
            expect(await waitForError(host.socket)).toMatchObject({ code: "RATE_LIMITED" });
            expect(
                emitted(guest.socket, "skullking:chat-message").filter(
                    (payload: any) => payload?.message?.text === "trop vite",
                ),
            ).toHaveLength(0);
            nowRef.value += SKULL_KING_CHAT_MIN_INTERVAL_MS;
            await host.handlers.get("skullking:chat")!({ text: "après délai" });
            await vi.waitFor(
                () =>
                    expect(
                        emitted(guest.socket, "skullking:chat-message").at(-1)?.message?.text,
                    ).toBe("après délai"),
                { timeout: 3000 },
            );

            // Resynchronisation : historique renvoyé au socket demandeur.
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:sync:request")!({});
            await vi.waitFor(
                () =>
                    expect(
                        emitted(host.socket, "skullking:chat-history").at(-1)?.messages,
                    ).toHaveLength(3),
                { timeout: 3000 },
            );
        } finally {
            manager.destroy();
        }
    });

    it("refuse proprement quand le rate limit Redis est dépassé", async () => {
        const manager = new SkullKingManager(makeIo());
        try {
            const host = makeSocket("s-host", "user-1", "guild-1");
            manager.registerSocket(host.socket);
            await host.handlers.get("skullking:room:create")!({});
            const created = await waitForState(host.socket);

            m.rateLimitMock.mockResolvedValueOnce({
                success: false,
                remaining: 0,
                reset: Date.now() + 5_000,
            });
            host.socket.emit.mockClear();
            await host.handlers.get("skullking:chat")!({ text: "bloqué" });
            expect(await waitForError(host.socket)).toMatchObject({ code: "RATE_LIMITED" });
            const room = (manager as any).rooms.get(created.roomId) as SkullKingRoom;
            expect(room.getChatHistory()).toEqual([]);
        } finally {
            manager.destroy();
        }
    });
});

describe("Le Roi des Crânes — composant chat (SSR + DA)", () => {
    const messages: SkullKingChatMessage[] = [
        {
            id: "chat-1",
            senderId: "user-2",
            name: "Bob",
            text: "<script>alert('x')</script>",
            at: 1_700_000_000_000,
        },
        {
            id: "chat-2",
            senderId: "user-1",
            name: "Alice",
            text: "Bien joué !",
            at: 1_700_000_060_000,
        },
    ];

    it("rend la liste accessible, le formulaire borné et échappe le texte", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingChat, {
                messages,
                onSend: () => true,
                viewerId: "user-1",
            }),
        );
        expect(html).toContain('role="log"');
        expect(html).toContain('aria-live="polite"');
        expect(html).toContain('aria-relevant="additions"');
        expect(html).toContain('aria-label="Messages du chat"');
        expect(html).toContain("Bob");
        expect(html).toContain("Alice");
        expect(html).toContain("Bien joué !");
        expect(html).toContain("&lt;script&gt;alert(&#x27;x&#x27;)&lt;/script&gt;");
        expect(html).not.toContain("<script>alert");
        expect(html).toContain('data-own="true"');
        expect(html).toMatch(new RegExp(`maxlength="${SKULL_KING_CHAT_MAX_LENGTH}"`, "i"));
        expect(html).toContain('aria-label="Message"');
        expect(html).toContain("Envoyer");
        expect(html).toContain("0/180");
        expect(html).toMatch(/<time[^>]*dateTime="2023-11-14T22:13:20\.000Z"/i);
        expect(html).not.toMatch(HEX_COLOR);
        expect(html).not.toMatch(EMOJI);
        expect(html).not.toContain("da-sk-");

        const emptyHtml = renderToStaticMarkup(
            React.createElement(SkullKingChat, { messages: [], onSend: () => true }),
        );
        expect(emptyHtml).toContain("Aucun message pour le moment");
        expect(emptyHtml).toContain('role="status"');
        expect(emptyHtml).not.toContain('role="log"');

        const spectatorHtml = renderToStaticMarkup(
            React.createElement(SkullKingChat, {
                messages,
                onSend: () => true,
                isSpectator: true,
                disabled: true,
            }),
        );
        expect(spectatorHtml).toContain(
            "Tu regardes la partie en spectateur : le chat reste ouvert à tous.",
        );
        expect(spectatorHtml).toContain("disabled");
    });

    it("garde une source et une CSS module sans hex, emoji ni dette DA", () => {
        const code = read("src/components/games/skull-king/SkullKingChat.tsx");
        expect(code).not.toMatch(HEX_COLOR);
        expect(code).not.toMatch(EMOJI);
        expect(code).not.toMatch(PALETTE_TAILWIND);
        expect(code).not.toContain("console.log");
        expect(code).not.toContain("backdrop-blur");
        expect(code).not.toMatch(/linear-gradient|radial-gradient/);

        const css = read("src/components/games/skull-king/skull-king-chat.module.css");
        expect(css).toContain("var(--da-");
        expect(css).not.toMatch(HEX_COLOR);
        expect(css).not.toMatch(EMOJI);
        expect(css).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        const radii = [...css.matchAll(/border-radius:\s*([^;]+);/g)].map((match) => match[1]);
        expect(radii.length).toBeGreaterThan(0);
        for (const radius of radii) {
            for (const px of radius.match(/(\d+(?:\.\d+)?)px/g) ?? []) {
                expect(parseFloat(px)).toBeLessThanOrEqual(12);
            }
        }
        expect(css).toContain("@media (min-width: 1024px)");
        expect(css).toContain("prefers-reduced-motion");
    });

    it("ajoute des onglets Actions / Chat au fil sans casser le rendu par défaut", () => {
        const entries = [
            { id: "round-1", kind: "round" as const, tone: "accent" as const, text: "Manche 1." },
        ];
        const withoutChat = renderToStaticMarkup(
            React.createElement(SkullKingFeed, { entries }),
        );
        expect(withoutChat).not.toContain('role="tablist"');
        expect(withoutChat).toContain("da-sk-feed-list");

        const withChat = renderToStaticMarkup(
            React.createElement(SkullKingFeed, {
                entries,
                chat: {
                    messages,
                    onSend: () => true,
                    viewerId: "user-1",
                },
            }),
        );
        expect(withChat).toContain('role="tablist"');
        expect(withChat).toContain("Actions (1)");
        expect(withChat).toContain("Chat (2)");
        expect(withChat).toContain('role="log"');
        expect(withChat).toContain("Manche 1.");
    });
});

describe("Le Roi des Crânes — chat jsdom (composant + partie montée)", () => {
    const roots: Root[] = [];
    const containers: HTMLElement[] = [];

    function mount(element: React.ReactElement) {
        const container = document.createElement("div");
        document.body.appendChild(container);
        const root = createRoot(container);
        roots.push(root);
        containers.push(container);
        act(() => {
            root.render(element);
        });
        return { container, root };
    }

    function typeInto(textarea: HTMLTextAreaElement, value: string) {
        const setter = Object.getOwnPropertyDescriptor(
            HTMLTextAreaElement.prototype,
            "value",
        )?.set;
        act(() => {
            setter?.call(textarea, value);
            textarea.dispatchEvent(new Event("input", { bubbles: true }));
        });
    }

    function pressKey(target: EventTarget, key: string, init: KeyboardEventInit = {}) {
        const event = new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
            ...init,
        });
        act(() => {
            target.dispatchEvent(event);
        });
        return event;
    }

    function click(element: Element) {
        act(() => {
            element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        });
    }

    beforeEach(() => {
        socketMock.handlers.clear();
        socketMock.emitted.length = 0;
    });

    afterEach(() => {
        for (const root of roots.splice(0)) {
            act(() => root.unmount());
        }
        for (const container of containers.splice(0)) container.remove();
        document.body.innerHTML = "";
        socketMock.handlers.clear();
        socketMock.emitted.length = 0;
    });

    it("envoie avec Entrée, garde le brouillon avec Shift+Entrée et gère Échap sans casser", () => {
        const onSend = vi.fn(() => true);
        const { container } = mount(
            React.createElement(SkullKingChat, { messages: [], onSend }),
        );
        const textarea = container.querySelector<HTMLTextAreaElement>(
            'textarea[aria-label="Message"]',
        );
        expect(textarea).not.toBeNull();
        const form = container.querySelector("form")!;
        const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
        expect(submit.disabled).toBe(true);

        typeInto(textarea!, "  Bonjour  ");
        expect(submit.disabled).toBe(false);

        // Shift+Entrée n'envoie pas.
        const shiftEnter = pressKey(textarea!, "Enter", { shiftKey: true });
        expect(shiftEnter.defaultPrevented).toBe(false);
        expect(onSend).not.toHaveBeenCalled();

        // Échap retire le focus sans envoyer ni casser le formulaire.
        textarea!.focus();
        expect(document.activeElement).toBe(textarea);
        const escape = pressKey(textarea!, "Escape");
        expect(escape.defaultPrevented).toBe(false);
        expect(onSend).not.toHaveBeenCalled();
        expect(document.activeElement).not.toBe(textarea);

        // Entrée envoie le texte trimé et vide le brouillon.
        const enter = pressKey(textarea!, "Enter");
        expect(enter.defaultPrevented).toBe(true);
        expect(onSend).toHaveBeenCalledWith("Bonjour");
        expect(textarea!.value).toBe("");
        expect(form.isConnected).toBe(true);

        // Un refus d'émission conserve le brouillon.
        onSend.mockReturnValueOnce(false);
        typeInto(textarea!, "À renvoyer");
        act(() => {
            form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        });
        expect(onSend).toHaveBeenLastCalledWith("À renvoyer");
        expect(textarea!.value).toBe("À renvoyer");
    });

    it("affiche les messages reçus, borne la liste et gère les onglets dans la partie", () => {
        const { container } = mount(
            React.createElement(SkullKingGame, {
                guildId: "g-1",
                userId: "u-self",
                initialRoomId: "SK-CHAT01",
            }),
        );
        const emitServer = (event: string, payload?: unknown) => {
            act(() => {
                for (const handler of socketMock.handlers.get(event) ?? []) handler(payload);
            });
        };
        emitServer("skullking:state", sampleState());

        // Le fil d'actions reste l'onglet par défaut.
        const sidebar = container.querySelector(".da-sk-feed-side");
        expect(sidebar).not.toBeNull();
        expect(sidebar?.textContent).toMatch(/Actions \(\d+\)/);
        expect(sidebar?.textContent).toContain("Chat (0)");

        const chatTab = sidebar!.querySelector<HTMLButtonElement>('[data-sk-feed-tab="chat"]')!;
        click(chatTab);
        expect(chatTab.getAttribute("aria-selected")).toBe("true");
        expect(sidebar?.textContent).toContain("Aucun message pour le moment");

        // Réception d'un message serveur -> affiché.
        emitServer("skullking:chat-message", {
            message: {
                id: "chat-1",
                senderId: "user-2",
                name: "Bob",
                text: "Bien joué !",
                at: 1_700_000_000_000,
            },
        });
        expect(sidebar?.textContent).toContain("Bob");
        expect(sidebar?.textContent).toContain("Bien joué !");
        expect(sidebar?.querySelectorAll("[data-sk-chat-message]")).toHaveLength(1);

        // Saisie + Entrée -> émission skullking:chat avec le salon courant.
        const textarea = sidebar!.querySelector<HTMLTextAreaElement>(
            'textarea[aria-label="Message"]',
        )!;
        typeInto(textarea, "  Salut depuis le chat  ");
        pressKey(textarea, "Enter");
        const sends = socketMock.emitted.filter((entry) => entry.event === "skullking:chat");
        expect(sends).toHaveLength(1);
        expect(sends[0].payload).toEqual({ roomId: "SK-CHAT01", text: "Salut depuis le chat" });

        // Échap ne casse pas le chat ni le jeu.
        textarea.focus();
        pressKey(textarea, "Escape");
        expect(sidebar?.querySelector('textarea[aria-label="Message"]')).not.toBeNull();
        expect(socketMock.emitted.filter((entry) => entry.event === "skullking:chat")).toHaveLength(1);

        // Historique reçu : fusionné et dédupliqué.
        emitServer("skullking:chat-history", {
            messages: [
                {
                    id: "chat-1",
                    senderId: "user-2",
                    name: "Bob",
                    text: "Bien joué !",
                    at: 1_700_000_000_000,
                },
                {
                    id: "chat-2",
                    senderId: "u-self",
                    name: "Alice",
                    text: "Merci",
                    at: 1_700_000_060_000,
                },
            ],
        });
        expect(sidebar?.querySelectorAll("[data-sk-chat-message]")).toHaveLength(2);
        expect(sidebar?.textContent).toContain("Merci");

        // Borne de liste : 70 messages reçus -> 60 conservés, les plus récents.
        act(() => {
            for (let i = 3; i <= 72; i += 1) {
                for (const handler of socketMock.handlers.get("skullking:chat-message") ?? []) {
                    handler({
                        message: {
                            id: `chat-${i}`,
                            senderId: "user-2",
                            name: "Bob",
                            text: `message ${i}`,
                            at: 1_700_000_000_000 + i,
                        },
                    });
                }
            }
        });
        const items = sidebar?.querySelectorAll("[data-sk-chat-message]") ?? [];
        expect(items).toHaveLength(SKULL_KING_CHAT_MAX_MESSAGES);
        expect(items[0].getAttribute("data-sk-chat-message")).toBe("chat-13");
        expect(items[items.length - 1].getAttribute("data-sk-chat-message")).toBe("chat-72");

        // Payload malformé ignoré sans casser l'affichage.
        emitServer("skullking:chat-message", { message: { id: "x", text: "" } });
        expect(sidebar?.querySelectorAll("[data-sk-chat-message]")).toHaveLength(60);

        // Sortie de partie (ROOM_NOT_FOUND) : historique local purgé.
        emitServer("skullking:error", { code: "ROOM_NOT_FOUND", message: "Salon introuvable." });
        emitServer("skullking:state", sampleState());
        const freshSidebar = container.querySelector(".da-sk-feed-side");
        expect(freshSidebar).not.toBeNull();
        click(freshSidebar!.querySelector<HTMLButtonElement>('[data-sk-feed-tab="chat"]')!);
        expect(freshSidebar?.textContent).toContain("Aucun message pour le moment");
        expect(freshSidebar?.querySelectorAll("[data-sk-chat-message]")).toHaveLength(0);
    });

    it("affiche le chat en onglet dans la feuille mobile et pour un spectateur", () => {
        const { container } = mount(
            React.createElement(SkullKingGame, {
                guildId: "g-1",
                userId: "u-spec",
                initialRoomId: "SK-CHAT01",
                initialSpectate: true,
            }),
        );
        act(() => {
            for (const handler of socketMock.handlers.get("skullking:state") ?? []) {
                handler(sampleState({ spectator: true }));
            }
        });
        const toggle = container.querySelector<HTMLButtonElement>(".da-sk-feed-toggle");
        expect(toggle).not.toBeNull();
        click(toggle!);
        const sheet = container.querySelector('.da-sk-sheet[data-sheet="feed"]');
        expect(sheet).not.toBeNull();
        const chatTab = sheet!.querySelector<HTMLButtonElement>('[data-sk-feed-tab="chat"]');
        expect(chatTab).not.toBeNull();
        click(chatTab!);
        expect(sheet?.textContent).toContain(
            "Tu regardes la partie en spectateur : le chat reste ouvert à tous.",
        );
        expect(sheet?.querySelector('textarea[aria-label="Message"]')).not.toBeNull();
    });
});

function sampleState({ spectator = false } = {}): SkullKingStateMessage {
    return {
        roomId: "SK-CHAT01",
        status: "IN_GAME",
        view: {
            ruleVersion: "2024.1",
            version: 1,
            phase: "TRICK_PLAY",
            config: {
                includeAdvanced: false,
                includeExtension: false,
                scoringMode: "classic",
                cannonball: false,
                piratePowers: false,
            },
            hostPlayerId: "p1",
            round: 1,
            totalRounds: 10,
            cardsDealt: 1,
            roundLeaderSeat: 0,
            turnSeat: 0,
            bidsRevealed: true,
            drawPileCount: 66,
            discardPileCount: 0,
            self: spectator
                ? null
                : {
                      id: "p1",
                      name: "Alice",
                      seat: 0,
                      isBot: false,
                      handCount: 1,
                      hand: ["G01"],
                      bid: 1,
                      bidSubmitted: true,
                      tricksWon: 0,
                      score: 0,
                      hasForcedCard: false,
                      forcedCard: null,
                      rascalBet: null,
                      stance: null,
                      stanceChosen: false,
                      peekedCards: null,
                  },
            players: [
                {
                    id: "p1",
                    name: "Alice",
                    seat: 0,
                    isBot: false,
                    handCount: 1,
                    bid: 1,
                    bidSubmitted: true,
                    tricksWon: 0,
                    score: 0,
                    hasForcedCard: false,
                    rascalBet: null,
                    stance: null,
                },
                {
                    id: "bot-1",
                    name: "Mousse",
                    seat: 1,
                    isBot: true,
                    handCount: 1,
                    bid: 0,
                    bidSubmitted: true,
                    tricksWon: 0,
                    score: 0,
                    hasForcedCard: false,
                    rascalBet: null,
                    stance: null,
                },
            ],
            ghost: null,
            trick: {
                index: 0,
                leaderSeat: 0,
                plays: [],
                demandedSuit: null,
                suitOpen: false,
                suitLockedFree: false,
                extraVolleySeat: null,
                extraVolleyDone: false,
                skippedSeats: [],
            },
            roundTricks: [],
            lastResolution: null,
            pendingAbility: null,
            roundScore: null,
            roundHistory: [],
            winnerSeats: null,
            winnerIds: null,
        },
        lobby: {
            hostUserId: "u-self",
            players: [
                {
                    id: "p-self",
                    name: "Alice",
                    avatar: null,
                    isBot: false,
                    botLevel: null,
                    ready: true,
                    connected: true,
                    isHost: true,
                    absent: false,
                    left: false,
                },
                {
                    id: "p-bot",
                    name: "Mousse",
                    avatar: null,
                    isBot: true,
                    botLevel: "mousse",
                    ready: true,
                    connected: true,
                    isHost: false,
                    absent: false,
                    left: false,
                },
            ],
            spectators: spectator ? 1 : 0,
            config: {
                includeAdvanced: false,
                includeExtension: false,
                scoringMode: "classic",
                cannonball: false,
                piratePowers: false,
            },
            tempo: "normal",
            maxPlayers: 8,
            canStart: false,
            you: spectator
                ? {
                      userId: null,
                      isHost: false,
                      isSpectator: true,
                      playerId: null,
                      ready: false,
                  }
                : {
                      userId: "u-self",
                      isHost: true,
                      isSpectator: false,
                      playerId: "p-self",
                      ready: true,
                  },
        },
        timer: null,
        scoreConfirmations: [],
        serverTime: 1_700_000_000_000,
    };
}
