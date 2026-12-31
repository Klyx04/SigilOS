/**
 * Le Roi des Crânes — manager Socket.IO (salons en mémoire, portée guilde).
 *
 * Identité résolue côté serveur (`resolveGameIdentity`, jamais de payload),
 * rate limit Redis fail-closed par event/user, Zod `.strict()` borné partout,
 * maintenance `MiniGameStatus("skullking")` fail-closed, logs sans PII.
 */

import { randomInt } from "node:crypto";
import { Server, Socket } from "socket.io";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { rateLimit } from "@/lib/ratelimit";
import { buildSkullKingInviteMessage } from "@/lib/games/skull-king/invite";
import { resolveGameIdentity, type GameIdentity } from "../game-identity";
import { getMiniGameAvailability, MINI_GAME_IDS } from "../mini-games-status";
import {
    SkullKingRoom,
    SkullKingRoomError,
    type SkullKingAbilityInput,
    type SkullKingRoomOptions,
} from "./SkullKingRoom";
import { SkullKingError } from "@/lib/games/skull-king";
import {
    recordFinishedMatch,
    type SkullKingMatchRecord,
} from "./SkullKingPersistence";
import {
    SKULL_KING_CHAT_MAX_LENGTH,
    SKULL_KING_ERROR_MESSAGES,
    type SkullKingActiveRoomMessage,
    type SkullKingErrorPayload,
    type SkullKingRoomSummary,
} from "@/lib/games/skull-king/protocol";

export const MAX_ROOMS_PER_GUILD = 20;
/** Délai de survie d'un salon sans aucun humain connecté (5 minutes). */
export const SKULL_KING_EMPTY_ROOM_MS = 5 * 60_000;
export const MAX_ACTIVE_ROOMS_PER_MEMBER = 1;
const ROOM_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface SkullKingManagerOptions {
    /** Délai de suppression d'un salon sans humain connecté (ms) ; configurable en test. */
    emptyRoomMs?: number;
    /**
     * Hook de persistance de fin de partie (défaut : `recordFinishedMatch` en base).
     * Un test peut le remplacer par un no-op ou un espion.
     */
    onMatchFinished?: (record: SkullKingMatchRecord) => void | Promise<void>;
    /** Options injectées aux salons créés (tests : rng, timings, botDelayMs, trickPauseMs...). */
    roomOptions?: Partial<
        Pick<
            SkullKingRoomOptions,
            | "rng"
            | "botDelayMs"
            | "now"
            | "trickPauseMs"
            | "bidRevealPauseMs"
            | "timings"
            | "disconnectGraceMs"
            | "tempo"
        >
    >;
}

const ActionIdSchema = z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9:_-]+$/);

const ExpectedVersionSchema = z.number().int().min(1).max(1_000_000);
const CardIdSchema = z
    .string()
    .min(1)
    .max(24)
    .regex(/^[A-Za-z0-9_]+$/);
const RoomIdSchema = z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/);
const SeatSchema = z.number().int().min(0).max(8);

export const SkullKingConfigPartialSchema = z
    .object({
        includeAdvanced: z.boolean().optional(),
        includeExtension: z.boolean().optional(),
        scoringMode: z.enum(["classic", "rascal"]).optional(),
        cannonball: z.boolean().optional(),
        piratePowers: z.boolean().optional(),
    })
    .strict();

export const SkullKingCreateSchema = z
    .object({
        config: SkullKingConfigPartialSchema.optional(),
    })
    .strict();

export const SkullKingJoinSchema = z
    .object({
        roomId: RoomIdSchema,
        spectate: z.boolean().optional(),
    })
    .strict();

export const SkullKingRoomConfigSchema = z
    .object({
        config: SkullKingConfigPartialSchema,
    })
    .strict();

export const SkullKingReadySchema = z.object({ ready: z.boolean() }).strict();

export const SkullKingAddBotSchema = z
    .object({
        level: z.enum(["mousse", "capitaine", "amiral"]).optional(),
    })
    .strict();

