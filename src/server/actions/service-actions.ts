"use server";

import { db } from "@/lib/prisma";
import { getUserContext, type ActionResponse } from "./user-actions";
import { logServiceActivity } from "@/server/service-activity-log";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ServiceCategory, ServiceStatus, NotificationType, NotificationCategory, ServiceRequestStatus, Prisma } from "@prisma/client";
import { validateChannelBelongsToGuild, fetchChannel, sanitizeMentions, lockThread } from "@/server/discord";
import { deleteServiceMessage, patchServiceMessage, postServiceMessage } from "@/server/discord-services";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { isForumOnlyChannelType, resolveServiceRequestsChannelId } from "@/lib/service-discord";
import {
    normalizeServiceForumTags,
    resolveServiceForumTags,
    restrictServiceForumTags,
    type ServiceForumTagMap,
} from "@/lib/services/forum-tags";
import { getListingContactOptions, resolveContactOptionsForSubmit } from "@/lib/services/contact-options";
import {
    absoluteServiceAssetUrl,
    buildServiceListingFields,
    cleanServiceListingTitle,
    serviceAchievementEmoji,
    serviceCategoryEmoji,
    serviceClassIconUrl,
    serviceOcrePackEmojis,
} from "@/lib/services/service-embeds";
import { serviceCategoryIconPath } from "@/lib/services/service-icons";
import { loadEmojiResolver } from "@/server/discord-app-emojis";
import {
    cancelServiceRequestInternal,
    closeServiceRequestInternal,
    sendServiceReplyInternal,
} from "@/server/services/service-requests";

// ---------------------------------------------------------------------------
// TYPES
// ---------------------------------------------------------------------------

export type ServiceListingWithProfile = {
    id: string;
    guildId: string;
    profileId: string;
    category: ServiceCategory;
    status: ServiceStatus;
    title: string;
    description: string | null;
    price: string | null;
    availability: string | null;
    contactMethod: string | null;
    createdAt: Date;
    updatedAt: Date;
    // Phase 3 contextual fields
    dungeonId: string | null;
    dungeonName: string | null;
    dungeonImageUrl: string | null;
    selectedAchievements: string[] | null;
    selectedAchievementNames: string[] | null;
    questId: string | null;
    questName: string | null;
    dofusItemAnkamaId: number | null;
    dofusItemName: string | null;
    dofusItemIconUrl: string | null;
    priceTiers: { label: string; price: string }[] | null;
    craftMeta: { fmItems?: string; passTrans?: string; commandeExo?: string } | null;
    professions: string[] | null;
    /** Id du message Discord de la carte — `null`/absent = **jamais publiée** (salon absent, refus). */
    discordMessageId?: string | null;
    profile: {
        id: string;
        pseudoDofus: string | null;
        discordNickname: string | null;
        classe: string | null;
        userId: string;
        availability: unknown | null;
        user: { name: string | null; image: string | null };
    };
};

// ---------------------------------------------------------------------------
// SCHEMAS
// ---------------------------------------------------------------------------

const createServiceSchema = z.object({
    category: z.nativeEnum(ServiceCategory),
    title: z.string().min(3, "Le titre doit faire au moins 3 caractères").max(100, "Le titre doit faire au maximum 100 caractères"),
    description: z.string().max(2000, "La description doit faire au maximum 2000 caractères").optional().nullable(),
    price: z.string().max(100, "Le prix doit faire au maximum 100 caractères").optional().nullable(),
    availability: z.string().max(200, "La disponibilité doit faire au maximum 200 caractères").optional().nullable(),
    contactMethod: z.string().max(100, "La méthode de contact doit faire au maximum 100 caractères").optional().nullable(),
    publishToDiscord: z.boolean().default(true),
    // Phase 3 contextual
    dungeonId: z.string().optional().nullable(),
    dungeonName: z.string().max(200).optional().nullable(),
    dungeonImageUrl: z.string().max(500).optional().nullable(),
    selectedAchievements: z.array(z.string()).optional().nullable(),
    selectedAchievementNames: z.array(z.string().max(200)).max(20).optional().nullable(),
    questId: z.string().optional().nullable(),
    questName: z.string().max(200).optional().nullable(),
    dofusItemAnkamaId: z.number().int().positive().optional().nullable(),
    dofusItemName: z.string().max(200).optional().nullable(),
    dofusItemIconUrl: z.string().max(500).optional().nullable(),
    priceTiers: z.array(z.object({ label: z.string().max(100), price: z.string().max(100) })).max(12).optional().nullable(),
    craftMeta: z.object({
        fmItems: z.string().max(100).optional(),
        passTrans: z.string().max(100).optional(),
        commandeExo: z.string().max(100).optional(),
    }).optional().nullable(),
    professions: z.array(z.string().max(50)).max(10).optional().nullable(),
});

// Édition complète : mêmes champs que la création (catégorie, succès, paliers,
// métiers, craftMeta, etc.), tous optionnels pour compatibilité.
const updateServiceSchema = createServiceSchema.partial();

const contactPasseurSchema = z.object({
    options: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
    customMessage: z.string().trim().max(1000, "Le message doit faire au maximum 1000 caractères").optional().nullable(),
});

// ---------------------------------------------------------------------------
// HELPERS
// ---------------------------------------------------------------------------

import { CATEGORY_LABELS, CATEGORY_COLORS_HEX } from "./services-constants";
import { getAppBaseUrl } from "@/lib/utils";

function getName(p: { discordNickname?: string | null; pseudoDofus?: string | null; user?: { name?: string | null } | null }): string {
    return p.pseudoDofus || p.discordNickname || p.user?.name || "Membre";
}

// ---------------------------------------------------------------------------
// DISCORD — publication d'une carte d'annonce
// ---------------------------------------------------------------------------

/**
 * Résultat de publication d'une carte d'annonce. Remonté jusqu'à l'écran : on ne
 * prétend **jamais** que Discord a été prévenu quand ce n'est pas le cas.
 */
