"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/prisma";
import { buildDiscordAvatarUrl, isDiscordAvatarUrl } from "@/lib/discord-avatars";
import { getUserContext } from "./user-actions";
import { isSuperAdmin } from "./super-admin-actions";
import { rateLimit } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import {
    deployTicketPanelMessage,
    createTicketChannelDiscord,
    applyTicketChannelOverwrites,
    setMemberChannelPermissionDiscord,
    renameChannelDiscord,
    deleteChannelDiscord,
    editInteractionMessage,
    patchChannelMessage,
    deleteChannelMessage,
    sendChannelMessage,
} from "@/server/discord";
import { captureTicketArchives } from "@/server/tickets/archive";
import { sendTicketCsatSurvey } from "@/server/tickets/csat";
import { clearTicketDraft } from "@/server/tickets/journey-open";
import {
    evaluateAnswers,
    parseTicketForm,
    TICKET_FORM_SCHEMA_VERSION,
    type DiscordActionRow,
    type TicketFormDefinition,
} from "@/lib/tickets/form-schema";
import {
    buildActionRows,
    buildModerationRows,
    buildPanelEmbed,
    buildPanelRows,
    buildTicketAnswersEmbed,
    buildTicketWelcomeEmbed,
    ticketStatusLabel,
} from "@/lib/tickets/embeds";
import { ticketOpeningChannelName } from "@/lib/tickets/channel-naming";
import { resolveTicketLang, ticketLabel, type TicketLang } from "@/lib/tickets/ticket-texts";
import {
    readTicketButtonSettings,
    ticketButtonAccess,
    writeTicketButtonSettings,
    type TicketButtonKey,
    type TicketButtonSettings,
} from "@/lib/tickets/button-config";
import { normalizeTicketIcon } from "@/lib/tickets/ticket-icons";
import { isDiscordSnowflake } from "@/lib/discord-ids";
import { raceWithDeadline } from "@/lib/discord/deadline";
import { syncTicketChannelOrderForGuild } from "@/server/tickets/channel-order";

/**
 * 🎫 Réordonnancement des salons de tickets par état, best-effort et **après**
 * la réponse (jamais dans le budget de 3 s d'une interaction Discord).
 */
function scheduleTicketChannelOrderSync(discordGuildId: string | null | undefined): void {
    if (!discordGuildId) return;
    try {
        after(() => {
            void syncTicketChannelOrderForGuild(discordGuildId);
        });
    } catch {
        // Hors requête (script/test) : la passe reste tentée sans bloquer.
        void syncTicketChannelOrderForGuild(discordGuildId);
    }
}
import {
    renameTicketChannelOnClose,
    renameTicketChannelOnStandby,
    restoreTicketChannelNameOnReopen,
    restoreTicketChannelNameOnStandby,
} from "@/server/tickets/channel-naming";
import { buildTicketStandBy, isTicketStandByActive } from "@/lib/tickets/standby";
import {
    readTicketMessagingSettings,
    readTicketPermissionSettings,
    resolveCategoryClosePolicy,
    resolveTicketChannelPosition,
    TICKET_MOTIF_DUPLICATE_MESSAGE,
    writeTicketPermissionSettings,
    type TicketCsatDestination,
    type TicketMotifButtonOverrides,
} from "@/lib/tickets/category-permissions";
import {
    clampTicketGuildQuotas,
    readTicketPlatformLimits,
    TICKET_PLATFORM_LIMIT_BOUNDS,
    type TicketPlatformLimits,
} from "@/lib/tickets/platform-limits";
import {
    buildTicketOverwrites,
    readChannelPermissions,
    writeChannelPermissions,
    type TicketChannelMatrix,
    type TicketChannelState,
} from "@/lib/tickets/channel-permissions";
import {
    buildTicketCreatorContent,
    buildTicketNotifyContentWithTemplate,
    buildTicketOpeningContent,
    resolveTicketNotifyRoleIds,
} from "@/lib/tickets/notifications";
import {
    actorFromAuthorizationContext,
    decideTicketAccess,
    mergeStaffRoleIds,
    type TicketAuthorizationContext,
} from "@/lib/tickets/access";

export type ActionResponse<T = any> = {
    success: boolean;
    data?: T;
    error?: string;
};

/** Borne d'une note interne (dashboard + modale Discord). */
const TICKET_NOTE_MAX_LENGTH = 2000;

/**
 * Métadonnées de transcript exposées au dashboard — **jamais `storageRef`** (le HTML
 * complet, parfois l'annexe interne, ne doit pas voyager dans le payload RSC).
 */
const TICKET_TRANSCRIPT_META_SELECT = {
    id: true,
    kind: true,
    secretToken: true,
    messageCount: true,
    totalCount: true,
    partial: true,
    sizeBytes: true,
    expiresAt: true,
    revokedAt: true,
    createdAt: true,
} as const;

/** Message unique quand le limiteur refuse une mutation de ticket. */
const TICKET_RATE_LIMIT_MESSAGE = "Trop de requêtes — réessaie dans une minute.";

// =============================================================================
// SCHEMAS
// =============================================================================

const TicketGuildConfigSchema = z.object({
    isEnabled: z.boolean(),
    logChannelId: z.string().nullable().optional(),
    transcriptsChannelId: z.string().nullable().optional(),
    staffRoleIds: z.array(z.string()).default([]),
    maxActiveTicketsPerUser: z.number().min(1).max(5).default(1),
    maxTicketsTotalGuild: z.number().min(5).max(50).default(50),
    // Avis des membres : désactivés par défaut (revue 14/10), le staff les
    // active quand il veut mesurer la satisfaction.
    enableCsat: z.boolean().default(false),
    // Copies des messages : désactivées par défaut (stockage VPS), interrupteur
    // de guilde qui s'ajoute au verrou plateforme.
    enableTranscripts: z.boolean().default(false),
    enableDmNotifications: z.boolean().default(true),
    // ⚠️ `settingsJson` n'est **volontairement pas** accepté ici : il est écrit
    // exclusivement par les actions dédiées (permissions, boutons, messages) qui
    // relisent/normalisent chaque valeur. Un champ brut permettrait de contourner
    // ces lecteurs stricts (boutons, commandes personnalisées, matrice).
});

const TicketPanelSchema = z.object({
    id: z.string().optional(),
    name: z.string().min(1, "Nom du panneau requis"),
    channelId: z.string().min(1, "Salon Discord requis"),
    embedTitle: z.string().min(1, "Titre requis"),
    embedDescription: z.string().min(1, "Description requise"),
    embedColor: z.string().default("#6366f1"),
    embedThumbnail: z.string().nullable().optional(),
    embedImage: z.string().nullable().optional(),
    embedFooter: z.string().nullable().optional(),
    style: z.enum(["BUTTONS", "SELECT_MENU"]).default("BUTTONS"),
    /** ⚠️ v1 — conservé : les panneaux déjà déployés exposent des **catégories**. */
    categoryIds: z.array(z.string()).default([]),
    /** 🆕 v2 — parcours exposés par ce message Discord (l'ordre = celui des boutons). */
    journeyIds: z.array(z.string()).max(25).default([]),
    isActive: z.boolean().default(true),
    deployAfterSave: z.boolean().optional(),
});

// =============================================================================
// 1. CONFIGURATION GUILDE
// =============================================================================

export async function getTicketGuildConfigAction(guildId: string): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        let config = await db.ticketGuildConfig.findUnique({
            where: { guildId: guildConfig.id },
        });

        if (!config) {
            // Nouguildes : avis et copies désactivés par défaut (revue 14/10).
            // Les guildes existantes gardent leurs valeurs (aucune réécriture).
            config = await db.ticketGuildConfig.create({
                data: {
                    guildId: guildConfig.id,
                    isEnabled: true,
                    enableCsat: false,
                    enableTranscripts: false,
                },
            });
        }

        // Plafonds plateforme (God) : le dashboard les affiche en lecture seule.
        const platformLimits = await getTicketPlatformLimits();

        return { success: true, data: { ...config, platformLimits } };
    } catch (error: any) {
        logger.error("[getTicketGuildConfigAction] Error:", error);
        return { success: false, error: error?.message || "Erreur de configuration" };
    }
}

export async function updateTicketGuildConfigAction(
    guildId: string,
    data: z.infer<typeof TicketGuildConfigSchema>
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const parsed = TicketGuildConfigSchema.safeParse(data);
        if (!parsed.success) return { success: false, error: "Données invalides" };

        // 🆕 Plafonds God : une guilde règle en dessous, jamais au-dessus.
        const platformLimits = await getTicketPlatformLimits();
        const quotas = clampTicketGuildQuotas(
            {
                maxActiveTicketsPerUser: parsed.data.maxActiveTicketsPerUser,
                maxTicketsTotalGuild: parsed.data.maxTicketsTotalGuild,
            },
            platformLimits
        );

        const updated = await db.ticketGuildConfig.upsert({
            where: { guildId: guildConfig.id },
            create: {
                guildId: guildConfig.id,
                ...parsed.data,
                ...quotas,
            },
            update: {
                ...parsed.data,
                ...quotas,
            },
        });

        // 🔗 Synchronisation bidirectionnelle avec Pilotage -> Modules (GuildModules.tickets)
        if (parsed.data.isEnabled !== undefined) {
            await db.guildModules.upsert({
                where: { guildId: guildConfig.id },
                create: {
                    guildId: guildConfig.id,
                    tickets: parsed.data.isEnabled,
                },
                update: {
                    tickets: parsed.data.isEnabled,
                },
            }).catch((err) => {
                logger.warn("[updateTicketGuildConfigAction] échec sync GuildModules.tickets", { err });
            });
            const { invalidateModuleCache } = await import("@/server/actions/module-actions");
            await invalidateModuleCache(guildId).catch(() => {});
        }

        revalidatePath(`/dashboard/${guildId}/tickets`);
        revalidatePath(`/dashboard/${guildId}/admin/pilotage`);
        // Le clamp God est silencieux en base : on le dit au dashboard pour
        // qu'il affiche un avertissement au lieu de laisser croire que « 10 » est sauvé.
        const clamped =
            quotas.maxActiveTicketsPerUser !== parsed.data.maxActiveTicketsPerUser ||
            quotas.maxTicketsTotalGuild !== parsed.data.maxTicketsTotalGuild;
        return { success: true, data: { ...updated, clamped, platformLimits } };
    } catch (error: any) {
        logger.error("[updateTicketGuildConfigAction] Error:", error);
        return { success: false, error: error?.message || "Erreur de mise à jour" };
    }
}

/**
 * 🆕 Permissions **globales** du module (sans migration : `settingsJson`).
 * Qui peut fermer par défaut, confirmation exigée, rôles blacklistés.
 */
export async function saveTicketGuildPermissionsAction(
    guildId: string,
    patch: {
        allowUserClose?: boolean;
        requireCloseConfirm?: boolean;
        channelPositionInCategory?: "TOP" | "BOTTOM";
        blacklistRoleIds?: string[];
        /** Matrice Ouvert/Fermé (validée permission par permission, jamais en aveugle). */
        channelPermissions?: TicketChannelMatrix;
        /** Enquête de satisfaction : en privé ou dans le salon fermé. */
        csatDestination?: TicketCsatDestination;
        /** Titre personnalisé de l'embed CSAT. */
        csatTitle?: string;
        /** Description personnalisée de l'embed CSAT. */
        csatDescription?: string;
        /** Langue du bot sur Discord (une seule, jamais doublée). */
        ticketLanguage?: "fr" | "en";
        /**
         * 🆕 Boutons du salon : nom, icône et **droit** de chacun (`settingsJson.buttons`).
         * Un bouton `disabled` est réellement retiré du message.
         */
        buttons?: TicketButtonSettings;
        /** 🏷️ Nom du salon après fermeture (`ticket-clos` par défaut, vide = défaut). */
        closedChannelPattern?: string;
        /** ⏸️ Nom du salon pendant la mise en stand-by (vide = `⏸️-standby-{num}`). */
        standbyChannelPattern?: string;
    }
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const current = await db.ticketGuildConfig.findUnique({
            where: { guildId: guildConfig.id },
            select: { settingsJson: true },
        });

        let next = writeTicketPermissionSettings(current?.settingsJson, {
            allowUserClose: patch.allowUserClose,
            requireCloseConfirm: patch.requireCloseConfirm,
            channelPositionInCategory: patch.channelPositionInCategory,
            blacklistRoleIds: patch.blacklistRoleIds,
            csatDestination: patch.csatDestination,
            ticketLanguage: patch.ticketLanguage,
            csatTitle: patch.csatTitle,
            csatDescription: patch.csatDescription,
            closedChannelPattern: patch.closedChannelPattern,
            standbyChannelPattern: patch.standbyChannelPattern,
        });
        if (patch.channelPermissions) {
            // Relecture stricte : seules les 3 groupes modifiables, booléens exigés.
            const clean = readChannelPermissions({ channelPermissions: patch.channelPermissions });
            next = writeChannelPermissions(next, clean);
        }
        if (patch.buttons) {
            // Relecture stricte (libellé borné, icône bornée, droit dans l'enum) : une
            // configuration illisible ne peut pas ouvrir un accès.
            next = writeTicketButtonSettings(next, readTicketButtonSettings({ buttons: patch.buttons }));
        }

        await db.ticketGuildConfig.upsert({
            where: { guildId: guildConfig.id },
            create: { guildId: guildConfig.id, settingsJson: next },
            update: { settingsJson: next },
        });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true };
    } catch (error: any) {
        logger.error("[saveTicketGuildPermissionsAction] Error:", error);
        return { success: false, error: error?.message || "Erreur enregistrement permissions" };
    }
}

// =============================================================================
// 2. ANCIENNES CATÉGORIES v1 (lecture + migration — l'édition vit dans « Motifs »)
// =============================================================================

export async function getTicketCategoriesAction(guildId: string): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const categories = await db.ticketBotCategory.findMany({
            where: { guildId: guildConfig.id },
            orderBy: { order: "asc" },
        });

        return { success: true, data: categories };
    } catch (error: any) {
        logger.error("[getTicketCategoriesAction] Error:", error);
        return { success: false, error: error?.message || "Erreur récupération catégories" };
    }
}

// =============================================================================
// 3. PANNEAUX DISCORD
// =============================================================================

export async function getTicketPanelsAction(guildId: string): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const panels = await db.ticketBotPanel.findMany({
            where: { guildId: guildConfig.id },
            orderBy: { createdAt: "desc" },
        });

        return { success: true, data: panels };
    } catch (error: any) {
        logger.error("[getTicketPanelsAction] Error:", error);
        return { success: false, error: error?.message || "Erreur récupération panneaux" };
    }
}

export async function saveTicketPanelAction(
    guildId: string,
    data: z.infer<typeof TicketPanelSchema>
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const parsed = TicketPanelSchema.safeParse(data);
        if (!parsed.success) return { success: false, error: "Données invalides" };

        const payload = parsed.data;

        if (payload.categoryIds.length === 0 && payload.journeyIds.length === 0) {
            return { success: false, error: "Expose au moins un parcours (ou une catégorie existante)." };
        }

        // Les parcours choisis doivent appartenir à **cette** guilde (aucun ID croisé).
        if (payload.journeyIds.length > 0) {
            const owned = await db.ticketJourney.count({
                where: { id: { in: payload.journeyIds }, guildId: guildConfig.id },
            });
            if (owned !== new Set(payload.journeyIds).size) {
                return { success: false, error: "Un parcours choisi n'appartient pas à ce serveur." };
            }
        }

        let panel;
        if (payload.id) {
            panel = await db.ticketBotPanel.update({
                where: { id: payload.id, guildId: guildConfig.id },
                data: {
                    name: payload.name,
                    channelId: payload.channelId,
                    embedTitle: payload.embedTitle,
                    embedDescription: payload.embedDescription,
                    embedColor: payload.embedColor,
                    embedThumbnail: payload.embedThumbnail,
                    embedImage: payload.embedImage,
                    embedFooter: payload.embedFooter,
                    style: payload.style,
                    categoryIds: payload.categoryIds,
                    journeyIds: payload.journeyIds,
                    isActive: payload.isActive,
                },
            });
        } else {
            panel = await db.ticketBotPanel.create({
                data: {
                    guildId: guildConfig.id,
                    name: payload.name,
                    channelId: payload.channelId,
                    embedTitle: payload.embedTitle,
                    embedDescription: payload.embedDescription,
                    embedColor: payload.embedColor,
                    embedThumbnail: payload.embedThumbnail,
                    embedImage: payload.embedImage,
                    embedFooter: payload.embedFooter,
                    style: payload.style,
                    categoryIds: payload.categoryIds,
                    journeyIds: payload.journeyIds,
                    isActive: payload.isActive,
                },
            });
        }

        if (payload.deployAfterSave) {
            const deployRes = await deployTicketPanelAction(guildId, panel.id);
            if (!deployRes.success) {
                return {
                    success: true,
                    data: panel,
                    error: `Panneau enregistré en base, mais échec de publication Discord : ${deployRes.error}`,
                };
            }
        }

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: panel };
    } catch (error: any) {
        logger.error("[saveTicketPanelAction] Error:", error);
        return { success: false, error: error?.message || "Erreur enregistrement panneau" };
    }
}

export async function deleteTicketPanelAction(guildId: string, panelId: string): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        await db.ticketBotPanel.delete({
            where: { id: panelId, guildId: guildConfig.id },
        });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true };
    } catch (error: any) {
        logger.error("[deleteTicketPanelAction] Error:", error);
        return { success: false, error: error?.message || "Erreur suppression panneau" };
    }
}

export async function deployTicketPanelAction(guildId: string, panelId: string): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const panel = await db.ticketBotPanel.findUnique({
            where: { id: panelId, guildId: guildConfig.id },
        });
        if (!panel) return { success: false, error: "Panneau introuvable" };

        // 🆕 v2 — un panneau expose les **parcours** publiés et activés qu'il référence.
        // `isPublished` n'était lu par personne : « Publier » un parcours n'avait aucun
        // effet observable, et le ping des rôles n'était jamais envoyé.
        const journeys = await db.ticketJourney.findMany({
            where: {
                id: { in: panel.journeyIds },
                guildId: guildConfig.id,
                isEnabled: true,
                isPublished: true,
            },
            orderBy: [{ order: "asc" }, { name: "asc" }],
        });

        let components = buildPanelRows({
            panelId: panel.id,
            style: panel.style,
            targetKey: "journey",
            targets: journeys.map((journey) => ({
                id: journey.id,
                label: journey.name,
                emoji: journey.emoji,
                style: journey.buttonStyle,
            })),
        });

        // Repli v1 : les panneaux déjà déployés continuent d'ouvrir leurs **catégories**
        // (même message, mêmes boutons — seuls les parcours publiés sont ajoutés au-dessus).
        if (components.length === 0) {
            const categories = await db.ticketBotCategory.findMany({
                where: {
                    id: { in: panel.categoryIds },
                    guildId: guildConfig.id,
                    isEnabled: true,
                },
                orderBy: { order: "asc" },
            });

            components = buildPanelRows({
                panelId: panel.id,
                style: panel.style,
                targetKey: "category",
                targets: categories.map((category) => ({
                    id: category.id,
                    label: category.name,
                    emoji: category.emoji,
                    style: category.buttonStyle,
                })),
            });
        }

        if (components.length === 0) {
            return {
                success: false,
                error: "Aucun parcours publié ni catégorie active : ce panneau n'afficherait aucun bouton",
            };
        }

        const embed = buildPanelEmbed({
            title: panel.embedTitle,
            description: panel.embedDescription,
            color: panel.embedColor,
            footer: panel.embedFooter,
            thumbnail: panel.embedThumbnail,
            image: panel.embedImage,
        });

        const deployRes = await deployTicketPanelMessage(guildId, panel.channelId, {
            messageId: panel.messageId,
            embed,
            components,
        });

        if (!deployRes.success || !deployRes.messageId) {
            return { success: false, error: deployRes.error || "Échec déploiement Discord" };
        }

        // Save Discord message ID
        await db.ticketBotPanel.update({
            where: { id: panel.id },
            data: { messageId: deployRes.messageId },
        });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: { messageId: deployRes.messageId } };
    } catch (error: any) {
        logger.error("[deployTicketPanelAction] Error:", error);
        return { success: false, error: error?.message || "Erreur déploiement panneau" };
    }
}

// =============================================================================
// 4. TICKETS INBOX & OPERATIONS
// =============================================================================

