'use server';

import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { auth } from "@/auth";
import { getUserContext } from "./user-actions";
import { revalidatePath } from "next/cache";
import { redis } from "@/lib/redis";
import { z } from "zod";

const LOBBY_CACHE_TTL = 5;
const LOBBY_CACHE_PREFIX = "lobby:guild:v2:";
/** Au-delà, un salon resté en LOBBY sans activité est un fantôme (onglet fermé, crash). */
const LOBBY_GHOST_TTL_MS = 2 * 60 * 60 * 1000;
const IN_PROGRESS_GHOST_TTL_MS = 24 * 60 * 60 * 1000;

const guildIdSchema = z.string().trim().min(1).max(80);
const sessionIdSchema = z.string().trim().min(3).max(80);
const roundsSchema = z.number().int().min(1).max(20);
const roundTimeSchema = z.number().int().min(10).max(120);

const getClient = () => ((db as any).geoguesserSession ? db : null) as any;

interface SafeSession {
    id: string;
    guildId: string;
    hostId: string;
    hostName: string;
    status: string;
    maxRounds: number;
    timePerRound: number;
    createdAt: string;
    participants: Array<{ userId: string; userName: string; userAvatar: string | null }>;
}

/** Projection publique : jamais `targetMapIds`, `guesses`, scores ou ids internes. */
function toSafeSession(room: any): SafeSession {
    return {
        id: String(room.id),
        guildId: String(room.guildId),
        hostId: String(room.hostId),
        hostName: String(room.hostName ?? "Hôte"),
        status: String(room.status ?? "LOBBY"),
        maxRounds: Number(room.maxRounds) || 5,
        timePerRound: Number(room.timePerRound) || 30,
        createdAt: room.createdAt instanceof Date ? room.createdAt.toISOString() : String(room.createdAt ?? ""),
        participants: (Array.isArray(room.participants) ? room.participants : []).map((p: any) => ({
            userId: String(p.userId),
            userName: String(p.userName ?? "Joueur"),
            userAvatar: p.userAvatar ?? null,
        })),
    };
}

async function requireMember(guildDiscordId: string) {
    const session = await auth();
    if (!session?.user?.id) return { ok: false as const, error: "Unauthorized", userId: null as string | null, name: null as string | null, image: null as string | null };
    const ctx = await getUserContext(guildDiscordId);
    if (!ctx.isAuthenticated || !ctx.isMember) {
        return { ok: false as const, error: "Not a member", userId: null, name: null, image: null };
    }
    return {
        ok: true as const,
        error: null,
        userId: session.user.id,
        name: ctx.name || "Joueur",
        image: ctx.image ?? null,
    };
}

export async function createGeoguesserSession(guildId: string, maxRounds: number = 5, timePerRound: number = 30) {
    const guildParsed = guildIdSchema.safeParse(guildId);
    if (!guildParsed.success) return { success: false, error: "Guilde invalide" };
    const roundsParsed = roundsSchema.safeParse(maxRounds);
    const timeParsed = roundTimeSchema.safeParse(timePerRound);
    if (!roundsParsed.success || !timeParsed.success) {
        return { success: false, error: "Paramètres de partie invalides" };
    }

    const member = await requireMember(guildParsed.data);
    if (!member.ok || !member.userId) return { success: false, error: member.error };

    try {
        const client = getClient();
        if (!client) return { success: false, error: "Database client not ready" };

        // Un seul salon actif par hôte dans la guilde (évite les salons fantômes).
        await client.geoguesserSession.deleteMany({
            where: { guildId: guildParsed.data, hostId: member.userId },
        });

        const room = await client.geoguesserSession.create({
            data: {
                guildId: guildParsed.data,
                hostId: member.userId,
                hostName: member.name || "Hôte",
                maxRounds: roundsParsed.data,
                timePerRound: timeParsed.data,
                status: "LOBBY",
                participants: {
                    create: {
                        userId: member.userId,
                        userName: member.name || "Joueur",
                        userAvatar: member.image,
                    },
                },
            },
            include: { participants: true },
        });

        await redis.del(`${LOBBY_CACHE_PREFIX}${guildParsed.data}`);
        revalidatePath(`/dashboard/${guildParsed.data}/mini-jeux`);
        return { success: true, data: toSafeSession(room) };
    } catch (error) {
        logger.error("[SigilGuesser] création salon échouée", { error });
        return { success: false, error: "Erreur de base de données" };
    }
}

