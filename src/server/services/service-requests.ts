/**
 * Cœur serveur **interne** du workflow Services (hors `"use server"`).
 *
 * Pourquoi un module séparé : les actions Next appelables depuis le navigateur ne doivent
 * JAMAIS accepter une identité en paramètre (`actorUserId`, `providerUserId`, etc.).
 * Les routes Discord (interaction vérifiée côté serveur) appellent ces fonctions avec
 * l'identité résolue depuis le compte Discord, les actions web avec la session.
 */
import { randomUUID } from "node:crypto";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { redis } from "@/lib/redis";
import { sanitizeMentions } from "@/server/discord";
import { deleteServiceMessage, patchServiceMessage, postServiceThreadMessage } from "@/server/discord-services";
import { resolveServiceRequestsChannelId } from "@/lib/service-discord";
import { serviceClassIconUrl, serviceRenderSpriteUrl } from "@/lib/services/service-embeds";
import {
    canCancelServiceRequest,
    canClientReplyToRequest,
    canCloseServiceRequest,
    canProviderReplyToRequest,
    nextStatusAfterProviderReply,
} from "@/lib/services/service-lifecycle";
import { NotificationCategory, NotificationType, ServiceRequestStatus } from "@prisma/client";
import { getAppBaseUrl } from "@/lib/utils";
import { revalidatePath } from "next/cache";
import { logServiceActivity } from "@/server/service-activity-log";
import type { ActionResponse } from "@/server/actions/user-actions";
import { z } from "zod";

export const serviceReplySchema = z.object({
    replyMessage: z
        .string()
        .trim()
        .min(1, "Le message ne peut pas être vide")
        .max(500, "Le message doit faire au maximum 500 caractères"),
});

export type ServiceReplyInput = z.infer<typeof serviceReplySchema>;

const SERVICE_THREAD_MAX_MSG = 10;
const SERVICE_THREAD_TTL_SEC = 14 * 24 * 60 * 60;

function serviceThreadKey(requestId: string, actorUserId: string): string {
    return `svc:thread:${requestId}:${actorUserId}`;
}

async function getGuildConfig(discordGuildId: string) {
    return db.guildConfig.findUnique({
        where: { discordGuildId },
        select: {
            id: true,
            discordGuildId: true,
            servicesRequestsChannelId: true,
            servicesNotifyChannelId: true,
        },
    });
}

/**
 * Réponse dans une demande de service (passeur ↔ client).
 * L'acteur est **toujours** fourni par un contexte vérifié (session web ou interaction Discord).
 */
