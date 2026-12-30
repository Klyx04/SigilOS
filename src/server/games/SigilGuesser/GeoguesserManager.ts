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
import { normalizeClientIp } from "@/lib/client-ip";
import {
    generatePublicRoomId,
    isPublicRoomId,
    normalizePublicRoomId,
} from "@/lib/public-guesser-guest";
import { resolveGameIdentity } from "../game-identity";
import { resolvePublicGuestIdentity } from "../public-guest-identity";
import { getMiniGameAvailability, MINI_GAME_IDS } from "../mini-games-status";

const RATE_LIMIT_MESSAGE = "Trop de requêtes. Veuillez réessayer dans un instant.";

const GUEST_REQUIRED_MESSAGE = "Cookie invité requis : recharge la page pour rejoindre un salon public.";
const PUBLIC_ROOM_SWEEP_INTERVAL_MS = 60_000;
const MAX_PUBLIC_ROOMS = 200;
const PUBLIC_CREATE_GUEST_LIMIT = 1;
const PUBLIC_CREATE_IP_LIMIT = 5;
const PUBLIC_CREATE_WINDOW_MS = 60_000;
const PUBLIC_JOIN_GUEST_LIMIT = 20;
const PUBLIC_JOIN_IP_LIMIT = 60;
const PUBLIC_JOIN_WINDOW_MS = 10_000;

const LOBBY_CACHE_PREFIX = "lobby:guild:v2:";

const JoinRoomSchema = z.object({
    roomId: z.string().trim().min(3).max(80).regex(/^[A-Za-z0-9_:-]+$/),
    maxRounds: z.number().int().min(1).max(20).optional(),
    timePerRound: z.number().int().min(10).max(120).optional(),
    isSpectator: z.boolean().optional(),
});

const SettingsSchema = z.object({
    maxRounds: z.number().int().min(1).max(20).optional(),
    timePerRound: z.number().int().min(10).max(120).optional(),
    gameMode: z.enum(["NORMAL", "SPECIAL"]).optional(),
});

const PublicCreateSchema = z.object({
    maxRounds: z.number().int().min(1).max(20).optional(),
    timePerRound: z.number().int().min(10).max(120).optional(),
    gameMode: z.enum(["NORMAL", "SPECIAL"]).optional(),
});

export class GeoguesserManager {
    private rooms = new Map<string, GeoguesserRoom>();
    private syncInterval: NodeJS.Timeout | null = null;
    private publicSweepInterval: NodeJS.Timeout | null = null;
    private cleanupTimers = new Set<NodeJS.Timeout>();