export async function getTicketRecordsAction(
    guildId: string,
    filters: {
        status?: string;
        categoryId?: string;
        /** 🆕 v2 — filtre par type de demande (la boîte sait filtrer les deux générations). */
        journeyId?: string;
        claimedByDiscordId?: string;
        search?: string;
        page?: number;
        perPage?: number;
    } = {}
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const page = Math.max(filters.page || 1, 1);
        const perPage = Math.min(filters.perPage || 30, 100);
        const skip = (page - 1) * perPage;

        const where: any = { guildId: guildConfig.id };

        if (filters.status && filters.status !== "ALL") {
            where.status = filters.status;
        }
        if (filters.categoryId && filters.categoryId !== "ALL") {
            where.categoryId = filters.categoryId;
        }
        if (filters.journeyId && filters.journeyId !== "ALL") {
            where.journeyId = filters.journeyId;
        }
        if (filters.claimedByDiscordId) {
            where.claimedByDiscordId = filters.claimedByDiscordId;
        }
        if (filters.search) {
            const or: Array<Record<string, unknown>> = [
                { creatorDiscordName: { contains: filters.search, mode: "insensitive" } },
                { creatorDiscordId: { contains: filters.search } },
            ];
            // « #12 » ou « 12 » retrouve le ticket n°12 (membre, #ID ou sujet).
            const asNumber = Number.parseInt(filters.search.replace(/^#/, ""), 10);
            if (Number.isFinite(asNumber)) or.push({ ticketNumber: asNumber });
            where.OR = or;
        }

        const [tickets, total] = await Promise.all([
            db.ticketRecord.findMany({
                where,
                include: {
                    category: true,
                    notes: { orderBy: { createdAt: "desc" } },
                    feedback: true,
                    // 🆕 v2 — métadonnées seulement : le HTML complet (`storageRef`) reste
                    // côté serveur et n'est servi que par la route à jeton.
                    transcripts: { select: TICKET_TRANSCRIPT_META_SELECT, orderBy: { createdAt: "desc" } },
                    journey: true,
                },
                orderBy: { createdAt: "desc" },
                skip,
                take: perPage,
            }),
            db.ticketRecord.count({ where }),
        ]);

        return {
            success: true,
            data: {
                tickets,
                total,
                page,
                perPage,
                totalPages: Math.ceil(total / perPage),
            },
        };
    } catch (error: any) {
        logger.error("[getTicketRecordsAction] Error:", error);
        return { success: false, error: error?.message || "Erreur récupération tickets" };
    }
}

export async function getTicketRecordAction(guildId: string, ticketId: string): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const ticket = await db.ticketRecord.findUnique({
            where: { id: ticketId, guildId: guildConfig.id },
            include: {
                category: true,
                notes: { orderBy: { createdAt: "asc" } },
                feedback: true,
                transcripts: { select: TICKET_TRANSCRIPT_META_SELECT, orderBy: { createdAt: "desc" } },
                journey: true,
                auditLogs: { orderBy: { createdAt: "desc" } },
            },
        });

        if (!ticket) return { success: false, error: "Ticket introuvable" };

        return { success: true, data: ticket };
    } catch (error: any) {
        logger.error("[getTicketRecordAction] Error:", error);
        return { success: false, error: error?.message || "Erreur récupération ticket" };
    }
}

/**
 * 🔴 **Identité Discord d'un auteur d'action dashboard.**
 *
 * `getUserContext().id` est un **cuid Prisma** (clé interne), pas un flocon Discord :
 * l'écrire dans une colonne `*DiscordId` ou dans un `<@…>` produisait la mention morte
 * `<@cmlozn4dj000g01mj6d1lz4iw>` (constatée en bêta le 16/10/2026). On n'accepte donc
 * qu'un flocon ; sinon on rend le repli demandé (`null` pour une colonne nullable,
 * `"unknown"` pour une colonne requise) — jamais une valeur inventée.
 */
function resolveActorDiscordId(user: { discordId?: string | null }, fallback?: string): string;
function resolveActorDiscordId(user: { discordId?: string | null }, fallback: null): string | null;
function resolveActorDiscordId(
    user: { discordId?: string | null },
    fallback: string | null = "unknown"
): string | null {
    const snowflake = String(user.discordId ?? "").trim();
    return /^\d{15,21}$/.test(snowflake) ? snowflake : fallback;
}

export async function claimTicketAction(guildId: string, ticketId: string): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const limited = await rateLimit(`ticket:claim:${guildId}:${user.id ?? "anon"}`, 20, 60_000);
        if (!limited.success) return { success: false, error: TICKET_RATE_LIMIT_MESSAGE };

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, ticketConfig: { select: { settingsJson: true } } },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // 🔴 `user.id` (cuid interne) n'est pas un identifiant Discord : le confondre avec
        // un flocon écrivait une fausse identité dans `claimedByDiscordId` et affichait
        // `<@cmlozn4dj000g01mj6d1lz4iw>` au lieu de pinger la personne.
        const claimerDiscordId = resolveActorDiscordId(user, null);
        const claimerName = user.name || "Staff";

        // Garde d'état dans le WHERE : jamais de prise en charge d'un ticket clôturé/refusé.
        const result = await db.ticketRecord.updateMany({
            where: {
                id: ticketId,
                guildId: guildConfig.id,
                status: { in: ["OPEN", "CLAIMED", "PENDING_USER"] },
            },
            data: {
                status: "CLAIMED",
                claimedByDiscordId: claimerDiscordId,
                claimedByName: claimerName,
                claimedAt: new Date(),
            },
        });
        if (result.count === 0) {
            return { success: false, error: "Ticket introuvable ou déjà clôturé." };
        }
        const updated = await db.ticketRecord.findUnique({
            where: { id: ticketId, guildId: guildConfig.id },
            include: {
                category: true,
                journey: true,
            },
        });
        if (!updated) return { success: false, error: "Ticket introuvable" };

        await db.ticketAuditLog.create({
            data: {
                ticketId,
                guildId: guildConfig.id,
                actorDiscordId: claimerDiscordId ?? "unknown",
                actorName: claimerName,
                action: "CLAIM",
                detailsJson: { internalUserId: user.id ?? null },
            },
        });

        // Met à jour l'embed d'accueil Discord en direct et notifie dans le salon
        if (updated.discordChannelId) {
            const settingsJson = (guildConfig.ticketConfig as { settingsJson?: unknown } | null)?.settingsJson;
            const claimLang = resolveTicketLang(
                readTicketMessagingSettings(settingsJson).ticketLanguage
            );
            await patchTicketWelcomeMessage({
                ticketId: updated.id,
                channelId: updated.discordChannelId,
                metadataJson: updated.metadataJson,
                embed: ticketWelcomeEmbedFrom(
                    { ...updated, claimedByDiscordId: claimerDiscordId },
                    { status: "CLAIMED", settingsJson, lang: claimLang }
                ),
                components: buildActionRows({
                    ticketId: updated.id,
                    status: "CLAIMED",
                    lang: claimLang,
                    buttons: readTicketButtonSettings(settingsJson),
                    motifButtons: motifButtonsOf(settingsJson, updated),
                    standBy: updated.standBy ?? null,
                }),
            }).catch(() => {});

            await sendChannelMessage(
                updated.discordChannelId,
                claimerDiscordId
                    ? `🛡️ <@${claimerDiscordId}> (**${claimerName}**) a pris en charge ce ticket.`
                    : `🛡️ **${claimerName}** a pris en charge ce ticket.`
            ).catch(() => {});
        }

        scheduleTicketChannelOrderSync(guildId);
        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: updated };
    } catch (error: any) {
        logger.error("[claimTicketAction] Error:", error);
        return { success: false, error: error?.message || "Erreur claim ticket" };
    }
}

export async function unclaimTicketAction(guildId: string, ticketId: string): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const limited = await rateLimit(`ticket:unclaim:${guildId}:${user.id ?? "anon"}`, 20, 60_000);
        if (!limited.success) return { success: false, error: TICKET_RATE_LIMIT_MESSAGE };

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, ticketConfig: { select: { settingsJson: true } } },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // Garde d'état dans le WHERE : « libérer » ne rouvre jamais un ticket clôturé.
        const result = await db.ticketRecord.updateMany({
            where: {
                id: ticketId,
                guildId: guildConfig.id,
                status: { in: ["OPEN", "CLAIMED", "PENDING_USER"] },
            },
            data: {
                status: "OPEN",
                claimedByDiscordId: null,
                claimedByName: null,
                claimedAt: null,
            },
        });
        if (result.count === 0) {
            return { success: false, error: "Ticket introuvable ou déjà clôturé." };
        }
        const updated = await db.ticketRecord.findUnique({
            where: { id: ticketId, guildId: guildConfig.id },
            include: {
                category: true,
                journey: true,
            },
        });
        if (!updated) return { success: false, error: "Ticket introuvable" };

        await db.ticketAuditLog.create({
            data: {
                ticketId,
                guildId: guildConfig.id,
                actorDiscordId: resolveActorDiscordId(user),
                actorName: user.name || "Staff",
                action: "UNCLAIM",
            },
        });

        // Met à jour l'embed d'accueil Discord en direct et notifie dans le salon
        if (updated.discordChannelId) {
            const settingsJson = (guildConfig.ticketConfig as { settingsJson?: unknown } | null)?.settingsJson;
            const openLang = resolveTicketLang(
                readTicketMessagingSettings(settingsJson).ticketLanguage
            );
            await patchTicketWelcomeMessage({
                ticketId: updated.id,
                channelId: updated.discordChannelId,
                metadataJson: updated.metadataJson,
                embed: ticketWelcomeEmbedFrom(
                    { ...updated, claimedByDiscordId: null },
                    { status: "OPEN", settingsJson, lang: openLang }
                ),
                components: buildActionRows({
                    ticketId: updated.id,
                    status: "OPEN",
                    lang: openLang,
                    buttons: readTicketButtonSettings(settingsJson),
                    motifButtons: motifButtonsOf(settingsJson, updated),
                    standBy: updated.standBy ?? null,
                }),
            }).catch(() => {});

            await sendChannelMessage(
                updated.discordChannelId,
                `🔓 Ce ticket n'est plus assigné et est retourné dans la file générale.`
            ).catch(() => {});
        }

        scheduleTicketChannelOrderSync(guildId);
        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: updated };
    } catch (error: any) {
        logger.error("[unclaimTicketAction] Error:", error);
        return { success: false, error: error?.message || "Erreur unclaim ticket" };
    }
}

export async function addTicketNoteAction(
    guildId: string,
    ticketId: string,
    content: string
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const limited = await rateLimit(`ticket:note:${guildId}:${user.id ?? "anon"}`, 30, 60_000);
        if (!limited.success) return { success: false, error: TICKET_RATE_LIMIT_MESSAGE };

        const cleanContent = typeof content === "string" ? content.trim() : "";
        if (!cleanContent) {
            return { success: false, error: "Contenu de note vide" };
        }
        if (cleanContent.length > TICKET_NOTE_MAX_LENGTH) {
            return { success: false, error: `Note trop longue (${TICKET_NOTE_MAX_LENGTH} caractères maximum).` };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // 🔒 Isolation multi-tenant : le ticket doit appartenir à CETTE guilde avant
        // toute écriture (sinon une note pouvait être injectée dans le ticket d'une autre).
        const ticket = await db.ticketRecord.findUnique({
            where: { id: ticketId, guildId: guildConfig.id },
            select: { id: true },
        });
        if (!ticket) return { success: false, error: "Ticket introuvable" };

        const note = await db.ticketNote.create({
            data: {
                ticketId: ticket.id,
                guildId: guildConfig.id,
                authorDiscordId: resolveActorDiscordId(user),
                authorName: user.name || "Staff",
                content: cleanContent,
            },
        });

        await db.ticketAuditLog.create({
            data: {
                ticketId,
                guildId: guildConfig.id,
                actorDiscordId: resolveActorDiscordId(user),
                actorName: user.name || "Staff",
                action: "NOTE_ADD",
            },
        });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: note };
    } catch (error: any) {
        logger.error("[addTicketNoteAction] Error:", error);
        return { success: false, error: error?.message || "Erreur ajout note" };
    }
}