export type ServiceListingPublishStatus =
    | "published"   // sujet créé dans le forum
    | "updated"     // carte existante mise à jour (aucun doublon)
    | "skipped"     // le prestataire a décoché la publication
    | "no_channel"  // aucun salon d'annonces configuré
    | "not_forum"   // le salon configuré n'est pas un forum
    | "refused";    // Discord a refusé (permissions, forum archivé…)

/**
 * Publie (ou met à jour, **une seule fois**) la carte Discord d'une annonce.
 *
 * Anti-doublon : si `discordMessageId` existe déjà, on **patche** ce message — on ne
 * crée jamais un second sujet pour la même annonce (le Marché applique la même règle).
 * Salon d'annonces **forum obligatoire** : un salon texte n'offre ni sujets ni filtres.
 */
async function publishServiceListingToDiscord(
    discordGuildId: string,
    listingId: string,
): Promise<ServiceListingPublishStatus> {
    try {
        const [guildConfig, listing] = await Promise.all([
            db.guildConfig.findUnique({
                where: { discordGuildId },
                select: { servicesListingsChannelId: true, servicesForumTags: true },
            }),
            db.serviceListing.findUnique({
                where: { id: listingId },
                select: {
                    id: true,
                    guildId: true,
                    category: true,
                    status: true,
                    title: true,
                    description: true,
                    price: true,
                    availability: true,
                    contactMethod: true,
                    dungeonName: true,
                    dungeonImageUrl: true,
                    questName: true,
                    dofusItemName: true,
                    dofusItemIconUrl: true,
                    priceTiers: true,
                    professions: true,
                    selectedAchievementNames: true,
                    craftMeta: true,
                    discordMessageId: true,
                    profile: {
                        select: {
                            userId: true,
                            pseudoDofus: true,
                            discordNickname: true,
                            classe: true,
                            user: { select: { name: true, image: true } },
                        },
                    },
                },
            }),
        ]);
        const channelId = guildConfig?.servicesListingsChannelId;
        if (!channelId) return "no_channel";
        if (!process.env.DISCORD_BOT_TOKEN) return "refused";
        if (!listing) return "refused";

        const channel = await fetchChannel(channelId).catch(() => null);
        if (!channel) return "refused";
        if (!isForumOnlyChannelType(channel.type)) return "not_forum";

        const appUrl = getAppBaseUrl();
        const authorName = getName(listing.profile || {});
        const categoryLabel = CATEGORY_LABELS[listing.category];
        const classIcon = serviceClassIconUrl(listing.profile?.classe, appUrl);
        const authorAvatar = absoluteServiceAssetUrl(listing.profile?.user?.image, appUrl);
        const itemImage = absoluteServiceAssetUrl(listing.dungeonImageUrl || listing.dofusItemIconUrl, appUrl)
            || (listing.category === "OCRE" ? absoluteServiceAssetUrl(serviceCategoryIconPath("OCRE"), appUrl) : null);
        const emoji = await loadEmojiResolver();
        const providerAccount = await db.account.findFirst({
            where: { userId: listing.profile.userId, provider: "discord" },
            select: { providerAccountId: true },
        });
        const providerDiscordId = providerAccount?.providerAccountId ?? null;
        const providerMention = providerDiscordId ? `<@${providerDiscordId}>` : null;
        const cleanTitle = cleanServiceListingTitle({
            category: listing.category,
            title: listing.title,
            dungeonName: listing.dungeonName,
            price: listing.price,
        });
        const fields = buildServiceListingFields({
            category: listing.category,
            categoryLabel,
            status: listing.status,
            title: cleanTitle,
            price: listing.price,
            availability: listing.availability,
            contactMethod: listing.contactMethod,
            dungeonName: listing.dungeonName,
            questName: listing.questName,
            dofusItemName: listing.dofusItemName,
            priceTiers: listing.priceTiers,
            professions: listing.professions,
            selectedAchievementNames: listing.selectedAchievementNames,
            craftMeta: listing.craftMeta,
            providerName: authorName,
            providerMention,
            providerClass: listing.profile?.classe ?? null,
            emoji,
        });
        const embedTitle = `${serviceCategoryEmoji(emoji, listing.category)} ${sanitizeMentions(cleanTitle)}`.trim().slice(0, 256);

        const embed = {
            title: embedTitle,
            description: listing.description ? sanitizeMentions(listing.description).slice(0, 2000) : undefined,
            color: CATEGORY_COLORS_HEX[listing.category as keyof typeof CATEGORY_COLORS_HEX],
            fields,
            footer: { text: `Par ${sanitizeMentions(authorName)} • SigilOS Services` },
            timestamp: new Date().toISOString(),
            ...(authorAvatar ? { author: { name: sanitizeMentions(authorName), icon_url: authorAvatar } } : {}),
            ...(itemImage ? { image: { url: itemImage } } : {}),
            ...(classIcon ? { thumbnail: { url: classIcon } } : authorAvatar ? { thumbnail: { url: authorAvatar } } : {}),
        };

        // Lien direct vers la modale de contact du dashboard (plus de bouton d'interaction inutile).
        const components = [{
            type: 1,
            components: [
                { type: 2, style: 5, label: "Contacter / voir le service", url: `${appUrl}/dashboard/${discordGuildId}/services?contact=${listing.id}` },
            ],
        }];
        // Seul le passeur peut être mentionné (jamais @everyone/@here ni un tiers).
        const allowedMentions = providerDiscordId
            ? { parse: [] as string[], users: [providerDiscordId] }
            : { parse: [] as string[] };

        if (listing.discordMessageId) {
            const patched = await patchServiceMessage(
                channelId,
                listing.discordMessageId,
                { embeds: [embed], components, allowed_mentions: allowedMentions },
            );
            if (patched) return "updated";
            logger.warn("[ServiceEmbed] mise à jour de la carte refusée par Discord", { listingId });
            return "refused";
        }

        const target = await postServiceMessage(
            channelId,
            { embeds: [embed], components, allowed_mentions: allowedMentions },
            sanitizeMentions(cleanTitle),
            { appliedTags: resolveServiceForumTags(guildConfig?.servicesForumTags, listing.category) },
        );
        if (!target) {
            logger.warn("[ServiceEmbed] publication Discord impossible (salon ou permissions)", { listingId });
            return "refused";
        }

        await db.serviceListing.update({
            where: { id: listingId },
            data: { discordMessageId: target.messageId, discordChannelId: target.channelId },
        });
        // Forum d'annonces = passage seulement : verrouille le sujet pour empêcher les réponses.
        if (isForumOnlyChannelType(channel.type)) {
            await lockThread(target.channelId).catch(() => false);
        }
        return "published";
    } catch (error) {
        logger.error("[publishServiceListingToDiscord] failed", { err: error });
        return "refused";
    }
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

export async function getServiceListings(
    guildId: string,
    filters?: { category?: ServiceCategory; search?: string; profileId?: string }
): Promise<ActionResponse<ServiceListingWithProfile[]>> {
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

        const where: any = {
            guildId: guildConfig.id,
            status: { in: ["ACTIVE", "PAUSED"] as ServiceStatus[] },
        };

        if (filters?.category) {
            where.category = filters.category;
        }
        if (filters?.profileId) {
            where.profileId = filters.profileId;
        }
        if (filters?.search) {
            where.OR = [
                { title: { contains: filters.search, mode: "insensitive" } },
                { description: { contains: filters.search, mode: "insensitive" } },
            ];
        }

        const listings = await db.serviceListing.findMany({
            where,
            include: {
                profile: {
                    select: {
                        id: true,
                        pseudoDofus: true,
                        discordNickname: true,
                        classe: true,
                        userId: true,
                        availability: true,
                        user: { select: { name: true, image: true } },
                    },
                },
            },
            orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        });

        return { success: true, data: listings as unknown as ServiceListingWithProfile[] };
    } catch (error) {
        logger.error("[getServiceListings] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

export async function createServiceListing(
    guildId: string,
    input: z.infer<typeof createServiceSchema>
): Promise<ActionResponse<{ id: string; discordStatus: ServiceListingPublishStatus }>> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices) {
            return { success: false, error: "Accès refusé" };
        }
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsed = createServiceSchema.safeParse(input);
        if (!parsed.success) {
            return { success: false, error: parsed.error.issues[0]?.message || "Données invalides" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, serviceMarketplaceEnabled: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        if (!guildConfig.serviceMarketplaceEnabled && !user.isAdmin) {
            return { success: false, error: "La marketplace est actuellement en maintenance." };
        }

        const serviceCreateLimit = await rateLimit(`service:create:${user.id || "anon"}:${guildId}`, 5, 10 * 60_000);
        if (!serviceCreateLimit.success) {
            return { success: false, error: "Trop d'annonces publiées — réessaie dans quelques minutes." };
        }

        // Limit: max 10 active listings per user per guild
        const activeCount = await db.serviceListing.count({
            where: {
                guildId: guildConfig.id,
                profileId: user.profileId,
                status: { in: ["ACTIVE", "PAUSED"] },
            },
        });
        if (activeCount >= 10) {
            return { success: false, error: "Vous avez atteint la limite de 10 annonces actives." };
        }

        const toJson = (v: unknown) => v as import("@prisma/client").Prisma.InputJsonValue;
        const listing = await db.serviceListing.create({
            data: {
                guildId: guildConfig.id,
                profileId: user.profileId,
                category: parsed.data.category,
                title: parsed.data.title,
                description: parsed.data.description || null,
                price: parsed.data.price || null,
                availability: parsed.data.availability || null,
                contactMethod: parsed.data.contactMethod || null,
                // Phase 3 contextual
                dungeonId: parsed.data.dungeonId || null,
                dungeonName: parsed.data.dungeonName || null,
                dungeonImageUrl: parsed.data.dungeonImageUrl || null,
                selectedAchievements: parsed.data.selectedAchievements ? toJson(parsed.data.selectedAchievements) : undefined,
                selectedAchievementNames: parsed.data.selectedAchievementNames ? toJson(parsed.data.selectedAchievementNames) : undefined,
                questId: parsed.data.questId || null,
                questName: parsed.data.questName || null,
                dofusItemAnkamaId: parsed.data.dofusItemAnkamaId || null,
                dofusItemName: parsed.data.dofusItemName || null,
                dofusItemIconUrl: parsed.data.dofusItemIconUrl || null,
                priceTiers: parsed.data.priceTiers ? toJson(parsed.data.priceTiers) : undefined,
                craftMeta: parsed.data.craftMeta ? toJson(parsed.data.craftMeta) : undefined,
                professions: parsed.data.professions ? toJson(parsed.data.professions) : undefined,
            },
        });

        // Discord : publication de la carte (forum obligatoire) — statut remonté à l'écran
        let discordStatus: ServiceListingPublishStatus = "skipped";
        if (parsed.data.publishToDiscord) {
            discordStatus = await publishServiceListingToDiscord(guildId, listing.id);
        }

        // Immutable activity log
        await logServiceActivity({
            guildId: guildConfig.id,
            actorId: user.profileId,
            module: "SERVICE",
            action: "CREATED",
            entityId: listing.id,
            summary: `Service publié : ${listing.title} (${CATEGORY_LABELS[listing.category]})`,
            details: JSON.stringify({ category: listing.category, title: listing.title, price: listing.price }),
        });

        revalidatePath(`/dashboard/${guildId}/services`);
        return { success: true, data: { id: listing.id, discordStatus } };
    } catch (error) {
        logger.error("[createServiceListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

export async function updateServiceListing(
    guildId: string,
    listingId: string,
    input: z.infer<typeof updateServiceSchema>
): Promise<ActionResponse<{ discordStatus: ServiceListingPublishStatus }>> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices) {
            return { success: false, error: "Accès refusé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, serviceMarketplaceEnabled: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };
        if (!guildConfig.serviceMarketplaceEnabled && !user.isAdmin && !user.isSuperAdmin) {
            return { success: false, error: "La marketplace est actuellement en maintenance." };
        }

        const listing = await db.serviceListing.findFirst({
            where: { id: listingId, guildId: guildConfig.id },
            select: { profileId: true, guildId: true },
        });
        if (!listing) return { success: false, error: "Annonce introuvable" };
        if (listing.profileId !== user.profileId && !user.isAdmin) {
            return { success: false, error: "Vous ne pouvez modifier que vos propres annonces." };
        }

        const parsed = updateServiceSchema.safeParse(input);
        if (!parsed.success) {
            return { success: false, error: parsed.error.issues[0]?.message || "Données invalides" };
        }

        const toJson = (v: unknown) => v as import("@prisma/client").Prisma.InputJsonValue;
        const jsonField = (value: unknown) =>
            value === undefined ? undefined : value === null ? Prisma.DbNull : toJson(value);
        const data = parsed.data;

        await db.serviceListing.update({
            where: { id: listingId },
            data: {
                ...(data.category !== undefined && { category: data.category }),
                ...(data.title !== undefined && { title: data.title }),
                ...(data.description !== undefined && { description: data.description || null }),
                ...(data.price !== undefined && { price: data.price || null }),
                ...(data.availability !== undefined && { availability: data.availability || null }),
                ...(data.contactMethod !== undefined && { contactMethod: data.contactMethod || null }),
                ...(data.dungeonId !== undefined && { dungeonId: data.dungeonId || null }),
                ...(data.dungeonName !== undefined && { dungeonName: data.dungeonName || null }),
                ...(data.dungeonImageUrl !== undefined && { dungeonImageUrl: data.dungeonImageUrl || null }),
                ...(data.selectedAchievements !== undefined && {
                    selectedAchievements: jsonField(data.selectedAchievements),
                }),
                ...(data.selectedAchievementNames !== undefined && {
                    selectedAchievementNames: jsonField(data.selectedAchievementNames),
                }),
                ...(data.questId !== undefined && { questId: data.questId || null }),
                ...(data.questName !== undefined && { questName: data.questName || null }),
                ...(data.dofusItemAnkamaId !== undefined && { dofusItemAnkamaId: data.dofusItemAnkamaId || null }),
                ...(data.dofusItemName !== undefined && { dofusItemName: data.dofusItemName || null }),
                ...(data.dofusItemIconUrl !== undefined && { dofusItemIconUrl: data.dofusItemIconUrl || null }),
                ...(data.priceTiers !== undefined && { priceTiers: jsonField(data.priceTiers) }),
                ...(data.craftMeta !== undefined && { craftMeta: jsonField(data.craftMeta) }),
                ...(data.professions !== undefined && { professions: jsonField(data.professions) }),
            },
        });

        // La carte Discord suit **chaque** édition : PATCH du même message s'il existe,
        // sinon publication dans le forum configuré (jamais de doublon).
        let discordStatus: ServiceListingPublishStatus = "skipped";
        if (data.publishToDiscord !== false) {
            discordStatus = await publishServiceListingToDiscord(guildId, listingId);
        }

        const guildConfigLog = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (guildConfigLog && user.profileId) {
            await logServiceActivity({
                guildId: guildConfigLog.id,
                actorId: user.profileId,
                module: "SERVICE",
                action: "UPDATED",
                entityId: listingId,
                summary: `Service modifié : ${data.title || "(titre inchangé)"}`,
            }).catch(() => undefined);
        }

        revalidatePath(`/dashboard/${guildId}/services`);
        return { success: true, data: { discordStatus } };
    } catch (error) {
        logger.error("[updateServiceListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/**
 * (Re)publie une annonce sur Discord — propriétaire de l'annonce ou admin.
 *
 * Sert quand la première publication a échoué (salon forum configuré **après** coup,
 * permissions réparées…) : on ne crée jamais de doublon, `publishServiceListingToDiscord`
 * patche si un message existe déjà.
 */
export async function republishServiceListing(
    guildId: string,
    listingId: string
): Promise<ActionResponse<{ discordStatus: ServiceListingPublishStatus }>> {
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

        const listing = await db.serviceListing.findFirst({
            where: { id: listingId, guildId: guildConfig.id },
            select: { profileId: true },
        });
        if (!listing) return { success: false, error: "Annonce introuvable" };
        if (listing.profileId !== user.profileId && !user.isAdmin) {
            return { success: false, error: "Vous ne pouvez publier que vos propres annonces." };
        }

        const discordStatus = await publishServiceListingToDiscord(guildId, listingId);

        revalidatePath(`/dashboard/${guildId}/services`);

        if (discordStatus === "no_channel" || discordStatus === "not_forum") {
            return {
                success: false,
                error: "Aucun salon forum n'est configuré pour les annonces. Demande à un administrateur de ta guilde de le choisir dans les réglages du module Services.",
            };
        }
        if (discordStatus === "refused") {
            return {
                success: false,
                error: "Discord a refusé la publication (permissions du bot ou forum fermé). Réessaie plus tard ou préviens un administrateur.",
            };
        }

        return { success: true, data: { discordStatus } };
    } catch (error) {
        logger.error("[republishServiceListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

export async function toggleServiceStatus(
    guildId: string,
    listingId: string
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices) {
            return { success: false, error: "Accès refusé" };
        }

        const statusGuild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!statusGuild) return { success: false, error: "Guilde introuvable" };

        const listing = await db.serviceListing.findFirst({
            where: { id: listingId, guildId: statusGuild.id },
            select: { profileId: true, status: true, discordMessageId: true },
        });
        if (!listing) return { success: false, error: "Annonce introuvable" };
        if (listing.profileId !== user.profileId && !user.isAdmin) {
            return { success: false, error: "Vous ne pouvez modifier que vos propres annonces." };
        }

        const newStatus = listing.status === "ACTIVE" ? "PAUSED" : "ACTIVE";
        await db.serviceListing.update({
            where: { id: listingId },
            data: { status: newStatus },
        });
        if (listing.discordMessageId) {
            await publishServiceListingToDiscord(guildId, listingId).catch(() => "refused");
        }

        // Immutable activity log
        const guildConfig = await db.guildConfig.findUnique({ where: { discordGuildId: guildId }, select: { id: true } });
        if (guildConfig && user.profileId) {
            await logServiceActivity({
                guildId: guildConfig.id,
                actorId: user.profileId,
                module: "SERVICE",
                action: "STATUS_CHANGE",
                entityId: listingId,
                summary: `Service ${newStatus === "PAUSED" ? "mis en pause" : "réactivé"}`,
            });
        }

        revalidatePath(`/dashboard/${guildId}/services`);
        return { success: true };
    } catch (error) {
        logger.error("[toggleServiceStatus] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

export async function deleteServiceListing(
    guildId: string,
    listingId: string
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices) {
            return { success: false, error: "Accès refusé" };
        }

        const deleteGuild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!deleteGuild) return { success: false, error: "Guilde introuvable" };

        const listing = await db.serviceListing.findFirst({
            where: { id: listingId, guildId: deleteGuild.id },
            select: { profileId: true, discordChannelId: true, discordMessageId: true },
        });
        if (!listing) return { success: false, error: "Annonce introuvable" };
        if (listing.profileId !== user.profileId && !user.isAdmin) {
            return { success: false, error: "Seul l'auteur ou un admin peut supprimer cette annonce." };
        }

        // Supprime le message Discord s'il existe. `discordChannelId` vaut le fil pour un
        // forum (lignes récentes) ou le forum parent (lignes antérieures) : le résolveur
        // tranche sur le type réel, sans migration.
        if (listing.discordChannelId && listing.discordMessageId) {
            try {
                await deleteServiceMessage(listing.discordChannelId, listing.discordMessageId);
            } catch {
                // Silently fail — message may already be deleted
            }
        }

        await db.serviceListing.delete({ where: { id: listingId } });

        // Immutable activity log — log BEFORE delete uses snapshot
        const guildConfig = await db.guildConfig.findUnique({ where: { discordGuildId: guildId }, select: { id: true } });
        if (guildConfig && user.profileId) {
            await logServiceActivity({
                guildId: guildConfig.id,
                actorId: user.profileId,
                module: "SERVICE",
                action: "DELETED",
                entityId: listingId,
                summary: `Service supprimé (par ${user.isAdmin && listing.profileId !== user.profileId ? "admin" : "l'auteur"})`,
            });
        }

        revalidatePath(`/dashboard/${guildId}/services`);
        return { success: true };
    } catch (error) {
        logger.error("[deleteServiceListing] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

// ---------------------------------------------------------------------------
// INTERNAL VARIANTS (Discord interactions — no session required)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// SETTINGS
// ---------------------------------------------------------------------------

export type ServiceForumTagOption = { id: string; name: string; moderated?: boolean };

export type ServiceSettingsData = {
    /** Salon des **annonces** de services : **forum obligatoire** (un sujet par service). */
    servicesListingsChannelId: string | null;
    /** Salon des **demandes** des clients : forum **ou** texte. */
    servicesRequestsChannelId: string | null;
    /** Repli historique encore lu pour les demandes (`servicesNotifyChannelId`). */
    legacyNotifyChannelId: string | null;
    /** Mapping `ServiceCategory → id de tag` (tags existants, créés côté Discord). */
    servicesForumTags: ServiceForumTagMap;
    /** Type réel du salon d'annonces, lu sur Discord (15/16 = forum, `null` = inconnu). */
    listingsChannelType: number | null;
    /** Tags **réellement** présents dans le forum d'annonces (source des sélecteurs). */
    listingsForumTags: ServiceForumTagOption[];
};

/** Types de salons acceptés pour les **demandes** : texte (0), annonce (5), forum (15), média (16). */
const SERVICE_REQUESTS_CHANNEL_TYPES = [0, 5, 15, 16];

export async function getServiceSettings(guildId: string): Promise<ActionResponse<ServiceSettingsData>> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isAdmin) {
            return { success: false, error: "Admin requis" };
        }

        const config = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: {
                servicesListingsChannelId: true,
                servicesRequestsChannelId: true,
                servicesNotifyChannelId: true,
                servicesForumTags: true,
            },
        });

        let listingsChannelType: number | null = null;
        let listingsForumTags: ServiceForumTagOption[] = [];
        if (config?.servicesListingsChannelId) {
            try {
                const channel = await fetchChannel(config.servicesListingsChannelId);
                listingsChannelType = channel?.type ?? null;
                listingsForumTags = (channel?.available_tags ?? []).map((tag) => ({
                    id: tag.id,
                    name: tag.name,
                    moderated: tag.moderated,
                }));
            } catch (err) {
                // Salon supprimé ou bot sans accès : l'écran affiche un état « illisible ».
                logger.warn("[getServiceSettings] salon d'annonces illisible", { err: String(err) });
            }
        }

        return {
            success: true,
            data: {
                servicesListingsChannelId: config?.servicesListingsChannelId || null,
                servicesRequestsChannelId: config?.servicesRequestsChannelId || null,
                legacyNotifyChannelId: config?.servicesNotifyChannelId || null,
                servicesForumTags: normalizeServiceForumTags(config?.servicesForumTags),
                listingsChannelType,
                listingsForumTags,
            },
        };
    } catch (error) {
        logger.error("[getServiceSettings] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

/**
 * Enregistre les **deux** salons du module Services.
 *
 * Fail-closed :
 *  - le salon d'**annonces** doit être un **forum** (15/16) — un salon texte n'offre ni
 *    sujets ni filtres, c'est précisément ce qui rendait cartes et demandes indiscernables ;
 *  - le salon de **demandes** accepte texte (0/5) ou forum (15/16) ;
 *  - les tags sont **revalidés** contre les `available_tags` du forum (un id inventé est
 *    écarté) et vidés dès que le salon d'annonces n'est pas un forum.
 */
export async function updateServiceSettings(
    guildId: string,
    input: {
        listingsChannelId: string | null;
        requestsChannelId: string | null;
        forumTags?: unknown;
    }
): Promise<ActionResponse<{ servicesForumTags: ServiceForumTagMap }>> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isAdmin) {
            return { success: false, error: "Admin requis" };
        }

        const listingsChannelId = input.listingsChannelId?.trim() || null;
        const requestsChannelId = input.requestsChannelId?.trim() || null;

        let allowedTagIds: string[] = [];

        if (listingsChannelId) {
            const belongs = await validateChannelBelongsToGuild(listingsChannelId, guildId);
            if (!belongs) {
                return { success: false, error: "Le salon des annonces n'appartient pas à ce serveur Discord." };
            }
            const channel = await fetchChannel(listingsChannelId).catch(() => null);
            if (!channel) {
                return { success: false, error: "Salon des annonces illisible : vérifie que le bot y a accès." };
            }
            if (!isForumOnlyChannelType(channel.type)) {
                return {
                    success: false,
                    error: "Le salon des annonces doit être un salon forum (dans Discord : créer un salon ▸ type Forum).",
                };
            }
            allowedTagIds = (channel.available_tags ?? []).map((tag) => tag.id);
        }

        if (requestsChannelId) {
            const belongs = await validateChannelBelongsToGuild(requestsChannelId, guildId);
            if (!belongs) {
                return { success: false, error: "Le salon des demandes n'appartient pas à ce serveur Discord." };
            }
            const channel = await fetchChannel(requestsChannelId).catch(() => null);
            if (!channel) {
                return { success: false, error: "Salon des demandes illisible : vérifie que le bot y a accès." };
            }
            if (!SERVICE_REQUESTS_CHANNEL_TYPES.includes(channel.type)) {
                return { success: false, error: "Le salon des demandes doit être un salon texte ou un forum." };
            }
        }

        const forumTags = listingsChannelId
            ? restrictServiceForumTags(input.forumTags, allowedTagIds)
            : {};

        await db.guildConfig.update({
            where: { discordGuildId: guildId },
            data: {
                servicesListingsChannelId: listingsChannelId,
                servicesRequestsChannelId: requestsChannelId,
                servicesForumTags: Object.keys(forumTags).length ? forumTags : Prisma.DbNull,
            },
        });

        revalidatePath(`/dashboard/${guildId}/services`);
        return { success: true, data: { servicesForumTags: forumTags } };
    } catch (error) {
        logger.error("[updateServiceSettings] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

// ---------------------------------------------------------------------------
// CONTACT (client → passeur)
// ---------------------------------------------------------------------------

export async function contactPasseurAction(
    guildId: string,
    listingId: string,
    options: string[],
    customMessage: string | null
): Promise<ActionResponse<{ requestId: string; discordDelivered: boolean }>> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices) {
            return { success: false, error: "Accès refusé" };
        }
        if (!user.profileId) return { success: false, error: "Profil introuvable" };

        const parsedInput = contactPasseurSchema.safeParse({
            options: Array.isArray(options) ? options : [],
            customMessage,
        });
        if (!parsedInput.success) {
            return { success: false, error: parsedInput.error.issues[0]?.message || "Données invalides" };
        }

        const limited = await rateLimit(`service:contact:${user.id}:${guildId}`, 10, 10 * 60_000);
        if (!limited.success) {
            return { success: false, error: "Trop de demandes envoyées — réessaie dans quelques minutes." };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { servicesRequestsChannelId: true, servicesNotifyChannelId: true, id: true, serviceMarketplaceEnabled: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };
        if (!guildConfig.serviceMarketplaceEnabled && !user.isAdmin && !user.isSuperAdmin) {
            return { success: false, error: "La marketplace est actuellement en maintenance." };
        }

        const listing = await db.serviceListing.findFirst({
            where: { id: listingId, guildId: guildConfig.id },
            select: {
                id: true,
                guildId: true,
                category: true,
                title: true,
                price: true,
                status: true,
                contactMethod: true,
                dungeonName: true,
                dungeonImageUrl: true,
                dofusItemIconUrl: true,
                dofusItemName: true,
                questName: true,
                priceTiers: true,
                professions: true,
                selectedAchievementNames: true,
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
        if (listing.status !== "ACTIVE") return { success: false, error: "Cette annonce n'est pas active" };
        if (listing.profile.userId === user.id) {
            return { success: false, error: "Tu ne peux pas te contacter toi-même." };
        }

        const allowedOptions = getListingContactOptions({
            category: listing.category,
            priceTiers: listing.priceTiers,
            professions: listing.professions,
            selectedAchievementNames: listing.selectedAchievementNames,
            price: listing.price,
        });
        const resolvedOptions = resolveContactOptionsForSubmit(allowedOptions, parsedInput.data.options);
        if (!resolvedOptions.ok) return { success: false, error: resolvedOptions.error };
        const finalOptions = resolvedOptions.options;
        const cleanMessage = parsedInput.data.customMessage ? sanitizeMentions(parsedInput.data.customMessage) : null;

        const requesterProfile = await db.userProfile.findFirst({
            where: { userId: user.id!, guildId: guildConfig.id },
            select: { id: true },
        });
        if (!requesterProfile) return { success: false, error: "Profil introuvable" };

        const openRequest = await db.serviceRequest.findFirst({
            where: {
                guildId: guildConfig.id,
                listingId: listing.id,
                clientUserId: user.id!,
                providerUserId: listing.profile.userId,
                status: { in: ["PENDING", "REPLIED"] },
            },
            select: { id: true },
        });
        if (openRequest) {
            return { success: false, error: "Une demande est déjà en cours pour ce service — consulte l'onglet Demandes." };
        }

        const serviceRequest = await db.serviceRequest.create({
            data: {
                guildId: guildConfig.id,
                listingId: listing.id,
                clientProfileId: requesterProfile.id,
                clientUserId: user.id!,
                clientName: user.name || "Membre",
                clientAvatar: null,
                providerProfileId: listing.profile.id,
                providerUserId: listing.profile.userId,
                options: finalOptions.length > 0 ? finalOptions : Prisma.DbNull,
                customMessage: cleanMessage || null,
                status: ServiceRequestStatus.PENDING,
            },
        });

        // Discord : optionnel. Sans salon configuré, la demande vit dans le module (dashboard).
        const requestsChannelId = resolveServiceRequestsChannelId({
            servicesRequestsChannelId: guildConfig.servicesRequestsChannelId,
            legacyNotifyChannelId: guildConfig.servicesNotifyChannelId,
        });
        let target: { channelId: string; messageId: string } | null = null;
        if (requestsChannelId && process.env.DISCORD_BOT_TOKEN) {
            const [providerAccount, requesterAccount] = await Promise.all([
                db.account.findFirst({
                    where: { userId: listing.profile.userId, provider: "discord" },
                    select: { providerAccountId: true },
                }),
                db.account.findFirst({
                    where: { userId: user.id, provider: "discord" },
                    select: { providerAccountId: true },
                }),
            ]);
            const providerName = getName(listing.profile);
            const providerMention = providerAccount?.providerAccountId ? `<@${providerAccount.providerAccountId}>` : sanitizeMentions(providerName);
            const requesterName = user.name || "Membre";
            const requesterMention = requesterAccount?.providerAccountId ? `<@${requesterAccount.providerAccountId}>` : sanitizeMentions(requesterName);
            const appUrl = getAppBaseUrl();
            const emoji = await loadEmojiResolver();
            const categoryLabel = CATEGORY_LABELS[listing.category];
            const categoryIcon = serviceCategoryEmoji(emoji, listing.category);
            const classIcon = serviceClassIconUrl(listing.profile.classe, appUrl);
            const bannerImage = absoluteServiceAssetUrl(listing.dungeonImageUrl || listing.dofusItemIconUrl, appUrl)
                || (listing.category === "OCRE" ? absoluteServiceAssetUrl(serviceCategoryIconPath("OCRE"), appUrl) : null);
            const cleanTitle = cleanServiceListingTitle({
                category: listing.category,
                title: listing.title,
                dungeonName: listing.dungeonName,
                price: listing.price,
            });
            const achievements = Array.isArray(listing.selectedAchievementNames)
                ? (listing.selectedAchievementNames as unknown[]).filter((v): v is string => typeof v === "string")
                : [];
            const optionLines = finalOptions.map((opt) => {
                let icons = "";
                if (listing.category === "PASSAGE_DONJON") {
                    const labelPart = opt.replace(/\s*\([^)]*\)\s*$/, "");
                    icons = labelPart
                        .split(/\s+\+\s+/)
                        .map((part) => {
                            const matched = achievements.find((name) => name === part.trim());
                            return matched ? serviceAchievementEmoji(emoji, matched) : "";
                        })
                        .filter(Boolean)
                        .join(" ");
                } else if (listing.category === "OCRE") {
                    icons = [serviceCategoryEmoji(emoji, "OCRE"), serviceOcrePackEmojis(emoji, opt)]
                        .filter(Boolean)
                        .join(" ");
                }
                return `${icons ? `${icons} ` : "- "}${sanitizeMentions(opt)}`;
            });
            const fields: Array<{ name: string; value: string; inline?: boolean }> = [
                { name: "Service", value: sanitizeMentions(cleanTitle), inline: true },
                { name: "Catégorie", value: `${categoryIcon} ${categoryLabel}`.trim(), inline: true },
                { name: "Client", value: requesterMention, inline: true },
                { name: "Passeur", value: providerMention, inline: true },
                { name: "Options", value: optionLines.length > 0 ? optionLines.join("\n").slice(0, 1024) : "Service standard", inline: false },
            ];
            if (listing.questName) fields.push({ name: "Quête / Dofus", value: sanitizeMentions(listing.questName), inline: true });
            if (listing.dofusItemName) fields.push({ name: "Objet", value: sanitizeMentions(listing.dofusItemName), inline: true });
            if (cleanMessage) fields.push({ name: "Message du client", value: cleanMessage.slice(0, 1024), inline: false });

            const embed: Record<string, unknown> = {
                title: `${categoryIcon} Nouvelle demande de service`.trim(),
                description: `[${sanitizeMentions(cleanTitle)}](${appUrl}/dashboard/${guildId}/services?tab=demandes)`,
                fields,
                color: CATEGORY_COLORS_HEX[listing.category as keyof typeof CATEGORY_COLORS_HEX] || 0x8b5cf6,
                timestamp: new Date().toISOString(),
                footer: { text: "SigilOS Services" },
                ...(bannerImage ? { image: { url: bannerImage } } : {}),
                ...(classIcon ? { thumbnail: { url: classIcon } } : {}),
            };
            const components = [{
                type: 1,
                components: [
                    { type: 2, style: 1, label: "Répondre", custom_id: `svc:reply:${user.id}:${listing.id}:${serviceRequest.id}` },
                    { type: 2, style: 3, label: "Clôturer", custom_id: `svc:close:${serviceRequest.id}` },
                    { type: 2, style: 4, label: "Annuler", custom_id: `svc:cancel:${serviceRequest.id}` },
                    { type: 2, style: 5, label: "Voir la demande", url: `${appUrl}/dashboard/${guildId}/services?tab=demandes` },
                ],
            }];
            target = await postServiceMessage(
                requestsChannelId,
                {
                    content: `${providerMention}, ${requesterMention} t'envoie une demande de service.`,
                    embeds: [embed],
                    components,
                },
                sanitizeMentions(cleanTitle),
            );
            if (target) {
                await db.serviceRequest.update({
                    where: { id: serviceRequest.id },
                    data: { discordMessageId: target.messageId },
                });
            } else {
                logger.warn("[contactPasseurAction] Discord n'a pas accepté la demande", { requestId: serviceRequest.id });
            }
        }

        try {
            await db.notification.create({
                data: {
                    userId: listing.profile.userId,
                    guildId: guildConfig.id,
                    title: "Nouvelle demande de service",
                    message: `${user.name || "Un membre"} te demande pour "${listing.title}".${cleanMessage ? ` Message : "${cleanMessage}"` : ""}`,
                    type: NotificationType.SERVICE_REQUEST,
                    category: NotificationCategory.SYSTEM,
                    link: `/dashboard/${guildId}/services?tab=demandes&replyTo=${user.id}&listingId=${listing.id}`,
                },
            });
        } catch (notifErr) {
            logger.error("[contactPasseurAction] Dashboard notification failed", { err: notifErr });
        }

        await logServiceActivity({
            guildId: guildConfig.id,
            actorId: user.profileId,
            module: "SERVICE",
            action: "STATUS_CHANGE",
            entityId: listing.id,
            summary: `Demande de service envoyée à ${getName(listing.profile)}`,
            details: JSON.stringify({ options: finalOptions, hasMessage: !!cleanMessage, requestId: serviceRequest.id }),
        });

        return { success: true, data: { requestId: serviceRequest.id, discordDelivered: !!target } };
    } catch (error) {
        logger.error("[contactPasseurAction] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

// ---------------------------------------------------------------------------
// CLÔTURE d'une demande + ping feedback client
// ---------------------------------------------------------------------------

export async function closeServiceRequestAction(
    guildId: string,
    requestId: string
): Promise<ActionResponse<{ feedbackToken: string }>> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember || !user.canViewServices || !user.id) {
        return { success: false, error: "Accès refusé" };
    }
    return closeServiceRequestInternal({
        guildId,
        requestId,
        actorUserId: user.id,
        isAdmin: Boolean(user.isAdmin || user.isSuperAdmin),
    });
}

export async function cancelServiceRequestAction(
    guildId: string,
    requestId: string
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember || !user.canViewServices || !user.id) {
        return { success: false, error: "Accès refusé" };
    }
    return cancelServiceRequestInternal({
        guildId,
        requestId,
        actorUserId: user.id,
        isAdmin: Boolean(user.isAdmin || user.isSuperAdmin),
    });
}

// ---------------------------------------------------------------------------
// RÉCUPÉRER les demandes de service (pour le Dashboard)
// ---------------------------------------------------------------------------

export type ServiceRequestWithDetails = {
    id: string;
    guildId: string;
    listingId: string;
    clientProfileId: string;
    clientUserId: string;
    clientName: string;
    clientAvatar: string | null;
    providerProfileId: string;
    providerUserId: string;
    options: string[] | null;
    customMessage: string | null;
    status: ServiceRequestStatus;
    closedAt: Date | null;
    feedbackToken?: string | null;
    hasFeedback: boolean;
    createdAt: Date;
    listing: { title: string; category: ServiceCategory };
    clientProfile: { pseudoDofus: string | null; discordNickname: string | null; user: { name: string | null; image: string | null } };
    providerProfile: { pseudoDofus: string | null; discordNickname: string | null; user: { name: string | null; image: string | null } };
};

export async function getServiceRequests(
    guildId: string,
    filter?: "mine" | "provider" | "all"
): Promise<ActionResponse<ServiceRequestWithDetails[]>> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isMember || !user.canViewServices) return { success: false, error: "Accès refusé" };

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // Scope strict par guilde + confidentialité : un membre ne voit que ses demandes.
        const where: Record<string, unknown> = { guildId: guildConfig.id };
        const privileged = Boolean(user.isAdmin || user.isSuperAdmin);
        if (filter === "mine") {
            where.clientUserId = user.id;
        } else if (filter === "provider") {
            where.providerUserId = user.id;
        } else if (!privileged) {
            where.OR = [{ clientUserId: user.id }, { providerUserId: user.id }];
        }

        const requests = await db.serviceRequest.findMany({
            where,
            include: {
                listing: { select: { title: true, category: true } },
                clientProfile: { select: { pseudoDofus: true, discordNickname: true, user: { select: { name: true, image: true } } } },
                providerProfile: { select: { pseudoDofus: true, discordNickname: true, user: { select: { name: true, image: true } } } },
                feedback: { select: { id: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 100,
        });

        return {
            success: true,
            data: requests.map((r) => ({
                id: r.id,
                guildId: r.guildId,
                listingId: r.listingId,
                clientProfileId: r.clientProfileId,
                clientUserId: r.clientUserId,
                clientName: r.clientName,
                clientAvatar: r.clientAvatar,
                providerProfileId: r.providerProfileId,
                providerUserId: r.providerUserId,
                options: r.options as string[] | null,
                customMessage: r.customMessage,
                status: r.status,
                closedAt: r.closedAt,
                // Le jeton d'avis n'est visible que par le client concerné (ou un admin).
                feedbackToken: r.clientUserId === user.id || user.isAdmin ? r.feedbackToken : null,
                hasFeedback: !!r.feedback,
                createdAt: r.createdAt,
                listing: r.listing,
                clientProfile: r.clientProfile,
                providerProfile: r.providerProfile,
            })),
        };
    } catch (error) {
        logger.error("[getServiceRequests] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

// ---------------------------------------------------------------------------
// MODÉRATION — Admin supprime un avis abusif
// ---------------------------------------------------------------------------

export async function moderateServiceFeedback(
    guildId: string,
    feedbackId: string,
    action: "hide" | "delete"
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated || !user.isAdmin) return { success: false, error: "Admin requis" };

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // Vérifier que le feedback appartient bien à cette guilde
        const feedback = await db.serviceFeedback.findFirst({
            where: { id: feedbackId, guildId: guildConfig.id },
            select: { id: true },
        });
        if (!feedback) return { success: false, error: "Avis introuvable" };

        if (action === "delete") {
            await db.serviceFeedback.delete({ where: { id: feedbackId } });
        } else {
            await db.serviceFeedback.update({
                where: { id: feedbackId },
                data: { isModerated: true },
            });
        }

        revalidatePath(`/dashboard/${guildId}/services`);
        return { success: true };
    } catch (error) {
        logger.error("[moderateServiceFeedback] failed", { err: error });
        return { success: false, error: "Erreur interne" };
    }
}

// ---------------------------------------------------------------------------
// RÉPONSE (passeur → client) — action cliente sécurisée (identité issue de la session)
// ---------------------------------------------------------------------------

export async function sendServiceReplyAction(
    guildId: string,
    listingId: string,
    replyMessage: string,
    options: { toUserId: string }
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember || !user.canViewServices || !user.id) {
        return { success: false, error: "Accès refusé" };
    }
    const toUserId = typeof options?.toUserId === "string" ? options.toUserId.trim() : "";
    if (!toUserId) return { success: false, error: "Destinataire manquant" };
    return sendServiceReplyInternal({
        guildId,
        listingId,
        replyMessage,
        actorUserId: user.id,
        toUserId,
    });
}