export async function getActiveGeoguesserSessions(guildId: string): Promise<SafeSession[]> {
    const guildParsed = guildIdSchema.safeParse(guildId);
    if (!guildParsed.success) return [];

    const member = await requireMember(guildParsed.data);
    if (!member.ok) return [];

    const cacheKey = `${LOBBY_CACHE_PREFIX}${guildParsed.data}`;

    if (redis.status === "ready") {
        try {
            const cached = await redis.get(cacheKey);
            if (cached) {
                const parsed = JSON.parse(cached);
                if (Array.isArray(parsed)) {
                    // Re-projection systématique + seuls les salons LOBBY sont listés
                    // (un ancien cache IN_PROGRESS ne peut pas fuiter ni rester affiché).
                    return parsed
                        .filter((entry: any) => entry?.status === "LOBBY")
                        .map((entry: any) => toSafeSession(entry));
                }
            }
        } catch (e) {
            logger.error("[Redis] Cache read error:", e);
        }
    }

    try {
        const client = getClient();
        if (!client) return [];

        const now = Date.now();
        const lobbyCutoff = new Date(now - LOBBY_GHOST_TTL_MS);
        const inProgressCutoff = new Date(now - IN_PROGRESS_GHOST_TTL_MS);

        // Purge des salons fantômes : LOBBY trop anciens et IN_PROGRESS oubliés.
        if (typeof client.geoguesserSession.deleteMany === "function") {
            try {
                await client.geoguesserSession.deleteMany({
                    where: {
                        guildId: guildParsed.data,
                        OR: [
                            { status: "LOBBY", createdAt: { lt: lobbyCutoff } },
                            { status: "IN_PROGRESS", createdAt: { lt: inProgressCutoff } },
                        ],
                    },
                });
            } catch (e) {
                logger.warn("[SigilGuesser] purge des salons fantômes échouée", { error: e });
            }
        }

        const sessions = await client.geoguesserSession.findMany({
            where: {
                guildId: guildParsed.data,
                status: "LOBBY",
                createdAt: { gte: lobbyCutoff },
            },
            select: {
                id: true,
                guildId: true,
                hostId: true,
                hostName: true,
                status: true,
                maxRounds: true,
                timePerRound: true,
                createdAt: true,
                participants: {
                    select: { userId: true, userName: true, userAvatar: true },
                },
            },
            orderBy: { createdAt: "desc" },
        });

        const safe = sessions.map(toSafeSession);
        if (redis.status === "ready") {
            try {
                await redis.set(cacheKey, JSON.stringify(safe), "EX", LOBBY_CACHE_TTL);
            } catch (e) {
                logger.error("[Redis] Cache write error:", e);
            }
        }
        return safe;
    } catch (error) {
        logger.error("[SigilGuesser] lecture des salons échouée", { error });
        return [];
    }
}

export async function joinGeoguesserSession(sessionId: string, isSpectator: boolean = false) {
    const idParsed = sessionIdSchema.safeParse(sessionId);
    if (!idParsed.success) return { success: false, error: "Salon invalide" };

    const sessionToken = await auth();
    if (!sessionToken?.user?.id) return { success: false, error: "Unauthorized" };

    try {
        const client = getClient();
        if (!client) return { success: false, error: "Database client not ready" };

        const room = await client.geoguesserSession.findUnique({
            where: { id: idParsed.data },
            include: { participants: true },
        });
        if (!room) return { success: false, error: "Salon introuvable" };

        // L'appartenance à la guilde du salon est obligatoire, y compris en spectateur.
        const ctx = await getUserContext(room.guildId);
        if (!ctx.isAuthenticated || !ctx.isMember) return { success: false, error: "Not a member" };

        const isAlreadyIn = room.participants.some((p: any) => p.userId === sessionToken.user!.id);
        if (isSpectator && isAlreadyIn) return { success: true };

        if (room.status !== "LOBBY" && !isAlreadyIn && !isSpectator) {
            return { success: false, error: "La partie a déjà commencé" };
        }

        if (!isAlreadyIn) {
            const activeParticipants = room.participants.filter((p: any) => !p.isSpectator);
            if (!isSpectator && activeParticipants.length >= 8) {
                return { success: false, error: "Le salon est complet (8 joueurs max)." };
            }
            if (!isSpectator) {
                await client.geoguesserSessionPlayer.create({
                    data: {
                        sessionId: idParsed.data,
                        userId: sessionToken.user.id,
                        userName: ctx.name || "Joueur",
                        userAvatar: sessionToken.user.image ?? null,
                    },
                });
            }

            if (room.hostId !== sessionToken.user.id && !isSpectator && (client as any).notification) {
                try {
                    const guildConfig = await client.guildConfig.findUnique({
                        where: { discordGuildId: room.guildId },
                        select: { id: true },
                    });
                    if (!guildConfig?.id) {
                        logger.warn("[SigilGuesser] annonce non écrite : guilde non résolue", {
                            discordGuildId: room.guildId,
                        });
                    } else {
                        await (client as any).notification.create({
                            data: {
                                userId: room.hostId,
                                guildId: guildConfig.id,
                                title: "SigilGuesser",
                                message: `${ctx.name} a rejoint votre salon !`,
                                type: "SYSTEM_INFO",
                                category: "SYSTEM",
                                link: `/dashboard/${room.guildId}/mini-jeux`,
                            },
                        });
                    }
                } catch (e) {
                    logger.error("Failed to send notification:", e);
                }
            }
        }

        await redis.del(`${LOBBY_CACHE_PREFIX}${room.guildId}`);
        return { success: true };
    } catch (error) {
        logger.error("[SigilGuesser] jointure salon échouée", { error });
        return { success: false, error: "Erreur de base de données" };
    }
}

export async function leaveGeoguesserSession(sessionId: string) {
    const idParsed = sessionIdSchema.safeParse(sessionId);
    if (!idParsed.success) return { success: false, error: "Salon invalide" };

    const sessionToken = await auth();
    if (!sessionToken?.user?.id) return { success: false, error: "Unauthorized" };

    try {
        const client = getClient();
        if (!client) return { success: false, error: "Database client not ready" };

        const room = await client.geoguesserSession.findUnique({
            where: { id: idParsed.data },
            select: { id: true, guildId: true, hostId: true },
        });
        if (!room) return { success: false, error: "Salon introuvable" };

        const ctx = await getUserContext(room.guildId);
        if (!ctx.isAuthenticated || !ctx.isMember) return { success: false, error: "Not a member" };

        if (room.hostId === sessionToken.user.id) {
            await client.geoguesserSession.delete({ where: { id: idParsed.data } });
        } else {
            await client.geoguesserSessionPlayer.deleteMany({
                where: { sessionId: idParsed.data, userId: sessionToken.user.id },
            });
        }

        await redis.del(`${LOBBY_CACHE_PREFIX}${room.guildId}`);
        return { success: true };
    } catch (error) {
        logger.error("[SigilGuesser] sortie salon échouée", { error });
        return { success: false, error: "Erreur de base de données" };
    }
}