export async function closeTicketAction(
    guildId: string,
    ticketId: string,
    reason?: string
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const limited = await rateLimit(`ticket:close:${guildId}:${user.id ?? "anon"}`, 20, 60_000);
        if (!limited.success) return { success: false, error: TICKET_RATE_LIMIT_MESSAGE };

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, name: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const ticket = await db.ticketRecord.findUnique({
            where: { id: ticketId, guildId: guildConfig.id },
            include: {
                category: true,
                journey: true,
                notes: true,
                guild: true,
            },
        });
        if (!ticket) return { success: false, error: "Ticket introuvable" };
        // Idempotence : un ticket déjà fermé ne rejoue ni archive, ni CSAT, ni message.
        if (ticket.status === "CLOSED") {
            return { success: true, data: ticket };
        }

        const ticketConfig = await db.ticketGuildConfig.findUnique({
            where: { guildId: guildConfig.id },
        });

        // 1. Archives — **une seule source de vérité** (`captureTicketArchives`) :
        // pagination réelle, document partageable sans notes internes, annexe staff
        // séparée, double verrou plateforme + guilde, échéance issue des **plafonds
        // plateforme** (God, jamais la guilde). Un échec de capture ne bloque pas la clôture.
        const archiveConfig = await ticketArchiveConfig(guildConfig.id);
        let archive: Awaited<ReturnType<typeof captureTicketArchives>>;
        try {
            archive = await captureTicketArchives({
                ticket,
                config: archiveConfig,
                closedByName: user.name || "Staff",
                closedReason: reason ?? null,
            });
        } catch (archiveError) {
            logger.warn("[closeTicketAction] archives indisponibles — clôture poursuivie", {
                ticketId: ticket.id,
                error: archiveError,
            });
            archive = {
                kinds: [],
                captured: 0,
                totalCount: null,
                partial: true,
                note: "Archives indisponibles : capture impossible au moment de la clôture.",
                errors: ["capture impossible"],
            };
        }

        // 2. Update Ticket record — garde d'état dans le WHERE (jamais deux clôtures).
        const closed = await db.ticketRecord.updateMany({
            where: { id: ticket.id, guildId: guildConfig.id, status: { not: "CLOSED" } },
            data: {
                status: "CLOSED",
                closedAt: new Date(),
                // Un ticket fermé n'est jamais « en stand-by » : l'overlay est soldé.
                standBy: Prisma.DbNull,
                // Nullable : si le flocon est inconnu on n'écrit **rien** (jamais un cuid).
                closedByDiscordId: resolveActorDiscordId(user, null),
                closedByName: user.name || "Staff",
                closedReason: reason || "Fermé par le Staff",
            },
        });
        if (closed.count === 0) {
            return { success: true, data: { ...ticket, status: "CLOSED" } };
        }
        const updated =
            (await db.ticketRecord.findUnique({ where: { id: ticket.id } })) ?? {
                ...ticket,
                status: "CLOSED",
            };

        await db.ticketAuditLog.create({
            data: {
                ticketId,
                guildId: guildConfig.id,
                actorDiscordId: resolveActorDiscordId(user),
                actorName: user.name || "Staff",
                action: "CLOSE",
                // L'archive est traçable : nature, complétude et échéance.
                detailsJson: {
                    reason: reason ?? null,
                    archive: { kinds: archive.kinds, partial: archive.partial, note: archive.note },
                },
            },
        });

        // 3. Salon conservé + message de modération (Rouvrir / Copie / Supprimer).
        // La suppression est un geste explicite depuis Discord (`tb:delete_confirm`)
        // ou depuis la boîte de réception — jamais un `void .catch()` silencieux.
        // 🆕 Bascule Ouvert → Fermé de la matrice (le demandeur lit mais n'écrit plus).
        if (ticket.discordChannelId) {
            const closedOverwrites = ticketOverwritesFor({
                ticket: {
                    discordGuildId: ticket.discordGuildId,
                    creatorDiscordId: ticket.creatorDiscordId,
                    categoryId: ticket.categoryId,
                    journeyId: ticket.journeyId,
                },
                staffRoleIds: mergeStaffRoleIds(
                    ticketConfig?.staffRoleIds,
                    ticket.category?.staffRoleIds,
                    ticket.journey?.staffRoleIds
                ),
                settingsJson: (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                state: "closed",
            });
            const applied = await applyTicketChannelOverwrites(ticket.discordChannelId, closedOverwrites);
            if (!applied.success) {
                logger.warn("[closeTicketAction] bascule Fermé non appliquée", {
                    error: applied.error,
                    ticketId: ticket.id,
                });
            }
            // 🏷️ Le salon passe au nom de fermeture défini par le staff (`ticket-clos`).
            await renameTicketChannelOnClose({
                discordChannelId: ticket.discordChannelId,
                naming: {
                    ticketNumber: ticket.ticketNumber,
                    creatorDiscordName: ticket.creatorDiscordName,
                    journey: ticket.journey
                        ? { name: ticket.journey.name, namingPattern: ticket.journey.namingPattern }
                        : null,
                    category: ticket.category ? { name: ticket.category.name } : null,
                },
                settingsJson: (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                ticketId: ticket.id,
            });
            const closeLang = resolveTicketLang(
                readTicketMessagingSettings(
                    (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson
                ).ticketLanguage
            );
            const closeBy = user.name || "Staff";
            const closeButtons = readTicketButtonSettings(
                (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson
            );
            // 🆕 Le message d'accueil du salon **révèle** Rouvrir / Transcript / Supprimer :
            // c'est le même message qui portait « Prendre en charge » et « Fermer le ticket »
            // (un seul endroit à regarder, aucun bouton en double).
            await patchTicketWelcomeMessage({
                ticketId: ticket.id,
                channelId: ticket.discordChannelId,
                metadataJson: ticket.metadataJson,
                embed: ticketWelcomeEmbedFrom(ticket, {
                    status: "CLOSED",
                    settingsJson: (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                    lang: closeLang,
                }),
                components: buildActionRows({
                    ticketId: ticket.id,
                    status: "CLOSED",
                    lang: closeLang,
                    buttons: closeButtons,
                    motifButtons: motifButtonsOf(
                        (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                        ticket
                    ),
                    enableTranscripts: archiveConfig.enableTranscripts,
                }),
            });
            await sendChannelMessage(
                ticket.discordChannelId,
                closeLang === "en"
                    ? `📦 Ticket #${ticket.ticketNumber} closed by **${closeBy}**`
                    : `📦 Ticket #${ticket.ticketNumber} fermé par **${closeBy}**`,
                {
                    embedTitle:
                        closeLang === "en"
                            ? `📦 Ticket #${ticket.ticketNumber} — Closed`
                            : `📦 Ticket #${ticket.ticketNumber} — Fermé`,
                    embedColor: 0x71717a,
                    // 🔇 Le **motif** n'est plus affiché : un membre n'a pas à lire
                    // « Exécution de la commande /bienvenue ». Il reste en base
                    // (`closedReason`), dans l'audit et dans les archives staff.
                    embedDescription:
                        closeLang === "en" ? `Closed by **${closeBy}**` : `Fermé par **${closeBy}**`,
                    embedFooter: `SigilOS Tickets · #${ticket.ticketNumber}`,
                    components: buildModerationRows(
                        ticket.id,
                        closeLang,
                        closeButtons,
                        motifButtonsOf(
                            (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                            ticket
                        ),
                        archiveConfig.enableTranscripts
                    ),
                }
            ).catch((error) => {
                logger.warn("[closeTicketAction] message de modération non envoyé", {
                    error,
                    ticketId: ticket.id,
                });
            });
        }

        // 4. Enquête de satisfaction — **même service que la fermeture depuis Discord**
        // (`sendTicketCsatSurvey`). La fermeture dashboard n'en envoyait aucune : le vote
        // ne partait donc jamais quand un staff fermait depuis la boîte de réception.
        const csat = await sendTicketCsatSurvey({
            ticket: {
                id: ticket.id,
                ticketNumber: ticket.ticketNumber,
                creatorDiscordId: ticket.creatorDiscordId,
                discordChannelId: ticket.discordChannelId,
            },
            guildName: ticket.guild.name,
            motifName: ticket.journey?.name || ticket.category?.name || "Support",
            settingsJson: (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
            enableCsat: ticketConfig?.enableCsat !== false,
        });
        if (!csat.sent && csat.reason !== "disabled") {
            // Jamais un échec muet : l'écran dit « clôturé », le log dit que l'avis n'est
            // pas parti (et pourquoi).
            logger.warn("[closeTicketAction] enquête de satisfaction non envoyée", {
                ticketId: ticket.id,
                reason: csat.reason,
                detail: csat.detail,
            });
        }

        scheduleTicketChannelOrderSync(ticket.discordGuildId || guildId);
        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: updated };
    } catch (error: any) {
        logger.error("[closeTicketAction] Error:", error);
        return { success: false, error: error?.message || "Erreur clôture ticket" };
    }
}

const TICKET_STANDBY_ALLOWED_STATUSES = ["OPEN", "CLAIMED", "PENDING_USER"] as const;

type TicketStandByRow = {
    id: string;
    guildId: string;
    ticketNumber: number;
    status: string;
    discordGuildId: string;
    discordChannelId: string | null;
    creatorDiscordId: string;
    creatorDiscordName: string;
    creatorAvatarUrl?: string | null;
    journeyId?: string | null;
    categoryId?: string | null;
    claimedByDiscordId?: string | null;
    metadataJson?: unknown;
    standBy?: unknown;
    journey?: { name: string; emoji: string | null; namingPattern: string } | null;
    category?: { name: string; emoji?: string | null } | null;
};

/**
 * ⏸️ Cœur partagé de la bascule stand-by (bouton Discord **et** dashboard).
 * Garde l'état dans le `WHERE` (`standBy IS NULL` / `NOT NULL`), conserve `status` et
 * le preneur, trace l'audit, puis applique les effets Discord (renommage, embed,
 * message) sous budget. Re-jouer la même bascule resynchronise sans doublon.
 */
async function applyTicketStandbyState(input: {
    ticket: TicketStandByRow;
    settingsJson: unknown;
    paused: boolean;
    actorDiscordId: string | null;
    actorName: string;
}): Promise<{ success: boolean; changed: boolean; ticket?: any; error?: string; warning?: string }> {
    const { ticket, paused } = input;
    if (!TICKET_STANDBY_ALLOWED_STATUSES.includes(ticket.status as (typeof TICKET_STANDBY_ALLOWED_STATUSES)[number])) {
        return { success: false, changed: false, error: "Ce ticket ne peut pas être mis en stand-by." };
    }

    const state = paused
        ? buildTicketStandBy({
              at: new Date(),
              byDiscordId: input.actorDiscordId,
              byName: input.actorName,
          })
        : null;
    if (paused && !state) {
        return { success: false, changed: false, error: "Impossible d'enregistrer la mise en stand-by." };
    }

    const result = await db.ticketRecord.updateMany({
        where: {
            id: ticket.id,
            guildId: ticket.guildId,
            status: { in: ["OPEN", "CLAIMED", "PENDING_USER"] },
            ...(paused ? { standBy: { equals: Prisma.DbNull } } : { standBy: { not: Prisma.DbNull } }),
        },
        data: { standBy: paused ? (state as never) : Prisma.DbNull },
    });
    const changed = result.count > 0;

    const updated = await db.ticketRecord.findUnique({
        where: { id: ticket.id, guildId: ticket.guildId },
        include: { category: true, journey: true },
    });
    if (!updated) return { success: false, changed: false, error: "Ticket introuvable" };
    if (!TICKET_STANDBY_ALLOWED_STATUSES.includes(updated.status as (typeof TICKET_STANDBY_ALLOWED_STATUSES)[number])) {
        return { success: false, changed: false, error: "Ce ticket ne peut pas être mis en stand-by." };
    }
    if (!changed && isTicketStandByActive(updated.standBy) !== paused) {
        return { success: false, changed: false, error: "Le ticket vient de changer d'état — réessaie." };
    }

    if (changed) {
        await db.ticketAuditLog.create({
            data: {
                ticketId: updated.id,
                guildId: updated.guildId,
                actorDiscordId: input.actorDiscordId ?? "unknown",
                actorName: input.actorName,
                action: paused ? "STANDBY_ON" : "STANDBY_OFF",
                detailsJson: { at: paused ? state?.at ?? null : new Date().toISOString(), byName: input.actorName },
            },
        });
    }

    let warning: string | undefined;
    if (updated.discordChannelId) {
        const settings = input.settingsJson;
        const lang = resolveTicketLang(readTicketMessagingSettings(settings).ticketLanguage);
        const naming = {
            ticketNumber: updated.ticketNumber,
            creatorDiscordName: updated.creatorDiscordName,
            journey: updated.journey
                ? { name: updated.journey.name, namingPattern: updated.journey.namingPattern }
                : null,
            category: updated.category ? { name: updated.category.name } : null,
        };
        const renamePromise = paused
            ? renameTicketChannelOnStandby({
                  discordChannelId: updated.discordChannelId,
                  naming,
                  settingsJson: settings,
                  ticketId: updated.id,
              })
            : restoreTicketChannelNameOnStandby({
                  discordChannelId: updated.discordChannelId,
                  naming,
                  ticketId: updated.id,
              });
        const patchPromise = patchWelcomeWithinDeadline({
            ticketId: updated.id,
            channelId: updated.discordChannelId,
            metadataJson: updated.metadataJson,
            embed: ticketWelcomeEmbedFrom(updated, { status: updated.status, settingsJson: settings, lang }),
            components: buildActionRows({
                ticketId: updated.id,
                status: updated.status,
                lang,
                buttons: readTicketButtonSettings(settings),
                motifButtons: motifButtonsOf(settings, updated),
                standBy: updated.standBy,
            }),
        });
        const messagePromise = sendChannelMessage(
            updated.discordChannelId,
            paused
                ? lang === "en"
                    ? `⏸️ Ticket #${updated.ticketNumber} put on standby by **${input.actorName}**.`
                    : `⏸️ Ticket #${updated.ticketNumber} mis en stand-by par **${input.actorName}**.`
                : lang === "en"
                  ? `▶️ Ticket #${updated.ticketNumber} resumed by **${input.actorName}**.`
                  : `▶️ Ticket #${updated.ticketNumber} repris par **${input.actorName}**.`
        ).catch(() => null);

        const outcome = await raceWithDeadline(
            Promise.all([renamePromise, patchPromise, messagePromise]),
            2_000
        );
        if (outcome.status === "timeout") {
            logger.warn("[TicketStandBy] effets Discord au-delà du budget — poursuivis", {
                ticketId: updated.id,
                paused,
            });
            warning = "Les effets Discord (nom/embed) sont encore en cours.";
        } else {
            const [renameRes] = outcome.value;
            if (renameRes && !renameRes.renamed && renameRes.error) warning = renameRes.error;
        }
    }

    if (updated.discordChannelId) {
        scheduleTicketChannelOrderSync(updated.discordGuildId);
    }

    return { success: true, changed, ticket: updated, warning };
}

/** ⏸️ Bascule stand-by depuis la boîte de réception staff (dashboard). */
export async function setTicketStandbyAction(
    guildId: string,
    ticketId: string,
    paused: boolean
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const limited = await rateLimit(`ticket:standby:${guildId}:${user.id ?? "anon"}`, 20, 60_000);
        if (!limited.success) return { success: false, error: TICKET_RATE_LIMIT_MESSAGE };
        if (typeof paused !== "boolean") return { success: false, error: "État invalide" };

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, ticketConfig: { select: { settingsJson: true } } },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const ticket = await db.ticketRecord.findUnique({
            where: { id: ticketId, guildId: guildConfig.id },
            include: { category: true, journey: true },
        });
        if (!ticket) return { success: false, error: "Ticket introuvable" };

        const res = await applyTicketStandbyState({
            ticket: ticket as unknown as TicketStandByRow,
            settingsJson: (guildConfig.ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
            paused,
            actorDiscordId: resolveActorDiscordId(user, null),
            actorName: user.name || "Staff",
        });
        if (!res.success) return { success: false, error: res.error || "Erreur mise en stand-by" };

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return {
            success: true,
            data: { ...res.ticket, warning: res.warning ?? null, changed: res.changed },
        };
    } catch (error: any) {
        logger.error("[setTicketStandbyAction] Error:", error);
        return { success: false, error: error?.message || "Erreur mise en stand-by" };
    }
}

/** ⏸️ Bascule stand-by depuis le bouton du salon Discord. */
export async function internalHandleTicketStandby(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    ticketId: string;
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string }> {
    try {
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff",
            buttonKey: "standby",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket, config } = guard;
        if (!TICKET_STANDBY_ALLOWED_STATUSES.includes(ticket.status as (typeof TICKET_STANDBY_ALLOWED_STATUSES)[number])) {
            return { success: false, message: "Ce ticket ne peut pas être mis en stand-by." };
        }

        const paused = !isTicketStandByActive(ticket.standBy);
        const res = await applyTicketStandbyState({
            ticket: ticket as unknown as TicketStandByRow,
            settingsJson: (config as { settingsJson?: unknown } | null)?.settingsJson,
            paused,
            actorDiscordId: params.discordUserId,
            actorName: params.discordUserName,
        });
        if (!res.success) return { success: false, message: res.error || "Erreur mise en stand-by" };

        const baseMessage = paused
            ? `⏸️ Ticket #${ticket.ticketNumber} mis en stand-by.`
            : `▶️ Ticket #${ticket.ticketNumber} repris.`;
        return { success: true, message: res.warning ? `${baseMessage} ${res.warning}` : baseMessage };
    } catch (error: any) {
        logger.error("[internalHandleTicketStandby] Error:", error);
        return { success: false, message: error?.message || "Erreur mise en stand-by" };
    }
}

export async function renameTicketAction(
    guildId: string,
    ticketId: string,
    newName: string
): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const limited = await rateLimit(`ticket:rename:${guildId}:${user.id ?? "anon"}`, 20, 60_000);
        if (!limited.success) return { success: false, error: TICKET_RATE_LIMIT_MESSAGE };

        const cleanName = typeof newName === "string" ? newName.trim() : "";
        if (cleanName.length < 3 || cleanName.length > 100) {
            return { success: false, error: "Nom invalide (3 à 100 caractères)." };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const ticket = await db.ticketRecord.findUnique({
            where: { id: ticketId, guildId: guildConfig.id },
        });
        if (!ticket) return { success: false, error: "Ticket introuvable" };
        if (!ticket.discordChannelId) {
            return { success: false, error: "Aucun salon Discord à renommer pour ce ticket." };
        }

        const renamed = await renameChannelDiscord(ticket.discordChannelId, cleanName);
        if (!renamed.success) {
            return { success: false, error: renamed.error || "Le renommage Discord a échoué." };
        }

        await db.ticketAuditLog.create({
            data: {
                ticketId,
                guildId: guildConfig.id,
                actorDiscordId: resolveActorDiscordId(user),
                actorName: user.name || "Staff",
                action: "RENAME",
                detailsJson: { newName: cleanName },
            },
        });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true };
    } catch (error: any) {
        logger.error("[renameTicketAction] Error:", error);
        return { success: false, error: error?.message || "Erreur renommage" };
    }
}

// =============================================================================
// 5. STATS & ANALYTICS
// =============================================================================

export async function getTicketStatsAction(guildId: string): Promise<ActionResponse> {
    try {
        const user = await getUserContext(guildId);
        if (!user.canManageTickets && !user.isAdmin) {
            return { success: false, error: "Non autorisé" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const [openCount, claimedCount, closedCount, totalCount, feedbackAgg] = await Promise.all([
            db.ticketRecord.count({ where: { guildId: guildConfig.id, status: "OPEN" } }),
            db.ticketRecord.count({ where: { guildId: guildConfig.id, status: "CLAIMED" } }),
            db.ticketRecord.count({ where: { guildId: guildConfig.id, status: "CLOSED" } }),
            db.ticketRecord.count({ where: { guildId: guildConfig.id } }),
            db.ticketFeedback.aggregate({
                where: { guildId: guildConfig.id },
                _avg: { rating: true },
                _count: { _all: true },
            }),
        ]);

        const avgCsat =
            feedbackAgg._avg.rating != null
                ? Number(feedbackAgg._avg.rating.toFixed(1))
                : null;

        return {
            success: true,
            data: {
                openCount,
                claimedCount,
                closedCount,
                totalCount,
                avgCsat,
                feedbackCount: feedbackAgg._count._all,
            },
        };
    } catch (error: any) {
        logger.error("[getTicketStatsAction] Error:", error);
        return { success: false, error: error?.message || "Erreur statistiques" };
    }
}

// =============================================================================
// 6. GOD SUPER-ADMIN FLEET
// =============================================================================

export async function getGodTicketBotFleetAction(): Promise<ActionResponse> {
    try {
        const isGod = await isSuperAdmin();
        if (!isGod) return { success: false, error: "Accès SuperAdmin requis" };

        const [guildConfigs, totalOpenTickets, totalTranscripts, totalFeedback, platformRow] = await Promise.all([
            db.guildConfig.findMany({
                select: {
                    id: true,
                    discordGuildId: true,
                    name: true,
                    iconUrl: true,
                    ticketConfig: true,
                    _count: {
                        select: {
                            ticketRecords: true,
                            ticketCategories: true,
                            ticketPanels: true,
                        },
                    },
                },
                orderBy: { name: "asc" },
            }),
            db.ticketRecord.count({ where: { status: { in: ["OPEN", "CLAIMED"] } } }),
            db.ticketTranscript.count(),
            db.ticketFeedback.findMany({ select: { rating: true } }),
            db.platformConfig.findUnique({ where: { id: "singleton" } }),
        ]);

        const globalAvgCsat =
            totalFeedback.length > 0
                ? Number((totalFeedback.reduce((a, b) => a + b.rating, 0) / totalFeedback.length).toFixed(1))
                : null;

        return {
            success: true,
            data: {
                guilds: guildConfigs,
                totalOpenTickets,
                totalTranscripts,
                globalAvgCsat,
                totalFeedbackCount: totalFeedback.length,
                platformLimits: readTicketPlatformLimits(platformRow),
            },
        };
    } catch (error: any) {
        logger.error("[getGodTicketBotFleetAction] Error:", error);
        return { success: false, error: error?.message || "Erreur récupération flotte" };
    }
}

export async function toggleGodTicketBotModuleAction(
    targetGuildId: string,
    enabled: boolean
): Promise<ActionResponse> {
    try {
        const isGod = await isSuperAdmin();
        if (!isGod) return { success: false, error: "Accès SuperAdmin requis" };

        const guildConfig = await db.guildConfig.findFirst({
            where: { OR: [{ id: targetGuildId }, { discordGuildId: targetGuildId }] },
            select: { id: true, discordGuildId: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        await db.ticketGuildConfig.upsert({
            where: { guildId: guildConfig.id },
            create: {
                guildId: guildConfig.id,
                isEnabled: enabled,
                activatedAt: enabled ? new Date() : null,
            },
            update: {
                isEnabled: enabled,
                activatedAt: enabled ? new Date() : null,
            },
        });

        // Also update GuildModules.tickets
        await db.guildModules.upsert({
            where: { guildId: guildConfig.id },
            create: {
                guildId: guildConfig.id,
                tickets: enabled,
            },
            update: {
                tickets: enabled,
            },
        });

        const { invalidateModuleCache } = await import("./module-actions");
        await invalidateModuleCache(guildConfig.discordGuildId);

        revalidatePath("/god/ticket-bot");
        return { success: true };
    } catch (error: any) {
        logger.error("[toggleGodTicketBotModuleAction] Error:", error);
        return { success: false, error: error?.message || "Erreur toggle module" };
    }
}

/**
 * 🆕 Plafonds plateforme (God) : rétention, transcripts, quotas max.
 * Ligne absente ou panne ⇒ **défauts sûrs** (7/7/90 j, caps 5/100) : un ticket
 * continue de s'ouvrir, avec des archives courtes — jamais de stockage illimité.
 */
export async function getTicketPlatformLimits(): Promise<TicketPlatformLimits> {
    try {
        const platform = await db.platformConfig.findUnique({ where: { id: "singleton" } });
        return readTicketPlatformLimits(platform);
    } catch (error: any) {
        logger.warn("[getTicketPlatformLimits] Lecture impossible, défauts sûrs", { error });
        return readTicketPlatformLimits(null);
    }
}

const TicketPlatformLimitsSchema = z.object({
    transcriptsEnabled: z.boolean(),
    retentionArchivesDays: z
        .number()
        .int()
        .min(TICKET_PLATFORM_LIMIT_BOUNDS.retentionArchivesDays.min)
        .max(TICKET_PLATFORM_LIMIT_BOUNDS.retentionArchivesDays.max),
    retentionNotesDays: z
        .number()
        .int()
        .min(TICKET_PLATFORM_LIMIT_BOUNDS.retentionNotesDays.min)
        .max(TICKET_PLATFORM_LIMIT_BOUNDS.retentionNotesDays.max),
    retentionAuditDays: z
        .number()
        .int()
        .min(TICKET_PLATFORM_LIMIT_BOUNDS.retentionAuditDays.min)
        .max(TICKET_PLATFORM_LIMIT_BOUNDS.retentionAuditDays.max),
    maxPerUserCap: z
        .number()
        .int()
        .min(TICKET_PLATFORM_LIMIT_BOUNDS.maxPerUserCap.min)
        .max(TICKET_PLATFORM_LIMIT_BOUNDS.maxPerUserCap.max),
    maxGuildCap: z
        .number()
        .int()
        .min(TICKET_PLATFORM_LIMIT_BOUNDS.maxGuildCap.min)
        .max(TICKET_PLATFORM_LIMIT_BOUNDS.maxGuildCap.max),
});

/**
 * 🆕 Règle les plafonds plateforme (God uniquement, 10/min, fail-closed si le
 * limiteur est en panne — comme les autres écritures God).
 */
export async function setTicketPlatformLimitsAction(data: unknown): Promise<ActionResponse> {
    try {
        const isGod = await isSuperAdmin();
        if (!isGod) return { success: false, error: "Accès SuperAdmin requis" };

        const allowed = await rateLimit("god:ticket-limits", 10, 60_000);
        if (!allowed.success) return { success: false, error: "Trop de requêtes, réessaie dans quelques secondes" };

        const parsed = TicketPlatformLimitsSchema.safeParse(data);
        if (!parsed.success) {
            return { success: false, error: parsed.error.issues[0]?.message || "Données invalides" };
        }

        await db.platformConfig.upsert({
            where: { id: "singleton" },
            create: {
                id: "singleton",
                ticketTranscriptsEnabled: parsed.data.transcriptsEnabled,
                ticketRetentionArchivesDays: parsed.data.retentionArchivesDays,
                ticketRetentionNotesDays: parsed.data.retentionNotesDays,
                ticketRetentionAuditDays: parsed.data.retentionAuditDays,
                ticketMaxPerUserCap: parsed.data.maxPerUserCap,
                ticketMaxGuildCap: parsed.data.maxGuildCap,
            },
            update: {
                ticketTranscriptsEnabled: parsed.data.transcriptsEnabled,
                ticketRetentionArchivesDays: parsed.data.retentionArchivesDays,
                ticketRetentionNotesDays: parsed.data.retentionNotesDays,
                ticketRetentionAuditDays: parsed.data.retentionAuditDays,
                ticketMaxPerUserCap: parsed.data.maxPerUserCap,
                ticketMaxGuildCap: parsed.data.maxGuildCap,
            },
        });

        revalidatePath("/god/ticket-bot");
        return { success: true };
    } catch (error: any) {
        logger.error("[setTicketPlatformLimitsAction] Error:", error);
        return { success: false, error: error?.message || "Erreur enregistrement plafonds" };
    }
}

// =============================================================================
// 8. TICKETS v2 — PARCOURS, FORMULAIRES, ÉQUIPES (configuration lisible)
// =============================================================================

/**
 * Le « parcours » est l'unité que le chef de guilde comprend (« Candidature »,
 * « Contacter le staff »). Ces actions suppriment la saisie d'identifiants : salons,
 * catégories et rôles viennent de **sélecteurs alimentés par l'API Discord**
 * (`DiscordChannelPicker`, `PingRolesSelector`), et le serveur ne croit que ce qu'il
 * **revalide** (appartenance à la guilde, type de salon, existence de l'objet).
 */

const TicketJourneySchema = z.object({
    id: z.string().optional(),
    name: z.string().min(2, "Nom requis (2 caractères minimum)").max(80),
    slug: z
        .string()
        .min(2, "Identifiant requis")
        .max(60)
        .regex(/^[a-z0-9-]+$/, "Identifiant : lettres minuscules, chiffres et tirets"),
    description: z.string().max(300).nullable().optional(),
    emoji: z.string().max(8).default("🎫"),
    buttonStyle: z.enum(["PRIMARY", "SECONDARY", "SUCCESS", "DANGER"]).default("PRIMARY"),
    channelType: z.enum(["CHANNEL_TEXT", "THREAD_PRIVATE"]).default("CHANNEL_TEXT"),
    channelParentId: z.string().nullable().optional(),
    staffRoleIds: z.array(z.string()).max(25).default([]),
    /** Rôles mentionnés à l'ouverture ; vide = on reprend ceux de l'équipe du parcours. */
    notifyRoleIds: z.array(z.string()).max(25).default([]),
    teamId: z.string().nullable().optional(),
    formId: z.string().nullable().optional(),
    namingPattern: z.string().min(1).max(80).default("ticket-{num}"),
    openMode: z.enum(["INSTANT", "APPROVAL"]).default("INSTANT"),
    closePolicy: z.enum(["STAFF_ONLY", "STAFF_OR_CREATOR"]).default("STAFF_ONLY"),
    order: z.number().int().min(0).max(999).default(0),
    isEnabled: z.boolean().default(true),
});

const TicketTeamSchema = z.object({
    id: z.string().optional(),
    name: z.string().min(2, "Nom requis").max(80),
    slug: z
        .string()
        .min(2, "Identifiant requis")
        .max(60)
        .regex(/^[a-z0-9-]+$/, "Identifiant : lettres minuscules, chiffres et tirets"),
    description: z.string().max(300).nullable().optional(),
    staffRoleIds: z.array(z.string()).max(25).default([]),
    notifyRoleIds: z.array(z.string()).max(25).default([]),
    isEnabled: z.boolean().default(true),
});

const TicketFormSaveSchema = z.object({
    id: z.string().optional(),
    name: z.string().min(2, "Nom requis").max(80),
    slug: z
        .string()
        .min(2, "Identifiant requis")
        .max(60)
        .regex(/^[a-z0-9-]+$/, "Identifiant : lettres minuscules, chiffres et tirets"),
    description: z.string().max(300).nullable().optional(),
    /** Brouillon : validé par le contrat v2 (`parseTicketForm`) avant écriture. */
    schema: z.unknown(),
});

/** Garde commune des actions de configuration : `staff:tickets` (ou admin). */
async function requireTicketManager(
    guildId: string
): Promise<{ ok: true; guildId: string; guildInternalId: string } | { ok: false; error: string }> {
    const user = await getUserContext(guildId);
    if (!user.canManageTickets && !user.isAdmin) return { ok: false, error: "Non autorisé" };

    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { id: true },
    });
    if (!guildConfig) return { ok: false, error: "Guilde introuvable" };

    return { ok: true, guildId, guildInternalId: guildConfig.id };
}

/** Un salon parent doit être une **catégorie de cette guilde** (jamais un ID venu d'ailleurs). */
async function isValidCategoryOfGuild(channelId: string | null | undefined, guildId: string): Promise<boolean> {
    if (!channelId) return true;
    const { fetchGuildChannels } = await import("@/server/discord");
    const channels = await fetchGuildChannels(guildId).catch(() => []);
    // `type: 4` = GUILD_CATEGORY dans l'API Discord.
    return channels.some((channel) => channel.id === channelId && channel.type === 4);
}

// ---------------------------------------------------------------------------
// 8.1 Équipes
// ---------------------------------------------------------------------------

export async function listTicketTeamsAction(guildId: string): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const teams = await db.ticketTeam.findMany({
            where: { guildId: guard.guildInternalId },
            orderBy: [{ isEnabled: "desc" }, { name: "asc" }],
        });
        return { success: true, data: teams };
    } catch (error: any) {
        logger.error("[listTicketTeamsAction] Error:", error);
        return { success: false, error: error?.message || "Erreur récupération des équipes" };
    }
}

export async function saveTicketTeamAction(guildId: string, data: unknown): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const parsed = TicketTeamSchema.safeParse(data);
        if (!parsed.success) {
            return { success: false, error: parsed.error.issues[0]?.message || "Données invalides" };
        }
        const payload = parsed.data;

        const duplicate = await db.ticketTeam.findFirst({
            where: {
                guildId: guard.guildInternalId,
                slug: payload.slug,
                ...(payload.id ? { NOT: { id: payload.id } } : {}),
            },
            select: { id: true },
        });
        if (duplicate) return { success: false, error: "Cet identifiant d'équipe est déjà utilisé" };

        const values = {
            name: payload.name,
            slug: payload.slug,
            description: payload.description ?? null,
            staffRoleIds: payload.staffRoleIds,
            notifyRoleIds: payload.notifyRoleIds,
            isEnabled: payload.isEnabled,
        };

        const team = payload.id
            ? await db.ticketTeam.update({ where: { id: payload.id, guildId: guard.guildInternalId }, data: values })
            : await db.ticketTeam.create({ data: { guildId: guard.guildInternalId, ...values } });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: team };
    } catch (error: any) {
        logger.error("[saveTicketTeamAction] Error:", error);
        return { success: false, error: error?.message || "Erreur enregistrement équipe" };
    }
}

