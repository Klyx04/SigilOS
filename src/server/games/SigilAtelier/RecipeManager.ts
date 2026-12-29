/**
 * L'Atelier de Kerubim — manager WebSocket (salons en mémoire + Socket.IO).
 *
 * Identité serveur via `resolveGameIdentity`, rate limit par `socket.data.userId`,
 * validation Zod bornée sur chaque événement, maintenance via le cache partagé
 * (absence de ligne `MiniGameStatus` = jeu actif, fail-closed sur panne DB).
 */

import { Server, Socket } from "socket.io";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { resolveGameIdentity } from "../game-identity";
import { getMiniGameAvailability, MINI_GAME_IDS } from "../mini-games-status";
import { RecipeRoom } from "./RecipeRoom";
import { ATELIER_LIMITS } from "./atelier-logic";

const RATE_LIMIT_MESSAGE = "Trop de requêtes. Veuillez réessayer dans un instant.";

export const AtelierJoinSchema = z
    .object({
        roomId: z
            .string()
            .trim()
            .min(3)
            .max(64)
            .regex(/^[A-Za-z0-9_-]+$/),
        maxRounds: z
            .number()
            .int()
            .min(ATELIER_LIMITS.minRounds)
            .max(ATELIER_LIMITS.maxRounds)
            .optional(),
        timePerRound: z
            .number()
            .int()
            .min(ATELIER_LIMITS.minTime)
            .max(ATELIER_LIMITS.maxTime)
            .optional(),
    })
    .strict();

export const AtelierSettingsSchema = z
    .object({
        maxRounds: z
            .number()
            .int()
            .min(ATELIER_LIMITS.minRounds)
            .max(ATELIER_LIMITS.maxRounds)
            .optional(),
        timePerRound: z
            .number()
            .int()
            .min(ATELIER_LIMITS.minTime)
            .max(ATELIER_LIMITS.maxTime)
            .optional(),
    })
    .strict();

export const AtelierAnswerSchema = z
    .object({
        round: z.number().int().min(1).max(ATELIER_LIMITS.maxRounds),
        optionIndex: z.number().int().min(0).max(ATELIER_LIMITS.optionCount - 1),
    })
    .strict();

export class RecipeManager {
    private rooms = new Map<string, RecipeRoom>();
    private socketToRoom = new Map<string, string>();
    private userToRoom = new Map<string, string>();
    private cleanupTimers = new Set<NodeJS.Timeout>();

    constructor(private io: Server) {}

    /** Refuse l'action si le jeu est en maintenance (cache process 30 s). */
    private async isUnderMaintenance(socket: Socket): Promise<boolean> {
        const availability = await getMiniGameAvailability(MINI_GAME_IDS.ATELIER);
        if (!availability.isEnabled) {
            socket.emit("atelier:error", { message: availability.message });
            return true;
        }
        return false;
    }

    /** Rate limit par identité serveur (`socket.data.userId`), jamais par socket.id. */
    private async isRateLimited(
        socket: Socket,
        identifier: string,
        limit: number,
        windowMs: number,
    ): Promise<boolean> {
        const userId = typeof socket.data?.userId === "string" ? socket.data.userId : null;
        if (!userId) {
            socket.emit("atelier:error", { message: "Session invalide." });
            return true;
        }
        const result = await rateLimit(`${identifier}:${userId}`, limit, windowMs);
        if (!result.success) {
            socket.emit("atelier:error", { message: RATE_LIMIT_MESSAGE });
            return true;
        }
        return false;
    }

    public registerSocket(socket: Socket) {
        socket.on("atelier:room:join", (data) => this.joinRoom(socket, data));
        socket.on("atelier:room:leave", () => this.leaveRoom(socket));
        socket.on("atelier:room:list", () => this.listRooms(socket));
        socket.on("atelier:room:settings", (data) => this.handleSettings(socket, data));
        socket.on("atelier:toggle-ready", () => this.toggleReady(socket));
        socket.on("atelier:game:start", () => this.startGame(socket));
        socket.on("atelier:answer", (data) => this.handleAnswer(socket, data));
        socket.on("atelier:restart", () => this.restart(socket));
        socket.on("atelier:sync:request", () => this.getRoom(socket)?.syncState());
    }

    public handleDisconnect(socket: Socket) {
        this.leaveRoom(socket);
    }

    private async joinRoom(socket: Socket, data: unknown) {
        const parsed = AtelierJoinSchema.safeParse(data ?? {});
        if (!parsed.success) {
            socket.emit("atelier:error", { message: "Demande de salon invalide." });
            return;
        }

        const identity = await resolveGameIdentity(socket, socket.handshake.query.guildId);
        if (!identity) {
            socket.emit("atelier:error", {
                message: "Accès refusé : vous n'êtes pas membre de cette guilde.",
            });
            return;
        }
        if (await this.isRateLimited(socket, "atelier:room:join", 10, 10_000)) return;
        if (await this.isUnderMaintenance(socket)) return;

        const { roomId } = parsed.data;
        const existingRoomId = this.userToRoom.get(identity.userId);
        if (existingRoomId && existingRoomId !== roomId) {
            socket.leave(existingRoomId);
            this.cleanupRoom(existingRoomId, socket.id);
        }

        const isNewRoom = !this.rooms.has(roomId);
        let room = this.rooms.get(roomId);
        if (!room) {
            room = new RecipeRoom(this.io, {
                id: roomId,
                guildId: identity.guildId,
                maxRounds: parsed.data.maxRounds,
                timePerRound: parsed.data.timePerRound,
            });
            this.rooms.set(roomId, room);
            logger.info(`[Atelier] Room Created: ${roomId}`);
        } else if (room.getGuildId() !== identity.guildId) {
            socket.emit("atelier:error", {
                message: "Ce salon n'appartient pas à votre guilde.",
            });
            return;
        }

        const accepted = room.addPlayer(socket, {
            userId: identity.userId,
            userName: identity.userName,
            userAvatar: identity.userAvatar,
        });
        if (!accepted) {
            if (isNewRoom && room.isEmpty()) {
                room.destroy();
                this.rooms.delete(roomId);
            }
            return;
        }

        this.socketToRoom.set(socket.id, roomId);
        this.userToRoom.set(identity.userId, roomId);
        socket.emit("atelier:room:joined", { roomId });
        this.broadcastRoomList(identity.guildId);
    }