    constructor(private io: Server) {
        logger.info("[GeoguesserManager] Initialisé (V1.4 - identité serveur + salons publics)");
        this.startBlacklistSync();
        this.startPublicRoomSweep();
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
    /**
     * Acteur serveur de rate-limit : session (`socket.data.userId`) pour la guilde,
     * sinon invité public vérifié (`socket.data.guest`). Jamais `socket.id`.
     */
    private resolveActor(socket: Socket): { actorId: string; isGuest: boolean } | null {
        const userId = typeof socket.data?.userId === "string" ? socket.data.userId : null;
        if (userId) return { actorId: userId, isGuest: false };
        const guest = resolvePublicGuestIdentity(socket);
        if (guest) return { actorId: guest.userId, isGuest: true };
        return null;
    }

    private async isRateLimited(
        socket: Socket,
        identifier: string,
        limit: number,
        windowMs: number,
    ): Promise<boolean> {
        const actor = this.resolveActor(socket);
        if (!actor) {
            socket.emit("geoguesser:error", { message: "Session invalide." });
            return true;
        }
        try {
            const result = await rateLimit(`${identifier}:${actor.actorId}`, limit, windowMs);
            if (!result.success) {
                socket.emit("geoguesser:error", { message: RATE_LIMIT_MESSAGE });
                return true;
            }
            return false;
        } catch {
            // Fail-closed : panne Redis = requête refusée.
            socket.emit("geoguesser:error", { message: RATE_LIMIT_MESSAGE });
            return true;
        }
    }

    /** Rate limit multi-clés (invité + IP), fail-closed via le helper Redis. */
    private async enforceRateLimits(
        socket: Socket,
        entries: Array<{ id: string; limit: number; windowMs: number }>,
    ): Promise<boolean> {
        for (const entry of entries) {
            try {
                const result = await rateLimit(entry.id, entry.limit, entry.windowMs);
                if (!result.success) {
                    socket.emit("geoguesser:error", { message: RATE_LIMIT_MESSAGE });
                    return true;
                }
            } catch {
                // Fail-closed : toute erreur du limiteur refuse l'action.
                socket.emit("geoguesser:error", { message: RATE_LIMIT_MESSAGE });
                return true;
            }
        }
        return false;
    }

    private getSocketIp(socket: Socket): string {
        const headerIp = socket.handshake?.headers?.["x-real-ip"];
        const raw = typeof headerIp === "string" ? headerIp : socket.handshake?.address;
        return normalizeClientIp(typeof raw === "string" ? raw : null);
    }

    public registerSocket(socket: Socket) {
        socket.on("geoguesser:room:join", (data) => this.joinRoom(socket, data));
        socket.on("geoguesser:public:create", (data) => this.createPublicRoom(socket, data));
        socket.on("geoguesser:room:leave", () => this.leaveRoom(socket));
        socket.on("geoguesser:game:start", (data) => this.startGame(socket, data));
        socket.on("geoguesser:guess:submit", (data) => this.handleGuess(socket, data));
        socket.on("geoguesser:room:settings", (data) => this.updateSettings(socket, data));
        socket.on("geoguesser:game:next-round", () => this.triggerNextRound(socket));
        socket.on("geoguesser:room:list", () => this.handleRoomList(socket));
        socket.on("geoguesser:map:report", (data) => this.reportMap(socket, data));
    }

    /** Création d'un salon public (code serveur `public:<CODE>`, invité signé obligatoire). */
    private async createPublicRoom(socket: Socket, data: unknown) {
        const guest = resolvePublicGuestIdentity(socket);
        if (!guest) {
            socket.emit("geoguesser:error", { message: GUEST_REQUIRED_MESSAGE });
            return;
        }
        const parsed = PublicCreateSchema.safeParse(data ?? {});
        if (!parsed.success) {
            socket.emit("geoguesser:error", { message: "Paramètres de salon invalides." });
            return;
        }
        if (await this.isUnderMaintenance(socket)) return;

        const ip = this.getSocketIp(socket);
        if (
            await this.enforceRateLimits(socket, [
                {
                    id: `geo:public:create:${guest.userId}`,
                    limit: PUBLIC_CREATE_GUEST_LIMIT,
                    windowMs: PUBLIC_CREATE_WINDOW_MS,
                },
                {
                    id: `geo:public:create:ip:${ip}`,
                    limit: PUBLIC_CREATE_IP_LIMIT,
                    windowMs: PUBLIC_CREATE_WINDOW_MS,
                },
            ])
        ) {
            return;
        }

        let publicRooms = 0;
        this.rooms.forEach((room) => {
            if (room.getScope() === "public") publicRooms++;
        });
        if (publicRooms >= MAX_PUBLIC_ROOMS) {
            socket.emit("geoguesser:error", {
                message: "Trop de salons publics ouverts. Réessaie dans un instant.",
            });
            return;
        }

        let roomId = generatePublicRoomId();
        for (let attempt = 0; attempt < 5 && this.rooms.has(roomId); attempt++) {
            roomId = generatePublicRoomId();
        }
        if (this.rooms.has(roomId)) {
            socket.emit("geoguesser:error", { message: "Impossible de créer le salon. Réessaie." });
            return;
        }

        const room = new GeoguesserRoom(this.io, {
            id: roomId,
            scope: "public",
            maxRounds: parsed.data.maxRounds ?? 5,
            timePerRound: parsed.data.timePerRound ?? 30,
            gameMode: parsed.data.gameMode ?? "NORMAL",
        });
        this.rooms.set(roomId, room);

        const accepted = room.addPlayer(socket, {
            userName: guest.userName,
            userId: guest.userId,
            isSpectator: false,
        });
        if (!accepted) {
            void room.destroy();
            this.rooms.delete(roomId);
            socket.emit("geoguesser:error", { message: "Impossible de rejoindre le salon public." });
            return;
        }

        socket.join(roomId);
        await this.setSocketRoom(socket.id, roomId);
        room.handleLateJoin(socket);
        socket.emit("geoguesser:room:joined", { roomId, scope: "public" });
    }

    /** Rejoindre un salon public existant par son code (`public:<CODE>`), invité signé obligatoire. */
    private async joinPublicRoom(
        socket: Socket,
        data: { roomId: string; isSpectator?: boolean },
    ) {
        const guest = resolvePublicGuestIdentity(socket);
        if (!guest) {
            socket.emit("geoguesser:error", { message: GUEST_REQUIRED_MESSAGE });
            return;
        }
        const roomId = normalizePublicRoomId(data.roomId);
        if (!roomId || !isPublicRoomId(roomId)) {
            socket.emit("geoguesser:error", { message: "Code de salon public invalide." });
            return;
        }
        if (await this.isUnderMaintenance(socket)) return;

        const ip = this.getSocketIp(socket);
        if (
            await this.enforceRateLimits(socket, [
                {
                    id: `geo:public:join:${guest.userId}`,
                    limit: PUBLIC_JOIN_GUEST_LIMIT,
                    windowMs: PUBLIC_JOIN_WINDOW_MS,
                },
                {
                    id: `geo:public:join:ip:${ip}`,
                    limit: PUBLIC_JOIN_IP_LIMIT,
                    windowMs: PUBLIC_JOIN_WINDOW_MS,
                },
            ])
        ) {
            return;
        }

        const room = this.rooms.get(roomId);
        if (!room || room.getScope() !== "public" || room.isExpired()) {
            if (room && room.isExpired()) {
                void room.destroy();
                this.rooms.delete(roomId);
            }
            socket.emit("geoguesser:error", { message: "Salon public introuvable ou expiré." });
            return;
        }

        const accepted = room.addPlayer(socket, {
            userName: guest.userName,
            userId: guest.userId,
            isSpectator: !!data.isSpectator,
        });
        if (!accepted) {
            socket.emit("geoguesser:error", {
                message: "Le salon est complet (8 joueurs et 8 spectateurs max).",
            });
            return;
        }

        socket.join(roomId);
        await this.setSocketRoom(socket.id, roomId);
        room.handleLateJoin(socket);
        socket.emit("geoguesser:room:joined", { roomId, scope: "public" });
    }

    /** Balayage périodique : salons publics vides ou expirés supprimés. */
    private startPublicRoomSweep() {
        this.publicSweepInterval = setInterval(() => {
            void this.sweepPublicRooms();
        }, PUBLIC_ROOM_SWEEP_INTERVAL_MS);
        this.publicSweepInterval.unref?.();
    }

    public async sweepPublicRooms(now: number = Date.now()): Promise<number> {
        let removed = 0;
        for (const [roomId, room] of Array.from(this.rooms.entries())) {
            if (room.getScope() !== "public") continue;
            if (room.isEmpty() || room.isExpired(now)) {
                await room.destroy();
                this.rooms.delete(roomId);
                removed++;
            }
        }
        return removed;
    }

    private async updateSettings(socket: Socket, data: unknown) {
        const parsed = SettingsSchema.safeParse(data ?? {});
        if (!parsed.success) return;
        if (await this.isRateLimited(socket, "geo:room:settings", 10, 10_000)) return;
        if (await this.isUnderMaintenance(socket)) return;
        const roomId = await this.getSocketRoom(socket.id);
        if (!roomId) return;
        const room = this.rooms.get(roomId);
        if (!room || !room.isHost(socket.id)) return;
        if (room.getState() !== "LOBBY") {
            socket.emit("geoguesser:error", {
                message: "Les réglages ne sont modifiables que dans le salon.",
            });
            return;
        }

        if (parsed.data.maxRounds !== undefined) room.setMaxRounds(parsed.data.maxRounds);
        if (parsed.data.timePerRound !== undefined) room.setTimePerRound(parsed.data.timePerRound);
        if (parsed.data.gameMode !== undefined) room.setGameMode(parsed.data.gameMode);
    }

    private async triggerNextRound(socket: Socket) {
        if (await this.isRateLimited(socket, "geo:game:next-round", 10, 10_000)) return;
        if (await this.isUnderMaintenance(socket)) return;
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
        if (parsed.data.roomId.toLowerCase().startsWith("public:")) {
            await this.joinPublicRoom(socket, parsed.data);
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
        if (await this.isRateLimited(socket, "geo:room:leave", 30, 10_000)) return;
        const roomId = await this.getSocketRoom(socket.id);
        if (!roomId) return;

        const room = this.rooms.get(roomId);
        if (room) {
            const guildId = room.guildId;
            await room.removePlayer(socket.id);
            socket.leave(roomId);
            await this.delSocketRoom(socket.id);

            const stillOpen = !room.isEmpty() && room.getPublicInfo(roomId).playerCount > 0;
            if (!stillOpen) {
                await room.destroy();
                this.rooms.delete(roomId);
            }
            if (guildId) {
                void Promise.resolve(redis.del(`${LOBBY_CACHE_PREFIX}${guildId}`)).catch(() => {});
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
        if (await this.isRateLimited(socket, "geo:game:start", 5, 10_000)) return;
        if (room.getState() !== "LOBBY") {
            socket.emit("geoguesser:error", {
                message: "La partie est déjà en cours.",
            });
            return;
        }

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
        await room.startGame();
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
            await room.handlePlayerDisconnect(socket.id, reason);
            await this.delSocketRoom(socket.id);
            if (guildId) {
                void Promise.resolve(redis.del(`${LOBBY_CACHE_PREFIX}${guildId}`)).catch(() => {});
            }

            const stillOpen = !room.isEmpty() && room.getPublicInfo(roomId).playerCount > 0;
            if (!stillOpen) {
                const timer = setTimeout(() => {
                    this.cleanupTimers.delete(timer);
                    const currentRoom = this.rooms.get(roomId);
                    if (
                        currentRoom
                        && (currentRoom.isEmpty() || currentRoom.getPublicInfo(roomId).playerCount === 0)
                    ) {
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
        const actor = this.resolveActor(socket);
        if (!actor) return;

        const roomId = await this.getSocketRoom(socket.id);
        if (!roomId) return;
        const room = this.rooms.get(roomId);
        if (!room) return;

        const state = room.getState();
        if (state !== "IN_PROGRESS" && state !== "RESULT") return;

        // Le mapId vient TOUJOURS de l'état serveur du salon, jamais du client.
        const mapId = room.getCurrentMapId();
        if (!mapId || !Number.isSafeInteger(mapId) || mapId <= 0) return;

        let limiter: { success: boolean };
        try {
            limiter = await rateLimit(
                `geo:report:${actor.actorId}`,
                actor.isGuest ? 1 : 5,
                60_000,
            );
        } catch {
            // Fail-closed : panne du limiteur = signalement refusé.
            return;
        }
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
                    metadata: { mapId, reportedBy: actor.actorId },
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
                            `**Signalé par :** \`${actor.actorId}\``,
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

    /** Libère les intervalles (blacklist + balayage public) et les minuteurs de nettoyage. */
    public destroy() {
        if (this.syncInterval) {
            clearInterval(this.syncInterval);
            this.syncInterval = null;
        }
        if (this.publicSweepInterval) {
            clearInterval(this.publicSweepInterval);
            this.publicSweepInterval = null;
        }
        for (const timer of this.cleanupTimers) clearTimeout(timer);
        this.cleanupTimers.clear();
        for (const room of this.rooms.values()) {
            void room.destroy();
        }
        this.rooms.clear();
    }
}