export async function deleteTicketTeamAction(guildId: string, teamId: string): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        // Une équipe utilisée par un parcours ne disparaît pas en silence.
        const used = await db.ticketJourney.count({ where: { guildId: guard.guildInternalId, teamId } });
        if (used > 0) return { success: false, error: `Cette équipe est utilisée par ${used} parcours.` };

        await db.ticketTeam.delete({ where: { id: teamId, guildId: guard.guildInternalId } });
        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true };
    } catch (error: any) {
        logger.error("[deleteTicketTeamAction] Error:", error);
        return { success: false, error: error?.message || "Erreur suppression équipe" };
    }
}

// ---------------------------------------------------------------------------
// 8.2 Formulaires versionnés
// ---------------------------------------------------------------------------

export async function listTicketFormsAction(guildId: string): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const forms = await db.ticketForm.findMany({
            where: { guildId: guard.guildInternalId },
            orderBy: { updatedAt: "desc" },
            include: { _count: { select: { versions: true, journeys: true } } },
        });

        return {
            success: true,
            data: forms.map((form) => ({
                id: form.id,
                name: form.name,
                slug: form.slug,
                description: form.description,
                status: form.status,
                currentVersion: form.currentVersion,
                publishedVersion: form.publishedVersion,
                draftSchemaJson: form.draftSchemaJson,
                versionsCount: form._count.versions,
                journeysCount: form._count.journeys,
                updatedAt: form.updatedAt,
            })),
        };
    } catch (error: any) {
        logger.error("[listTicketFormsAction] Error:", error);
        return { success: false, error: error?.message || "Erreur récupération des formulaires" };
    }
}

export async function saveTicketFormAction(guildId: string, data: unknown): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const parsed = TicketFormSaveSchema.safeParse(data);
        if (!parsed.success) {
            return { success: false, error: parsed.error.issues[0]?.message || "Données invalides" };
        }
        const payload = parsed.data;

        // Le brouillon passe le **contrat v2** : aucune question mal formée n'est stockée.
        const formCheck = parseTicketForm(payload.schema);
        if (!formCheck.ok) {
            return { success: false, error: `Formulaire invalide — ${formCheck.errors.slice(0, 3).join(" · ")}` };
        }

        const duplicate = await db.ticketForm.findFirst({
            where: {
                guildId: guard.guildInternalId,
                slug: payload.slug,
                ...(payload.id ? { NOT: { id: payload.id } } : {}),
            },
            select: { id: true },
        });
        if (duplicate) return { success: false, error: "Cet identifiant de formulaire est déjà utilisé" };

        const values = {
            name: payload.name,
            slug: payload.slug,
            description: payload.description ?? null,
            draftSchemaJson: formCheck.form as never,
        };

        const form = payload.id
            ? await db.ticketForm.update({ where: { id: payload.id, guildId: guard.guildInternalId }, data: values })
            : await db.ticketForm.create({ data: { guildId: guard.guildInternalId, ...values } });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: { id: form.id, updatedAt: form.updatedAt } };
    } catch (error: any) {
        logger.error("[saveTicketFormAction] Error:", error);
        // Course entre le pré-contrôle de doublon et l'écriture (double-clic, deux
        // onglets) : message FR, jamais le nom brut de la contrainte (même patron
        // que la création de parcours — constat bêta du 16/10/2026).
        if (error?.code === "P2002") {
            return { success: false, error: TICKET_MOTIF_DUPLICATE_MESSAGE };
        }
        return { success: false, error: error?.message || "Erreur enregistrement formulaire" };
    }
}

export async function publishTicketFormAction(guildId: string, formId: string): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const form = await db.ticketForm.findUnique({
            where: { id: formId, guildId: guard.guildInternalId },
        });
        if (!form) return { success: false, error: "Formulaire introuvable" };

        const check = parseTicketForm(form.draftSchemaJson);
        if (!check.ok) {
            return { success: false, error: `Formulaire invalide — ${check.errors.slice(0, 3).join(" · ")}` };
        }

        const version = form.currentVersion + 1;

        // Version **figée** : c'est elle que les tickets référenceront (réponses relisibles).
        await db.ticketFormVersion.create({
            data: {
                formId: form.id,
                guildId: guard.guildInternalId,
                version,
                schemaJson: check.form as never,
            },
        });

        const updated = await db.ticketForm.update({
            where: { id: form.id },
            data: { currentVersion: version, publishedVersion: version, status: "PUBLISHED" },
        });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: { id: updated.id, publishedVersion: version } };
    } catch (error: any) {
        logger.error("[publishTicketFormAction] Error:", error);
        return { success: false, error: error?.message || "Erreur publication formulaire" };
    }
}

// ---------------------------------------------------------------------------
// 8.3 Parcours — l'unité éditable (point d'entrée, formulaire, équipe, règles)
// ---------------------------------------------------------------------------

export async function listTicketJourneysAction(guildId: string): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const journeys = await db.ticketJourney.findMany({
            where: { guildId: guard.guildInternalId },
            orderBy: [{ order: "asc" }, { name: "asc" }],
            include: {
                form: { select: { id: true, name: true, publishedVersion: true, currentVersion: true } },
                team: { select: { id: true, name: true, staffRoleIds: true } },
                _count: { select: { tickets: true } },
            },
        });

        // Compteur « ouverts » réel : l'historique fermé ne gonfle plus le chiffre.
        // `_count.tickets` reste renvoyé pour compat, mais l'UI lit `openTickets`.
        const openGroups = await db.ticketRecord.groupBy({
            by: ["journeyId"],
            where: {
                guildId: guard.guildInternalId,
                journeyId: { in: journeys.map((journey) => journey.id) },
                status: { in: ["REQUESTED", "OPEN", "CLAIMED", "PENDING_USER", "RESOLVED", "ARCHIVE_FAILED"] },
            },
            _count: { journeyId: true },
        });
        const openByJourney = new Map(
            openGroups.map((group) => [group.journeyId, group._count.journeyId])
        );

        return {
            success: true,
            data: journeys.map((journey) => ({
                ...journey,
                openTickets: openByJourney.get(journey.id) ?? 0,
            })),
        };
    } catch (error: any) {
        logger.error("[listTicketJourneysAction] Error:", error);
        return { success: false, error: error?.message || "Erreur récupération des parcours" };
    }
}

export async function saveTicketJourneyAction(guildId: string, data: unknown): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const parsed = TicketJourneySchema.safeParse(data);
        if (!parsed.success) {
            return { success: false, error: parsed.error.issues[0]?.message || "Données invalides" };
        }
        const payload = parsed.data;

        // 1. Le salon parent, s'il est fourni, doit être une **catégorie de cette guilde**.
        if (!(await isValidCategoryOfGuild(payload.channelParentId, guildId))) {
            return { success: false, error: "La catégorie choisie n'appartient pas à ce serveur." };
        }

        // 2. Équipe et formulaire doivent appartenir à la guilde (aucun ID croisé).
        if (payload.teamId) {
            const team = await db.ticketTeam.findFirst({
                where: { id: payload.teamId, guildId: guard.guildInternalId },
                select: { id: true },
            });
            if (!team) return { success: false, error: "Équipe introuvable dans cette guilde." };
        }

        let formVersion: number | null = null;
        if (payload.formId) {
            const form = await db.ticketForm.findFirst({
                where: { id: payload.formId, guildId: guard.guildInternalId },
                select: { publishedVersion: true },
            });
            if (!form) return { success: false, error: "Formulaire introuvable dans cette guilde." };
            // Un parcours ne s'appuie que sur une version **publiée** : sinon le membre
            // remplirait un brouillon. On refuse en disant quoi faire.
            if (!form.publishedVersion) {
                return { success: false, error: "Ce formulaire n'est pas publié : publie-le d'abord." };
            }
            formVersion = form.publishedVersion;
        }

        const duplicate = await db.ticketJourney.findFirst({
            where: {
                guildId: guard.guildInternalId,
                slug: payload.slug,
                ...(payload.id ? { NOT: { id: payload.id } } : {}),
            },
            select: { id: true },
        });
        if (duplicate) return { success: false, error: "Cet identifiant de parcours est déjà utilisé" };

        const values = {
            name: payload.name,
            slug: payload.slug,
            description: payload.description ?? null,
            emoji: payload.emoji,
            buttonStyle: payload.buttonStyle,
            channelType: payload.channelType,
            channelParentId: payload.channelParentId || null,
            staffRoleIds: payload.staffRoleIds,
            notifyRoleIds: payload.notifyRoleIds,
            teamId: payload.teamId || null,
            formId: payload.formId || null,
            formVersion,
            namingPattern: payload.namingPattern,
            openMode: payload.openMode,
            closePolicy: payload.closePolicy,
            order: payload.order,
            isEnabled: payload.isEnabled,
        };

        const journey = payload.id
            ? await db.ticketJourney.update({
                  where: { id: payload.id, guildId: guard.guildInternalId },
                  data: values,
              })
            : await db.ticketJourney.create({ data: { guildId: guard.guildInternalId, ...values } });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: journey };
    } catch (error: any) {
        logger.error("[saveTicketJourneyAction] Error:", error);
        return { success: false, error: error?.message || "Erreur enregistrement parcours" };
    }
}

export async function publishTicketJourneyAction(guildId: string, journeyId: string): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const journey = await db.ticketJourney.findUnique({
            where: { id: journeyId, guildId: guard.guildInternalId },
            include: { form: { select: { publishedVersion: true, name: true } } },
        });
        if (!journey) return { success: false, error: "Parcours introuvable" };

        if (journey.formId && !journey.form?.publishedVersion) {
            return { success: false, error: `Le formulaire « ${journey.form?.name} » n'est pas publié.` };
        }

        const updated = await db.ticketJourney.update({
            where: { id: journey.id },
            data: {
                isPublished: true,
                publishedAt: new Date(),
                publishedVersion: journey.publishedVersion + 1,
                // La version du formulaire est **figée** à la publication.
                formVersion: journey.form?.publishedVersion ?? null,
            },
        });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: { id: updated.id, publishedVersion: updated.publishedVersion } };
    } catch (error: any) {
        logger.error("[publishTicketJourneyAction] Error:", error);
        return { success: false, error: error?.message || "Erreur publication parcours" };
    }
}

export async function deleteTicketJourneyAction(
    guildId: string,
    journeyId: string,
    force: boolean = false
): Promise<ActionResponse<{ openTickets?: number; canForce?: boolean }>> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        // Compter les tickets liés
        const openTickets = await db.ticketRecord.count({
            where: {
                guildId: guard.guildInternalId,
                journeyId,
                status: { in: ["REQUESTED", "OPEN", "CLAIMED", "PENDING_USER", "RESOLVED", "ARCHIVE_FAILED"] },
            },
        });
        if (openTickets > 0) {
            if (!force) {
                return {
                    success: false,
                    error: `Ce motif est lié à ${openTickets} ticket(s) ouvert(s). Vous pouvez confirmer pour détacher ces tickets et supprimer le motif.`,
                    data: { openTickets, canForce: true },
                };
            }
            // Détacher les tickets avant suppression pour éviter tout blocage
            await db.ticketRecord.updateMany({
                where: { guildId: guard.guildInternalId, journeyId },
                data: { journeyId: null },
            });
        }

        await db.ticketJourney.delete({ where: { id: journeyId, guildId: guard.guildInternalId } });
        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true };
    } catch (error: any) {
        logger.error("[deleteTicketJourneyAction] Error:", error);
        return { success: false, error: error?.message || "Erreur suppression motif" };
    }
}

/** Supprime définitivement un ticket (et son salon Discord s'il existe). */
export async function deleteTicketRecordAction(guildId: string, ticketId: string): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const limited = await rateLimit(`ticket:delete-record:${guildId}:${guard.guildInternalId}`, 20, 60_000);
        if (!limited.success) return { success: false, error: TICKET_RATE_LIMIT_MESSAGE };

        const ticket = await db.ticketRecord.findUnique({
            where: { id: ticketId, guildId: guard.guildInternalId },
        });
        if (!ticket) return { success: false, error: "Ticket introuvable" };

        if (ticket.discordChannelId) {
            await deleteChannelDiscord(ticket.discordChannelId).catch(() => null);
        }

        await db.ticketRecord.delete({ where: { id: ticket.id } });
        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true };
    } catch (error: any) {
        logger.error("[deleteTicketRecordAction] Error:", error);
        return { success: false, error: error?.message || "Erreur suppression ticket" };
    }
}

// ---------------------------------------------------------------------------
// 8.4 Motifs — l'unité unique du dashboard (parcours + questionnaire, publiés
// d'office). Remplace l'onglet « Parcours » et « Catégories & Modals ».
// ---------------------------------------------------------------------------

const TicketMotifSaveSchema = z.object({
    journeyId: z.string().optional(),
    name: z.string().min(2, "Nom requis (2 caractères minimum)").max(80),
    slug: z
        .string()
        .min(2, "Identifiant requis")
        .max(60)
        .regex(/^[a-z0-9-]+$/, "Identifiant : lettres minuscules, chiffres et tirets"),
    description: z.string().max(300).nullable().optional(),
    emoji: z.string().max(32).default("🎫"),
    buttonStyle: z.enum(["PRIMARY", "SECONDARY", "SUCCESS", "DANGER"]).default("PRIMARY"),
    channelParentId: z.string().nullable().optional(),
    staffRoleIds: z.array(z.string().regex(/^\d{5,}$/)).max(25).default([]),
    notifyRoleIds: z.array(z.string().regex(/^\d{5,}$/)).max(25).default([]),
    namingPattern: z.string().min(1).max(80).default("ticket-{num}"),
    closePolicy: z.enum(["STAFF_ONLY", "STAFF_OR_CREATOR"]).default("STAFF_OR_CREATOR"),
    requireConfirm: z.boolean().default(true),
    channelPositionInCategory: z.enum(["TOP", "BOTTOM"]).optional(),
    additionalRoleIds: z.array(z.string().regex(/^\d{5,}$/)).max(25).default([]),
    welcomeMessage: z.string().max(2000).nullable().optional(),
    /**
     * 🆕 **Qui peut ouvrir** ce motif (RBAC). Vide = tout le monde ; sinon, seuls ces rôles
     * (l'admin Discord passe toujours). Vérifié au clic du panneau, refus motivé.
     */
    allowedRoleIds: z.array(z.string().regex(/^\d{5,}$/)).max(25).default([]),
    /** 🆕 Interrupteur « prévenir l'équipe à l'ouverture » (défaut : oui). */
    notifyEnabled: z.boolean().default(true),
    /** 🆕 Message personnalisé envoyé avec le ping des rôles (`{membre}`, `{motif}`, `{numero}`). */
    notifyMessage: z.string().max(900).nullable().optional(),
    /** 🆕 Message personnalisé envoyé au demandeur (`{membre}` = sa mention). */
    creatorMessage: z.string().max(900).nullable().optional(),
    /**
     * 🆕 **Boutons surchargés pour CE motif** (héritage du global sinon) : par
     * bouton, `disabled` retire le bouton de ce salon, `label` le renomme.
     * Emoji, couleur et droit restent réglés dans `Configuration`.
     */
    motifButtons: z
        .record(
            z.enum(["claim", "standby", "close", "reopen", "transcript", "delete"]),
            z.object({
                disabled: z.boolean().default(false),
                label: z.string().max(80).nullable().optional(),
            })
        )
        .optional(),
    isEnabled: z.boolean().default(true),
    order: z.number().int().min(0).max(999).default(0),
    /** Questionnaire (4 natures, 20 au plus) : validé par le contrat v2. */
    questions: z.array(z.unknown()).max(20).default([]),
});