    private leaveRoom(socket: Socket) {
        const roomId = this.socketToRoom.get(socket.id);
        if (!roomId) return;
        socket.leave(roomId);
        this.cleanupRoom(roomId, socket.id);
    }

    private cleanupRoom(roomId: string, socketId: string) {
        const room = this.rooms.get(roomId);
        if (!room) {
            this.socketToRoom.delete(socketId);
            return;
        }
        const leavingPlayer = room.getPlayers().find((player) => player.id === socketId);
        const guildId = room.getGuildId();

        room.removePlayer(socketId);
        this.socketToRoom.delete(socketId);
        if (leavingPlayer?.userId && this.userToRoom.get(leavingPlayer.userId) === roomId) {
            this.userToRoom.delete(leavingPlayer.userId);
        }

        if (room.isEmpty()) {
            const timer = setTimeout(() => {
                this.cleanupTimers.delete(timer);
                const current = this.rooms.get(roomId);
                if (current && current.isEmpty()) {
                    current.getPlayers().forEach((player) => {
                        if (player.userId && this.userToRoom.get(player.userId) === roomId) {
                            this.userToRoom.delete(player.userId);
                        }
                    });
                    current.destroy();
                    this.rooms.delete(roomId);
                    logger.info(`[Atelier] Room Destroyed: ${roomId}`);
                    this.broadcastRoomList(guildId);
                }
            }, 10_000);
            timer.unref?.();
            this.cleanupTimers.add(timer);
        }
        this.broadcastRoomList(guildId);
    }

    private toggleReady(socket: Socket) {
        this.getRoom(socket)?.toggleReady(socket.id);
    }

    private async handleSettings(socket: Socket, cfg: unknown) {
        const parsed = AtelierSettingsSchema.safeParse(cfg ?? {});
        if (!parsed.success) {
            socket.emit("atelier:error", { message: "Réglages invalides." });
            return;
        }
        if (await this.isRateLimited(socket, "atelier:room:settings", 10, 10_000)) return;
        this.getRoom(socket)?.updateConfig(socket.id, parsed.data);
    }

    private async startGame(socket: Socket) {
        const room = this.getRoom(socket);
        if (!room) return;
        if (!room.isHost(socket.id)) {
            socket.emit("atelier:error", { message: "Seul l'hôte peut lancer la partie." });
            return;
        }
        if (await this.isRateLimited(socket, "atelier:game:start", 10, 10_000)) return;
        if (await this.isUnderMaintenance(socket)) return;
        await room.startGame(socket.id);
    }

    private async handleAnswer(socket: Socket, data: unknown) {
        const parsed = AtelierAnswerSchema.safeParse(data ?? {});
        if (!parsed.success) {
            socket.emit("atelier:error", { message: "Réponse invalide." });
            return;
        }
        if (await this.isRateLimited(socket, "atelier:answer", 20, 5_000)) return;
        this.getRoom(socket)?.handleAnswer(
            socket.id,
            parsed.data.optionIndex,
            parsed.data.round,
        );
    }

    private restart(socket: Socket) {
        this.getRoom(socket)?.restart(socket.id);
    }

    private getRoom(socket: Socket): RecipeRoom | undefined {
        const roomId = this.socketToRoom.get(socket.id);
        return roomId ? this.rooms.get(roomId) : undefined;
    }

    private publicRoomsForGuild(guildId: string) {
        return Array.from(this.rooms.values())
            .filter(
                (room) =>
                    room.getGuildId() === guildId &&
                    room.getState() === "LOBBY" &&
                    room.getPlayers().some((player) => player.isConnected),
            )
            .map((room) => room.getPublicInfo(room.id));
    }

    private broadcastRoomList(guildId: string) {
        if (!guildId) return;
        this.io.to(`guild:${guildId}`).emit("atelier:room:list", this.publicRoomsForGuild(guildId));
    }

    private async listRooms(socket: Socket) {
        const identity = await resolveGameIdentity(socket, socket.handshake.query.guildId);
        if (!identity) {
            socket.emit("atelier:error", {
                message: "Accès refusé : vous n'êtes pas membre de cette guilde.",
            });
            return;
        }
        if (await this.isRateLimited(socket, "atelier:room:list", 30, 10_000)) return;
        socket.emit("atelier:room:list", this.publicRoomsForGuild(identity.guildId));
    }

    /** Libère les minuteurs de nettoyage et les timers internes des salles. */
    public destroy() {
        for (const timer of this.cleanupTimers) clearTimeout(timer);
        this.cleanupTimers.clear();
        for (const room of this.rooms.values()) room.destroy();
        this.rooms.clear();
        this.socketToRoom.clear();
        this.userToRoom.clear();
    }
}
