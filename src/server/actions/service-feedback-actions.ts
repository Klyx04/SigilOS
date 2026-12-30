"use server";

import { auth } from "@/auth";
import { db } from "@/lib/prisma";
import { getUserContext, type ActionResponse } from "./user-actions";
import { createNotification } from "@/server/notifications/create";
import { sanitizeMentions } from "@/server/discord";
import { patchServiceMessage, postServiceMessage } from "@/server/discord-services";
import { resolveServiceRequestsChannelId } from "@/lib/service-discord";
import { serviceClassIconUrl } from "@/lib/services/service-embeds";
import { canSubmitFeedbackForRequest } from "@/lib/services/service-lifecycle";
import { rateLimit } from "@/lib/ratelimit";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ServiceCategory, NotificationType, NotificationCategory } from "@prisma/client";
import { logger } from "@/lib/logger";
import { sanitizeName } from "@/lib/security";
import { getAppBaseUrl } from "@/lib/utils";

const submitFeedbackSchema = z.object({
    serviceRequestId: z.string().min(1, "Demande de service requise").max(80),
    feedbackToken: z.string().min(1, "Jeton d'avis requis").max(200),
    rating: z.number().int().min(1).max(5),
    comment: z.string().max(280, "Commentaire limité à 280 caractères").optional().nullable(),
});

export type ServiceFeedbackWithProvider = {
    id: string;
    guildId: string;
    providerProfileId: string;
    clientUserId: string;
    clientName: string;
    clientAvatar: string | null;
    serviceListingId: string | null;
    serviceRequestId: string | null;
    serviceTitle: string;
    category: ServiceCategory;
    rating: number;
    comment: string | null;
    isModerated: boolean;
    createdAt: Date;
    providerProfile?: {
        id: string;
        pseudoDofus: string | null;
        discordNickname: string | null;
        classe: string | null;
        user: { name: string | null; image: string | null };
    };
};

export type ProviderRanking = {
    profileId: string;
    name: string;
    avatar: string | null;
    classe: string | null;
    averageRating: number;
    feedbackCount: number;
    latestFeedbackAt: Date;
};

/**
 * Soumet un avis **uniquement** pour une demande clôturée, avec le jeton one-time
 * émis à la clôture. Toutes les données (prestataire, titre, catégorie, annonce)
 * sont dérivées de la demande côté serveur — jamais du payload client.
 */