export const SkullKingRemoveBotSchema = z
    .object({
        botId: z
            .string()
            .min(1)
            .max(32)
            .regex(/^[A-Za-z0-9_-]+$/),
    })
    .strict();

export const SkullKingEmptySchema = z.object({}).strict();

export const SkullKingTempoSchema = z
    .object({
        tempo: z.enum(["tranquille", "normal", "rapide"]),
    })
    .strict();

const PlayerIdSchema = z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9:_-]+$/);

export const SkullKingKickSchema = z
    .object({
        playerId: PlayerIdSchema,
    })
    .strict();

export const SkullKingBidSchema = z
    .object({
        value: z.number().int().min(0).max(10),
        actionId: ActionIdSchema.optional(),
        expectedVersion: ExpectedVersionSchema.optional(),
    })
    .strict();

export const SkullKingPlayCardSchema = z
    .object({
        cardId: CardIdSchema,
        tigress: z.enum(["pirate", "escape"]).optional(),
        zeroFourteen: z.union([z.literal(0), z.literal(14)]).optional(),
        wildSuit: z.enum(["G", "Y", "B"]).optional(),
        actionId: ActionIdSchema.optional(),
        expectedVersion: ExpectedVersionSchema.optional(),
    })
    .strict();

export const SkullKingStanceSchema = z
    .object({
        stance: z.enum(["grapeshot", "cannonball"]),
        actionId: ActionIdSchema.optional(),
        expectedVersion: ExpectedVersionSchema.optional(),
    })
    .strict();

const AbilityMeta = {
    actionId: ActionIdSchema.optional(),
    expectedVersion: ExpectedVersionSchema.optional(),
};

export const SkullKingAbilitySchema = z.union([
    z
        .object({
            kind: z.literal("use"),
            power: z.enum(["rosie", "bendt", "rascal", "juanita", "harry", "mary"]).optional(),
            ...AbilityMeta,
        })
        .strict(),
    z.object({ kind: z.literal("skip"), ...AbilityMeta }).strict(),
    z
        .object({
            kind: z.literal("choose-leader"),
            targetSeat: SeatSchema,
            ...AbilityMeta,
        })
        .strict(),
    z
        .object({
            kind: z.literal("exchange"),
            discardCardIds: z.array(CardIdSchema).min(1).max(4),
            ...AbilityMeta,
        })
        .strict(),
    z
        .object({
            kind: z.literal("side-bet"),
            amount: z.union([z.literal(0), z.literal(10), z.literal(20)]),
            ...AbilityMeta,
        })
        .strict(),
    z.object({ kind: z.literal("peek"), ...AbilityMeta }).strict(),
    z
        .object({
            kind: z.literal("adjust-bid"),
            delta: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
            ...AbilityMeta,
        })
        .strict(),
    z
        .object({
            kind: z.literal("force-card"),
            targetSeat: SeatSchema,
            ...AbilityMeta,
        })
        .strict(),
    z
        .object({
            kind: z.literal("walk-plank-target"),
            cardId: CardIdSchema,
            ...AbilityMeta,
        })
        .strict(),
]);

export const SkullKingContinueSchema = z
    .object({
        actionId: ActionIdSchema.optional(),
        expectedVersion: ExpectedVersionSchema.optional(),
    })
    .strict();

export const SkullKingVoteSchema = z
    .object({
        vote: z.boolean(),
        roomId: RoomIdSchema.optional(),
    })
    .strict();

export const SkullKingChatSchema = z
    .object({
        roomId: RoomIdSchema.optional(),
        text: z
            .string()
            .trim()
            .min(1)
            .max(SKULL_KING_CHAT_MAX_LENGTH)
            .regex(/^[^\u0000-\u0009\u000B-\u001F\u007F-\u009F]+$/u),
    })
    .strict();

