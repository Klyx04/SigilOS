"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { getClass } from "@/lib/dofus-assets";
import { formatDofusLevel } from "@/lib/dofus-level";
import {
    appendWelcomePersonalNote,
    buildWelcomeMentionLine,
    fillWelcomeTemplate,
    filterAllowedPingRoleIds,
    type WelcomeTemplateVars,
} from "@/lib/trial-checklist";
import { getUserContext, invalidateGuildCache } from "@/server/actions/user-actions";
import { getAppBaseUrl } from "@/lib/utils";
import {
    createForumPost,
    fetchGuildRoles,
    sendChannelMessage,
    validateChannelBelongsToGuild,
} from "@/server/discord";

export type WelcomeMemberContext = {
    displayName: string;
    memberMention: string;
    memberName: string;
    vars: WelcomeTemplateVars;
    image: string | null;
    /** Icône officielle de la classe du membre (`/assets/dofus/classes/*.png`). */
    classIconUrl: string | null;
};

export type WelcomeComposerData = {
    guildName: string;
    channelId: string | null;
    channelType: "text" | "forum";
    title: string;
    description: string;
    pingRoleIds: string[];
    availablePingRoles: { id: string; name: string }[];
    defaultTitle: string;
    defaultDescription: string;
};

const DEFAULT_WELCOME_TITLE = "✨ Une nouvelle légende rejoint {guild} !";
const DEFAULT_WELCOME_DESCRIPTION =
    "Bienvenue à {member} ({pseudo}) !\nClasse : {classe} · Niveau : {niveau} · {succes} succès\nBon jeu parmi nous sur {serveur} !";

const memberRefSchema = z
    .object({
        profileId: z.string().trim().min(1).max(64).nullable().optional(),
        discordId: z.string().trim().regex(/^\d{5,25}$/).nullable().optional(),
    })
    .refine((value) => Boolean(value.profileId || value.discordId), { message: "Membre manquant" });

async function requireWelcomeStaff(guildId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return null;
    if (!ctx.isAdmin && !ctx.canManageMembers) return null;
    return ctx;
}

async function requireWelcomeSettings(guildId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return null;
    if (!ctx.isAdmin && !ctx.canViewSettings) return null;
    return ctx;
}

function formatSucces(value: number | null | undefined): string {
    const n = typeof value === "number" && Number.isFinite(value) ? value : 0;
    return n.toLocaleString("fr-FR");
}

async function resolveWelcomeMember(
    guildId: string,
    guildIdInternal: string,
    guildName: string,
    guildConfig: { dofusServerName?: string | null; presentationServer?: string | null },
    ref: { profileId?: string | null; discordId?: string | null },
): Promise<WelcomeMemberContext | null> {
    const server = guildConfig.presentationServer || guildConfig.dofusServerName || "Dofus";
    if (ref.profileId) {
        const profile = await db.userProfile.findFirst({
            where: { id: ref.profileId, guildId: guildIdInternal },
            select: {
                pseudoDofus: true,
                discordNickname: true,
                classe: true,
                dofusLevel: true,
                successPoints: true,
                achievementPoints: true,
                user: {
                    select: {
                        name: true,
                        image: true,
                        accounts: {
                            where: { provider: "discord" },
                            select: { providerAccountId: true },
                            take: 1,
                        },
                    },
                },
            },
        });
        if (!profile) return null;
        const displayName = profile.pseudoDofus || profile.discordNickname || profile.user?.name || "Membre";
        const discordId = profile.user?.accounts?.[0]?.providerAccountId ?? null;
        const mention = discordId ? `<@${discordId}>` : `**${displayName}**`;
        const classInfo = getClass(profile.classe || "");
        const classe = classInfo?.name || profile.classe || "Aventurier";
        const niveau = formatDofusLevel(profile.dofusLevel);
        const succes = formatSucces(profile.successPoints ?? profile.achievementPoints ?? 0);
        return {
            displayName,
            memberMention: mention,
            memberName: displayName,
            image: profile.user?.image ?? null,
            classIconUrl: classInfo?.icon ?? null,
            vars: {
                memberMention: mention,
                memberName: displayName,
                guild: guildName,
                classe,
                niveau,
                succes,
                serveur: server,
            },
        };
    }

    if (ref.discordId) {
        const entry = await db.memberRegistryEntry.findUnique({
            where: { guildId_discordId: { guildId: guildIdInternal, discordId: ref.discordId } },
            select: { pseudoDofus: true },
        });
        const displayName = entry?.pseudoDofus || "Membre";
        const mention = `<@${ref.discordId}>`;
        return {
            displayName,
            memberMention: mention,
            memberName: displayName,
            image: null,
            classIconUrl: null,
            vars: {
                memberMention: mention,
                memberName: displayName,
                guild: guildName,
                classe: "—",
                niveau: "—",
                succes: "—",
                serveur: server,
            },
        };
    }
    return null;
}