/**
 * Enregistre un motif **et** son questionnaire, publiés d'office :
 * parcours (toujours `isPublished`, `INSTANT`, salon texte) + formulaire
 * (nouvelle version figée seulement si le questionnaire a changé) + réglages
 * de fermeture dans `settingsJson` (clé = `journeyId`, sans migration).
 */
export async function saveTicketMotifAction(guildId: string, data: unknown): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const parsed = TicketMotifSaveSchema.safeParse(data);
        if (!parsed.success) {
            return { success: false, error: parsed.error.issues[0]?.message || "Données invalides" };
        }
        const payload = parsed.data;

        if (!(await isValidCategoryOfGuild(payload.channelParentId, guildId))) {
            return { success: false, error: "La catégorie choisie n'appartient pas à ce serveur." };
        }

        const duplicate = await db.ticketJourney.findFirst({
            where: {
                guildId: guard.guildInternalId,
                slug: payload.slug,
                ...(payload.journeyId ? { NOT: { id: payload.journeyId } } : {}),
            },
            select: { id: true },
        });
        if (duplicate) return { success: false, error: "Cet identifiant de motif est déjà utilisé" };

        // 1. Questionnaire → contrat v2 (4 natures acceptées, 20 au plus).
        const rawFields = payload.questions as Array<Record<string, unknown>>;
        const normalizedFields = rawFields.map((question, index) => ({
            id: `q${index + 1}`,
            ...(question as Record<string, unknown>),
        }));
        const formCheck = parseTicketForm({ schemaVersion: TICKET_FORM_SCHEMA_VERSION, fields: normalizedFields });
        if (!formCheck.ok) {
            return { success: false, error: `Questionnaire invalide — ${formCheck.errors.slice(0, 3).join(" · ")}` };
        }
        for (const field of formCheck.form.fields) {
            if (field.kind !== "text_short" && field.kind !== "text_long" && field.kind !== "yes_no" && field.kind !== "select") {
                return { success: false, error: `« ${field.label} » : nature non proposée dans l'éditeur.` };
            }
        }

        // 2. Parcours (équipe : aucune — les rôles vivent sur le motif).
        const emoji = normalizeTicketIcon(payload.emoji);
        const journeyValues = {
            name: payload.name,
            slug: payload.slug,
            description: payload.description ?? null,
            emoji,
            buttonStyle: payload.buttonStyle,
            channelType: "CHANNEL_TEXT" as const,
            channelParentId: payload.channelParentId || null,
            staffRoleIds: payload.staffRoleIds,
            notifyRoleIds: payload.notifyRoleIds,
            teamId: null,
            namingPattern: payload.namingPattern,
            openMode: "INSTANT" as const,
            closePolicy: payload.closePolicy,
            order: payload.order,
            isEnabled: payload.isEnabled,
        };

        let journey: { id: string; publishedAt: Date | null };
        try {
            journey =
                payload.journeyId
                    ? await db.ticketJourney.update({
                          where: { id: payload.journeyId, guildId: guard.guildInternalId },
                          data: { ...journeyValues, formId: undefined, formVersion: undefined },
                      })
                    : await db.ticketJourney.create({
                          data: {
                              guildId: guard.guildInternalId,
                              ...journeyValues,
                              isPublished: true,
                              publishedAt: new Date(),
                              publishedVersion: 1,
                          },
                      });
        } catch (error: any) {
            // Course entre deux enregistrements simultanés (le pré-contrôle de
            // doublon ci-dessus ne couvre pas la concurrence) : message FR, jamais
            // le nom brut de la contrainte.
            if (error?.code === "P2002") {
                return { success: false, error: TICKET_MOTIF_DUPLICATE_MESSAGE };
            }
            throw error;
        }

        // 3. Formulaire lié (`q-<slug>`) : nouvelle version figée si changé.
        const formSlug = `q-${payload.slug}`.slice(0, 60);
        let form = await db.ticketForm.findFirst({
            where: { guildId: guard.guildInternalId, slug: formSlug },
            include: { versions: { orderBy: { version: "desc" }, take: 1 } },
        });
        if (!form) {
            try {
                form = await db.ticketForm.create({
                    data: {
                        guildId: guard.guildInternalId,
                        name: `Questionnaire — ${payload.name}`.slice(0, 80),
                        slug: formSlug,
                        description: null,
                        draftSchemaJson: formCheck.form as never,
                    },
                    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
                });
            } catch (error: any) {
                // `q-<slug>` créé entre le `findFirst` et le `create` (double-clic,
                // deux onglets) : on reprend le formulaire gagnant au lieu d'échouer.
                if (error?.code !== "P2002") throw error;
                const winner = await db.ticketForm.findFirst({
                    where: { guildId: guard.guildInternalId, slug: formSlug },
                    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
                });
                if (!winner) return { success: false, error: TICKET_MOTIF_DUPLICATE_MESSAGE };
                form = winner;
            }
        } else if (JSON.stringify(form.draftSchemaJson) !== JSON.stringify(formCheck.form)) {
            form = await db.ticketForm.update({
                where: { id: form.id },
                data: { draftSchemaJson: formCheck.form as never },
                include: { versions: { orderBy: { version: "desc" }, take: 1 } },
            });
        }

        const lastSchema = form.versions[0]?.schemaJson;
        let formVersion = form.publishedVersion;
        if (formCheck.form.fields.length > 0) {
            if (!form.publishedVersion || JSON.stringify(lastSchema) !== JSON.stringify(formCheck.form)) {
                const version = form.currentVersion + 1;
                await db.ticketFormVersion.create({
                    data: {
                        formId: form.id,
                        guildId: guard.guildInternalId,
                        version,
                        schemaJson: formCheck.form as never,
                    },
                });
                await db.ticketForm.update({
                    where: { id: form.id },
                    data: { currentVersion: version, publishedVersion: version, status: "PUBLISHED" },
                });
                formVersion = version;
            }
        } else {
            formVersion = null;
        }

        journey = await db.ticketJourney.update({
            where: { id: journey.id },
            data: {
                formId: formCheck.form.fields.length > 0 ? form.id : null,
                formVersion,
                isPublished: true,
                publishedAt: journey.publishedAt ?? new Date(),
            },
        });

        // 4. Fermeture du motif dans `settingsJson` (clé = `journeyId`).
        const current = await db.ticketGuildConfig.findUnique({
            where: { guildId: guard.guildInternalId },
            select: { settingsJson: true },
        });
        const next = writeTicketPermissionSettings(current?.settingsJson, {
            category: {
                id: journey.id,
                override: {
                    closePolicy: payload.closePolicy,
                    requireConfirm: payload.requireConfirm,
                    ...(payload.channelPositionInCategory
                        ? { channelPositionInCategory: payload.channelPositionInCategory }
                        : {}),
                    // 🆕 RBAC d'ouverture : la liste est écrite **même vide** (elle porte le
                    // choix explicite « tout le monde »), l'interrupteur est toujours écrit.
                    allowedRoleIds: payload.allowedRoleIds,
                    notifyEnabled: payload.notifyEnabled,
                    ...(payload.additionalRoleIds.length > 0
                        ? { additionalRoleIds: payload.additionalRoleIds }
                        : {}),
                    ...(payload.welcomeMessage?.trim()
                        ? { welcomeMessage: payload.welcomeMessage.trim() }
                        : {}),
                    ...(payload.notifyMessage?.trim()
                        ? { notifyMessage: payload.notifyMessage.trim() }
                        : {}),
                    ...(payload.creatorMessage?.trim()
                        ? { creatorMessage: payload.creatorMessage.trim() }
                        : {}),
                    // 🆕 Surcharge de boutons du motif (seules les cases non
                    // héritées sont stockées : retiré et/ou renommé).
                    ...((() => {
                        const entries = Object.entries(payload.motifButtons ?? {}).flatMap(
                            ([key, value]) => {
                                const label = value.label?.trim().slice(0, 80) ?? "";
                                if (!value.disabled && !label) return [];
                                return [[key, { ...(value.disabled ? { disabled: true } : {}), ...(label ? { label } : {}) }]];
                            }
                        );
                        return entries.length > 0 ? { buttons: Object.fromEntries(entries) } : {};
                    })()),
                },
            },
        });
        await db.ticketGuildConfig.upsert({
            where: { guildId: guard.guildInternalId },
            create: { guildId: guard.guildInternalId, settingsJson: next },
            update: { settingsJson: next },
        });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: { id: journey.id, formId: form.id } };
    } catch (error: any) {
        logger.error("[saveTicketMotifAction] Error:", error);
        // Jamais de nom de contrainte brut côté client (ex. `TicketForm_guildId_slug_key`).
        if (error?.code === "P2002") {
            return { success: false, error: TICKET_MOTIF_DUPLICATE_MESSAGE };
        }
        return { success: false, error: error?.message || "Erreur enregistrement motif" };
    }
}

/**
 * Active/désactive un motif (visible ou non sur les panneaux Discord).
 * Le questionnaire publié reste figé : on ne touche qu'à `isEnabled`.
 */
export async function setTicketMotifEnabledAction(
    guildId: string,
    journeyId: string,
    isEnabled: boolean
): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const journey = await db.ticketJourney.findFirst({
            where: { id: journeyId, guildId: guard.guildInternalId },
            select: { id: true },
        });
        if (!journey) return { success: false, error: "Motif introuvable dans cette guilde" };

        await db.ticketJourney.update({ where: { id: journey.id }, data: { isEnabled } });
        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true };
    } catch (error: any) {
        logger.error("[setTicketMotifEnabledAction] Error:", error);
        return { success: false, error: error?.message || "Erreur mise à jour motif" };
    }
}

/**
 * Migration « tout passer en Motifs » : chaque `TicketBotCategory` devient un
 * parcours publié (+ questionnaire publié). Idempotente (reprise sans doublon
 * via `settingsJson.migratedCategories`), les tickets existants gardent leur
 * `categoryId`, les panneaux sont **basculés sur les parcours** (leurs
 * `categoryIds` héritées sont retirées : un panneau migré n'ouvre plus que des
 * types de demande — l'admin le redéploie pour publier).
 */
export async function migrateCategoriesToMotifsAction(guildId: string): Promise<ActionResponse> {
    try {
        const guard = await requireTicketManager(guildId);
        if (!guard.ok) return { success: false, error: guard.error };

        const { convertLegacyCategoryQuestions, motifQuestionsToDefinition } = await import(
            "@/lib/tickets/motif-fields"
        );

        const [categories, panels, config] = await Promise.all([
            db.ticketBotCategory.findMany({
                where: { guildId: guard.guildInternalId },
                orderBy: { order: "asc" },
            }),
            db.ticketBotPanel.findMany({ where: { guildId: guard.guildInternalId } }),
            db.ticketGuildConfig.findUnique({ where: { guildId: guard.guildInternalId } }),
        ]);

        const rawSettings =
            config?.settingsJson && typeof config.settingsJson === "object" && !Array.isArray(config.settingsJson)
                ? { ...(config.settingsJson as Record<string, unknown>) }
                : {};
        const migrated = (
            rawSettings.migratedCategories && typeof rawSettings.migratedCategories === "object"
                ? { ...(rawSettings.migratedCategories as Record<string, string>) }
                : {}
        ) as Record<string, string>;
        const permissionSettings = readTicketPermissionSettings(config?.settingsJson);

        let created = 0;
        let skipped = 0;

        for (const category of categories) {
            const existingId = migrated[category.id];
            if (existingId) {
                const stillThere = await db.ticketJourney.findFirst({
                    where: { id: existingId, guildId: guard.guildInternalId },
                    select: { id: true },
                });
                if (stillThere) {
                    skipped += 1;
                    continue;
                }
            }

            const questions = convertLegacyCategoryQuestions(category.formSchemaJson);
            const built = motifQuestionsToDefinition(questions);

            const baseSlug = category.slug.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-").slice(0, 60) || `motif-${created + 1}`;
            let slug = baseSlug;
            let attempt = 2;
            while (
                await db.ticketJourney.findFirst({
                    where: { guildId: guard.guildInternalId, slug },
                    select: { id: true },
                })
            ) {
                slug = `${baseSlug.slice(0, 57)}-${attempt}`;
                attempt += 1;
            }

            const formSlug = `q-${slug}`.slice(0, 60);
            // Idempotence : deux catégories v1 peuvent se normaliser vers le même
            // `q-<slug>` (ex. « Candidature » / « candidature »), et une migration
            // rejouée après un état partiel retrouve un formulaire orphelin — on le
            // réutilise au lieu d'exploser en P2002 brut (constat bêta du 16/10/2026).
            let form = await db.ticketForm.findFirst({
                where: { guildId: guard.guildInternalId, slug: formSlug },
                include: { versions: { orderBy: { version: "desc" }, take: 1 } },
            });
            if (!form) {
                try {
                    form = await db.ticketForm.create({
                        data: {
                            guildId: guard.guildInternalId,
                            name: `Questionnaire — ${category.name}`.slice(0, 80),
                            slug: formSlug,
                            description: null,
                            draftSchemaJson: (built.ok ? built.form : { schemaVersion: 2, fields: [] }) as never,
                            currentVersion: 1,
                            publishedVersion: 1,
                            status: "PUBLISHED",
                        },
                        include: { versions: { orderBy: { version: "desc" }, take: 1 } },
                    });
                } catch (error: any) {
                    // Créé entre le `findFirst` et le `create` (migration ouverte dans
                    // deux onglets) : on reprend le gagnant, même patron que le motif.
                    if (error?.code !== "P2002") throw error;
                    const winner = await db.ticketForm.findFirst({
                        where: { guildId: guard.guildInternalId, slug: formSlug },
                        include: { versions: { orderBy: { version: "desc" }, take: 1 } },
                    });
                    if (!winner) return { success: false, error: TICKET_MOTIF_DUPLICATE_MESSAGE };
                    form = winner;
                }
            }
            if (built.ok && built.form.fields.length > 0) {
                await db.ticketFormVersion.create({
                    data: { formId: form.id, guildId: guard.guildInternalId, version: 1, schemaJson: built.form as never },
                });
            }

            const override = permissionSettings.categories[category.id];
            const journey = await db.ticketJourney.create({
                data: {
                    guildId: guard.guildInternalId,
                    name: category.name.slice(0, 80),
                    slug,
                    description: category.description?.slice(0, 300) ?? null,
                    emoji: normalizeTicketIcon(category.emoji),
                    buttonStyle: category.buttonStyle,
                    channelType: "CHANNEL_TEXT",
                    channelParentId: category.channelParentId,
                    staffRoleIds: category.staffRoleIds,
                    notifyRoleIds: [],
                    teamId: null,
                    formId: built.ok && built.form.fields.length > 0 ? form.id : null,
                    formVersion: built.ok && built.form.fields.length > 0 ? 1 : null,
                    namingPattern: category.namingPattern.slice(0, 80),
                    openMode: "INSTANT",
                    closePolicy: override?.closePolicy ?? (permissionSettings.allowUserClose ? "STAFF_OR_CREATOR" : "STAFF_ONLY"),
                    order: category.order,
                    isEnabled: category.isEnabled,
                    isPublished: true,
                    publishedAt: new Date(),
                    publishedVersion: 1,
                },
            });

            migrated[category.id] = journey.id;
            if (override) {
                const current2 = await db.ticketGuildConfig.findUnique({
                    where: { guildId: guard.guildInternalId },
                    select: { settingsJson: true },
                });
                const next2 = writeTicketPermissionSettings(current2?.settingsJson, {
                    category: { id: journey.id, override },
                });
                await db.ticketGuildConfig.upsert({
                    where: { guildId: guard.guildInternalId },
                    create: { guildId: guard.guildInternalId, settingsJson: next2 },
                    update: { settingsJson: next2 },
                });
            }

            for (const panel of panels) {
                if (panel.categoryIds.includes(category.id) && !panel.journeyIds.includes(journey.id)) {
                    await db.ticketBotPanel.update({
                        where: { id: panel.id },
                        data: {
                            journeyIds: [...panel.journeyIds, journey.id],
                            // Le panneau ne sert plus l'ancienne catégorie : vieux
                            // boutons morts à la source (l'admin redéploie derrière).
                            categoryIds: panel.categoryIds.filter((id: string) => id !== category.id),
                        },
                    });
                }
            }

            created += 1;
        }

        rawSettings.migratedCategories = migrated;
        await db.ticketGuildConfig.upsert({
            where: { guildId: guard.guildInternalId },
            create: { guildId: guard.guildInternalId, settingsJson: rawSettings },
            update: { settingsJson: rawSettings },
        });

        revalidatePath(`/dashboard/${guildId}/tickets`);
        return { success: true, data: { migrated: created, skipped } };
    } catch (error: any) {
        logger.error("[migrateCategoriesToMotifsAction] Error:", error);
        // Filet : aucun nom de contrainte brut côté client, même sur une course
        // non couverte par les reprises ci-dessus.
        if (error?.code === "P2002") {
            return { success: false, error: TICKET_MOTIF_DUPLICATE_MESSAGE };
        }
        return { success: false, error: error?.message || "Erreur migration motifs" };
    }
}

// =============================================================================
// 7. INTERNAL DISCORD INTERACTION ENGINE
// =============================================================================






/**
 * 🔒 Garde **commune** des actions de ticket déclenchées depuis Discord.
 *
 * Constat P0-2 de l'audit du 24/09/2026 : aucun des handlers ne vérifiait la guilde,
 * le rôle ou l'identité. Cette fonction applique **une seule** règle :
 *   1. le ticket doit exister **et appartenir à la guilde de l'interaction** ;
 *   2. l'acteur doit avoir le niveau d'accès exigé (`decideTicketAccess`), les rôles
 *      staff étant la fusion *config guilde + catégorie v1 + parcours + équipe* ;
 *   3. un refus est **motivé** et n'écrit rien (aucune mutation avant ce point).
 *
 * La route fournit le contexte (`TicketAuthorizationContext`) — jamais le client.
 */
/**
 * 🔐 **RBAC par bouton** (demande user du 16/10/2026) : le droit effectif est celui réglé
 * pour CE bouton (`settingsJson.buttons`), sinon le défaut du module. `disabled` retire le
 * bouton ⇒ l'action est refusée même si un ancien message le porte encore (fail-closed).
 */
export async function guardTicketAction(input: {
    ticketId: string;
    discordGuildId: string;
    access: "staff" | "creator" | "staff_or_creator";
    /** Bouton du salon concerné — porte le réglage de droit du serveur. */
    buttonKey?: TicketButtonKey;
    actor: TicketAuthorizationContext;
}) {
    const ticket = await db.ticketRecord.findUnique({
        where: { id: input.ticketId },
        include: {
            category: true,
            journey: { include: { team: true } },
            guild: true,
            notes: { orderBy: { createdAt: "asc" } },
        },
    });

    if (!ticket) return { ok: false as const, message: "Ticket introuvable" };

    if (ticket.discordGuildId !== input.discordGuildId) {
        // Isolation multi-tenant : un ticket d'un autre serveur n'est jamais actionnable.
        return { ok: false as const, message: "Ce ticket n'appartient pas à ce serveur." };
    }

    const config = await db.ticketGuildConfig.findUnique({ where: { guildId: ticket.guildId } });
    const staffRoleIds = mergeStaffRoleIds(
        config?.staffRoleIds,
        ticket.category?.staffRoleIds,
        ticket.journey?.staffRoleIds,
        ticket.journey?.team?.staffRoleIds
    );

    // v1 (motifs) : politique lue dans `settingsJson` (aucune migration) ;
    // v2 (parcours) : politique publiée du parcours, prioritaire.
    const permissionSettings = readTicketPermissionSettings(
        (config as { settingsJson?: unknown } | null)?.settingsJson
    );
    const closePolicy =
        ticket.journey?.closePolicy ??
        resolveCategoryClosePolicy(permissionSettings, ticket.categoryId);

    // 🆕 Le réglage du bouton est lu **ici** (jamais côté client) : `disabled` refuse, et
    // un niveau « équipe ou demandeur » est offert au demandeur — la politique de clôture
    // du motif reste prioritaire (`STAFF_ONLY` ⇒ équipe seule).
    const buttonSettings = readTicketButtonSettings(
        (config as { settingsJson?: unknown } | null)?.settingsJson
    );
    if (input.buttonKey && ticketButtonAccess(input.buttonKey, buttonSettings) === "disabled") {
        return { ok: false as const, message: "🚫 Ce bouton est désactivé pour ce serveur." };
    }
    const effectiveAccess = input.buttonKey
        ? (ticketButtonAccess(input.buttonKey, buttonSettings) as "staff" | "staff_or_creator")
        : input.access;

    const decision = decideTicketAccess({
        access: effectiveAccess,
        actor: actorFromAuthorizationContext(input.actor),
        staffRoleIds,
        creatorDiscordId: ticket.creatorDiscordId,
        closePolicy,
    });

    if (!decision.allowed) {
        logger.warn("[tickets] action refusée par le gate d'accès", {
            ticketId: ticket.id,
            access: input.access,
            actor: input.actor.discordUserId,
        });
        return { ok: false as const, message: decision.reason };
    }

    return { ok: true as const, ticket, staffRoleIds, as: decision.as, config };
}