export class SkullKingManager {
    private rooms = new Map<string, SkullKingRoom>();
    private socketToRoom = new Map<string, string>();
    private userToRoom = new Map<string, string>();
    private cleanupTimers = new Map<string, NodeJS.Timeout>();

    constructor(
        private io: Server,
        private options: SkullKingManagerOptions = {},
    ) {}

    public registerSocket(socket: Socket) {
        socket.on("skullking:room:create", (data) => {
            void this.createRoom(socket, data);
        });
        socket.on("skullking:room:join", (data) => {
            void this.joinRoom(socket, data);
        });
        socket.on("skullking:room:leave", (data) => {
            void this.leaveRoom(socket, data);
        });
        socket.on("skullking:room:tempo", (data) => {
            void this.updateTempo(socket, data);
        });
        socket.on("skullking:room:kick", (data) => {
            void this.kickPlayer(socket, data);
        });
        socket.on("skullking:room:reclaim", (data) => {
            void this.reclaimSeat(socket, data);
        });
        socket.on("skullking:room:list", (data) => {
            void this.listRooms(socket, data);
        });
        socket.on("skullking:room:config", (data) => {
            void this.updateConfig(socket, data);
        });
        socket.on("skullking:room:ready", (data) => {
            void this.setReady(socket, data);
        });
        socket.on("skullking:room:add-bot", (data) => {
            void this.addBot(socket, data);
        });
        socket.on("skullking:room:remove-bot", (data) => {
            void this.removeBot(socket, data);
        });
        socket.on("skullking:room:start", (data) => {
            void this.startGame(socket, data);
        });
        socket.on("skullking:room:rematch", (data) => {
            void this.rematch(socket, data);
        });
        socket.on("skullking:vote-rematch", (data) => {
            void this.voteRematch(socket, data);
        });
        socket.on("skullking:vote-abort", (data) => {
            void this.voteAbort(socket, data);
        });
        socket.on("skullking:bid", (data) => {
            void this.handleBid(socket, data);
        });
        socket.on("skullking:play-card", (data) => {
            void this.handlePlayCard(socket, data);
        });
        socket.on("skullking:ability", (data) => {
            void this.handleAbility(socket, data);
        });
        socket.on("skullking:stance", (data) => {
            void this.handleStance(socket, data);
        });
        socket.on("skullking:continue-round", (data) => {
            void this.handleContinueRound(socket, data);
        });
        socket.on("skullking:chat", (data) => {
            void this.handleChat(socket, data);
        });
        socket.on("skullking:sync:request", (data) => {
            void this.handleSync(socket, data);
        });
    }

    public handleDisconnect(socket: Socket) {
        this.leaveSocket(socket);
    }

    private emitError(
        socket: Socket,
        code: string,
        message: string,
        retryable?: boolean,
    ) {
        const payload: SkullKingErrorPayload = { code, message };
        if (retryable) payload.retryable = true;
        socket.emit("skullking:error", payload);
    }

    private emitInvalidPayload(socket: Socket) {
        this.emitError(socket, "INVALID_PAYLOAD", SKULL_KING_ERROR_MESSAGES.INVALID_PAYLOAD);
    }

    private handleActionError(socket: Socket, error: unknown) {
        if (error instanceof SkullKingError) {
            this.emitError(socket, error.code, error.message, error.code === "STALE_VERSION");
            return;
        }
        if (error instanceof SkullKingRoomError) {
            this.emitError(socket, error.code, error.message);
            return;
        }
        logger.warn("[SkullKing] Action refusée", { event: "skullking:action" });
        this.emitError(socket, "INTERNAL", "Action impossible pour le moment.");
    }

