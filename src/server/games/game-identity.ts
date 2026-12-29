import type { Socket } from "socket.io";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";

const guildIdSchema = z.string().trim().min(1).max(80);

export interface GameIdentity {
    userId: string;
    guildId: string;
    userName: string;
    userAvatar?: string;
}

/**
 * Identité de jeu **résolue côté serveur** à partir de la session WebSocket
 * authentifiée (`socket.data.userId`, posée par le middleware `getToken`) et du
 * profil ACTIVE de la guilde. Aucun champ d'identité envoyé par le client
 * (pseudo, avatar, userId, guildId de room) n'est utilisé.
 */
export async function resolveGameIdentity(socket: Socket, requestedGuildId: unknown): Promise<GameIdentity | null> {
    const parsedGuild = guildIdSchema.safeParse(requestedGuildId);
    if (!parsedGuild.success) return null;

    const userId = typeof socket.data?.userId === "string" ? socket.data.userId : null;
    if (!userId) return null; // fail-closed : session WS obligatoire

    const guildId = parsedGuild.data;
    try {
        const profile = await db.userProfile.findFirst({
            where: {
                status: "ACTIVE",
                userId,
                guild: { discordGuildId: guildId },
            },
            select: {
                pseudoDofus: true,
                discordNickname: true,
                user: { select: { name: true, image: true } },
            },
        });
        if (!profile) return null;

        return {
            userId,
            guildId,
            userName: profile.pseudoDofus || profile.discordNickname || profile.user?.name || "Membre",
            userAvatar: profile.user?.image ?? undefined,
        };
    } catch (error) {
        logger.warn("[Games] Résolution identité impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return null;
    }
}
