import { Server, Socket } from "socket.io";
import { z } from "zod";
import { SigilBombRoom } from "./SigilBombRoom";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { resolveGameIdentity } from "../game-identity";
import { getMiniGameAvailability, MINI_GAME_IDS } from "../mini-games-status";

const RATE_LIMIT_MESSAGE = "Trop de requêtes. Veuillez réessayer dans un instant.";

const JoinSchema = z.object({
    roomId: z.string().trim().min(3).max(64).regex(/^[A-Za-z0-9_-]+$/),
    playerObj: z.object({
        isSoloMode: z.boolean().optional(),
        isSpectator: z.boolean().optional(),
    }).optional(),
});

const ConfigSchema = z.object({
    startingLives: z.number().int().min(1).max(9).optional(),
    turnTime: z.number().int().min(5).max(25).optional(),
    dictionaryMode: z.enum(["dofus", "mixed", "fr"]).optional(),
    syllableDifficulty: z.enum(["easy", "medium", "hard"]).optional(),
    minWordLength: z.number().int().min(1).max(12).optional(),
    isSoloMode: z.boolean().optional(),
    minTurnDuration: z.number().int().min(1).max(10).optional(),
    suddenDeathEnabled: z.boolean().optional(),
    suddenDeathExchanges: z.number().int().min(5).max(40).optional(),
});

const WordSchema = z.string().trim().min(1).max(40);
const TypingSchema = z.string().max(40);

export class BombManager {
    private rooms: Map<string, SigilBombRoom> = new Map();
    private socketToRoom: Map<string, string> = new Map(); // socketId -> roomId
    private userToRoom: Map<string, string> = new Map();   // userId (serveur) -> roomId
    private cleanupTimers = new Set<NodeJS.Timeout>();

    constructor(private io: Server) {
        // Préchauffe le dictionnaire (JSON + index Dofus) sans bloquer le démarrage :
        // la création du premier salon ne paie plus la latence de chargement.
        SigilBombRoom.prewarmDictionary();
    }

    /** Refuse l'action si le jeu est en maintenance (cache process 30 s). */
    private async isUnderMaintenance(socket: Socket): Promise<boolean> {
        const availability = await getMiniGameAvailability(MINI_GAME_IDS.BOMB);
        if (!availability.isEnabled) {
            socket.emit("bomb:word-error", { message: availability.message });
            return true;
        }
        return false;
    }

    /**
     * Rate limit par identité serveur (`socket.data.userId`), jamais par socket.id.
     * Le helper `rateLimit` est fail-closed (dépassement ou panne Redis).
     */
    private async isRateLimited(
        socket: Socket,
        identifier: string,
        limit: number,
        windowMs: number,
    ): Promise<boolean> {
        const userId = typeof socket.data?.userId === "string" ? socket.data.userId : null;
        if (!userId) {
            socket.emit("bomb:word-error", { message: "Session invalide." });
            return true;
        }
        const result = await rateLimit(`${identifier}:${userId}`, limit, windowMs);
        if (!result.success) {
            socket.emit("bomb:word-error", { message: RATE_LIMIT_MESSAGE });
            return true;
        }
        return false;
    }

    public registerSocket(socket: Socket) {
        socket.on("bomb:room:join",     (data) => { void this.joinRoom(socket, data); });
        socket.on("bomb:room:leave",    ()     => this.leaveRoom(socket));
        socket.on("bomb:room:list",     ()     => { void this.listRooms(socket); });
        socket.on("bomb:start-game",    ()     => { void this.startGame(socket); });
        socket.on("bomb:toggle-ready",  ()     => this.toggleReady(socket));
        socket.on("bomb:update-config", (cfg)  => { void this.handleUpdateConfig(socket, cfg); });
        socket.on("bomb:submit-word",   (word) => { void this.handleSubmitWord(socket, word); });
        socket.on("bomb:typing",        (text) => {
            const parsed = TypingSchema.safeParse(text);
            if (parsed.success) this.getRoom(socket)?.handleTyping(socket.id, parsed.data);
        });
        socket.on("bomb:restart",       ()     => this.getRoom(socket)?.restartByHost(socket.id));
        socket.on("bomb:leave",         ()     => this.leaveRoom(socket));
        socket.on("bomb:sync:request",  ()     => this.getRoom(socket)?.syncState());
    }

    public handleDisconnect(socket: Socket) {
        this.leaveRoom(socket);
    }