/** Données du composeur de bienvenue (staff admin/membres). */
export async function getWelcomeComposerData(guildId: string): Promise<{
    success: boolean;
    error?: string;
    data?: WelcomeComposerData;
}> {
    const ctx = await requireWelcomeStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    try {
        const guild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: {
                id: true,
                name: true,
                welcomeNotifyChannelId: true,
                welcomeChannelType: true,
                welcomeEmbedTitle: true,
                welcomeEmbedDescription: true,
                welcomePingRoleIds: true,
            },
        });
        if (!guild) return { success: false, error: "Guilde introuvable" };
        const roles = await fetchGuildRoles(guildId, { excludeManaged: true });
        const roleNameById = new Map(roles.map((role) => [role.id, role.name]));
        const pingRoleIds = (guild.welcomePingRoleIds ?? []).filter((id) => roleNameById.has(id));
        return {
            success: true,
            data: {
                guildName: guild.name,
                channelId: guild.welcomeNotifyChannelId,
                channelType: guild.welcomeChannelType === "forum" ? "forum" : "text",
                title: guild.welcomeEmbedTitle || DEFAULT_WELCOME_TITLE,
                description: guild.welcomeEmbedDescription || DEFAULT_WELCOME_DESCRIPTION,
                pingRoleIds,
                availablePingRoles: pingRoleIds.map((id) => ({ id, name: roleNameById.get(id) || "Rôle" })),
                defaultTitle: DEFAULT_WELCOME_TITLE,
                defaultDescription: DEFAULT_WELCOME_DESCRIPTION,
            },
        };
    } catch (error) {
        logger.error("[getWelcomeComposerData]", error);
        return { success: false, error: "Configuration indisponible" };
    }
}

const templateSchema = z.object({
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().min(5).max(2000),
});

export async function saveWelcomeTemplate(
    guildId: string,
    rawInput: unknown,
): Promise<{ success: boolean; error?: string }> {
    const ctx = await requireWelcomeStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    const parsed = templateSchema.safeParse(rawInput);
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || "Modèle invalide" };
    const limit = await rateLimit(`welcome-template:${guildId}:${ctx.id ?? "anon"}`, 20, 60_000);
    if (!limit.success) return { success: false, error: "Trop de modifications — réessaie dans une minute." };
    try {
        const updated = await db.guildConfig.updateMany({
            where: { discordGuildId: guildId },
            data: {
                welcomeEmbedTitle: parsed.data.title,
                // Champ dédié : l'accueil automatique garde son `welcomeDiscordMessageTemplate` intact.
                welcomeEmbedDescription: parsed.data.description,
            },
        });
        if (updated.count === 0) return { success: false, error: "Guilde introuvable" };
        await invalidateGuildCache(guildId).catch(() => {});
        revalidatePath(`/dashboard/${guildId}/admin/members`);
        return { success: true };
    } catch (error) {
        logger.error("[saveWelcomeTemplate]", error);
        return { success: false, error: "Enregistrement impossible" };
    }
}

/** Aperçu d'un membre pour le composeur (classe, niveau, succès, mention Discord). */
export async function getWelcomeMemberPreview(
    guildId: string,
    rawRef: unknown,
): Promise<{ success: boolean; error?: string; data?: WelcomeMemberContext & { guildName: string } }> {
    const ctx = await requireWelcomeStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    const ref = memberRefSchema.safeParse(rawRef);
    if (!ref.success) return { success: false, error: "Membre invalide" };
    try {
        const guild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, name: true, dofusServerName: true, presentationServer: true },
        });
        if (!guild) return { success: false, error: "Guilde introuvable" };
        const member = await resolveWelcomeMember(guildId, guild.id, guild.name, guild, ref.data);
        if (!member) return { success: false, error: "Membre introuvable dans cette guilde" };
        return { success: true, data: { ...member, guildName: guild.name } };
    } catch (error) {
        logger.error("[getWelcomeMemberPreview]", error);
        return { success: false, error: "Aperçu indisponible" };
    }
}

const sendSchema = z.object({
    member: memberRefSchema,
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().min(5).max(2000),
    personalNote: z.string().trim().max(400).optional(),
    roleIds: z.array(z.string().trim().min(1).max(25)).max(10).default([]),
});