/**
 * 🆕 Config d'archive effective : **double verrou** — la plateforme (God, durées
 * et interrupteur global) **et** la guilde (son interrupteur `enableTranscripts`).
 * Les deux doivent être ouverts pour écrire des copies, sinon rien n'est stocké
 * (le VPS ne gonfle jamais par défaut). Les durées restent God (VPS).
 */
async function ticketArchiveConfig(guildInternalId?: string): Promise<{
    enableTranscripts: boolean;
    transcriptRetentionDays: number;
}> {
    const limits = await getTicketPlatformLimits();
    let guildEnabled = true;
    if (guildInternalId) {
        const guildConfig = await db.ticketGuildConfig.findUnique({
            where: { guildId: guildInternalId },
            select: { enableTranscripts: true },
        });
        // Ligne absente ou colonne à faux (nouveaux défauts) : pas de copies.
        guildEnabled = guildConfig?.enableTranscripts === true;
    }
    return {
        enableTranscripts: limits.transcriptsEnabled && guildEnabled,
        transcriptRetentionDays: limits.retentionArchivesDays,
    };
}

/**
 * 🆕 Overwrites Discord d'un ticket pour un état (matrice du dashboard, sans migration).
 * Rôles invités lus dans `settingsJson.categories[<categoryId ?? journeyId>]`.
 */
function ticketOverwritesFor(input: {
    ticket: {
        discordGuildId: string;
        creatorDiscordId: string;
        categoryId?: string | null;
        journeyId?: string | null;
    };
    staffRoleIds: string[];
    settingsJson: unknown;
    state: TicketChannelState;
}): Array<{ id: string; type: 0 | 1; allow: string; deny: string }> {
    const permissionSettings = readTicketPermissionSettings(input.settingsJson);
    const matrix = readChannelPermissions(input.settingsJson);
    const key = input.ticket.categoryId ?? input.ticket.journeyId ?? undefined;
    const additionalRoleIds = key ? (permissionSettings.categories[key]?.additionalRoleIds ?? []) : [];
    return buildTicketOverwrites({
        guildId: input.ticket.discordGuildId,
        creatorDiscordId: input.ticket.creatorDiscordId,
        staffRoleIds: input.staffRoleIds,
        additionalRoleIds,
        state: input.state,
        matrix,
    });
}

/**
 * 🆕 v2 — **ouverture d'un ticket depuis un parcours**.
 *
 * Tout ce que la route a collecté est **revalidé ici** (`evaluateAnswers` sur la version
 * figée du questionnaire) : la route ne décide pas de ce qui est complet, et un appel
 * forgé ne peut pas ouvrir un ticket aux réponses inventées. Fail-closed sur tout le
 * reste : parcours non publié, désactivé, formulaire non figé, salon Discord refusé.
 */
async function createTicketFromJourney(input: {
    guildInternalId: string;
    guildStaffRoleIds: string[];
    maxActiveTicketsPerUser: number;
    maxTicketsTotalGuild: number;
    /** Réglages sans migration (`TicketGuildConfig.settingsJson`) : matrice + invités. */
    settingsJson: unknown;
    params: {
        discordGuildId: string;
        discordUserId: string;
        discordUserName: string;
        discordUserAvatar?: string | null;
        journeyId: string;
        formVersionId: string | null;
        intakeAnswers: Record<string, unknown>;
    };
}): Promise<{ success: boolean; channelId?: string; error?: string }> {
    const { params } = input;

    const journey = await db.ticketJourney.findFirst({
        where: { id: params.journeyId, guildId: input.guildInternalId },
        include: { team: { select: { staffRoleIds: true, notifyRoleIds: true } } },
    });
    if (!journey) return { success: false, error: "Ce motif de ticket n'existe plus." };
    if (!journey.isPublished) return { success: false, error: "Ce motif n'est pas encore ouvert." };
    if (!journey.isEnabled) return { success: false, error: "Ce motif est temporairement fermé." };

    // 1. Questionnaire **figé** → réponses revalidées (types, bornes, politique du « Non »).
    let form: TicketFormDefinition | null = null;
    let formVersionId: string | null = null;
    let intake: Record<string, string[]> = {};
    let notice: string | null = null;

    if (journey.formId) {
        if (!journey.formVersion) {
            return { success: false, error: "Le questionnaire de ce motif n'est pas publié." };
        }
        const version = await db.ticketFormVersion.findFirst({
            where: { formId: journey.formId, version: journey.formVersion, guildId: input.guildInternalId },
            select: { id: true, schemaJson: true },
        });
        if (!version) return { success: false, error: "La version du questionnaire est introuvable." };

        const parsed = parseTicketForm(version.schemaJson);
        if (!parsed.ok) return { success: false, error: "Le questionnaire de ce motif est invalide." };
        form = parsed.form;
        formVersionId = version.id;

        const verdict = evaluateAnswers(form, params.intakeAnswers);
        if (!verdict.ok) {
            const details = [...verdict.errors, ...verdict.missing].slice(0, 3).join(" · ");
            return {
                success: false,
                error:
                    verdict.decision.kind === "blocked"
                        ? verdict.decision.message
                        : details || "Réponses incomplètes : rouvre le formulaire.",
            };
        }
        intake = verdict.answers;
        if (verdict.decision.kind === "warn" || verdict.decision.kind === "manual_review") {
            // Le membre est prévenu dans l'embed : la file d'approbation n'existe pas encore
            // (aucun handler `approve`/`refuse`), on ne promet donc rien d'autre.
            notice = verdict.decision.message;
        }
    }

    // 2. Quota par membre (le quota serveur `maxTicketsTotalGuild` reste sans exécutant : §4.6).
    const activeUserTickets = await db.ticketRecord.count({
        where: {
            guildId: input.guildInternalId,
            creatorDiscordId: params.discordUserId,
            status: { in: ["OPEN", "CLAIMED", "PENDING_USER"] },
        },
    });
    if (activeUserTickets >= input.maxActiveTicketsPerUser) {
        return {
            success: false,
            error: `Tu as déjà ${activeUserTickets} ticket(s) ouvert(s). Attends leur résolution avant d'en ouvrir un nouveau.`,
        };
    }

    // Quota guilde simultané : le réglage avait un champ sans exécutant (§4.6).
    const activeGuildTickets = await db.ticketRecord.count({
        where: {
            guildId: input.guildInternalId,
            status: { in: ["REQUESTED", "OPEN", "CLAIMED", "PENDING_USER", "RESOLVED", "ARCHIVE_FAILED"] },
        },
    });
    if (activeGuildTickets >= input.maxTicketsTotalGuild) {
        return {
            success: false,
            error: `Cette guilde a déjà ${activeGuildTickets} ticket(s) ouvert(s) (maximum ${input.maxTicketsTotalGuild}). Réessaie après une clôture.`,
        };
    }

    // 3. Rôles staff : parcours **+** équipe **+** configuration de la guilde (une seule règle).
    const staffRoles = mergeStaffRoleIds(
        input.guildStaffRoleIds,
        journey.staffRoleIds,
        journey.team?.staffRoleIds
    );

    const record = await db.ticketRecord.create({
        data: {
            guildId: input.guildInternalId,
            journeyId: journey.id,
            formVersionId,
            discordGuildId: params.discordGuildId,
            creatorDiscordId: params.discordUserId,
            creatorDiscordName: params.discordUserName,
            // L'interaction Discord ne donne qu'un HASH d'avatar brut : un hash mis tel
            // quel en `thumbnail.url` fait rejeter TOUT le message d'accueil par Discord
            // (400) — bienvenue, pings et boutons perdus, seules les réponses partent
            // (constat bêta du 16/10/2026). On persiste une vraie URL CDN (ou rien).
            creatorAvatarUrl: resolveTicketCreatorAvatarUrl(params.discordUserId, params.discordUserAvatar),
            status: "OPEN",
            intakeAnswersJson: intake,
        },
    });

    const channelName = ticketOpeningChannelName({
        ticketNumber: record.ticketNumber,
        creatorDiscordName: params.discordUserName,
        journey: { name: journey.name, namingPattern: journey.namingPattern },
    });

    const permSettingsForPosition = readTicketPermissionSettings(input.settingsJson);
    const channelPosition = resolveTicketChannelPosition(permSettingsForPosition, journey.id);

    const channelRes = await createTicketChannelDiscord(params.discordGuildId, channelName, {
        parentId: journey.channelParentId,
        creatorDiscordId: params.discordUserId,
        staffRoleIds: staffRoles,
        positionInCategory: channelPosition,
        topic: `Ticket #${record.ticketNumber} — ${journey.name} | Demandeur: @${params.discordUserName}`,
        overwrites: ticketOverwritesFor({
            ticket: {
                discordGuildId: params.discordGuildId,
                creatorDiscordId: params.discordUserId,
                journeyId: journey.id,
            },
            staffRoleIds: staffRoles,
            settingsJson: input.settingsJson,
            state: "open",
        }),
    });

    if (!channelRes.success || !channelRes.channelId) {
        // Aucun ticket fantôme : l'enregistrement est retiré si le salon n'a pas pu naître.
        await db.ticketRecord.delete({ where: { id: record.id } }).catch(() => {});
        return { success: false, error: channelRes.error || "Impossible de créer le salon Discord" };
    }

    await db.ticketRecord.update({
        where: { id: record.id },
        data: { discordChannelId: channelRes.channelId },
    });

    // 4. Le brouillon a rempli son rôle : il ne survit jamais à la création du ticket.
    await clearTicketDraft({
        guildId: input.guildInternalId,
        journeyId: journey.id,
        discordUserId: params.discordUserId,
    });

    // 5. Accueil en deux temps : embed n°1 (texte libre du motif + photo du
    // créateur + boutons, dont « Je m'en occupe » soumis au gate staff) puis
    // embed n°2 (réponses du questionnaire, absent en ouverture directe).
    // Le créateur est pingé avec les rôles staff (mentions explicites).
    const messaging = readTicketMessagingSettings(input.settingsJson);
    const permSettings = readTicketPermissionSettings(input.settingsJson);
    const categoryOverride = permSettings.categories[journey.id];
    const lang = messaging.ticketLanguage;
    const welcomeEmbed = buildTicketWelcomeEmbed({
        ticketNumber: record.ticketNumber,
        journeyName: journey.name,
        emoji: journey.emoji,
        creatorDiscordId: params.discordUserId,
        creatorAvatarUrl: record.creatorAvatarUrl,
        statusLabel: ticketStatusLabel("OPEN", lang),
        // Le texte libre du motif ouvre le salon (message d'accueil du motif) ;
        // le résumé affiché sur les listes dashboard n'y figure plus (il ne
        // part pas sur Discord) ; l'avertissement de validation suit après.
        welcomeMessage: [categoryOverride?.welcomeMessage, notice].filter(Boolean).join("\n\n") || null,
        lang,
    });
    const answersEmbed = form ? buildTicketAnswersEmbed({ ticketNumber: record.ticketNumber, form, answers: intake, lang }) : null;

    const notifyRoleIds = resolveTicketNotifyRoleIds({
        journeyRoleIds: journey.notifyRoleIds,
        teamRoleIds: journey.team?.notifyRoleIds,
    }).roleIds;

    const welcomeMessageId = await postTicketWelcomeMessage({
        channelId: channelRes.channelId,
        embed: welcomeEmbed,
        secondEmbed: answersEmbed,
        // Deux boutons seulement à l'ouverture (« Prendre en charge », « Fermer le ticket »),
        // renommables et retirables par motif (surcharge `settingsJson.categories`,
        // héritage du global `settingsJson.buttons` sinon).
        components: buildActionRows({
            ticketId: record.id,
            status: record.status,
            lang,
            buttons: readTicketButtonSettings(input.settingsJson),
            motifButtons: categoryOverride?.buttons ?? null,
        }),
        creatorDiscordId: params.discordUserId,
        creatorName: params.discordUserName,
        motifName: journey.name,
        ticketNumber: record.ticketNumber,
        // 🆕 Messages personnalisés du motif + interrupteur de notification (settingsJson).
        notifyMessage: categoryOverride?.notifyMessage ?? null,
        creatorMessage: categoryOverride?.creatorMessage ?? null,
        notifyEnabled: categoryOverride?.notifyEnabled,
        notifyRoleIds,
    });

    // 🆕 L'identifiant du message d'accueil est conservé : c'est lui qu'on **patche** en
    // direct (prise en charge, clôture, réouverture) pour que le salon dise toujours qui
    // traite la demande et quels boutons sont disponibles. `metadataJson` = aucune migration.
    if (welcomeMessageId) {
        await db.ticketRecord
            .update({ where: { id: record.id }, data: { metadataJson: { welcomeMessageId } } })
            .catch((error) => {
                logger.warn("[tickets] identifiant du message d'accueil non conservé", {
                    ticketId: record.id,
                    error,
                });
            });
    }

    scheduleTicketChannelOrderSync(params.discordGuildId);
    return { success: true, channelId: channelRes.channelId };
}
/**
 * Poste l'accueil du ticket : embed n°1 (boutons) puis, s'il existe, embed n°2
 * (réponses du questionnaire). `allowed_mentions` est **explicite** : le créateur
 * et les rôles configurés sont notifiés, jamais `@everyone`.
 */
/**
 * Avatar du demandeur tel que stocké et envoyé à Discord : une vraie URL CDN ou
 * rien. L'interaction ne fournit qu'un hash brut (`member.user.avatar`) — passé tel
 * quel en `thumbnail.url`, Discord rejette le message entier (400). Une URL déjà
 * valide (autre appelant) est conservée telle quelle.
 */
function resolveTicketCreatorAvatarUrl(
    discordUserId: string,
    raw: string | null | undefined
): string | null {
    if (isDiscordAvatarUrl(raw)) return raw as string;
    return buildDiscordAvatarUrl(discordUserId, raw);
}

async function postTicketWelcomeMessage(input: {
    channelId: string;
    embed: Record<string, unknown>;
    /** Embed n°2 (réponses) : posté en second message, sans boutons. */
    secondEmbed?: Record<string, unknown> | null;
    components: DiscordActionRow[];
    /** Le créateur est pingé à l'ouverture (mention **garantie**, message personnalisable). */
    creatorDiscordId?: string | null;
    creatorName?: string | null;
    /** Motif et numéro alimentent `{motif}` / `{numero}` des messages personnalisés. */
    motifName?: string | null;
    ticketNumber?: number | null;
    notifyRoleIds: string[];
    /** Message personnalisé de l'équipe (`{membre}` = pseudo, aucun ping sur le membre). */
    notifyMessage?: string | null;
    /** Message personnalisé du demandeur (`{membre}` = sa mention). */
    creatorMessage?: string | null;
    /** `false` = l'admin a coupé la notification de l'équipe. */
    notifyEnabled?: boolean;
}): Promise<string | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) {
        logger.warn("[tickets] message d'accueil non envoyé : DISCORD_BOT_TOKEN absent");
        return null;
    }

    const content = buildTicketOpeningContent({
        creatorDiscordId: input.creatorDiscordId,
        creatorName: input.creatorName,
        roleIds: input.notifyRoleIds,
        notifyEnabled: input.notifyEnabled,
        notifyMessage: input.notifyMessage,
        creatorMessage: input.creatorMessage,
        motif: input.motifName,
        numero: input.ticketNumber,
    });
    const mentionedUsers = input.creatorDiscordId ? [input.creatorDiscordId] : [];
    const { fetchWithRetry, DISCORD_USER_AGENT } = await import("@/server/discord");

    const post = (payload: Record<string, unknown>) =>
        fetchWithRetry(`/api/v10/channels/${input.channelId}/messages`, {
            method: "POST",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
                "User-Agent": DISCORD_USER_AGENT,
            },
            body: JSON.stringify(payload),
        });

    let welcomeMessageId: string | null = null;
    try {
        const response = await post({
            content: content || undefined,
            embeds: [input.embed],
            components: input.components,
            allowed_mentions: { parse: [], roles: input.notifyRoleIds, users: mentionedUsers },
        });
        const posted = (await response.json().catch(() => null)) as { id?: unknown } | null;
        // Seul un **vrai flocon** est conservé : c'est lui qui permettra de patcher l'embed
        // plus tard (prise en charge, clôture). Jamais un identifiant de file d'attente.
        if (typeof posted?.id === "string" && /^\d{15,21}$/.test(posted.id)) {
            welcomeMessageId = posted.id;
        }
    } catch (error) {
        // L'ouverture du ticket n'échoue pas sur un message d'accueil : on le dit.
        logger.warn("[tickets] message d'accueil non envoyé", { error });
    }

    if (input.secondEmbed) {
        await post({
            embeds: [input.secondEmbed],
            allowed_mentions: { parse: [] },
        }).catch((error) => {
            logger.warn("[tickets] réponses du questionnaire non envoyées", { error });
        });
    }

    return welcomeMessageId;
}

/**
 * Budget d'attente du PATCH du message d'accueil : l'ACK Discord doit partir < 3 s.
 * Mesure du 24/10/2026 : ce PATCH atteint **2,66 s** au p95 sur la bêta.
 */
const TICKET_PATCH_DEADLINE_MS = 1_200;

/**
 * PATCH du message d'accueil **borné** : au-delà du budget, on ne bloque plus la
 * réponse d'interaction (« L'application n'a pas répondu ») ; le PATCH n'est pas
 * annulé, il se termine en tâche de fond et l'issue est journalisée (jamais muette).
 */
async function patchWelcomeWithinDeadline(
    input: Parameters<typeof patchTicketWelcomeMessage>[0]
): Promise<void> {
    const outcome = await raceWithDeadline(
        patchTicketWelcomeMessage(input),
        TICKET_PATCH_DEADLINE_MS
    );
    if (outcome.status === "timeout") {
        logger.warn("[Tickets] PATCH du message d'accueil au-delà du budget — poursuivi en tâche de fond", {
            ticketId: input.ticketId,
        });
    }
}

/**
 * Identifiant du **message d'accueil** d'un ticket (`metadataJson.welcomeMessageId`).
 * Un ticket ouvert avant cette version n'en a pas : on ne patche alors rien — jamais de
 * faux succès (le message de modération prend le relais pour les boutons).
 */
function readTicketWelcomeMessageId(metadataJson: unknown): string | null {
    const value = (metadataJson as { welcomeMessageId?: unknown } | null)?.welcomeMessageId;
    return typeof value === "string" && /^\d{15,21}$/.test(value) ? value : null;
}

/**
 * 🆕 **Met à jour le message d'accueil du salon en direct** (demande user du 16/10/2026) :
 * l'embed dit qui traite la demande, et la barre de boutons suit l'état — deux boutons tant
 * que le ticket vit, Rouvrir / Transcript / Supprimer une fois fermé.
 */
async function patchTicketWelcomeMessage(input: {
    ticketId: string;
    channelId?: string | null;
    metadataJson?: unknown;
    embed: Record<string, unknown>;
    components: DiscordActionRow[];
}): Promise<boolean> {
    const messageId = readTicketWelcomeMessageId(input.metadataJson);
    if (!input.channelId || !messageId) return false;
    const patched = await patchChannelMessage(input.channelId, messageId, {
        embeds: [input.embed],
        components: input.components,
    });
    if (!patched) {
        logger.warn("[tickets] message d'accueil non mis à jour", {
            ticketId: input.ticketId,
            channelId: input.channelId,
        });
    }
    return patched;
}

/**
 * Embed d'accueil d'un ticket **existant**, relu de la base : mêmes entrées qu'à la
 * création (motif, texte libre, photo) + l'état courant et, s'il y en a un, le preneur
 * en charge. Une seule fabrique ⇒ l'embed ne diverge jamais de celui de l'ouverture.
 */
