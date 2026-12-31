"use server";

/**
 * Réglages staff des mini-jeux — salon Discord de notification des salons Skull King.
 *
 * 🔒 Auth + RBAC fail-closed (`requireGuildConfigAccess`) avant toute lecture ou
 * écriture, Zod borné (snowflake), rate limit Redis sur la mutation, et le salon
 * choisi doit appartenir à la guilde (`validateChannelBelongsToGuild`).
 * Aucun secret n'est manipulé ici.
 */

import { auth } from "@/auth";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const SNOWFLAKE = /^\d{17,20}$/;

const GuildIdSchema = z.string().trim().min(1).max(64);

const ChannelIdSchema = z.preprocess(
    (value) => {
        if (typeof value !== "string") return value;
        const trimmed = value.trim();
        return trimmed.length === 0 ? null : trimmed;
    },
    z.string().regex(SNOWFLAKE, "Identifiant de salon Discord invalide.").nullable(),
);

const SaveInputSchema = z.object({
    guildId: GuildIdSchema,
    channelId: ChannelIdSchema,
});

function logError(message: string, error: unknown) {
    logger.error(message, {
        error: error instanceof Error ? error.message : String(error),
    });
}

export async function getMiniGameNotifySettings(guildId: string) {
    const session = await auth();
    if (!session?.user?.id) return { success: false as const, error: "Non connecté." };

    const parsedGuild = GuildIdSchema.safeParse(guildId);
    if (!parsedGuild.success) return { success: false as const, error: "Identifiant de guilde invalide." };
    const safeGuildId = parsedGuild.data;

    const { requireGuildConfigAccess } = await import("@/server/guards");
    const guard = await requireGuildConfigAccess(safeGuildId);
    if (!guard.isAuthorized) {
        return { success: false as const, error: guard.error || "Accès refusé." };
    }

    try {
        const config = await db.guildConfig.findUnique({
            where: { discordGuildId: safeGuildId },
            select: { skullKingNotifyChannelId: true },
        });
        return {
            success: true as const,
            data: {
                skullKingNotifyChannelId: config?.skullKingNotifyChannelId ?? null,
            },
        };
    } catch (error) {
        logError("[mini-jeux] lecture du salon de notification échouée", error);
        return { success: false as const, error: "Erreur serveur" };
    }
}

export async function saveMiniGameNotifySettings(
    guildId: string,
    channelId: string | null,
): Promise<{ success: boolean; error?: string }> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non connecté." };

    const { requireGuildConfigAccess } = await import("@/server/guards");
    const guard = await requireGuildConfigAccess(guildId);
    if (!guard.isAuthorized) return { success: false, error: guard.error || "Accès refusé." };

    const parsed = SaveInputSchema.safeParse({ guildId, channelId });
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? "Réglage invalide." };
    }
    const safeGuildId = parsed.data.guildId;
    const safeChannelId = parsed.data.channelId;

    const limited = await rateLimit(`minigames-settings-save:${session.user.id}`, 10, 60_000);
    if (!limited.success) {
        return { success: false, error: "Trop de tentatives. Réessaie dans une minute." };
    }

    if (safeChannelId) {
        const { validateChannelBelongsToGuild } = await import("@/server/discord");
        const belongs = await validateChannelBelongsToGuild(safeChannelId, safeGuildId);
        if (!belongs) {
            return {
                success: false,
                error: "Le salon sélectionné n'appartient pas à ce serveur Discord.",
            };
        }
    }

    try {
        const updated = await db.guildConfig.updateMany({
            where: { discordGuildId: safeGuildId },
            data: { skullKingNotifyChannelId: safeChannelId },
        });
        if (updated.count !== 1) {
            return { success: false, error: "Guilde introuvable." };
        }

        revalidatePath(`/dashboard/${safeGuildId}/admin/settings`);
        return { success: true };
    } catch (error) {
        logError("[mini-jeux] enregistrement du salon de notification échoué", error);
        return { success: false, error: "Erreur serveur" };
    }
}