export async function submitServiceFeedback(
    guildId: string,
    rawInput: z.infer<typeof submitFeedbackSchema>
): Promise<ActionResponse<{ id: string }>> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember || !user.canViewServices || !user.id) {
        return { success: false, error: "Non autorisé" };
    }

    const parsed = submitFeedbackSchema.safeParse(rawInput);
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message || "Données invalides" };
    }

    const limited = await rateLimit(`service:feedback:${user.id}:${guildId}`, 5, 10 * 60_000);
    if (!limited.success) {
        return { success: false, error: "Trop d'avis envoyés — réessaie plus tard." };
    }

    const { serviceRequestId, feedbackToken, rating, comment } = parsed.data;

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, servicesRequestsChannelId: true, servicesNotifyChannelId: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };
        const requestsChannelId = resolveServiceRequestsChannelId({
            servicesRequestsChannelId: guildConfig.servicesRequestsChannelId,
            legacyNotifyChannelId: guildConfig.servicesNotifyChannelId,
        });

        const request = await db.serviceRequest.findFirst({
            where: {
                id: serviceRequestId,
                guildId: guildConfig.id,
                clientUserId: user.id,
                feedbackToken,
            },
            include: {
                feedback: { select: { id: true } },
                listing: { select: { id: true, title: true, category: true } },
                providerProfile: {
                    select: {
                        id: true,
                        userId: true,
                        pseudoDofus: true,
                        discordNickname: true,
                        classe: true,
                        user: { select: { id: true, name: true, image: true } },
                    },
                },
            },
        });
        if (!request) return { success: false, error: "Demande introuvable ou jeton d'avis invalide" };
        if (!canSubmitFeedbackForRequest(request.status)) {
            return { success: false, error: "Un avis ne peut être déposé qu'après la clôture de la prestation." };
        }
        if (request.feedback) return { success: false, error: "Un avis a déjà été soumis pour cette prestation" };
        if (request.providerProfile.userId === user.id) {
            return { success: false, error: "Tu ne peux pas t'évaluer toi-même !" };
        }

        const session = await auth();
        const clientName = user.name || session?.user?.name || "Client";
        const clientAvatar = session?.user?.image || null;

        const feedback = await db.$transaction(async (tx) => {
            // Jeton one-time : consommation conditionnelle (garde d'état dans le WHERE).
            const consumed = await tx.serviceRequest.updateMany({
                where: { id: request.id, guildId: guildConfig.id, status: "CLOSED", feedbackToken },
                data: { feedbackToken: null },
            });
            if (consumed.count === 0) throw new Error("FEEDBACK_TOKEN_USED");
            return tx.serviceFeedback.create({
                data: {
                    guildId: guildConfig.id,
                    providerProfileId: request.providerProfileId,
                    clientUserId: user.id!,
                    clientName,
                    clientAvatar,
                    serviceListingId: request.listingId,
                    serviceRequestId: request.id,
                    serviceTitle: sanitizeName(request.listing.title, 100) || request.listing.title,
                    category: request.listing.category,
                    rating,
                    comment: comment ? sanitizeName(comment, 280) : null,
                },
            });
        });

        await createNotification(
            request.providerProfile.userId,
            NotificationType.SERVICE_REPLY,
            "Nouvel avis reçu",
            `${clientName} vous a attribué la note de ${rating}/5 pour "${request.listing.title}".`,
            `/dashboard/${guildId}/services?tab=feedbacks`,
            guildId,
            NotificationCategory.SYSTEM
        ).catch(() => {});

        const providerName = request.providerProfile.pseudoDofus || request.providerProfile.discordNickname || request.providerProfile.user?.name || "Prestataire";
        const appUrl = getAppBaseUrl();
        const classIcon = serviceClassIconUrl(request.providerProfile.classe, appUrl);

        if (requestsChannelId) {
            if (request.discordMessageId) {
                try {
                    await patchServiceMessage(requestsChannelId, request.discordMessageId, {
                        content: `Avis client enregistré — ${sanitizeMentions(clientName)} a attribué ${rating}/5 à ${sanitizeMentions(providerName)}.`,
                        components: [],
                    });
                } catch (patchErr) {
                    logger.warn("[submitServiceFeedback] Discord patch failed", { error: patchErr });
                }
            }

            const reviewBody = {
                content: `Nouvel avis client pour ${sanitizeMentions(providerName)}`,
                embeds: [{
                    title: `Avis client — ${rating}/5`,
                    description: `${sanitizeMentions(clientName)} a laissé un avis sur la prestation de ${sanitizeMentions(providerName)} :`,
                    fields: [
                        { name: "Service", value: sanitizeMentions(request.listing.title), inline: true },
                        { name: "Note", value: `${rating}/5`, inline: true },
                        ...(comment ? [{ name: "Commentaire", value: `"${sanitizeMentions(comment)}"`, inline: false }] : []),
                    ],
                    color: 0xf59e0b,
                    footer: { text: "SigilOS • Livre d'or des Services" },
                    url: `${appUrl}/dashboard/${guildId}/services?tab=feedbacks`,
                    ...(classIcon ? { thumbnail: { url: classIcon } } : {}),
                }],
            };
            await postServiceMessage(requestsChannelId, reviewBody, `Avis — ${providerName}`)
                .catch((err) => logger.warn("[submitServiceFeedback] Discord broadcast failed", { error: err }));
        }

        revalidatePath(`/dashboard/${guildId}/services`);
        return { success: true, data: { id: feedback.id } };
    } catch (error) {
        if (error instanceof Error && error.message.includes("FEEDBACK_TOKEN_USED")) {
            return { success: false, error: "Un avis a déjà été soumis pour cette prestation" };
        }
        if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "P2002") {
            return { success: false, error: "Un avis a déjà été soumis pour cette prestation" };
        }
        logger.error("[submitServiceFeedback]", error);
        return { success: false, error: "Erreur lors de l'enregistrement de l'avis" };
    }
}

/**
 * Retrouve une demande par son jeton d'avis (deep-link/notification), sans dépendre
 * de la pagination des 100 dernières demandes de la page Services.
 */
