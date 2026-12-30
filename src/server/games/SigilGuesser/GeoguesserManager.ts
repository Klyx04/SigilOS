import { Server, Socket } from "socket.io";
import { z } from "zod";
import { redis } from "@/lib/redis";
import { rateLimit } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";
import { GeoguesserRoom } from "./GeoguesserRoom";
import { WorldMapService } from "./WorldMapService";
import { GeoguesserGuessSchema } from "../../websocket/schemas";
import { db } from "@/lib/prisma";
import { getAppBaseUrl } from "@/lib/utils";
import { resolveGameIdentity } from "../game-identity";
import { getMiniGameAvailability, MINI_GAME_IDS } from "../mini-games-status";

const RATE_LIMIT_MESSAGE = "Trop de requêtes. Veuillez réessayer dans un instant.";

/** Simple random ID generator (or reuse DB ID) */
function generateShortId() {
    return "GEO-" + Math.random().toString(36).substring(2, 6).toUpperCase();
}

const JoinRoomSchema = z.object({
    roomId: z.string().trim().min(3).max(80).regex(/^[A-Za-z0-9_-]+$/),
    maxRounds: z.number().int().min(1).max(20).optional(),
    timePerRound: z.number().int().min(10).max(120).optional(),
    isSpectator: z.boolean().optional(),
});

const SettingsSchema = z.object({
    maxRounds: z.number().int().min(1).max(20).optional(),
    timePerRound: z.number().int().min(10).max(120).optional(),
    gameMode: z.enum(["NORMAL", "SPECIAL"]).optional(),
});

export class GeoguesserManager {
    private rooms = new Map<string, GeoguesserRoom>();
    private syncInterval: NodeJS.Timeout | null = null;
    private cleanupTimers = new Set<NodeJS.Timeout>();

    constructor(private io: Server) {
        logger.info("[GeoguesserManager] Initialisé (V1.3 - identité serveur)");
        this.startBlacklistSync();
    }

    /** Refuse l'action si le jeu est en maintenance (cache process 30 s). */
    private async isUnderMaintenance(socket: Socket): Promise<boolean> {
        const availability = await getMiniGameAvailability(MINI_GAME_IDS.GUESSER);
        if (!availability.isEnabled) {
            socket.emit("geoguesser:error", { message: availability.message });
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
            socket.emit("geoguesser:error", { message: "Session invalide." });
            return true;
        }
        const result = await rateLimit(`${identifier}:${userId}`, limit, windowMs);
        if (!result.success) {
            socket.emit("geoguesser:error", { message: RATE_LIMIT_MESSAGE });
            return true;
        }
        return false;
    }

    public registerSocket(socket: Socket) {
        socket.on("geoguesser:room:join", (data) => this.joinRoom(socket, data));
        socket.on("geoguesser:room:leave", () => this.leaveRoom(socket));
        socket.on("geoguesser:game:start", (data) => this.startGame(socket, data));
        socket.on("geoguesser:guess:submit", (data) => this.handleGuess(socket, data));
        socket.on("geoguesser:room:settings", (data) => this.updateSettings(socket, data));
        socket.on("geoguesser:game:next-round", () => this.triggerNextRound(socket));
        socket.on("geoguesser:room:list", () => this.handleRoomList(socket));
        socket.on("geoguesser:map:report", (data) => this.reportMap(socket, data));
    }

    private async updateSettings(socket: Socket, data: unknown) {
        const parsed = SettingsSchema.safeParse(data ?? {});
        if (!parsed.success) return;
        if (await this.isRateLimited(socket, "geo:room:settings", 10, 10_000)) return;
        const roomId = await this.getSocketRoom(socket.id);
        if (!roomId) return;
        const room = this.rooms.get(roomId);
        if (!room || !room.isHost(socket.id)) return;

        if (parsed.data.maxRounds !== undefined) room.setMaxRounds(parsed.data.maxRounds);
        if (parsed.data.timePerRound !== undefined) room.setTimePerRound(parsed.data.timePerRound);
        if (parsed.data.gameMode !== undefined) room.setGameMode(parsed.data.gameMode);
    }

    private async triggerNextRound(socket: Socket) {
        const roomId = await this.getSocketRoom(socket.id);
        if (!roomId) return;
        const room = this.rooms.get(roomId);
        if (!room) return;
        room.triggerNextRound(socket);
    }

    private async setSocketRoom(socketId: string, roomId: string) {
        await redis.set(`socket:${socketId}:georoom`, roomId, "EX", 3600);
    }

    private async getSocketRoom(socketId: string) {
        return await redis.get(`socket:${socketId}:georoom`);
    }

    private async delSocketRoom(socketId: string) {
        await redis.del(`socket:${socketId}:georoom`);
    }

    private async handleRoomList(socket: Socket) {
        const identity = await resolveGameIdentity(socket, socket.handshake.query.guildId);
        if (!identity) {
            socket.emit("geoguesser:error", { message: "Accès refusé : guilde invalide." });
            return;
        }
        if (await this.isRateLimited(socket, "geo:room:list", 30, 10_000)) return;
        socket.emit("geoguesser:room:list", this.publicRoomsForGuild(identity.guildId));
    }

