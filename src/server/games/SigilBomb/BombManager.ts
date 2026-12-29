import { Server, Socket } from "socket.io";
import { z } from "zod";
import { SigilBombRoom } from "./SigilBombRoom";
import { logger } from "@/lib/logger";
import { resolveGameIdentity } from "../game-identity";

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

    constructor(private io: Server) {}

    public registerSocket(socket: Socket) {
        socket.on("bomb:room:join",     (data) => { void this.joinRoom(socket, data); });
        socket.on("bomb:room:leave",    ()     => this.leaveRoom(socket));
        socket.on("bomb:room:list",     ()     => { void this.listRooms(socket); });
        socket.on("bomb:start-game",    ()     => this.startGame(socket));
        socket.on("bomb:toggle-ready",  ()     => this.toggleReady(socket));
        socket.on("bomb:update-config", (cfg)  => {
            const parsed = ConfigSchema.safeParse(cfg ?? {});
            if (parsed.success) this.updateConfig(socket, parsed.data);
        });
        socket.on("bomb:submit-word",   (word) => {
            const parsed = WordSchema.safeParse(word);
            if (parsed.success) this.submitWord(socket, parsed.data);
        });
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
            setTimeout(() => {
                const r = this.rooms.get(roomId);
                if (r) {
                    const stillEmpty = r.getPlayers().filter(p => !p.isBot && p.isConnected).length === 0;
                    if (stillEmpty) {
                        r.getPlayers().forEach(p => {
                            if (p.userId) this.userToRoom.delete(p.userId);
                        });
                        this.rooms.delete(roomId);
                        logger.info(`[SigilBomb] Room Destroyed: ${roomId}`);
                        this.broadcastRoomList(guildId);
                    }
                }
            }, 10000);
        }

        this.broadcastRoomList(guildId);
    }

    private toggleReady(socket: Socket) {
        this.getRoom(socket)?.toggleReady(socket.id);
    }

    private updateConfig(socket: Socket, cfg: any) {
        this.getRoom(socket)?.updateConfig(socket.id, cfg);
    }

    private startGame(socket: Socket) {
        this.getRoom(socket)?.startGame(socket.id);
    }

    private submitWord(socket: Socket, word: string) {
        this.getRoom(socket)?.submitWord(socket.id, word);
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
        socket.emit("bomb:room:list", this.publicRoomsForGuild(identity.guildId));
    }
}