export async function getServiceRequestForFeedback(
    guildId: string,
    token: string,
): Promise<ActionResponse<{
    id: string;
    listingId: string;
    listing: { title: string; category: ServiceCategory };
    providerName: string;
    feedbackToken: string;
}>> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices || !user.id) {
            return { success: false, error: "Accès refusé" };
        }
        const feedbackToken = typeof token === "string" ? token.trim() : "";
        if (!feedbackToken || feedbackToken.length > 200) return { success: false, error: "Jeton invalide" };

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const request = await db.serviceRequest.findFirst({
            where: {
                guildId: guildConfig.id,
                clientUserId: user.id,
                feedbackToken,
                status: "CLOSED",
                feedback: null,
            },
            include: {
                listing: { select: { title: true, category: true } },
                providerProfile: { select: { pseudoDofus: true, discordNickname: true, user: { select: { name: true } } } },
            },
        });
        if (!request) return { success: false, error: "Demande introuvable ou déjà évaluée" };

        return {
            success: true,
            data: {
                id: request.id,
                listingId: request.listingId,
                listing: request.listing,
                providerName: request.providerProfile.pseudoDofus || request.providerProfile.discordNickname || request.providerProfile.user?.name || "Prestataire",
                feedbackToken,
            },
        };
    } catch (error) {
        logger.error("[getServiceRequestForFeedback]", error);
        return { success: false, error: "Erreur interne" };
    }
}

export async function getServiceFeedbacks(
    guildId: string,
    providerProfileId?: string
): Promise<ActionResponse<ServiceFeedbackWithProvider[]>> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices) {
            return { success: false, error: "Accès refusé" };
        }
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const feedbacks = await db.serviceFeedback.findMany({
            where: {
                guildId: guildConfig.id,
                ...(providerProfileId ? { providerProfileId } : {}),
                ...(user.isAdmin ? {} : { isModerated: false }),
            },
            include: {
                providerProfile: {
                    select: {
                        id: true,
                        pseudoDofus: true,
                        discordNickname: true,
                        classe: true,
                        user: { select: { name: true, image: true } },
                    },
                },
            },
            orderBy: { createdAt: "desc" },
            take: 100,
        });

        return { success: true, data: feedbacks as any };
    } catch (error) {
        logger.error("[getServiceFeedbacks]", error);
        return { success: false, error: "Erreur lors du chargement des avis" };
    }
}

export async function getProviderRankings(guildId: string): Promise<ActionResponse<ProviderRanking[]>> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices) {
            return { success: false, error: "Accès refusé" };
        }
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const feedbacks = await db.serviceFeedback.findMany({
            where: {
                guildId: guildConfig.id,
                ...(user.isAdmin ? {} : { isModerated: false }),
            },
            include: {
                providerProfile: {
                    select: {
                        id: true,
                        pseudoDofus: true,
                        discordNickname: true,
                        classe: true,
                        user: { select: { name: true, image: true } },
                    },
                },
            },
        });

        const byProvider = new Map<string, {
            profileId: string;
            name: string;
            avatar: string | null;
            classe: string | null;
            ratings: number[];
            latestFeedbackAt: Date;
        }>();

        for (const fb of feedbacks) {
            const pId = fb.providerProfileId;
            const current = byProvider.get(pId) || {
                profileId: pId,
                name: fb.providerProfile?.pseudoDofus || fb.providerProfile?.discordNickname || fb.providerProfile?.user?.name || "Prestataire",
                avatar: fb.providerProfile?.user?.image || null,
                classe: fb.providerProfile?.classe || null,
                ratings: [],
                latestFeedbackAt: fb.createdAt,
            };

            current.ratings.push(fb.rating);
            if (fb.createdAt > current.latestFeedbackAt) {
                current.latestFeedbackAt = fb.createdAt;
            }
            byProvider.set(pId, current);
        }

        const rankings: ProviderRanking[] = Array.from(byProvider.values()).map((p) => {
            const sum = p.ratings.reduce((acc, r) => acc + r, 0);
            const averageRating = Math.round((sum / p.ratings.length) * 10) / 10;
            return {
                profileId: p.profileId,
                name: p.name,
                avatar: p.avatar,
                classe: p.classe,
                averageRating,
                feedbackCount: p.ratings.length,
                latestFeedbackAt: p.latestFeedbackAt,
            };
        }).sort((a, b) => {
            if (b.feedbackCount !== a.feedbackCount) return b.feedbackCount - a.feedbackCount;
            return b.averageRating - a.averageRating;
        });

        return { success: true, data: rankings };
    } catch (error) {
        logger.error("[getProviderRankings]", error);
        return { success: false, error: "Erreur lors du calcul du classement" };
    }
}