    private publicRoomsForGuild(guildId: string) {
        const rooms: any[] = [];
        this.rooms.forEach((room, roomId) => {
            if (room.guildId === guildId && !room.isEmpty()) {
                rooms.push(room.getPublicInfo(roomId));
            }
        });
        return rooms;
    }

    private async broadcastRoomList(guildId?: string) {
        if (!guildId || guildId === "global") return;
        this.io.to(`guild:${guildId}`).emit("geoguesser:room:list", this.publicRoomsForGuild(guildId));
    }

    private async joinRoom(socket: Socket, data: unknown) {
        const parsed = JoinRoomSchema.safeParse(data ?? {});
        if (!parsed.success) {
            socket.emit("geoguesser:error", { message: "Demande de salon invalide." });
            return;
        }
        const identity = await resolveGameIdentity(socket, socket.handshake.query.guildId);
        if (!identity) {
            socket.emit("geoguesser:error", { message: "Accès refusé : vous n'êtes pas membre de cette guilde." });
            return;
        }
        if (await this.isRateLimited(socket, "geo:room:join", 10, 10_000)) return;
        if (await this.isUnderMaintenance(socket)) return;

        const { roomId, maxRounds, timePerRound, isSpectator } = parsed.data;
        const guildId = identity.guildId;

        let room = this.rooms.get(roomId);
        if (!room) {
            room = new GeoguesserRoom(this.io, {
                id: roomId,
                guildId,
                maxRounds: maxRounds ?? 5,
                timePerRound: timePerRound ?? 30,
            });
            this.rooms.set(roomId, room);
        } else if (room.guildId !== guildId) {
            logger.warn("[GeoguesserManager] Guilde incompatible sur un salon", { roomId });
            socket.emit("geoguesser:error", { message: "Ce salon n'appartient pas à votre guilde." });
            return;
        }

        const accepted = room.addPlayer(socket, {
            userName: identity.userName,
            userId: identity.userId,
            userAvatar: identity.userAvatar,
            isSpectator: !!isSpectator,
        });
        if (!accepted) {
            socket.emit("geoguesser:error", { message: "Le salon est complet (8 joueurs max)." });
            return;
        }

        socket.join(roomId);
        await this.setSocketRoom(socket.id, roomId);
        room.handleLateJoin(socket);

        socket.emit("geoguesser:room:joined", { roomId });
        this.broadcastRoomList(guildId);
    }

    private async leaveRoom(socket: Socket) {
        const roomId = await this.getSocketRoom(socket.id);
        if (!roomId) return;

        const room = this.rooms.get(roomId);
        if (room) {
            const guildId = room.guildId;
            room.removePlayer(socket.id);
            socket.leave(roomId);
            await this.delSocketRoom(socket.id);

            if (room.isEmpty()) {
                room.destroy();
                this.rooms.delete(roomId);
            }
            this.broadcastRoomList(guildId);
        }
    }

    private async startGame(socket: Socket, data: unknown) {
        const roomId = await this.getSocketRoom(socket.id);
        if (!roomId) return;

        const room = this.rooms.get(roomId);
        if (!room) return;

        if (!room.isHost(socket.id)) {
            logger.warn("[GeoguesserManager] Lancement refusé : non-hôte");
            return;
        }
        if (await this.isUnderMaintenance(socket)) return;

        const parsed = SettingsSchema.safeParse(data ?? {});
        if (parsed.success) {
            if (parsed.data.maxRounds !== undefined) room.setMaxRounds(parsed.data.maxRounds);
            if (parsed.data.timePerRound !== undefined) room.setTimePerRound(parsed.data.timePerRound);
            if (parsed.data.gameMode !== undefined) room.setGameMode(parsed.data.gameMode);
        }

        const activeCount = room.getPublicInfo(roomId).playerCount;
        if (activeCount < 1) {
            socket.emit("geoguesser:error", { message: "Il faut au moins 1 joueur (hors spectateurs) !" });
            return;
        }
        room.startGame();
    }

    private async handleGuess(socket: Socket, data: unknown) {
        const validation = GeoguesserGuessSchema.safeParse(data);
        if (!validation.success) {
            logger.warn("[GeoguesserManager] Guess invalide", { socketId: socket.id });
            return;
        }

        if (await this.isRateLimited(socket, "geo:guess:submit", 10, 10_000)) return;

        const { x, y, worldId, mapId } = validation.data;
        const roomId = await this.getSocketRoom(socket.id);
        if (!roomId) return;

        const room = this.rooms.get(roomId);
        if (!room || room.isSpectator(socket.id)) return;

        // Le score est recalculé côté serveur : rien du client n'est cru.
        room.handleGuess(socket, { x, y, worldId, mapId });
    }