function ticketWelcomeEmbedFrom(
    ticket: {
        ticketNumber: number;
        creatorDiscordId: string;
        creatorAvatarUrl?: string | null;
        journeyId?: string | null;
        categoryId?: string | null;
        claimedByDiscordId?: string | null;
        standBy?: unknown;
        journey?: { name: string; emoji: string | null } | null;
        category?: { name: string; emoji: string | null } | null;
    },
    options: { status: string; settingsJson?: unknown; lang: TicketLang }
): Record<string, unknown> {
    const permissionSettings = readTicketPermissionSettings(options.settingsJson);
    const key = ticket.journeyId ?? ticket.categoryId ?? "";
    const welcomeMessage = (key ? permissionSettings.categories[key]?.welcomeMessage : null) ?? null;
    return buildTicketWelcomeEmbed({
        ticketNumber: ticket.ticketNumber,
        journeyName: ticket.journey?.name ?? ticket.category?.name ?? "Support",
        emoji: ticket.journey?.emoji ?? ticket.category?.emoji ?? "🎫",
        creatorDiscordId: ticket.creatorDiscordId,
        creatorAvatarUrl: ticket.creatorAvatarUrl,
        statusLabel: ticketStatusLabel(options.status, options.lang),
        welcomeMessage,
        lang: options.lang,
        claimedByDiscordId: ticket.claimedByDiscordId ?? null,
        standBy: options.status === "CLOSED" ? null : ticket.standBy ?? null,
    });
}

/**
 * 🆕 Surcharge de boutons du motif d'un ticket existant (une seule lecture :
 * clé `journeyId` puis `categoryId`). Absente = héritage total du global.
 */
function motifButtonsOf(
    settingsJson: unknown,
    ticket: { journeyId?: string | null; categoryId?: string | null }
): TicketMotifButtonOverrides | null {
    const key = ticket.journeyId ?? ticket.categoryId ?? "";
    if (!key) return null;
    return readTicketPermissionSettings(settingsJson).categories[key]?.buttons ?? null;
}



/**
 * Ouvre un ticket — **une seule porte : le parcours** (`journeyId` + `formVersionId`
 * + réponses clés par `id` de champ).
 *
 * Le questionnaire **figé** est relu ici et revalidé (`evaluateAnswers`) : la route ne
 * décide jamais de ce qui est complet. Le salon porte le nom, l'embed et la politique de
 * fermeture du parcours, et les rôles `notifyRoleIds` sont mentionnés.
 * Un appel avec une `categoryId` héritée (vieux bouton Discord non redéployé) est
 * **refusé avec un message clair** : les catégories v1 sont mortes (one-shot R2).
 */
export async function internalHandleTicketCreate(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    discordUserAvatar?: string | null;
    panelId: string;
    /** v1 — catégorie d'origine (panneaux déjà déployés). */
    categoryId?: string;
    /** 🆕 v2 — parcours d'origine : il porte questionnaire, nommage, pings et fermeture. */
    journeyId?: string;
    /** 🆕 v2 — version de questionnaire **figée** (celle que le ticket référencera). */
    formVersionId?: string | null;
    /** 🆕 v2 — réponses **clés par `id` de champ** (revalidées ici, jamais côté client). */
    intakeAnswers?: Record<string, unknown>;
    /** v1 — réponses clés par libellé de question. */
    answers?: Record<string, string>;
}): Promise<{ success: boolean; channelId?: string; error?: string }> {
    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: params.discordGuildId },
            include: {
                ticketConfig: true,
            },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const config = guildConfig.ticketConfig;
        if (!config || !config.isEnabled) {
            return { success: false, error: "Le module de support n'est pas activé sur ce serveur." };
        }

        // 🆕 v2 — le parcours est le chemin nominal dès qu'il est fourni.
        if (params.journeyId) {
            return await createTicketFromJourney({
                guildInternalId: guildConfig.id,
                guildStaffRoleIds: config.staffRoleIds,
                maxActiveTicketsPerUser: config.maxActiveTicketsPerUser,
                maxTicketsTotalGuild: config.maxTicketsTotalGuild,
                settingsJson: (config as { settingsJson?: unknown }).settingsJson,
                params: {
                    discordGuildId: params.discordGuildId,
                    discordUserId: params.discordUserId,
                    discordUserName: params.discordUserName,
                    discordUserAvatar: params.discordUserAvatar,
                    journeyId: params.journeyId,
                    formVersionId: params.formVersionId ?? null,
                    intakeAnswers: params.intakeAnswers ?? {},
                },
            });
        }

        // 🧹 v1 (catégories héritées) : **fin de vie** (one-shot R2). Les panneaux
        // sont migrés vers les types de demande (migration auto au dashboard) et
        // n'exposent plus que des `journeyIds` : un appel qui arrive encore ici
        // vient d'un vieux message Discord non redéployé. Refus motivé
        // (fail-closed), jamais de salon créé à moitié.
        if (!params.categoryId) {
            return { success: false, error: "Motif de ticket non spécifié." };
        }
        logger.warn("[internalHandleTicketCreate] catégorie v1 refusée : panneau à migrer vers les types de demande", {
            discordGuildId: params.discordGuildId,
            categoryId: params.categoryId,
        });
        return {
            success: false,
            error: "Ce bouton vient d'une ancienne catégorie : demande au staff de convertir le panneau en « Types de demande » depuis le dashboard (puis de le redéployer), et réessaie.",
        };
    } catch (error: any) {
        logger.error("[internalHandleTicketCreate] Error:", error);
        return { success: false, error: error?.message || "Erreur création ticket" };
    }
}

export async function internalHandleTicketClaim(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    ticketId: string;
    /** Contexte d'autorisation résolu par la route (rôles, rang Discord, `staff:tickets`). */
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string }> {
    try {
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff",
            buttonKey: "claim",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket, config: claimConfig } = guard;

        if (ticket.status === "CLOSED" || ticket.status === "REFUSED") {
            return { success: false, message: "Ce ticket est clôturé." };
        }

        if (ticket.status === "CLAIMED" && ticket.claimedByDiscordId === params.discordUserId) {
            return { success: true, message: "Vous avez déjà pris en charge ce ticket." };
        }

        await db.ticketRecord.update({
            where: { id: ticket.id },
            data: {
                status: "CLAIMED",
                claimedByDiscordId: params.discordUserId,
                claimedByName: params.discordUserName,
                claimedAt: new Date(),
                firstStaffResponseAt: ticket.firstStaffResponseAt || new Date(),
            },
        });

        await db.ticketAuditLog.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                actorDiscordId: params.discordUserId,
                actorName: params.discordUserName,
                action: "CLAIM",
            },
        });

        if (ticket.discordChannelId) {
            const claimLang = resolveTicketLang(
                readTicketMessagingSettings((claimConfig as { settingsJson?: unknown } | null)?.settingsJson)
                    .ticketLanguage
            );
            // 🆕 L'embed du salon dit **en direct** qui traite la demande, et le demandeur est
            // mentionné en même temps que la personne qui prend en charge (demande user).
            await patchTicketWelcomeMessage({
                ticketId: ticket.id,
                channelId: ticket.discordChannelId,
                metadataJson: ticket.metadataJson,
                embed: ticketWelcomeEmbedFrom(
                    { ...ticket, claimedByDiscordId: params.discordUserId },
                    { status: "CLAIMED", settingsJson: claimConfig?.settingsJson, lang: claimLang }
                ),
                components: buildActionRows({
                    ticketId: ticket.id,
                    status: "CLAIMED",
                    lang: claimLang,
                    buttons: readTicketButtonSettings(claimConfig?.settingsJson),
                    motifButtons: motifButtonsOf(claimConfig?.settingsJson, ticket),
                    standBy: ticket.standBy ?? null,
                }),
            });
            await sendChannelMessage(
                ticket.discordChannelId,
                `🛡️ <@${ticket.creatorDiscordId}> — <@${params.discordUserId}> a pris en charge ta demande.`
            ).catch(() => {});
        }

        scheduleTicketChannelOrderSync(params.discordGuildId);
        return { success: true, message: `Ticket #${ticket.ticketNumber} pris en charge avec succès !` };
    } catch (error: any) {
        logger.error("[internalHandleTicketClaim] Error:", error);
        return { success: false, message: error?.message || "Erreur claim ticket" };
    }
}

export async function internalHandleTicketAddNote(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    ticketId: string;
    content: string;
    /** Contexte d'autorisation résolu par la route (rôles, rang Discord, `staff:tickets`). */
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string }> {
    try {
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket } = guard;

        const content = (params.content || "").trim();
        if (!content) return { success: false, message: "Note vide : rien n'a été enregistré." };
        if (content.length > TICKET_NOTE_MAX_LENGTH) {
            return {
                success: false,
                message: `Note trop longue (${TICKET_NOTE_MAX_LENGTH} caractères maximum).`,
            };
        }

        await db.ticketNote.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                authorDiscordId: params.discordUserId,
                authorName: params.discordUserName,
                content,
            },
        });

        await db.ticketAuditLog.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                actorDiscordId: params.discordUserId,
                actorName: params.discordUserName,
                action: "NOTE_ADD",
            },
        });

        // 🔒 **La note reste interne.** Elle n'est plus publiée dans le salon du ticket :
        // le salon autorise le demandeur (`createTicketChannelDiscord`), il lisait donc
        // la note « interne » — constat P0-1 de l'audit du 24/09/2026. Elle vit dans
        // l'inbox staff et dans l'annexe interne de l'archive, jamais dans le document
        // partageable (voir `captureTicketArchives`).
        return { success: true, message: "🔒 Note interne enregistrée — visible du staff uniquement." };
    } catch (error: any) {
        logger.error("[internalHandleTicketAddNote] Error:", error);
        return { success: false, message: error?.message || "Erreur note interne" };
    }
}

export async function internalHandleTicketClose(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    ticketId: string;
    reason?: string;
    /** Contexte d'autorisation résolu par la route (rôles, rang Discord, `staff:tickets`). */
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string }> {
    try {
        // Fermeture : staff, **ou** le demandeur si la politique publiée du parcours le
        // permet (`STAFF_OR_CREATOR`). Le refus est motivé et n'écrit rien.
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff_or_creator",
            buttonKey: "close",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket, config: ticketConfig } = guard;

        if (ticket.status === "CLOSED") {
            return { success: true, message: `Le ticket #${ticket.ticketNumber} est déjà clôturé.` };
        }

        // Archives : même service que la fermeture depuis le dashboard (une seule
        // source de vérité — pagination réelle, partageable / annexe distinctes,
        // double verrou plateforme + guilde, échéance issue des **plafonds plateforme**).
        const archiveConfig = await ticketArchiveConfig(ticket.guildId);
        // 🛡️ Les archives ne doivent **jamais** faire échouer une clôture : la capture
        // pagine tout l'historique du salon (plusieurs secondes sur un gros ticket, et
        // un 404 si le salon a bougé). Échec ⇒ on poursuit avec un résumé « partiel »,
        // journalisé — jamais une erreur muette ni un ticket à moitié fermé.
        let archive: Awaited<ReturnType<typeof captureTicketArchives>>;
        try {
            archive = await captureTicketArchives({
                ticket,
                config: archiveConfig,
                closedByName: params.discordUserName,
                closedReason: params.reason ?? null,
            });
        } catch (archiveError) {
            logger.warn("[internalHandleTicketClose] archives indisponibles — clôture poursuivie", {
                ticketId: ticket.id,
                error: archiveError,
            });
            archive = {
                kinds: [],
                captured: 0,
                totalCount: null,
                partial: true,
                note: "Archives indisponibles : capture impossible au moment de la clôture.",
                errors: ["capture impossible"],
            };
        }

        // Close ticket in DB — garde d'état dans le WHERE (jamais deux clôtures concurrentes).
        const closed = await db.ticketRecord.updateMany({
            where: { id: ticket.id, guildId: ticket.guildId, status: { not: "CLOSED" } },
            data: {
                status: "CLOSED",
                closedAt: new Date(),
                // Un ticket fermé n'est jamais « en stand-by » : l'overlay est soldé.
                standBy: Prisma.DbNull,
                closedByDiscordId: params.discordUserId,
                closedByName: params.discordUserName,
                closedReason: params.reason || "Fermé par le demandeur ou le staff",
            },
        });
        if (closed.count === 0) {
            return { success: true, message: `Le ticket #${ticket.ticketNumber} est déjà clôturé.` };
        }

        await db.ticketAuditLog.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                actorDiscordId: params.discordUserId,
                actorName: params.discordUserName,
                action: "CLOSE",
                detailsJson: {
                    reason: params.reason ?? null,
                    archive: { kinds: archive.kinds, partial: archive.partial, note: archive.note },
                },
            },
        });

        // Enquête de satisfaction (seul le créateur vote, garde `creator`) — **service
        // partagé** avec la fermeture depuis le dashboard (`sendTicketCsatSurvey`) :
        // mention du demandeur, et **repli** dans le salon fermé si les MP sont fermés
        // (avant : un MP refusé perdait l'avis en silence).
        try {
            const csat = await sendTicketCsatSurvey({
                ticket: {
                    id: ticket.id,
                    ticketNumber: ticket.ticketNumber,
                    creatorDiscordId: ticket.creatorDiscordId,
                    discordChannelId: ticket.discordChannelId,
                },
                guildName: ticket.guild.name,
                motifName: ticket.journey?.name || ticket.category?.name || "Support",
                settingsJson: (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                enableCsat: ticketConfig?.enableCsat !== false,
            });
            if (!csat.sent && csat.reason !== "disabled") {
                logger.warn("[internalHandleTicketClose] enquête de satisfaction non envoyée", {
                    ticketId: ticket.id,
                    reason: csat.reason,
                    detail: csat.detail,
                });
            }
        } catch (csatError) {
            // Un MP fermé / une enquête impossible ne doit pas annuler une clôture.
            logger.warn("[internalHandleTicketClose] enquête de satisfaction en échec — clôture poursuivie", {
                ticketId: ticket.id,
                error: csatError,
            });
        }

        // Delete Discord channel
        // 🆕 Le salon N'EST PLUS supprimé à la clôture (façon TicketTool « Two Step ») :
        // il reste visible avec un message de modération (Rouvrir / Copie /
        // Supprimer). La suppression est un geste explicite avec confirmation
        // (`tb:delete` → `tb:delete_confirm`), observé et journalisé.
        // 🆕 Bascule Ouvert → Fermé de la matrice (le demandeur lit mais n'écrit plus).
        if (ticket.discordChannelId) {
            const closedOverwrites = ticketOverwritesFor({
                ticket: {
                    discordGuildId: ticket.discordGuildId,
                    creatorDiscordId: ticket.creatorDiscordId,
                    categoryId: ticket.categoryId,
                    journeyId: ticket.journeyId,
                },
                staffRoleIds: guard.staffRoleIds,
                settingsJson: (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                state: "closed",
            });
            const applied = await applyTicketChannelOverwrites(ticket.discordChannelId, closedOverwrites);
            if (!applied.success) {
                logger.warn("[internalHandleTicketClose] bascule Fermé non appliquée", {
                    error: applied.error,
                    ticketId: ticket.id,
                });
            }
            // 🏷️ Salon renommé selon le réglage du module (`ticket-clos` par défaut).
            await renameTicketChannelOnClose({
                discordChannelId: ticket.discordChannelId,
                naming: {
                    ticketNumber: ticket.ticketNumber,
                    creatorDiscordName: ticket.creatorDiscordName,
                    journey: ticket.journey
                        ? { name: ticket.journey.name, namingPattern: ticket.journey.namingPattern }
                        : null,
                    category: ticket.category ? { name: ticket.category.name } : null,
                },
                settingsJson: (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                ticketId: ticket.id,
            });
            const internalCloseLang = resolveTicketLang(
                readTicketMessagingSettings(
                    (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson
                ).ticketLanguage
            );
            const internalButtons = readTicketButtonSettings(
                (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson
            );
            // 🆕 Le message d'accueil **révèle** Rouvrir / Transcript / Supprimer : c'est le
            // même message qui portait « Prendre en charge » et « Fermer le ticket ».
            await patchWelcomeWithinDeadline({
                ticketId: ticket.id,
                channelId: ticket.discordChannelId,
                metadataJson: ticket.metadataJson,
                embed: ticketWelcomeEmbedFrom(ticket, {
                    status: "CLOSED",
                    settingsJson: (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                    lang: internalCloseLang,
                }),
                components: buildActionRows({
                    ticketId: ticket.id,
                    status: "CLOSED",
                    lang: internalCloseLang,
                    buttons: internalButtons,
                    motifButtons: motifButtonsOf(
                        (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                        ticket
                    ),
                    enableTranscripts: archiveConfig.enableTranscripts,
                }),
            });
            const moderationMessageId = await sendChannelMessage(
                ticket.discordChannelId,
                internalCloseLang === "en"
                    ? `📦 Ticket #${ticket.ticketNumber} closed by **${params.discordUserName}**`
                    : `📦 Ticket #${ticket.ticketNumber} fermé par **${params.discordUserName}**`,
                {
                    embedTitle:
                        internalCloseLang === "en"
                            ? `📦 Ticket #${ticket.ticketNumber} — Closed`
                            : `📦 Ticket #${ticket.ticketNumber} — Fermé`,
                    embedColor: 0x71717a,
                    // 🔇 Pas de motif affiché (ex. « Exécution de la commande /bienvenue ») :
                    // il reste en base, dans l'audit et dans les archives staff.
                    embedDescription:
                        internalCloseLang === "en"
                            ? `Closed by **${params.discordUserName}**`
                            : `Fermé par **${params.discordUserName}**`,
                    embedFooter: `SigilOS Tickets · #${ticket.ticketNumber}`,
                    components: buildModerationRows(
                        ticket.id,
                        internalCloseLang,
                        internalButtons,
                        motifButtonsOf(
                            (ticketConfig as { settingsJson?: unknown } | null)?.settingsJson,
                            ticket
                        ),
                        archiveConfig.enableTranscripts
                    ),
                }
            ).catch((error) => {
                logger.warn("[internalHandleTicketClose] message de modération non envoyé", {
                    error,
                    ticketId: ticket.id,
                });
                return null;
            });

            // 🆕 Mémorise le message de modération pour pouvoir le **supprimer** à la
            // réouverture (sinon sa barre de boutons « fermé » reste un vestige au-dessus
            // du salon rouvert). Flocon réel uniquement : en mode outbox l'identifiant
            // vaut `outbox:<jobId>` et ne peut être ni édité ni supprimé.
            if (isDiscordSnowflake(moderationMessageId)) {
                const metadata = (ticket.metadataJson as Record<string, unknown> | null) ?? {};
                await db.ticketRecord
                    .update({
                        where: { id: ticket.id },
                        data: { metadataJson: { ...metadata, moderationMessageId } },
                    })
                    .catch((metadataError) => {
                        logger.warn("[internalHandleTicketClose] id du message de modération non mémorisé", {
                            ticketId: ticket.id,
                            error: metadataError,
                        });
                    });
            }
        }

        scheduleTicketChannelOrderSync(params.discordGuildId);
        return { success: true, message: `Ticket #${ticket.ticketNumber} clôturé avec succès.` };
    } catch (error: any) {
        logger.error("[internalHandleTicketClose] Error:", error);
        return { success: false, message: error?.message || "Erreur fermeture ticket" };
    }
}

/**
 * 🆕 Remise en file (unclaim) : le ticket redevient OPEN, le claimer est oublié.
 * Même gate staff que le claim. Observé dans l'audit.
 */
export async function internalHandleTicketRelease(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    ticketId: string;
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string }> {
    try {
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket, config: releaseConfig } = guard;

        if (ticket.status === "CLOSED") {
            return { success: false, message: "Ce ticket est clôturé." };
        }

        await db.ticketRecord.update({
            where: { id: ticket.id },
            data: {
                status: "OPEN",
                claimedByDiscordId: null,
                claimedByName: null,
                claimedAt: null,
            },
        });

        await db.ticketAuditLog.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                actorDiscordId: params.discordUserId,
                actorName: params.discordUserName,
                action: "RELEASE",
            },
        });

        if (ticket.discordChannelId) {
            const releaseLang = resolveTicketLang(
                readTicketMessagingSettings(
                    (releaseConfig as { settingsJson?: unknown } | null)?.settingsJson
                ).ticketLanguage
            );
            await patchTicketWelcomeMessage({
                ticketId: ticket.id,
                channelId: ticket.discordChannelId,
                metadataJson: ticket.metadataJson,
                embed: ticketWelcomeEmbedFrom(
                    { ...ticket, claimedByDiscordId: null },
                    { status: "OPEN", settingsJson: releaseConfig?.settingsJson, lang: releaseLang }
                ),
                components: buildActionRows({
                    ticketId: ticket.id,
                    status: "OPEN",
                    lang: releaseLang,
                    buttons: readTicketButtonSettings(releaseConfig?.settingsJson),
                    motifButtons: motifButtonsOf(releaseConfig?.settingsJson, ticket),
                    standBy: ticket.standBy ?? null,
                }),
            }).catch(() => {});
            await sendChannelMessage(
                ticket.discordChannelId,
                releaseLang === "en"
                    ? `🔓 <@${params.discordUserId}> has released this ticket.`
                    : `🔓 <@${params.discordUserId}> a remis ce ticket en file.`
            ).catch(() => {});
        }

        scheduleTicketChannelOrderSync(params.discordGuildId);
        return { success: true, message: `Ticket #${ticket.ticketNumber} remis en file.` };
    } catch (error: any) {
        logger.error("[internalHandleTicketRelease] Error:", error);
        return { success: false, message: error?.message || "Erreur remise en file" };
    }
}

/**
 * 🆕 Ajout d'un membre au salon (façon `$add` TicketTool, `/add` Tickets.bot).
 * Utilise enfin `setMemberChannelPermissionDiscord` (importé mais jamais appelé).
 */
export async function internalHandleTicketAdd(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    ticketId: string;
    targetDiscordId: string;
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string }> {
    try {
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket, config: addConfig } = guard;

        const target = String(params.targetDiscordId ?? "").replace(/[<@!>]/g, "").trim();
        if (!/^\d{5,}$/.test(target)) {
            return { success: false, message: "Identifiant de membre invalide : colle un ID ou une mention." };
        }
        if (!ticket.discordChannelId) {
            return { success: false, message: "Aucun salon Discord pour ce ticket." };
        }

        const res = await setMemberChannelPermissionDiscord(ticket.discordChannelId, target, true);
        if (!res.success) {
            return { success: false, message: res.error || "Discord a refusé l'ajout (rôle du bot trop bas ?)." };
        }

        await db.ticketAuditLog.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                actorDiscordId: params.discordUserId,
                actorName: params.discordUserName,
                action: "MEMBER_ADD",
                detailsJson: { targetDiscordId: target },
            },
        });

        const addLang = resolveTicketLang(
            readTicketMessagingSettings((addConfig as { settingsJson?: unknown } | null)?.settingsJson)
                .ticketLanguage
        );
        await sendChannelMessage(
            ticket.discordChannelId,
            addLang === "en" ? `👤 <@${target}> now has access to the channel.` : `👤 <@${target}> a accès au salon.`
        ).catch(() => {});

        return { success: true, message: `<@${target}> ajouté au ticket.` };
    } catch (error: any) {
        logger.error("[internalHandleTicketAdd] Error:", error);
        return { success: false, message: error?.message || "Erreur ajout membre" };
    }
}