/** Envoie l'embed de bienvenue dans le salon configuré (texte ou forum) et trace l'envoi. */
export async function sendWelcomeEmbed(
    guildId: string,
    rawInput: unknown,
): Promise<{
    success: boolean;
    error?: string;
    data?: { welcomeSentAt: string; welcomeSentByName: string };
}> {
    const ctx = await requireWelcomeStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    const parsed = sendSchema.safeParse(rawInput);
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || "Message invalide" };
    const limit = await rateLimit(`welcome-send:${guildId}:${ctx.id ?? "anon"}`, 10, 60_000);
    if (!limit.success) return { success: false, error: "Trop d'envois — réessaie dans une minute." };

    try {
        const guild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: {
                id: true,
                name: true,
                welcomeNotifyChannelId: true,
                welcomeChannelType: true,
                welcomePingRoleIds: true,
                presentationBannerUrl: true,
                dofusServerName: true,
                presentationServer: true,
            },
        });
        if (!guild) return { success: false, error: "Guilde introuvable" };
        if (!guild.welcomeNotifyChannelId) {
            return { success: false, error: "Configure d'abord un salon de bienvenue dans Paramètres ▸ Bienvenue" };
        }

        const member = await resolveWelcomeMember(guildId, guild.id, guild.name, guild, parsed.data.member);
        if (!member) return { success: false, error: "Membre introuvable dans cette guilde" };

        const allowedRoles = filterAllowedPingRoleIds(parsed.data.roleIds, guild.welcomePingRoleIds ?? []);
        const roleMentions = buildWelcomeMentionLine(allowedRoles);
        const title = fillWelcomeTemplate(parsed.data.title, member.vars);
        const baseDescription = fillWelcomeTemplate(parsed.data.description, member.vars);
        const description = appendWelcomePersonalNote(baseDescription, parsed.data.personalNote);
        const mentionContent = [roleMentions, member.memberMention].filter(Boolean).join(" ");
        const footer = `Souhaité par ${ctx.name || "le staff"} • SigilOS`;
        const channelId = guild.welcomeNotifyChannelId;
        const isForum = guild.welcomeChannelType === "forum";
        const appUrl = getAppBaseUrl();
        const classIconAbsolute = member.classIconUrl ? `${appUrl}${member.classIconUrl}` : null;
        const embedAuthor = {
            name: member.displayName,
            iconUrl: member.image || undefined,
        };
        const embedOptions = {
            embedTitle: title,
            embedDescription: description,
            embedColor: 0xe3a63c,
            embedAuthor,
            // Icône de classe officielle en vignette (les icônes dispo dans les embeds),
            // repli sur l'avatar Discord si la classe n'est pas renseignée.
            embedThumbnail: classIconAbsolute || member.image || undefined,
            embedImage: guild.presentationBannerUrl || undefined,
            embedFooter: footer,
        };

        if (isForum) {
            const threadName = title.replace(/[*_~`<>@#]/g, "").trim().slice(0, 100) || "Bienvenue";
            const sent = await createForumPost(channelId, threadName, mentionContent, embedOptions);
            if (!sent) return { success: false, error: "Discord a refusé la publication du sujet forum" };
        } else {
            const sent = await sendChannelMessage(channelId, "", {
                mentionContent,
                ...embedOptions,
            });
            if (!sent) return { success: false, error: "Discord a refusé l'envoi du message" };
        }

        const now = new Date();
        const sentByName = (ctx.name || "Staff").slice(0, 80);
        if (parsed.data.member.profileId) {
            await db.userProfile.updateMany({
                where: { id: parsed.data.member.profileId, guildId: guild.id },
                data: { welcomeSentAt: now, welcomeSentByName: sentByName },
            });
        } else if (parsed.data.member.discordId) {
            await db.memberRegistryEntry.upsert({
                where: { guildId_discordId: { guildId: guild.id, discordId: parsed.data.member.discordId } },
                create: {
                    guildId: guild.id,
                    discordId: parsed.data.member.discordId,
                    welcomeSentAt: now,
                    welcomeSentByName: sentByName,
                },
                update: {
                    welcomeSentAt: now,
                    welcomeSentByName: sentByName,
                },
            });
        }
        revalidatePath(`/dashboard/${guildId}/admin/members`);

        return {
            success: true,
            data: { welcomeSentAt: now.toISOString(), welcomeSentByName: sentByName },
        };
    } catch (error) {
        logger.error("[sendWelcomeEmbed]", error);
        return { success: false, error: "Envoi impossible" };
    }
}

/** Réglages Bienvenue : salon (texte/forum), rôles whitelistés, interrupteurs. */
export async function getWelcomeSettingsAdmin(guildId: string): Promise<{
    success: boolean;
    error?: string;
    data?: {
        enabled: boolean;
        dashboardEnabled: boolean;
        discordEnabled: boolean;
        channelId: string;
        channelType: "text" | "forum";
        pingRoleIds: string[];
        roles: { id: string; name: string }[];
    };
}> {
    const ctx = await requireWelcomeSettings(guildId);
    if (!ctx) return { success: false, error: "Accès refusé" };
    try {
        const guild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: {
                welcomeEnabled: true,
                welcomeDashboardEnabled: true,
                welcomeDiscordEnabled: true,
                welcomeNotifyChannelId: true,
                welcomeChannelType: true,
                welcomePingRoleIds: true,
            },
        });
        if (!guild) return { success: false, error: "Guilde introuvable" };
        const roles = await fetchGuildRoles(guildId, { excludeManaged: true });
        return {
            success: true,
            data: {
                enabled: guild.welcomeEnabled,
                dashboardEnabled: guild.welcomeDashboardEnabled,
                discordEnabled: guild.welcomeDiscordEnabled,
                channelId: guild.welcomeNotifyChannelId ?? "",
                channelType: guild.welcomeChannelType === "forum" ? "forum" : "text",
                pingRoleIds: guild.welcomePingRoleIds ?? [],
                roles: roles.map((role) => ({ id: role.id, name: role.name })),
            },
        };
    } catch (error) {
        logger.error("[getWelcomeSettingsAdmin]", error);
        return { success: false, error: "Réglages indisponibles" };
    }
}

const settingsSchema = z.object({
    enabled: z.boolean(),
    dashboardEnabled: z.boolean(),
    discordEnabled: z.boolean(),
    channelId: z.string().trim().regex(/^\d{5,25}$/).nullable(),
    channelType: z.enum(["text", "forum"]),
    pingRoleIds: z.array(z.string().trim().min(1).max(25)).max(10),
});

export async function updateWelcomeSettingsAdmin(
    guildId: string,
    rawInput: unknown,
): Promise<{ success: boolean; error?: string }> {
    const ctx = await requireWelcomeSettings(guildId);
    if (!ctx) return { success: false, error: "Accès refusé" };
    const parsed = settingsSchema.safeParse(rawInput);
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || "Réglages invalides" };
    const limit = await rateLimit(`welcome-settings:${guildId}:${ctx.id ?? "anon"}`, 20, 60_000);
    if (!limit.success) return { success: false, error: "Trop de modifications — réessaie dans une minute." };

    try {
        if (parsed.data.channelId) {
            const validChannel = await validateChannelBelongsToGuild(parsed.data.channelId, guildId);
            if (!validChannel) return { success: false, error: "Ce salon n'appartient pas à ce serveur Discord." };
        }
        // Fail-closed : si Discord ne répond pas, on refuse l'écriture au lieu d'effacer la whitelist.
        let roles: Awaited<ReturnType<typeof fetchGuildRoles>>;
        try {
            roles = await fetchGuildRoles(guildId, { excludeManaged: true });
        } catch (error) {
            logger.warn("[updateWelcomeSettingsAdmin] rôles Discord indisponibles", { error: String(error) });
            return { success: false, error: "Rôles Discord indisponibles — réessaie dans un instant." };
        }
        const roleIds = new Set(roles.map((role) => role.id));
        const pingRoleIds = parsed.data.pingRoleIds.filter((id) => roleIds.has(id)).slice(0, 10);

        await db.guildConfig.update({
            where: { discordGuildId: guildId },
            data: {
                welcomeEnabled: parsed.data.enabled,
                welcomeDashboardEnabled: parsed.data.dashboardEnabled,
                welcomeDiscordEnabled: parsed.data.discordEnabled,
                welcomeNotifyChannelId: parsed.data.channelId,
                welcomeChannelType: parsed.data.channelType,
                welcomePingRoleIds: pingRoleIds,
            },
        });
        await invalidateGuildCache(guildId).catch(() => {});
        revalidatePath(`/dashboard/${guildId}/admin/settings`);
        revalidatePath(`/dashboard/${guildId}/admin/members`);
        return { success: true };
    } catch (error) {
        logger.error("[updateWelcomeSettingsAdmin]", error);
        return { success: false, error: "Enregistrement impossible" };
    }
}