    public async handleDisconnect(socket: Socket, reason: string) {
        const roomId = await this.getSocketRoom(socket.id);
        if (!roomId) return;

        const room = this.rooms.get(roomId);
        if (room) {
            const guildId = room.guildId;
            room.handlePlayerDisconnect(socket.id, reason);
            await this.delSocketRoom(socket.id);

            if (room.isEmpty()) {
                const timer = setTimeout(() => {
                    this.cleanupTimers.delete(timer);
                    const currentRoom = this.rooms.get(roomId);
                    if (currentRoom && currentRoom.isEmpty()) {
                        void currentRoom.destroy();
                        this.rooms.delete(roomId);
                        this.broadcastRoomList(guildId);
                    }
                }, 10000);
                timer.unref?.();
                this.cleanupTimers.add(timer);
            } else {
                this.broadcastRoomList(guildId);
            }
        } else {
            await this.delSocketRoom(socket.id);
        }
    }

    private async reportMap(socket: Socket, _data: unknown) {
        const userId = typeof socket.data?.userId === "string" ? socket.data.userId : null;
        if (!userId) return;

        const roomId = await this.getSocketRoom(socket.id);
        if (!roomId) return;
        const room = this.rooms.get(roomId);
        if (!room) return;

        const state = room.getState();
        if (state !== "IN_PROGRESS" && state !== "RESULT") return;

        // Le mapId vient TOUJOURS de l'état serveur du salon, jamais du client.
        const mapId = room.getCurrentMapId();
        if (!mapId || !Number.isSafeInteger(mapId) || mapId <= 0) return;

        const limiter = await rateLimit(`geo:report:${userId}`, 5, 60_000);
        if (!limiter.success) return;

        try {
            const config = await db.platformConfig.upsert({
                where: { id: "singleton" },
                update: {},
                create: { id: "singleton" },
            });

            const touched = await db.$queryRaw<{ id: string }[]>`
                UPDATE "PlatformConfig"
                SET "geoguesserReportedMaps" = array_append(COALESCE("geoguesserReportedMaps", ARRAY[]::integer[]), ${mapId})
                WHERE "id" = 'singleton'
                  AND NOT (${mapId} = ANY(COALESCE("geoguesserReportedMaps", ARRAY[]::integer[])))
                RETURNING "id"
            `;

            if (touched && touched.length > 0) {
                logger.info("[GeoguesserManager] Carte signalée", { mapId });

                const { notifyGod } = await import("@/server/god-notifications");
                await notifyGod({
                    title: "Carte signalée (SigilGuesser)",
                    message: `Une map a été signalée comme buggée ou mal placée.`,
                    type: "GEOGUESSER_REPORT",
                    success: true,
                    metadata: { mapId, reportedBy: userId },
                }).catch((e: unknown) => logger.error("[GeoguesserManager] notifyGod échoué", { error: e }));

                if ((config as any).godNotifyChannelId) {
                    const { sendChannelMessage, buildSafeRoleMention } = await import("@/server/discord");
                    const ping = await buildSafeRoleMention((config as any).godNotifyChannelId, (config as any).godNotifyRoleId);

                    const appUrl = getAppBaseUrl();
                    await sendChannelMessage((config as any).godNotifyChannelId, ping, {
                        embedTitle: "Signalement Map SigilGuesser",
                        embedColor: 0xef4444,
                        embedDescription: [
                            `Une map a été signalée comme étant buggée ou mal placée.`,
                            "",
                            `**Map ID :** \`${mapId}\``,
                            `**Signalé par :** \`${userId}\``,
                            "",
                            `[Gérer les maps sur Dashboard](${appUrl}/god/mini-games?game=SigilGuesser)`,
                        ].join("\n"),
                        embedFooter: "SigilOS Administration • SigilGuesser",
                        embedThumbnail: `${appUrl}/assets/screenshots/map-monde.png`,
                    });
                }
            }
        } catch (e) {
            logger.error("[GeoguesserManager] Erreur signalement map", { error: e });
        }
    }

    private async startBlacklistSync() {
        const sync = async () => {
            try {
                const config = await db.platformConfig.findUnique({
                    where: { id: "singleton" },
                    select: { geoguesserBlacklist: true },
                });
                if (config) {
                    WorldMapService.getInstance().setBlacklist(config.geoguesserBlacklist);
                }
            } catch (e) {
                logger.error("[GeoguesserManager] Blacklist sync échouée", { error: e });
            }
        };

        await sync();
        this.syncInterval = setInterval(sync, 5 * 60 * 1000);
        this.syncInterval.unref?.();
    }

    /** Libère l'intervalle de synchronisation et les minuteurs de nettoyage. */
    public destroy() {
        if (this.syncInterval) {
            clearInterval(this.syncInterval);
            this.syncInterval = null;
        }
        for (const timer of this.cleanupTimers) clearTimeout(timer);
        this.cleanupTimers.clear();
        for (const room of this.rooms.values()) {
            void room.destroy();
        }
        this.rooms.clear();
    }
}