/**
 * 🆕 Retrait d'un membre du salon (jamais le demandeur ni soi-même).
 */
export async function internalHandleTicketRemove(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    ticketId: string;
    targetDiscordId: string;
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string }> {
    try {
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket } = guard;

        const target = String(params.targetDiscordId ?? "").replace(/[<@!>]/g, "").trim();
        if (!/^\d{5,}$/.test(target)) {
            return { success: false, message: "Identifiant de membre invalide : colle un ID ou une mention." };
        }
        if (target === ticket.creatorDiscordId) {
            return { success: false, message: "On ne retire pas le demandeur du ticket." };
        }
        if (target === params.discordUserId) {
            return { success: false, message: "On ne se retire pas soi-même : demande à un collègue." };
        }
        if (!ticket.discordChannelId) {
            return { success: false, message: "Aucun salon Discord pour ce ticket." };
        }

        const res = await setMemberChannelPermissionDiscord(ticket.discordChannelId, target, false);
        if (!res.success) {
            return { success: false, message: res.error || "Discord a refusé le retrait." };
        }

        await db.ticketAuditLog.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                actorDiscordId: params.discordUserId,
                actorName: params.discordUserName,
                action: "MEMBER_REMOVE",
                detailsJson: { targetDiscordId: target },
            },
        });

        return { success: true, message: `<@${target}> retiré du ticket.` };
    } catch (error: any) {
        logger.error("[internalHandleTicketRemove] Error:", error);
        return { success: false, message: error?.message || "Erreur retrait membre" };
    }
}

/**
 * 🆕 Réouverture d'un ticket fermé (salon conservé depuis la clôture Two Step).
 * Recrée le salon si supprimé entre-temps ? Non : fail-closed motivé.
 */
export async function internalHandleTicketReopen(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    ticketId: string;
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string }> {
    try {
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff_or_creator",
            buttonKey: "reopen",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket } = guard;

        if (ticket.status !== "CLOSED") {
            return { success: false, message: "Ce ticket n'est pas fermé." };
        }
        if (!ticket.discordChannelId) {
            return {
                success: false,
                message: "Salon supprimé : ouvre un nouveau ticket au lieu de rouvrir.",
            };
        }

        const reopened = await db.ticketRecord.updateMany({
            where: { id: ticket.id, guildId: ticket.guildId, status: "CLOSED" },
            data: {
                status: "OPEN",
                standBy: Prisma.DbNull,
                closedAt: null,
                closedByDiscordId: null,
                closedByName: null,
                closedReason: null,
            },
        });
        if (reopened.count === 0) {
            return { success: false, message: "Ce ticket n'est pas fermé." };
        }

        await db.ticketAuditLog.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                actorDiscordId: params.discordUserId,
                actorName: params.discordUserName,
                action: "REOPEN",
            },
        });

        // 🆕 Bascule Fermé → Ouvert de la matrice (le demandeur réécrit).
        if (ticket.discordChannelId) {
            const openOverwrites = ticketOverwritesFor({
                ticket: {
                    discordGuildId: ticket.discordGuildId,
                    creatorDiscordId: ticket.creatorDiscordId,
                    categoryId: ticket.categoryId,
                    journeyId: ticket.journeyId,
                },
                staffRoleIds: guard.staffRoleIds,
                settingsJson: (guard.config as { settingsJson?: unknown } | null)?.settingsJson,
                state: "open",
            });
            const applied = await applyTicketChannelOverwrites(ticket.discordChannelId, openOverwrites);
            if (!applied.success) {
                logger.warn("[internalHandleTicketReopen] bascule Ouvert non appliquée", {
                    error: applied.error,
                    ticketId: ticket.id,
                });
            }
            // 🏷️ Le salon reprend son nom d'ouverture (il portait `ticket-clos`).
            await restoreTicketChannelNameOnReopen({
                discordChannelId: ticket.discordChannelId,
                naming: {
                    ticketNumber: ticket.ticketNumber,
                    creatorDiscordName: ticket.creatorDiscordName,
                    journey: ticket.journey
                        ? { name: ticket.journey.name, namingPattern: ticket.journey.namingPattern }
                        : null,
                    category: ticket.category ? { name: ticket.category.name } : null,
                },
                ticketId: ticket.id,
            });
        }

        // 🧹 Supprime le message de modération créé à la clôture : sa barre de boutons
        // « fermé » (Rouvrir / Transcript / Supprimer) resterait un vestige au-dessus du
        // salon rouvert, alors que le message d'accueil porte déjà les boutons de l'état
        // ouvert. L'id est celui mémorisé à la fermeture (flocon réel uniquement).
        if (ticket.discordChannelId) {
            const staleModerationId = (ticket.metadataJson as { moderationMessageId?: unknown } | null)
                ?.moderationMessageId;
            if (isDiscordSnowflake(staleModerationId)) {
                const removed = await deleteChannelMessage(ticket.discordChannelId, staleModerationId);
                if (!removed) {
                    logger.warn("[internalHandleTicketReopen] message de modération non supprimé", {
                        ticketId: ticket.id,
                    });
                }
                const metadata = (ticket.metadataJson as Record<string, unknown> | null) ?? {};
                await db.ticketRecord
                    .update({
                        where: { id: ticket.id },
                        data: { metadataJson: { ...metadata, moderationMessageId: null } },
                    })
                    .catch(() => undefined);
            }
        }

        if (ticket.discordChannelId) {
            const reopenLang = resolveTicketLang(
                readTicketMessagingSettings(
                    (guard.config as { settingsJson?: unknown } | null)?.settingsJson
                ).ticketLanguage
            );
            // 🆕 Le message d'accueil repasse en état « ouvert » : les boutons redeviennent
            // « Prendre en charge » / « Fermer le ticket » (plus de Supprimer en évidence).
            await patchWelcomeWithinDeadline({
                ticketId: ticket.id,
                channelId: ticket.discordChannelId,
                metadataJson: ticket.metadataJson,
                embed: ticketWelcomeEmbedFrom(ticket, {
                    status: "OPEN",
                    settingsJson: (guard.config as { settingsJson?: unknown } | null)?.settingsJson,
                    lang: reopenLang,
                }),
                components: buildActionRows({
                    ticketId: ticket.id,
                    status: "OPEN",
                    lang: reopenLang,
                    buttons: readTicketButtonSettings(
                        (guard.config as { settingsJson?: unknown } | null)?.settingsJson
                    ),
                    motifButtons: motifButtonsOf(
                        (guard.config as { settingsJson?: unknown } | null)?.settingsJson,
                        ticket
                    ),
                    standBy: null,
                }),
            });
        }

        await sendChannelMessage(
            ticket.discordChannelId,
            `🔓 Ticket #${ticket.ticketNumber} rouvert par **${params.discordUserName}**. / reopened.`
        ).catch(() => {});

        scheduleTicketChannelOrderSync(params.discordGuildId);
        return { success: true, message: `Ticket #${ticket.ticketNumber} rouvert.` };
    } catch (error: any) {
        logger.error("[internalHandleTicketReopen] Error:", error);
        return { success: false, message: error?.message || "Erreur réouverture" };
    }
}

/**
 * 🆕 Copie des messages à la demande (bouton Copie / Transcript).
 * Relit l'archive déjà capturée à la clôture ; sinon capture à la volée.
 */
export async function internalHandleTicketTranscript(params: {
    discordGuildId: string;
    discordUserId: string;
    ticketId: string;
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string }> {
    try {
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff",
            buttonKey: "transcript",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket } = guard;

        const archiveConfig = await ticketArchiveConfig(ticket.guildId);
        // Refus **avant** toute capture et toute écriture d'audit : un bouton resté
        // sur un ancien message ne doit pas laisser croire à une copie effectuée.
        if (!archiveConfig.enableTranscripts) {
            return { success: false, message: "Archives désactivées pour cette guilde." };
        }

        const archive = await captureTicketArchives({
            ticket,
            config: archiveConfig,
            closedByName: params.discordUserId,
            closedReason: null,
        });

        if (archive.kinds.length === 0) {
            return { success: false, message: archive.note || "Aucune copie disponible." };
        }

        await db.ticketAuditLog.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                actorDiscordId: params.discordUserId,
                actorName: params.discordUserId,
                action: "TRANSCRIPT",
                detailsJson: { kinds: archive.kinds, partial: archive.partial },
            },
        });

        return { success: true, message: `📄 Copie prête : ${archive.note || archive.kinds.join(", ")}` };
    } catch (error: any) {
        logger.error("[internalHandleTicketTranscript] Error:", error);
        return { success: false, message: error?.message || "Erreur copie des messages" };
    }
}

/**
 * 🆕 Suppression du salon (geste explicite après fermeture, avec confirmation
 * `tb:delete` → `tb:delete_confirm`). Échec **observé** : le ticket reste et
 * passe `ARCHIVE_FAILED` au lieu de disparaître en silence.
 */
/**
 * 🗑️ **Suppression du salon, avec compte à rebours de 4 secondes** (demande user du
 * 16/10/2026 : « laisse 3-4 secondes entre le clic et la suppression »).
 *
 * Discord exige un accusé de réception en **3 secondes** : on répond donc immédiatement
 * (« suppression dans 4 s »), puis `after()` poursuit après la réponse — le décompte est
 * édité seconde par seconde et le salon disparaît à la 4ᵉ.
 *
 * ⚠️ Les droits sont **revérifiés au moment de la suppression** : un ticket rouvert pendant
 * le décompte n'est **pas** supprimé (fail-closed, jamais d'effet de bord différé).
 */
const TICKET_DELETE_COUNTDOWN_SECONDS = 4;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Suppression effective + état + journal (une seule implémentation, deux appelants). */
async function performTicketChannelDelete(input: {
    ticketId: string;
    ticketNumber: number;
    channelId: string;
    guildId: string;
    actorDiscordId: string;
    actorName: string;
}): Promise<{ success: boolean; message: string }> {
    const deleted = await deleteChannelDiscord(input.channelId);
    if (!deleted.success) {
        await db.ticketRecord.update({
            where: { id: input.ticketId },
            data: { status: "ARCHIVE_FAILED" },
        });
        return {
            success: false,
            message: deleted.error || "Suppression Discord refusée — vérifie le rôle du bot.",
        };
    }

    await db.ticketRecord.update({
        where: { id: input.ticketId },
        data: { status: "CLOSED", discordChannelId: null },
    });

    await db.ticketAuditLog.create({
        data: {
            ticketId: input.ticketId,
            guildId: input.guildId,
            actorDiscordId: input.actorDiscordId,
            actorName: input.actorName,
            action: "DELETE_CHANNEL",
        },
    });

    return { success: true, message: `Ticket #${input.ticketNumber} : salon supprimé. / Channel deleted.` };
}

export async function internalHandleTicketDelete(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    ticketId: string;
    actor: TicketAuthorizationContext;
    /** Identité de l'interaction, pour éditer le message de décompte après l'accusé. */
    applicationId?: string;
    interactionToken?: string;
    /** Délai avant suppression (défaut 4 s, borné 1-10 s). */
    seconds?: number;
}): Promise<{ success: boolean; message: string }> {
    try {
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff",
            buttonKey: "delete",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket } = guard;

        if (!ticket.discordChannelId) {
            return { success: false, message: "Aucun salon Discord à supprimer." };
        }

        const seconds = Math.min(
            Math.max(
                Math.trunc(params.seconds ?? TICKET_DELETE_COUNTDOWN_SECONDS) || TICKET_DELETE_COUNTDOWN_SECONDS,
                1
            ),
            10
        );
        const channelId = ticket.discordChannelId;

        // Sans jeton d'interaction (appel de service), on supprime tout de suite : le décompte
        // existe pour le cliqueur, jamais pour ralentir un appel interne.
        if (!params.applicationId || !params.interactionToken) {
            return await performTicketChannelDelete({
                ticketId: ticket.id,
                ticketNumber: ticket.ticketNumber,
                channelId,
                guildId: ticket.guildId,
                actorDiscordId: params.discordUserId,
                actorName: params.discordUserName,
            });
        }

        const applicationId = params.applicationId;
        const interactionToken = params.interactionToken;

        after(async () => {
            try {
                for (let remaining = seconds - 1; remaining >= 1; remaining -= 1) {
                    await sleep(1000);
                    await editInteractionMessage(
                        applicationId,
                        interactionToken,
                        `🗑️ Suppression du salon dans **${remaining}** s…`
                    );
                }
                await sleep(1000);

                // ⚠️ Revérification : le ticket a pu être rouvert pendant le décompte.
                const fresh = await db.ticketRecord.findUnique({
                    where: { id: ticket.id },
                    select: { status: true, discordChannelId: true },
                });
                if (!fresh?.discordChannelId || fresh.status !== "CLOSED") {
                    await editInteractionMessage(
                        applicationId,
                        interactionToken,
                        "⛔ Suppression annulée : le ticket n'est plus fermé."
                    );
                    return;
                }

                const result = await performTicketChannelDelete({
                    ticketId: ticket.id,
                    ticketNumber: ticket.ticketNumber,
                    channelId: fresh.discordChannelId,
                    guildId: ticket.guildId,
                    actorDiscordId: params.discordUserId,
                    actorName: params.discordUserName,
                });
                if (!result.success) {
                    await editInteractionMessage(applicationId, interactionToken, `⚠️ ${result.message}`);
                }
            } catch (error) {
                logger.error("[internalHandleTicketDelete] décompte interrompu", {
                    error,
                    ticketId: ticket.id,
                });
            }
        });

        return { success: true, message: `🗑️ Suppression du salon dans **${seconds}** secondes…` };
    } catch (error: any) {
        logger.error("[internalHandleTicketDelete] Error:", error);
        return { success: false, message: error?.message || "Erreur suppression salon" };
    }
}

export async function internalHandleTicketCsat(params: {
    discordUserId: string;
    ticketId: string;
    rating: number;
    comment?: string;
    /** Contexte d'autorisation résolu par la route (identité normalisée MP **ou** salon). */
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string; alreadyVoted?: boolean; rating?: number }> {
    try {
        // Le sondage arrive par **message privé** : l'isolation ne peut pas passer par la
        // guilde de l'interaction (absente), elle passe par l'identité du demandeur.
        if (params.actor.discordUserId !== params.discordUserId) {
            return { success: false, message: "Avis non autorisé." };
        }

        const ticket = await db.ticketRecord.findUnique({
            where: { id: params.ticketId },
        });
        if (!ticket) return { success: false, message: "Ticket introuvable" };

        // 🔒 Seul le demandeur du ticket peut noter (constat P0-4 de l'audit).
        if (ticket.creatorDiscordId !== params.discordUserId) {
            return { success: false, message: "Seul le demandeur de ce ticket peut donner son avis." };
        }
        if (ticket.status !== "CLOSED") {
            return { success: false, message: "Le ticket n'est pas encore clôturé." };
        }

        const existing = await db.ticketFeedback.findUnique({
            where: { ticketId: ticket.id },
            select: { id: true, rating: true },
        });
        if (existing) {
            return {
                success: false,
                alreadyVoted: true,
                rating: existing.rating,
                message: `Vous avez déjà transmis votre avis sur ce ticket (${existing.rating} ⭐).`,
            };
        }

        const rating = Math.min(Math.max(Math.trunc(params.rating) || 0, 1), 5);

        await db.ticketFeedback.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                creatorDiscordId: params.discordUserId,
                rating,
                comment: params.comment,
            },
        });

        return {
            success: true,
            alreadyVoted: false,
            rating,
            message: `Merci pour votre note de ${rating} ⭐ ! Votre avis nous aide à nous améliorer.`,
        };
    } catch (error: any) {
        logger.error("[internalHandleTicketCsat] Error:", error);
        return { success: false, message: error?.message || "Erreur enregistrement avis" };
    }
}

/**
 * Renommage du salon depuis Discord (bouton « Renommer » → modale).
 *
 * ⚠️ L'ancien code appelait `renameTicketAction` — une action **dashboard** qui exige
 * une session NextAuth, absente dans une interaction : l'appel échouait **toujours**
 * et la réponse annonçait quand même « ✏️ Salon renommé ». Ici : même gate que les
 * autres actions de staff, et le **résultat réel** de Discord est renvoyé.
 */
export async function internalHandleTicketRename(params: {
    discordGuildId: string;
    discordUserId: string;
    discordUserName: string;
    ticketId: string;
    newName: string;
    actor: TicketAuthorizationContext;
}): Promise<{ success: boolean; message: string }> {
    try {
        const guard = await guardTicketAction({
            ticketId: params.ticketId,
            discordGuildId: params.discordGuildId,
            access: "staff",
            actor: params.actor,
        });
        if (!guard.ok) return { success: false, message: guard.message };
        const { ticket } = guard;

        const newName = (params.newName || "").trim();
        if (newName.length < 3) {
            return { success: false, message: "Nom trop court (3 caractères minimum)." };
        }
        if (!ticket.discordChannelId) {
            return { success: false, message: "Aucun salon Discord à renommer pour ce ticket." };
        }

        const renamed = await renameChannelDiscord(ticket.discordChannelId, newName);
        if (!renamed.success) {
            return { success: false, message: renamed.error || "Le renommage Discord a échoué." };
        }

        await db.ticketAuditLog.create({
            data: {
                ticketId: ticket.id,
                guildId: ticket.guildId,
                actorDiscordId: params.discordUserId,
                actorName: params.discordUserName,
                action: "RENAME",
                detailsJson: { newName },
            },
        });

        return { success: true, message: `✏️ Salon renommé en **${newName}**.` };
    } catch (error: any) {
        logger.error("[internalHandleTicketRename] Error:", error);
        return { success: false, message: error?.message || "Erreur renommage" };
    }
}