    private async guard(
        socket: Socket,
        event: string,
        limit: number,
        windowMs: number,
        requireMaintenance: boolean,
    ): Promise<GameIdentity | null> {
        const identity = await resolveGameIdentity(socket, socket.handshake.query.guildId);
        if (!identity) {
            this.emitError(socket, "FORBIDDEN", SKULL_KING_ERROR_MESSAGES.FORBIDDEN);
            return null;
        }
        const result = await rateLimit(`skullking:${event}:${identity.userId}`, limit, windowMs);
        if (!result.success) {
            this.emitError(socket, "RATE_LIMITED", SKULL_KING_ERROR_MESSAGES.RATE_LIMITED);
            return null;
        }
        if (requireMaintenance) {
            const availability = await getMiniGameAvailability(MINI_GAME_IDS.SKULLKING);
            if (!availability.isEnabled) {
                this.emitError(socket, "MAINTENANCE", availability.message);
                return null;
            }
        }
        return identity;
    }

    private parseEmpty(socket: Socket, data: unknown): boolean {
        const parsed = SkullKingEmptySchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return false;
        }
        return true;
    }

    private getRoomFor(
        socket: Socket,
        identity: GameIdentity,
        requirePlayer = false,
    ): SkullKingRoom | null {
        const roomId = this.socketToRoom.get(socket.id);
        const room = roomId ? this.rooms.get(roomId) : undefined;
        if (!room) {
            this.emitError(socket, "NOT_IN_ROOM", "Vous n'êtes pas dans un salon.");
            return null;
        }
        if (room.getGuildId() !== identity.guildId) {
            this.emitError(socket, "WRONG_GUILD", SKULL_KING_ERROR_MESSAGES.WRONG_GUILD);
            return null;
        }
        if (requirePlayer && !room.isPlayerSocket(socket.id)) {
            this.emitError(
                socket,
                "SPECTATOR_READONLY",
                SKULL_KING_ERROR_MESSAGES.SPECTATOR_READONLY,
            );
            return null;
        }
        return room;
    }

    private generateRoomId(): string {
        for (let attempt = 0; attempt < 12; attempt += 1) {
            let code = "";
            for (let i = 0; i < 6; i += 1) {
                code += ROOM_ID_ALPHABET[randomInt(ROOM_ID_ALPHABET.length)];
            }
            const id = `SK-${code}`;
            if (!this.rooms.has(id)) return id;
        }
        throw new SkullKingRoomError("ROOM_NOT_FOUND", "Impossible de créer un salon.");
    }

    private async createRoom(socket: Socket, data: unknown) {
        const parsed = SkullKingCreateSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "room:create", 5, 30_000, true);
        if (!identity) return;
        const guildRooms = Array.from(this.rooms.values()).filter(
            (room) => room.getGuildId() === identity.guildId,
        );
        if (guildRooms.length >= MAX_ROOMS_PER_GUILD) {
            this.emitError(socket, "ROOM_LIMIT", SKULL_KING_ERROR_MESSAGES.ROOM_LIMIT);
            return;
        }
        if (
            this.countActiveRoomsForUser(identity.guildId, identity.userId, socket.id) >=
            MAX_ACTIVE_ROOMS_PER_MEMBER
        ) {
            this.emitError(socket, "ROOM_LIMIT", SKULL_KING_ERROR_MESSAGES.ACTIVE_ROOM_LIMIT);
            return;
        }
        this.leaveSocket(socket, { voluntary: true });
        let roomId: string;
        try {
            roomId = this.generateRoomId();
        } catch (error) {
            this.handleActionError(socket, error);
            return;
        }
        let room: SkullKingRoom;
        try {
            room = new SkullKingRoom(this.io, {
                ...(this.options.roomOptions ?? {}),
                id: roomId,
                guildId: identity.guildId,
                host: {
                    userId: identity.userId,
                    userName: identity.userName,
                    userAvatar: identity.userAvatar,
                },
                config: parsed.data.config,
                onMatchFinished:
                    this.options.onMatchFinished ??
                    (async (record) => {
                        await recordFinishedMatch(record);
                    }),
            });
        } catch (error) {
            this.handleActionError(socket, error);
            return;
        }
        this.rooms.set(roomId, room);
        try {
            room.attachSocket(
                socket,
                {
                    userId: identity.userId,
                    userName: identity.userName,
                    userAvatar: identity.userAvatar,
                },
                false,
            );
        } catch (error) {
            room.destroy();
            this.rooms.delete(roomId);
            this.handleActionError(socket, error);
            return;
        }
        this.socketToRoom.set(socket.id, roomId);
        this.userToRoom.set(identity.userId, roomId);
        this.cancelCleanup(roomId);
        logger.info("[SkullKing] Salon créé", { roomId });
        this.broadcastRoomList(identity.guildId);
        // Best-effort : jamais bloquant, une seule notification par salon créé.
        void this.notifyRoomCreated(identity.guildId, roomId);
    }

    /**
     * Publie l'invitation Discord du salon dans le salon configuré par le staff
     * (`GuildConfig.skullKingNotifyChannelId`). Best-effort : n'échoue jamais la
     * création du salon et ne journalise ni token ni identifiant de salon.
     */
    private async notifyRoomCreated(guildId: string, roomId: string): Promise<void> {
        try {
            if (!process.env.DISCORD_BOT_TOKEN) return;
            if (!db.guildConfig || typeof db.guildConfig.findUnique !== "function") return;
            const config = await db.guildConfig.findUnique({
                where: { discordGuildId: guildId },
                select: { skullKingNotifyChannelId: true, name: true },
            });
            const channelId = config?.skullKingNotifyChannelId;
            if (!channelId) return;

            const [{ getAppBaseUrl }, { sendDiscordRawMessage }] = await Promise.all([
                import("@/lib/utils"),
                import("@/server/discord"),
            ]);
            const message = buildSkullKingInviteMessage({
                guildId,
                roomId,
                baseUrl: getAppBaseUrl(),
                guildName: config?.name ?? null,
            });
            await sendDiscordRawMessage(channelId, message as unknown as Record<string, unknown>);
        } catch (error) {
            logger.warn("[SkullKing] Notification Discord du salon impossible", {
                roomId,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    private async joinRoom(socket: Socket, data: unknown) {
        const parsed = SkullKingJoinSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "room:join", 10, 10_000, false);
        if (!identity) return;
        const { roomId, spectate } = parsed.data;
        const room = this.rooms.get(roomId);
        if (!room) {
            this.emitError(socket, "ROOM_NOT_FOUND", SKULL_KING_ERROR_MESSAGES.ROOM_NOT_FOUND);
            return;
        }
        if (room.getGuildId() !== identity.guildId) {
            this.emitError(socket, "WRONG_GUILD", SKULL_KING_ERROR_MESSAGES.WRONG_GUILD);
            return;
        }
        // Maintenance : seules les reconnexions de joueurs inscrits dans une partie
        // en cours sont autorisées ; nouvelle entrée / spectateur refusés fail-closed.
        const availability = await getMiniGameAvailability(MINI_GAME_IDS.SKULLKING);
        if (!availability.isEnabled) {
            const active = room.getActiveInfoFor(identity.userId);
            const reconnectAllowed = active?.status === "IN_GAME" && spectate !== true;
            if (!reconnectAllowed) {
                this.emitError(socket, "MAINTENANCE", availability.message);
                return;
            }
        }
        if (spectate !== true) {
            const otherActiveRooms = this.countActiveRoomsForUser(
                identity.guildId,
                identity.userId,
                socket.id,
                roomId,
            );
            if (otherActiveRooms >= MAX_ACTIVE_ROOMS_PER_MEMBER) {
                this.emitError(socket, "ROOM_LIMIT", SKULL_KING_ERROR_MESSAGES.ACTIVE_ROOM_LIMIT);
                return;
            }
        }
        const existingRoomId = this.socketToRoom.get(socket.id);
        if (existingRoomId && existingRoomId !== roomId) {
            this.leaveSocket(socket, { voluntary: true });
        }
        try {
            room.attachSocket(
                socket,
                {
                    userId: identity.userId,
                    userName: identity.userName,
                    userAvatar: identity.userAvatar,
                },
                spectate === true,
            );
        } catch (error) {
            this.handleActionError(socket, error);
            return;
        }
        this.socketToRoom.set(socket.id, roomId);
        this.userToRoom.set(identity.userId, roomId);
        this.cancelCleanup(roomId);
        if (!room.hasConnectedHumans()) {
            this.scheduleCleanup(roomId, identity.guildId);
        }
        this.broadcastRoomList(identity.guildId);
    }

    private async leaveRoom(socket: Socket, data: unknown) {
        if (!this.parseEmpty(socket, data)) return;
        this.leaveSocket(socket, { voluntary: true });
    }

    private async listRooms(socket: Socket, data: unknown) {
        if (!this.parseEmpty(socket, data)) return;
        const identity = await this.guard(socket, "room:list", 30, 10_000, false);
        if (!identity) return;
        socket.emit("skullking:room:list", this.publicRoomsForGuild(identity.guildId));
        const active: SkullKingActiveRoomMessage | null = this.activeRoomForUser(identity);
        socket.emit("skullking:room:active", active);
    }

    private async updateTempo(socket: Socket, data: unknown) {
        const parsed = SkullKingTempoSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "room:tempo", 10, 10_000, true);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.setTempo(identity.userId, parsed.data.tempo);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async kickPlayer(socket: Socket, data: unknown) {
        const parsed = SkullKingKickSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "room:kick", 5, 10_000, true);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            const detached = room.kick(identity.userId, parsed.data.playerId);
            for (const socketId of detached) this.socketToRoom.delete(socketId);
            if (this.userToRoom.get(parsed.data.playerId) === room.id) {
                this.userToRoom.delete(parsed.data.playerId);
            }
            this.broadcastRoomList(identity.guildId);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async reclaimSeat(socket: Socket, data: unknown) {
        if (!this.parseEmpty(socket, data)) return;
        const identity = await this.guard(socket, "room:reclaim", 10, 10_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.reclaim(identity.userId);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async updateConfig(socket: Socket, data: unknown) {
        const parsed = SkullKingRoomConfigSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "room:config", 10, 10_000, true);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.updateConfig(identity.userId, parsed.data.config);
        } catch (error) {
            this.handleActionError(socket, error);
            return;
        }
        this.broadcastRoomList(identity.guildId);
    }

    private async setReady(socket: Socket, data: unknown) {
        const parsed = SkullKingReadySchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "room:ready", 10, 10_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.setReady(identity.userId, parsed.data.ready);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async addBot(socket: Socket, data: unknown) {
        const parsed = SkullKingAddBotSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "room:add-bot", 10, 10_000, true);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.addBot(identity.userId, parsed.data.level ?? "mousse");
        } catch (error) {
            this.handleActionError(socket, error);
            return;
        }
        this.broadcastRoomList(identity.guildId);
    }

    private async removeBot(socket: Socket, data: unknown) {
        const parsed = SkullKingRemoveBotSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "room:remove-bot", 10, 10_000, true);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.removeBot(identity.userId, parsed.data.botId);
        } catch (error) {
            this.handleActionError(socket, error);
            return;
        }
        this.broadcastRoomList(identity.guildId);
    }

    private async startGame(socket: Socket, data: unknown) {
        if (!this.parseEmpty(socket, data)) return;
        const identity = await this.guard(socket, "room:start", 5, 10_000, true);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.start(identity.userId);
        } catch (error) {
            this.handleActionError(socket, error);
            return;
        }
        this.broadcastRoomList(identity.guildId);
    }

    private async rematch(socket: Socket, data: unknown) {
        if (!this.parseEmpty(socket, data)) return;
        const identity = await this.guard(socket, "room:rematch", 5, 10_000, true);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.rematch(identity.userId);
        } catch (error) {
            this.handleActionError(socket, error);
            return;
        }
        this.broadcastRoomList(identity.guildId);
    }

    private async voteRematch(socket: Socket, data: unknown) {
        const parsed = SkullKingVoteSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "vote-rematch", 10, 5_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        if (parsed.data.roomId !== undefined && parsed.data.roomId !== room.id) {
            this.emitError(socket, "NOT_IN_ROOM", "Vous n'êtes pas dans ce salon.");
            return;
        }
        try {
            room.voteRematch(identity.userId, parsed.data.vote);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async voteAbort(socket: Socket, data: unknown) {
        const parsed = SkullKingVoteSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "vote-abort", 10, 5_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        if (parsed.data.roomId !== undefined && parsed.data.roomId !== room.id) {
            this.emitError(socket, "NOT_IN_ROOM", "Vous n'êtes pas dans ce salon.");
            return;
        }
        try {
            room.voteAbort(identity.userId, parsed.data.vote);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async handleBid(socket: Socket, data: unknown) {
        const parsed = SkullKingBidSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        // Actions de jeu : autorisées pendant la maintenance pour terminer les parties en cours.
        const identity = await this.guard(socket, "bid", 5, 5_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.handleBid(identity.userId, parsed.data);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async handlePlayCard(socket: Socket, data: unknown) {
        const parsed = SkullKingPlayCardSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "play-card", 10, 5_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.handlePlayCard(identity.userId, parsed.data);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async handleAbility(socket: Socket, data: unknown) {
        const parsed = SkullKingAbilitySchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "ability", 10, 5_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.handleAbility(identity.userId, parsed.data as SkullKingAbilityInput);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async handleStance(socket: Socket, data: unknown) {
        const parsed = SkullKingStanceSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "stance", 10, 5_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.handleStance(identity.userId, parsed.data);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async handleContinueRound(socket: Socket, data: unknown) {
        const parsed = SkullKingContinueSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        const identity = await this.guard(socket, "continue-round", 5, 5_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, true);
        if (!room) return;
        try {
            room.handleContinueRound(identity.userId, parsed.data);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async handleChat(socket: Socket, data: unknown) {
        const parsed = SkullKingChatSchema.safeParse(data ?? {});
        if (!parsed.success) {
            this.emitInvalidPayload(socket);
            return;
        }
        // Chat libre : autorisé aux joueurs comme aux spectateurs attachés au salon,
        // jamais inter-guild ni hors salon (vérifié par getRoomFor + room.postChat).
        const identity = await this.guard(socket, "chat", 20, 10_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity, false);
        if (!room) return;
        if (parsed.data.roomId !== undefined && parsed.data.roomId !== room.id) {
            this.emitError(socket, "NOT_IN_ROOM", "Vous n'êtes pas dans ce salon.");
            return;
        }
        try {
            room.postChat(socket.id, parsed.data.text);
        } catch (error) {
            this.handleActionError(socket, error);
        }
    }

    private async handleSync(socket: Socket, data: unknown) {
        if (!this.parseEmpty(socket, data)) return;
        const identity = await this.guard(socket, "sync:request", 10, 5_000, false);
        if (!identity) return;
        const room = this.getRoomFor(socket, identity);
        if (!room) return;
        room.emitSyncTo(socket.id);
    }

    private countActiveRoomsForUser(
        guildId: string,
        userId: string,
        excludeSocketId?: string,
        excludeRoomId?: string,
    ): number {
        let count = 0;
        for (const [roomId, room] of this.rooms) {
            if (roomId === excludeRoomId) continue;
            if (room.getGuildId() !== guildId) continue;
            if (room.hasConnectedUser(userId, excludeSocketId)) count += 1;
        }
        return count;
    }

    private resyncUserRoom(userId: string) {
        for (const [roomId, room] of this.rooms) {
            if (room.hasConnectedUser(userId)) {
                this.userToRoom.set(userId, roomId);
                return;
            }
        }
        this.userToRoom.delete(userId);
    }

    private leaveSocket(socket: Socket, options: { voluntary?: boolean } = {}) {
        const roomId = this.socketToRoom.get(socket.id);
        if (!roomId) return;
        const room = this.rooms.get(roomId);
        const guildId = room?.getGuildId() ?? "";
        this.socketToRoom.delete(socket.id);
        const userId = typeof socket.data?.userId === "string" ? socket.data.userId : null;
        if (room) {
            room.detachSocket(socket.id, options);
            const attached = new Set(room.getAttachedSocketIds());
            for (const [otherSocketId, mappedRoomId] of Array.from(this.socketToRoom.entries())) {
                if (mappedRoomId === roomId && !attached.has(otherSocketId)) {
                    this.socketToRoom.delete(otherSocketId);
                }
            }
            if (
                userId &&
                this.userToRoom.get(userId) === roomId &&
                !room.hasConnectedUser(userId)
            ) {
                this.resyncUserRoom(userId);
            }
            if (room.hasConnectedHumans()) {
                this.cancelCleanup(roomId);
            } else {
                this.scheduleCleanup(roomId, guildId);
            }
        } else if (userId && this.userToRoom.get(userId) === roomId) {
            this.userToRoom.delete(userId);
        }
        if (guildId) this.broadcastRoomList(guildId);
    }

    private scheduleCleanup(roomId: string, guildId: string) {
        // Annule toujours l'ancien minuteur avant d'en armer un nouveau
        // (retour puis nouveau départ : pas de destruction prématurée).
        this.cancelCleanup(roomId);
        const delay = Math.max(0, Math.trunc(this.options.emptyRoomMs ?? SKULL_KING_EMPTY_ROOM_MS));
        const timer = setTimeout(() => {
            this.cleanupTimers.delete(roomId);
            const current = this.rooms.get(roomId);
            if (!current) return;
            if (current.hasConnectedHumans()) return;
            for (const socketId of current.getAttachedSocketIds()) {
                if (this.socketToRoom.get(socketId) === roomId) {
                    this.socketToRoom.delete(socketId);
                }
            }
            for (const [userId, mappedRoomId] of Array.from(this.userToRoom.entries())) {
                if (mappedRoomId === roomId) this.userToRoom.delete(userId);
            }
            current.destroy();
            this.rooms.delete(roomId);
            logger.info("[SkullKing] Salon vide supprimé", { roomId });
            if (guildId) this.broadcastRoomList(guildId);
        }, delay);
        timer.unref?.();
        this.cleanupTimers.set(roomId, timer);
    }

    private cancelCleanup(roomId: string) {
        const timer = this.cleanupTimers.get(roomId);
        if (timer) {
            clearTimeout(timer);
            this.cleanupTimers.delete(roomId);
        }
    }

    private activeRoomForUser(identity: GameIdentity): SkullKingActiveRoomMessage | null {
        let fallback: SkullKingActiveRoomMessage | null = null;
        for (const room of this.rooms.values()) {
            if (room.getGuildId() !== identity.guildId) continue;
            const info = room.getActiveInfoFor(identity.userId);
            if (!info) continue;
            if (info.status === "IN_GAME") return info;
            if (!fallback) fallback = info;
        }
        return fallback;
    }

    private publicRoomsForGuild(guildId: string): SkullKingRoomSummary[] {
        const rooms: SkullKingRoomSummary[] = [];
        for (const room of this.rooms.values()) {
            if (room.getGuildId() !== guildId) continue;
            const info = room.getPublicInfo();
            if (info) rooms.push(info);
        }
        return rooms;
    }

    private broadcastRoomList(guildId: string) {
        if (!guildId) return;
        this.io.to(`guild:${guildId}`).emit("skullking:room:list", this.publicRoomsForGuild(guildId));
    }

    /** Libère les minuteurs et toutes les salles (arrêt propre / tests). */
    public destroy() {
        for (const timer of this.cleanupTimers.values()) clearTimeout(timer);
        this.cleanupTimers.clear();
        for (const room of this.rooms.values()) room.destroy();
        this.rooms.clear();
        this.socketToRoom.clear();
        this.userToRoom.clear();
    }
}