    private async joinRoom(socket: Socket, data: unknown) {
        const parsed = JoinSchema.safeParse(data ?? {});
        if (!parsed.success) {
            socket.emit("bomb:word-error", { message: "Demande de salon invalide." });
            return;
        }

        const identity = await resolveGameIdentity(socket, socket.handshake.query.guildId);
        if (!identity) {
            socket.emit("bomb:word-error", { message: "Accès refusé : vous n'êtes pas membre de cette guilde." });
            return;
        }
        if (await this.isRateLimited(socket, "bomb:room:join", 10, 10_000)) return;
        if (await this.isUnderMaintenance(socket)) return;

        const { roomId } = parsed.data;
        const userId = identity.userId;

        // 1. Quitter la room précédente si ce n'est pas la même (et nettoyer l'ancien socket).
        const existingRoomId = this.userToRoom.get(userId);
        if (existingRoomId && existingRoomId !== roomId) {
            this.cleanupRoom(existingRoomId, socket.id);
        }

        const isNewRoom = !this.rooms.has(roomId);
        let room = this.rooms.get(roomId);
        if (!room) {
            room = new SigilBombRoom(this.io, {
                id: roomId,
                guildId: identity.guildId,
            });
            this.rooms.set(roomId, room);
            logger.info(`[SigilBomb] Room Created: ${roomId}`);
        } else if (room.getGuildId() !== identity.guildId) {
            socket.emit("bomb:word-error", { message: "Ce salon n'appartient pas à votre guilde." });
            return;
        }

        const accepted = room.join(socket, {
            userId: identity.userId,
            userName: identity.userName,
            userAvatar: identity.userAvatar,
            isSoloMode: parsed.data.playerObj?.isSoloMode === true,
            isSpectator: parsed.data.playerObj?.isSpectator === true,
        });
        if (!accepted) return;

        this.socketToRoom.set(socket.id, roomId);
        this.userToRoom.set(userId, roomId);

        if (isNewRoom && parsed.data.playerObj?.isSoloMode === true) {
            logger.info(`[SigilBomb] Solo mode detected for new room ${roomId}`);
            room.updateConfig(socket.id, { isSoloMode: true });
        }

        this.broadcastRoomList(identity.guildId);
    }

    private leaveRoom(socket: Socket) {
        const roomId = this.socketToRoom.get(socket.id);
        if (roomId) {
            this.cleanupRoom(roomId, socket.id);
        }
    }

    private cleanupRoom(roomId: string, socketId: string) {
        const room = this.rooms.get(roomId);
        if (!room) return;

        const leavingPlayer = room.getPlayers().find((p) => p.id === socketId);
        const guildId = room.getGuildId();

        room.leave(socketId);
        this.socketToRoom.delete(socketId);
        if (leavingPlayer?.userId && this.userToRoom.get(leavingPlayer.userId) === roomId) {
            this.userToRoom.delete(leavingPlayer.userId);
        }

        const activePlayers = room.getPlayers().filter(p => !p.isBot && p.isConnected);
        if (activePlayers.length === 0) {
            const timer = setTimeout(() => {
                this.cleanupTimers.delete(timer);
                const r = this.rooms.get(roomId);
                if (r) {
                    const stillEmpty = r.getPlayers().filter(p => !p.isBot && p.isConnected).length === 0;
                    if (stillEmpty) {
                        r.getPlayers().forEach(p => {
                            if (p.userId) this.userToRoom.delete(p.userId);
                        });
                        r.destroy();
                        this.rooms.delete(roomId);
                        logger.info(`[SigilBomb] Room Destroyed: ${roomId}`);
                        this.broadcastRoomList(guildId);
                    }
                }
            }, 10000);
            timer.unref?.();
            this.cleanupTimers.add(timer);
        }

        this.broadcastRoomList(guildId);
    }

    private toggleReady(socket: Socket) {
        this.getRoom(socket)?.toggleReady(socket.id);
    }

    private async handleUpdateConfig(socket: Socket, cfg: unknown) {
        const parsed = ConfigSchema.safeParse(cfg ?? {});
        if (!parsed.success) return;
        if (await this.isRateLimited(socket, "bomb:update-config", 10, 10_000)) return;
        this.getRoom(socket)?.updateConfig(socket.id, parsed.data);
    }

    private async startGame(socket: Socket) {
        const room = this.getRoom(socket);
        if (!room) return;
        if (await this.isUnderMaintenance(socket)) return;
        room.startGame(socket.id);
    }

    private async handleSubmitWord(socket: Socket, word: unknown) {
        const parsed = WordSchema.safeParse(word);
        if (!parsed.success) return;
        if (await this.isRateLimited(socket, "bomb:submit-word", 10, 5_000)) return;
        this.getRoom(socket)?.submitWord(socket.id, parsed.data);
    }

    private getRoom(socket: Socket): SigilBombRoom | undefined {
        const roomId = this.socketToRoom.get(socket.id);
        return roomId ? this.rooms.get(roomId) : undefined;
    }

    private publicRoomsForGuild(guildId: string) {
        return Array.from(this.rooms.values())
            .filter(r => r.getGuildId() === guildId && r.getState() === 'LOBBY' && r.getPlayers().some(p => !p.isBot))
            .map(r => r.getPublicInfo());
    }

    private broadcastRoomList(guildId: string) {
        if (!guildId) return;
        this.io.to(`guild:${guildId}`).emit("bomb:room:list", this.publicRoomsForGuild(guildId));
    }

    private async listRooms(socket: Socket) {
        const identity = await resolveGameIdentity(socket, socket.handshake.query.guildId);
        if (!identity) return;
        if (await this.isRateLimited(socket, "bomb:room:list", 30, 10_000)) return;
        socket.emit("bomb:room:list", this.publicRoomsForGuild(identity.guildId));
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