export async function sendServiceReplyInternal(params: {
    guildId: string;
    listingId: string;
    replyMessage: string;
    actorUserId: string;
    toUserId: string;
}): Promise<ActionResponse> {
    try {
        const { guildId, listingId, actorUserId, toUserId } = params;
        if (!actorUserId || !toUserId) return { success: false, error: "Destinataire manquant" };
        if (actorUserId === toUserId) return { success: false, error: "Vous ne pouvez pas vous répondre à vous-même" };

        const parsed = serviceReplySchema.safeParse({ replyMessage: params.replyMessage });
        if (!parsed.success) {
            return { success: false, error: parsed.error.issues[0]?.message || "Message invalide" };
        }
        const message = parsed.data.replyMessage;

        const guildConfig = await getGuildConfig(guildId);
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };
        const requestsChannelId = resolveServiceRequestsChannelId({
            servicesRequestsChannelId: guildConfig.servicesRequestsChannelId,
            legacyNotifyChannelId: guildConfig.servicesNotifyChannelId,
        });

        const listing = await db.serviceListing.findFirst({
            where: { id: listingId, guildId: guildConfig.id },
            include: {
                profile: {
                    select: {
                        id: true,
                        userId: true,
                        classe: true,
                        pseudoDofus: true,
                        discordNickname: true,
                        user: { select: { name: true, image: true } },
                    },
                },
            },
        });
        if (!listing) return { success: false, error: "Annonce introuvable" };

        const providerUserId = listing.profile.userId;
        const providerProfileId = listing.profile.id;

        // L'acteur doit être membre de cette guilde (profil dans la guilde).
        const actorProfile = await db.userProfile.findFirst({
            where: { userId: actorUserId, guildId: guildConfig.id },
            select: { id: true, pseudoDofus: true, discordNickname: true, user: { select: { name: true } } },
        });
        if (!actorProfile) return { success: false, error: "Accès refusé" };

        const isProvider = actorUserId === providerUserId;

        // La demande doit exister entre ces deux personnes pour cette annonce (aucun tiers).
        const request = await db.serviceRequest.findFirst({
            where: isProvider
                ? {
                    guildId: guildConfig.id,
                    listingId,
                    providerProfileId,
                    providerUserId,
                    clientUserId: toUserId,
                    status: { in: ["PENDING", "REPLIED"] },
                }
                : {
                    guildId: guildConfig.id,
                    listingId,
                    providerProfileId,
                    providerUserId: toUserId,
                    clientUserId: actorUserId,
                    status: { in: ["PENDING", "REPLIED"] },
                },
            orderBy: { createdAt: "desc" },
            select: { id: true, status: true, discordMessageId: true, clientUserId: true, clientProfileId: true },
        });
        if (!request) {
            return { success: false, error: "Aucune demande de service correspondante" };
        }
        if (isProvider ? !canProviderReplyToRequest(request.status) : !canClientReplyToRequest(request.status)) {
            return { success: false, error: "Cette demande n'accepte plus de réponse" };
        }

        // Anti-spam par demande + acteur (TTL 14 j) — fail-closed si Redis indisponible.
        try {
            const threadKey = serviceThreadKey(request.id, actorUserId);
            const current = await redis.incr(threadKey);
            if (current === 1) await redis.expire(threadKey, SERVICE_THREAD_TTL_SEC);
            if (current > SERVICE_THREAD_MAX_MSG) {
                return {
                    success: false,
                    error: "Vous avez atteint le nombre maximal de messages pour cette conversation. Continuez en DM Discord pour finaliser l'échange.",
                };
            }
        } catch (spamErr) {
            logger.warn("[Services] anti-spam reply check failed (Redis down) — refus", { err: spamErr });
            return { success: false, error: "Service temporairement indisponible — réessaie dans un instant." };
        }

        // Première réponse du passeur : PENDING → REPLIED (garde d'état dans le WHERE).
        if (isProvider && request.status === "PENDING") {
            const nextStatus = nextStatusAfterProviderReply(request.status);
            if (!nextStatus) return { success: false, error: "Cette demande n'accepte plus de réponse" };
            const transition = await db.serviceRequest.updateMany({
                where: { id: request.id, status: "PENDING" },
                data: { status: nextStatus as ServiceRequestStatus },
            });
            if (transition.count === 0) {
                return { success: false, error: "Cette demande a changé d'état — recharge la page." };
            }
        }

        const recipientUserId = isProvider ? request.clientUserId : providerUserId;
        const senderLabel = actorProfile.pseudoDofus || actorProfile.discordNickname || actorProfile.user?.name || (isProvider ? "Passeur" : "Client");
        const title = `Réponse de ${senderLabel} — ${listing.title}`;

        // Notification dashboard
        try {
            await db.notification.create({
                data: {
                    userId: recipientUserId,
                    guildId: guildConfig.id,
                    title,
                    message: `${senderLabel} : "${message}"`,
                    type: NotificationType.SERVICE_REPLY,
                    category: NotificationCategory.SYSTEM,
                    // Le destinataire répond à l'expéditeur (donc `replyTo` = acteur, pas lui-même).
                    link: `/dashboard/${guildId}/services?tab=demandes&replyTo=${actorUserId}&listingId=${listing.id}`,
                },
            });
        } catch (notifErr) {
            logger.error("[Services] reply dashboard notification failed", { err: notifErr });
        }

        // Discord : dans le fil de la demande (forum) ou le salon de demandes.
        if (process.env.DISCORD_BOT_TOKEN && requestsChannelId) {
            const recipient = await db.userProfile.findFirst({
                where: { userId: recipientUserId, guildId: guildConfig.id },
                select: { user: { select: { name: true } } },
            });
            const account = await db.account.findFirst({
                where: { userId: recipientUserId, provider: "discord" },
                select: { providerAccountId: true },
            });
            const recipientLabel = recipient?.user?.name || "Membre";
            const recipientMention = account?.providerAccountId ? `<@${account.providerAccountId}>` : sanitizeMentions(recipientLabel);
            const appUrl = getAppBaseUrl();
            const classIcon = serviceClassIconUrl(listing.profile.classe, appUrl);
            const sprite = serviceRenderSpriteUrl(listing.profile.classe, appUrl);

            const embed = {
                title: sanitizeMentions(title),
                description: sanitizeMentions(message),
                color: 0x06b6d4,
                timestamp: new Date().toISOString(),
                footer: { text: `${sanitizeMentions(senderLabel)} • SigilOS Services` },
                ...(classIcon ? { thumbnail: { url: classIcon } } : {}),
                ...(sprite ? { image: { url: sprite } } : {}),
            };
            const replyTarget = await postServiceThreadMessage(
                requestsChannelId,
                request.discordMessageId,
                {
                    content: `${recipientMention}, ${sanitizeMentions(senderLabel)} a répondu à ta demande pour **${sanitizeMentions(listing.title)}** :`,
                    embeds: [embed],
                },
                listing.title,
            );
            if (!replyTarget) logger.warn("[Services] réponse non publiée sur Discord", { listingId: listing.id });
        }

        try {
            if (isProvider) {
                await logServiceActivity({
                    guildId: guildConfig.id,
                    actorId: actorProfile.id,
                    module: "SERVICE",
                    action: "STATUS_CHANGE",
                    entityId: listingId,
                    summary: `Réponse envoyée au client pour "${listing.title}"`,
                    details: JSON.stringify({ requestId: request.id })
                });
            }
        } catch (logErr) {
            logger.warn("[Services] reply activity log failed", { err: logErr });
        }

        return { success: true };
    } catch (error) {
        logger.error("[Services] sendServiceReplyInternal failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

export async function closeServiceRequestInternal(params: {
    guildId: string;
    requestId: string;
    actorUserId: string;
    isAdmin?: boolean;
}): Promise<ActionResponse<{ feedbackToken: string }>> {
    try {
        const guildConfig = await getGuildConfig(params.guildId);
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };
        const requestsChannelId = resolveServiceRequestsChannelId({
            servicesRequestsChannelId: guildConfig.servicesRequestsChannelId,
            legacyNotifyChannelId: guildConfig.servicesNotifyChannelId,
        });

        const actorProfile = await db.userProfile.findFirst({
            where: { userId: params.actorUserId, guildId: guildConfig.id },
            select: { id: true },
        });
        if (!actorProfile) return { success: false, error: "Accès refusé" };

        const request = await db.serviceRequest.findFirst({
            where: { id: params.requestId, guildId: guildConfig.id },
            include: {
                listing: { select: { title: true, category: true } },
                clientProfile: { select: { userId: true } },
                providerProfile: { select: { userId: true, pseudoDofus: true, discordNickname: true, classe: true } },
            },
        });
        if (!request) return { success: false, error: "Demande introuvable" };

        const isProvider = request.providerUserId === params.actorUserId;
        if (!isProvider && !params.isAdmin) {
            return { success: false, error: "Seul le prestataire peut clôturer cette demande" };
        }
        if (request.status === "CLOSED") return { success: false, error: "Cette demande est déjà clôturée" };
        if (!canCloseServiceRequest(request.status)) return { success: false, error: "Cette demande ne peut plus être clôturée" };

        const feedbackToken = randomUUID();
        const closed = await db.serviceRequest.updateMany({
            where: { id: request.id, guildId: guildConfig.id, status: { in: ["PENDING", "REPLIED"] } },
            data: { status: ServiceRequestStatus.CLOSED, closedAt: new Date(), feedbackToken },
        });
        if (closed.count === 0) return { success: false, error: "Cette demande a déjà changé d'état" };

        const providerName = request.providerProfile.pseudoDofus || request.providerProfile.discordNickname || "Prestataire";
        const appUrl = getAppBaseUrl();
        const feedbackUrl = `${appUrl}/dashboard/${params.guildId}/services?feedback=${feedbackToken}`;

        await db.notification.create({
            data: {
                userId: request.clientProfile.userId,
                guildId: guildConfig.id,
                title: "Service terminé — Laissez un avis",
                message: `${providerName} a clôturé votre demande pour "${request.listing.title}". Prenez 30 secondes pour laisser un avis.`,
                type: NotificationType.SERVICE_REPLY,
                category: NotificationCategory.SYSTEM,
                link: feedbackUrl,
            },
        }).catch(() => {});

        if (request.discordMessageId && requestsChannelId) {
            try {
                const clientAccount = await db.account.findFirst({
                    where: { userId: request.clientUserId, provider: "discord" },
                    select: { providerAccountId: true },
                });
                const clientMention = clientAccount?.providerAccountId
                    ? `<@${clientAccount.providerAccountId}>`
                    : sanitizeMentions(request.clientName);
                await patchServiceMessage(requestsChannelId, request.discordMessageId, {
                    content: `Demande clôturée — ${sanitizeMentions(providerName)} a terminé le service. ${clientMention}, tu peux laisser un avis : ${feedbackUrl}`,
                    components: [{
                        type: 1,
                        components: [
                            { type: 2, style: 5, label: "Laisser un avis", url: feedbackUrl },
                        ],
                    }],
                });
            } catch (editErr) {
                logger.warn("[Services] close Discord edit failed", { error: String(editErr) });
            }
        }
        revalidatePath(`/dashboard/${params.guildId}/services`);

        return { success: true, data: { feedbackToken } };
    } catch (error) {
        logger.error("[Services] closeServiceRequestInternal failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

export async function cancelServiceRequestInternal(params: {
    guildId: string;
    requestId: string;
    actorUserId: string;
    isAdmin?: boolean;
}): Promise<ActionResponse> {
    try {
        const guildConfig = await getGuildConfig(params.guildId);
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };
        const requestsChannelId = resolveServiceRequestsChannelId({
            servicesRequestsChannelId: guildConfig.servicesRequestsChannelId,
            legacyNotifyChannelId: guildConfig.servicesNotifyChannelId,
        });

        const actorProfile = await db.userProfile.findFirst({
            where: { userId: params.actorUserId, guildId: guildConfig.id },
            select: { id: true },
        });
        if (!actorProfile) return { success: false, error: "Accès refusé" };

        const request = await db.serviceRequest.findFirst({
            where: { id: params.requestId, guildId: guildConfig.id },
            select: {
                id: true,
                clientUserId: true,
                clientProfileId: true,
                providerUserId: true,
                discordMessageId: true,
                status: true,
                listing: { select: { title: true } },
            },
        });
        if (!request) return { success: false, error: "Demande introuvable" };

        const isClient = request.clientUserId === params.actorUserId;
        if (!isClient && !params.isAdmin) {
            return { success: false, error: "Seul le demandeur ou un administrateur peut annuler cette demande" };
        }
        if (!canCancelServiceRequest(request.status)) {
            return { success: false, error: "Cette demande ne peut plus être annulée" };
        }

        // Annulation = changement d'état conditionnel (jamais suppression brute).
        const cancelled = await db.serviceRequest.updateMany({
            where: { id: request.id, guildId: guildConfig.id, status: { in: ["PENDING", "REPLIED"] } },
            data: { status: ServiceRequestStatus.CANCELLED, closedAt: new Date() },
        });
        if (cancelled.count === 0) return { success: false, error: "Cette demande a déjà changé d'état" };

        if (request.discordMessageId && requestsChannelId) {
            try {
                await deleteServiceMessage(requestsChannelId, request.discordMessageId);
            } catch (delErr) {
                logger.warn("[Services] cancel Discord delete error", { err: String(delErr) });
            }
        }
        revalidatePath(`/dashboard/${params.guildId}/services`);

        if (params.isAdmin) {
            await logServiceActivity({
                guildId: guildConfig.id,
                actorId: actorProfile.id,
                module: "SERVICE",
                action: "CANCELLED",
                entityId: request.id,
                summary: "Demande de service annulée par un administrateur",
            }).catch(() => undefined);
        }

        return { success: true };
    } catch (error) {
        logger.error("[Services] cancelServiceRequestInternal failed", { err: error });
        return { success: false, error: "Erreur interne lors de l'annulation" };
    }
}
