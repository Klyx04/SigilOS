/**
 * 🔒 GOD - Lifecycle Management Server Actions
 * 
 * SECURITY: Super-admin only
 * 
 * Actions:
 * - softDeleteGuild
 * - reactivateGuild
 * - hardDeleteGuild
 * - softDeleteProfile
 * - reactivateProfile
 * - hardDeleteProfile
 * - getSoftDeletedGuilds
 * - getSoftDeletedProfiles
 * - getArchivedProfiles
 * - getPlatformBans
 * - transferGuildOwnership
 * - getGuildOwnerId
 */

'use server';

import { logger } from "@/lib/logger";
import { publishGuildMemberRevoked } from "@/lib/guild-access-realtime";
import { matchesGuildOwner } from "@/lib/god-guild-owner";
import { revokeUserSessions } from "@/lib/session-revocation";
import { revokeDiscordOAuthToken } from "@/lib/discord-token-revoke";
import { reattributeGuildEvents } from "@/server/deleted-member";

import { db } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { isSuperAdmin, canGodAccess, canAccessBrick } from './super-admin-actions';
import { getDisplayName } from "@/lib/display-name";
import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { purgeGuildById } from "@/server/guild-purge-core";

/**
 * Purge tous les caches d'une guilde (contexte membres Redis, config mémoire,
 * whitelist 60 s). Best-effort : un échec de purge ne fait jamais échouer
 * l'opération God appelante.
 */
export async function purgeGuildCaches(discordGuildId: string): Promise<void> {
    try {
        const { invalidateGuildCache, flushGuildUserContextCache } = await import("./user-actions");
        await invalidateGuildCache(discordGuildId);
        await flushGuildUserContextCache(discordGuildId);
    } catch (e) {
        logger.warn("[GOD] purgeGuildCaches (user-actions) échouée:", e as any);
    }
    try {
        const { invalidateAllowedGuildCache } = await import("./super-admin-actions");
        await invalidateAllowedGuildCache(discordGuildId);
    } catch (e) {
        logger.warn("[GOD] purgeGuildCaches (allowed) échouée:", e as any);
    }
}

/** Variante par ID interne GuildConfig (soft/reactivate ne connaissent que lui). */
async function purgeGuildCachesByInternalId(guildConfigId: string): Promise<void> {
    try {
        const config = await db.guildConfig.findUnique({
            where: { id: guildConfigId },
            select: { discordGuildId: true },
        });
        if (config?.discordGuildId) await purgeGuildCaches(config.discordGuildId);
    } catch (e) {
        logger.warn("[GOD] purgeGuildCachesByInternalId échouée:", e as any);
    }
}

export async function softDeleteGuild(
    guildId: string,
    reason: string,
    graceDays: number = 30
) {
    // Security check
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        const session = await auth();
        const adminName = session?.user?.name || "Super Admin";

        const scheduledDeletion = new Date();
        scheduledDeletion.setDate(scheduledDeletion.getDate() + graceDays);

        await db.guildConfig.update({
            where: { id: guildId },
            data: {
                isActive: false,
                deletedAt: new Date(),
                deletionReason: reason,
                scheduledDeletion
            }
        });

        await db.userProfile.updateMany({
            where: { guildId },
            data: {
                status: 'ARCHIVED',
                archivedAt: new Date(),
                archiveReason: 'GUILD_DELETED',
                scheduledDeletion
            }
        });

        // Éviction immédiate : sans cela les membres gardent leur contexte
        // (Redis `user:ctx:*` + cache mémoire `config:` + whitelist 60 s) et
        // continuent de naviguer sur une guilde supprimée jusqu'à expiration.
        await purgeGuildCachesByInternalId(guildId);

        // NOTIFY GOD (Platform Alert)
        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: reason === 'BOT_REMOVED' ? "🤖 BOT EXPULSÉ" : "🏰 GUILDE DÉSAVOUÉE",
            message: `La guilde "${guildId}" a été marquée pour suppression (Raison: ${reason}).\n👤 Par: **${adminName}**`,
            type: 'SYSTEM',
            success: false,
            ping: reason === 'BOT_REMOVED', // Pinger si le bot est viré (urgent)
            metadata: { guildId, reason, performedBy: adminName, operation: "SOFT_DELETE_GUILD" },
        });

        // revalidatePath handles UI update
        revalidatePath('/god');
        return { success: true };
    } catch (error) {
        logger.error('[GOD] softDeleteGuild error:', error);
        return { success: false, error: 'Failed to soft delete guild' };
    }
}

export async function reactivateGuild(guildId: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        const session = await auth();
        const adminName = session?.user?.name || "Super Admin";

        // Récupérer le nom lisible avant la notif
        const guild = await db.guildConfig.findUnique({
            where: { id: guildId },
            select: { name: true }
        });

        await db.guildConfig.update({
            where: { id: guildId },
            data: {
                isActive: true,
                deletedAt: null,
                deletionReason: null,
                scheduledDeletion: null
            }
        });

        // Also reactivate profiles
        await db.userProfile.updateMany({
            where: {
                guildId,
                archiveReason: 'GUILD_DELETED'
            },
            data: {
                status: 'ACTIVE',
                archivedAt: null,
                archiveReason: null,
                scheduledDeletion: null
            }
        });

        // Les contextes « guilde supprimée » mis en cache doivent mourir aussi.
        await purgeGuildCachesByInternalId(guildId);

        // 🔔 NOTIFY GOD
        const guildName = guild?.name || guildId;
        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: "🏰 Guilde Réactivée",
            message: `La guilde **"${guildName}"** a été réactivée sur la plateforme.\n👤 Par: **${adminName}**`,
            type: "SYSTEM",
            success: true,
            metadata: { guildId, guildName, performedBy: adminName, operation: "REACTIVATE_GUILD" },
        });

        // revalidatePath handles UI update
        revalidatePath('/god');
        return { success: true };
    } catch (error) {
        logger.error('[GOD] reactivateGuild error:', error);
        return { success: false, error: 'Failed to reactivate guild' };
    }
}

export async function hardDeleteGuild(guildId: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        const session = await auth();
        const adminName = session?.user?.name || "Super Admin";

        // Une seule implémentation de la purge (`src/server/guild-purge-core.ts`), partagée avec le
        // cron `guild-purge` : config + cascades, whitelist, caches, sortie du bot.
        // `force` : God supprime sans attendre l'échéance (décision assumée, action God explicite).
        // L'acteur est **passé** et non deviné : la preuve de suppression doit dire qui a effacé.
        const purge = await purgeGuildById(guildId, {
            force: true,
            actor: {
                userId: session?.user?.id ?? "SYSTEM",
                name: adminName,
                source: "GOD",
            },
        });
        if (!purge.purged) {
            return { success: false, error: "Guilde introuvable" };
        }

        // 🔔 NOTIFY GOD
        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: "🗑️ Guilde Supprimée Définitivement",
            message: `La guilde "${purge.discordGuildId}" a été supprimée définitivement de la plateforme.\n👤 Par: **${adminName}**`,
            type: "SYSTEM",
            success: false,
            metadata: { guildId, discordGuildId: purge.discordGuildId, performedBy: adminName, operation: "HARD_DELETE_GUILD" },
        });

        revalidatePath('/god');
        return { success: true };
    } catch (error) {
        logger.error('[GOD] hardDeleteGuild error:', error);
        return { success: false, error: 'Failed to hard delete guild' };
    }
}

export async function softDeleteProfile(
    profileId: string,
    reason: string,
    graceDays: number = 7
) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        const session = await auth();
        const adminName = session?.user?.name || "Super Admin";

        const target = await db.userProfile.findUnique({
            where: { id: profileId },
            select: {
                id: true,
                userId: true,
                guild: { select: { ownerId: true } },
                user: {
                    select: {
                        accounts: {
                            where: { provider: "discord" },
                            select: { providerAccountId: true },
                        },
                    },
                },
            },
        });
        if (!target) return { success: false, error: 'Profile not found' };
        const targetDiscordId = target.user.accounts[0]?.providerAccountId;
        if (matchesGuildOwner(target.guild.ownerId, { userId: target.userId, discordId: targetDiscordId })) {
            return {
                success: false,
                error: "Le propriétaire du serveur Discord ne peut pas être archivé depuis SigilOS. Transférez la propriété d'abord.",
            };
        }

        const scheduledDeletion = new Date();
        scheduledDeletion.setDate(scheduledDeletion.getDate() + graceDays);

        const profile = await db.userProfile.update({
            where: { id: profileId },
            data: {
                status: 'ARCHIVED',
                archivedAt: new Date(),
                archiveReason: reason,
                scheduledDeletion
            },
            include: { guild: { select: { discordGuildId: true } } }
        });

        await revokeUserSessions(profile.userId);

        // Révocation temps réel (lot 4f) : le socket du membre est coupé côté WS.
        void publishGuildMemberRevoked({
            discordGuildId: profile.guild.discordGuildId,
            userId: profile.userId,
            reason: "ARCHIVED",
        });

        // 🔔 NOTIFY GOD
        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: "👤 Profil Archivé (Soft Delete)",
            message: `Le profil "${profileId}" a été marqué pour suppression (Raison: ${reason}, Grace: ${graceDays}j).\n👤 Par: **${adminName}**`,
            type: "SYSTEM",
            success: false,
            metadata: { profileId, reason, performedBy: adminName, scheduledDeletion: scheduledDeletion.toISOString(), operation: "SOFT_DELETE_PROFILE" },
        });

        // revalidatePath handles UI update
        revalidatePath('/god');
        return { success: true };
    } catch (error) {
        logger.error('[GOD] softDeleteProfile error:', error);
        return { success: false, error: 'Failed to soft delete profile' };
    }
}

export async function reactivateProfile(profileId: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        const session = await auth();
        const adminName = session?.user?.name || "Super Admin";

        const profile = await db.userProfile.update({
            where: { id: profileId },
            data: {
                status: 'ACTIVE',
                archivedAt: null,
                archiveReason: null,
                scheduledDeletion: null
            }
        });

        // 🔔 NOTIFY GOD
        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: "👤 Profil Réactivé",
            message: `Le profil "${profileId}" a été réactivé sur la plateforme.\n👤 Par: **${adminName}**`,
            type: "SYSTEM",
            success: true,
            metadata: { profileId, performedBy: adminName, operation: "REACTIVATE_PROFILE" },
        });

        // revalidatePath handles UI update
        revalidatePath('/god');
        return { success: true };
    } catch (error) {
        logger.error('[GOD] reactivateProfile error:', error);
        return { success: false, error: 'Failed to reactivate profile' };
    }
}

export async function hardDeleteProfile(profileId: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) {
        return { success: false, error: 'Unauthorized' };
    }

    try {
        const session = await auth();
        const adminName = session?.user?.name || "Super Admin";

        // Get profile data BEFORE delete
        const profile = await db.userProfile.findUnique({
            where: { id: profileId },
            select: {
                guildId: true,
                userId: true,
                guild: { select: { discordGuildId: true, ownerId: true } },
                user: {
                    select: {
                        accounts: {
                            where: { provider: "discord" },
                            select: { providerAccountId: true },
                        },
                    },
                },
            }
        });

        if (!profile) {
            return { success: false, error: 'Profile not found' };
        }

        const targetDiscordId = profile.user.accounts[0]?.providerAccountId;
        if (matchesGuildOwner(profile.guild.ownerId, { userId: profile.userId, discordId: targetDiscordId })) {
            return {
                success: false,
                error: "Le propriétaire du serveur Discord ne peut pas être supprimé depuis SigilOS. Transférez la propriété d'abord.",
            };
        }

        // Skip guild-level audit logging if the action is deemed "God-level stealth"
        // The user specifically mentioned "log des dashboard de guilde".
        // So skip AuditLog.create for guildId if actor is God.
        // This means we intentionally do NOT log this action to the guild's audit log.
        // If we wanted to log it to a *platform-level* audit log, that would be a separate implementation.

        const discordAccount = await db.account.findFirst({
            where: { userId: profile.userId, provider: "discord" },
            select: { providerAccountId: true },
        });

        // Tombstone + suppression du profil dans la MÊME transaction : un profil supprimé
        // par God ne doit pas pouvoir être recréé silencieusement si le tombstone échoue.
        await db.$transaction(async (tx) => {
            if (discordAccount?.providerAccountId) {
                await tx.guildMemberBan.upsert({
                    where: {
                        guildId_discordId: {
                            guildId: profile.guildId,
                            discordId: discordAccount.providerAccountId,
                        },
                    },
                    create: {
                        guildId: profile.guildId,
                        discordId: discordAccount.providerAccountId,
                        reason: "MEMBER_DELETED",
                        bannedBy: session?.user?.id ?? "god",
                        bannedByName: adminName,
                        memberName: null,
                    },
                    update: {
                        reason: "MEMBER_DELETED",
                        liftedAt: null,
                        liftedBy: null,
                        liftedByName: null,
                    },
                });
            }
            await tx.userProfile.delete({ where: { id: profileId } });
        });

        // Révocation des sessions (DB + marqueur JWT) + caches du membre.
        await db.session.deleteMany({ where: { userId: profile.userId } });
        await revokeUserSessions(profile.userId);
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(profile.userId, profile.guildId, profile.guild?.discordGuildId).catch(() => {});

        // Révocation temps réel (lot 4f) : le socket encore ouvert est coupé.
        const discordGuildId = profile.guild?.discordGuildId;
        if (discordGuildId) {
            void publishGuildMemberRevoked({
                discordGuildId,
                userId: profile.userId,
                reason: "KICKED",
            });
        }

        // 🔔 NOTIFY GOD
        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: "👤 Profil Supprimé Définitivement",
            message: `Le profil "${profileId}" a été supprimé définitivement (guilde: ${profile.guildId || "inconnue"}).\n👤 Par: **${adminName}**`,
            type: "SYSTEM",
            success: false,
            metadata: { profileId, guildId: profile.guildId, performedBy: adminName, operation: "HARD_DELETE_PROFILE" },
        });

        revalidatePath('/god');
        return { success: true };
    } catch (error) {
        logger.error('[GOD] hardDeleteProfile error:', error);
        return { success: false, error: 'Failed to hard delete profile' };
    }
}

/**
 * Get soft-deleted guilds
 * 🔄 R1 — LECTURE compatible scope "guilds".
 */
export async function getSoftDeletedGuilds() {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin && !(await canGodAccess("guilds"))) return [];

    return db.guildConfig.findMany({
        where: {
            isActive: false,
            deletedAt: { not: null }
        },
        orderBy: { scheduledDeletion: 'asc' },
        select: {
            id: true,
            name: true,
            discordGuildId: true,
            isActive: true,
            deletedAt: true,
            deletionReason: true,
            scheduledDeletion: true,
            _count: { select: { profiles: true } }
        }
    });
}

/**
 * Get soft-deleted profiles
 * 🔄 R1 — LECTURE compatible scope "guilds".
 */
export async function getSoftDeletedProfiles() {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin && !(await canGodAccess("guilds"))) return [];

    return db.userProfile.findMany({
        where: {
            status: 'ARCHIVED',
            archivedAt: { not: null }
        },
        select: {
            id: true,
            userId: true,
            guildId: true,
            status: true,
            archivedAt: true,
            scheduledDeletion: true,
            guild: { select: { name: true } },
            user: { select: { name: true } }
        },
        orderBy: { scheduledDeletion: 'asc' }
    });
}

/**
 * Get all archived profiles (not just soft-deleted)
 * 🔄 R1 — LECTURE compatible scope "guilds".
 */
export async function getArchivedProfiles() {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin && !(await canGodAccess("guilds"))) return [];

    return db.userProfile.findMany({
        where: { status: 'ARCHIVED' },
        select: {
            id: true,
            userId: true,
            guildId: true,
            status: true,
            archivedAt: true,
            scheduledDeletion: true,
            guild: { select: { name: true } },
            user: { select: { name: true } }
        },
        orderBy: { archivedAt: 'desc' },
        take: 100
    });
}

/**
 * Get all active guilds for the control panel
 * 🔄 R1 — LECTURE compatible scope "guilds".
 */
export async function getActiveGuilds() {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin && !(await canGodAccess("guilds"))) return [];

    return db.guildConfig.findMany({
        where: { isActive: true },
        include: {
            _count: { select: { profiles: true } }
        },
        orderBy: { name: 'asc' }
    });
}

/**
 * Get all platform-level bans
 * 🔄 R1 — LECTURE compatible scope "guilds".
 */
export async function getPlatformBans() {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin && !(await canGodAccess("guilds"))) return [];

    return db.platformBan.findMany({
        select: {
            id: true,
            entityType: true,
            discordId: true,
            reason: true,
            bannedBy: true,
            createdAt: true
        },
        orderBy: { createdAt: 'desc' }
    });
}

/**
 * Ban an entity (Guild or User) at the platform level
 */
export async function banEntity(type: 'GUILD' | 'USER', discordId: string, reason: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: 'Unauthorized' };

    try {
        const session = await auth();
        await db.platformBan.create({
            data: {
                entityType: type,
                discordId,
                reason,
                bannedBy: session?.user?.id || 'UNKNOWN'
            }
        });

        if (type === 'GUILD') {
            // 1. Désactiver la guilde en base de données
            await db.allowedGuild.updateMany({
                where: { discordGuildId: discordId },
                data: { isActive: false }
            });
            await db.guildConfig.updateMany({
                where: { discordGuildId: discordId },
                data: { isActive: false }
            });

            // 2. Invalider immédiatement les caches Redis pour couper tout accès
            try {
                const { invalidateGuildCache } = await import("./user-actions");
                const { invalidateAllowedGuildCache } = await import("./super-admin-actions");
                await invalidateGuildCache(discordId);
                await invalidateAllowedGuildCache(discordId);
            } catch (cacheErr) {
                logger.warn(`[Ban] Failed to invalidate caches for guild ${discordId}:`, cacheErr);
            }

            // 3. Expulser le bot du serveur Discord
            try {
                const { leaveGuild } = await import("@/server/discord");
                await leaveGuild(discordId);
            } catch (botErr) {
                logger.warn(`[Ban] Failed to force bot to leave guild ${discordId}:`, botErr);
            }
        }

        // 🔒 USER : couper l'accès **tout de suite**. Sans purge des sessions, le JWT (8 h max)
        // restait valide : le membre banni demeurait « connecté » à l'écran, sur un message
        // trompeur, alors que ses lectures échouaient déjà en fail-closed (mesure du 25/10/2026).
        // Même pattern que la branche GUILD ci-dessus et que `liftGuildMemberBan`.
        if (type === 'USER') {
            const account = await db.account
                .findFirst({
                    where: { provider: 'discord', providerAccountId: discordId },
                    select: {
                        userId: true,
                        user: { select: { profiles: { select: { guildId: true } } } },
                    },
                })
                .catch(() => null);

            if (account?.userId) {
                await db.session.deleteMany({ where: { userId: account.userId } });
                await revokeUserSessions(account.userId);
                try {
                    const { invalidateUserContextCache } = await import("./user-actions");
                    for (const profile of account.user.profiles) {
                        await invalidateUserContextCache(account.userId, profile.guildId).catch(() => {});
                    }
                } catch (cacheErr) {
                    logger.warn(`[Ban] Failed to invalidate user context cache for ${discordId}:`, cacheErr);
                }
            }
        }

        // 🔔 NOTIFY GOD
        const adminName = session?.user?.name || "Super Admin";
        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: type === 'GUILD' ? "🚫 Guilde Bannie & Bot Expulsé" : "🚫 Utilisateur Banni",
            message: `**${type}** \`${discordId}\` a été banni de la plateforme (Raison: ${reason}).\n👤 Par: **${adminName}**`,
            type: "SYSTEM",
            success: false,
            metadata: { entityType: type, discordId, reason, performedBy: adminName, operation: "BAN_ENTITY" },
        });

        revalidatePath('/god');
        return { success: true };
    } catch (error) {
        return { success: false, error: 'Failed to ban entity' };
    }
}

/**
 * Unban an entity
 */
export async function unbanEntity(banId: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: 'Unauthorized' };

    try {
        await db.platformBan.delete({
            where: { id: banId }
        });

        const session = await auth();
        const adminName = session?.user?.name || "Super Admin";
        // 🔔 NOTIFY GOD
        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: "✅ Ban Levé",
            message: `Le ban \`${banId}\` a été levé de la plateforme.\n👤 Par: **${adminName}**`,
            type: "SYSTEM",
            success: true,
            metadata: { banId, performedBy: adminName, operation: "UNBAN_ENTITY" },
        });

        revalidatePath('/god');
        return { success: true };
    } catch (error) {
        return { success: false, error: 'Failed to unban entity' };
    }
}
/**
 * Get all members for a specific guild (God view)
 *
 * 🔒 **Contrat** : `{ ok: true, ownerId, members }` ou `{ ok: false, error }`. Le refus est
 * renvoyé, **jamais** levé — l'appelant est une **Server Component** (`/god/guilds/[id]`).
 */
export async function getGuildMembersForGod(guildId: string) {
    const isAdmin = await isSuperAdmin();
    // #108 — un sous-god avec la brique "guilds" (whitelist + roster en lecture seule)
    // accède aussi au roster God.
    const isGuildBrick = isAdmin ? true : await canAccessBrick("guilds");
    // 🐛 Constat du 12/10/2026 : `throw new Error("Unauthorized")` ne refusait rien — dans une
    // Server Component un `throw` **fait tomber tout l'écran** (« Application error ») et ouvre
    // une Issue Sentry à chaque clic. On refuse donc **proprement**, avec la même garantie :
    // rien n'est lu avant ce point (fail-closed), et l'appelant reçoit de quoi dire la vérité.
    if (!isAdmin && !isGuildBrick) {
        logger.warn("[getGuildMembersForGod] Roster refusé (ni super-admin ni brique « guilds »)");
        return {
            ok: false as const,
            error: "Accès refusé : le roster d'une guilde demande le rôle God ou la brique « Guildes ».",
        };
    }

    const [members, guild] = await Promise.all([
        db.userProfile.findMany({
            where: { guildId },
            select: {
                id: true,
                userId: true,
                status: true,
                createdAt: true,
                updatedAt: true,
                archivedAt: true,
                archiveReason: true,
                pseudoDofus: true,
                dofusPseudo: true,
                achievementPoints: true,
                successPoints: true,
                dofusLevel: true,
                totalXp: true,
                discordNickname: true,
                scheduledDeletion: true,
                user: {
                    select: {
                        name: true,
                        image: true,
                        accounts: {
                            where: { provider: "discord" },
                            select: { providerAccountId: true }
                        }
                    }
                }
            },
            orderBy: { updatedAt: "desc" }
        }),
        db.guildConfig.findUnique({
            where: { id: guildId },
            select: { ownerId: true }
        })
    ]);

    return {
        ok: true as const,
        ownerId: guild?.ownerId ?? null,
        members: members.map(m => ({
            id: m.id,
            userId: m.userId,
            status: m.status as "ACTIVE" | "ARCHIVED" | "BANNED",
            createdAt: m.createdAt.toISOString(),
            updatedAt: m.updatedAt.toISOString(),
            archivedAt: m.archivedAt?.toISOString() || null,
            archiveReason: m.archiveReason,
            pseudoDofus: m.pseudoDofus,
            dofusPseudo: m.dofusPseudo,
            achievementPoints: m.achievementPoints,
            successPoints: m.successPoints,
            dofusLevel: m.dofusLevel,
            // BigInt n'est pas sérialisable tel quel vers un composant client.
            totalXp: m.totalXp?.toString() ?? null,
            discordNickname: m.discordNickname,
            scheduledDeletion: m.scheduledDeletion?.toISOString() || null,
            user: {
                name: getDisplayName(m),
                image: m.user.image,
                accounts: m.user.accounts
            }
        }))
    };
}

/**
 * 🔒 GOD — retire **DÉFINITIVEMENT** un membre d'une guilde (chantier B, lot B-3).
 *
 * Différences avec l'action guilde `purgeMemberFromGuild` :
 * - le God peut, en plus, **purger le compte plateforme** (`deleteAccount: true`) — c'est-à-dire
 *   retirer l'utilisateur de **toutes** ses guildes (compte `User` + OAuth + sessions) ;
 * - **aucune trace dans le journal de la guilde** (règle « le God voit tout, mais n'écrit pas dans
 *   le journal de la guilde » — cf. PLAN-REFONTE-GOD-GUILDES A4) : la trace est côté God/log.
 * - gardée par `isSuperAdmin()` (fail-closed).
 */
export async function godPurgeMemberFromGuild(
    guildId: string,
    profileId: string,
    options?: { deleteAccount?: boolean }
): Promise<{ success: boolean; error?: string; accountDeleted?: boolean }> {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: "Super Admin requis" };
    if (!profileId || typeof profileId !== "string") {
        return { success: false, error: "Profil invalide" };
    }

    try {
        const guild = await db.guildConfig.findFirst({
            where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
            select: { id: true, discordGuildId: true, ownerId: true },
        });
        if (!guild) return { success: false, error: "Guilde introuvable" };

        const target = await db.userProfile.findFirst({
            where: { id: profileId, guildId: guild.id },
            select: {
                id: true,
                userId: true,
                guildId: true,
                pseudoDofus: true,
                discordNickname: true,
                user: {
                    select: {
                        name: true,
                        accounts: {
                            where: { provider: "discord" },
                            select: { providerAccountId: true, access_token: true, refresh_token: true },
                        },
                    },
                },
            },
        });
        if (!target) return { success: false, error: "Profil introuvable dans cette guilde" };

        const targetDiscordId = target.user.accounts[0]?.providerAccountId;
        if (matchesGuildOwner(guild.ownerId, { userId: target.userId, discordId: targetDiscordId })) {
            return {
                success: false,
                error: "Le propriétaire du serveur Discord ne peut pas être supprimé depuis SigilOS. Transférez la propriété d'abord.",
            };
        }

        const wantAccount = !!options?.deleteAccount;
        const label = target.pseudoDofus || target.discordNickname || target.user.name || "Un membre";

        // Purge du compte plateforme : seulement si demandée ET s'il ne reste aucun autre profil.
        const remainingOtherProfiles = wantAccount
            ? await db.userProfile.count({ where: { userId: target.userId, id: { not: profileId } } })
            : 1;
        const deleteAccount = wantAccount && remainingOtherProfiles === 0;
        const discordTokens = {
            accessToken: target.user.accounts[0]?.access_token,
            refreshToken: target.user.accounts[0]?.refresh_token,
        };

        // Profil (+ compte si dernier) + réattribution des événements dans la MÊME transaction :
        // un échec de réattribution annule tout au lieu d'effacer les événements en cascade.
        await db.$transaction(async (tx) => {
            if (deleteAccount) {
                await reattributeGuildEvents(target.userId, tx as unknown as Prisma.TransactionClient);
            }
            await tx.userProfile.delete({ where: { id: profileId } });
            if (deleteAccount) {
                await tx.user.delete({ where: { id: target.userId } });
            }
        }, { timeout: 15000 });
        const accountDeleted = deleteAccount;

        // Révocation temps réel (lot 4f) : le socket encore ouvert est coupé.
        void publishGuildMemberRevoked({
            discordGuildId: guild.discordGuildId,
            userId: target.userId,
            reason: "KICKED",
        });

        if (accountDeleted) {
            await revokeDiscordOAuthToken(discordTokens);
        }

        // Révocation immédiate : sessions (DB + marqueur JWT) + caches.
        await db.session.deleteMany({ where: { userId: target.userId } });
        await revokeUserSessions(target.userId);
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(target.userId, target.guildId, guild.discordGuildId).catch(() => {});

        // Trace côté God uniquement (jamais dans le journal de la guilde).
        logger.info("[GOD] godPurgeMemberFromGuild", {
            guild: guild.discordGuildId,
            scope: accountDeleted ? "ACCOUNT" : "GUILD_ONLY",
        });

        revalidatePath(`/god/guilds/${guild.id}`);
        return { success: true, accountDeleted };
    } catch (e) {
        logger.error("[GOD] godPurgeMemberFromGuild error:", e);
        return { success: false, error: "Erreur base de données" };
    }
}

/**
 * Transfer full ownership of a guild to another user (Super-admin only)
 * #230 — Durcissement : validation du destinataire (membre ACTIF de la guilde),
 * garde contre le no-op (déjà propriétaire) et résolution robuste de la guilde.
 */
export async function transferGuildOwnership(guildId: string, newOwnerUserId: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: 'Unauthorized' };

    if (!newOwnerUserId || typeof newOwnerUserId !== "string" || !newOwnerUserId.trim()) {
        return { success: false, error: "Destinataire manquant." };
    }

    try {
        const session = await auth();
        const adminName = session?.user?.name || "Super Admin";

        // Résoudre la guilde en interne (id court = discordGuildId, sinon id interne)
        const guild = await db.guildConfig.findFirst({
            where: {
                id: guildId.length < 25 ? undefined : guildId,
                discordGuildId: guildId.length < 25 ? guildId : undefined
            },
            select: { id: true, name: true, ownerId: true }
        });
        if (!guild) return { success: false, error: "Guilde introuvable." };

        // Garde anti no-op
        if (guild.ownerId === newOwnerUserId) {
            return { success: false, error: "Cet utilisateur est déjà propriétaire de la guilde." };
        }

        // Le destinataire doit être un membre ACTIF de cette guilde
        const targetMember = await db.userProfile.findFirst({
            where: { userId: newOwnerUserId, guildId: guild.id, status: "ACTIVE" },
            select: { id: true }
        });
        if (!targetMember) {
            return { success: false, error: "Le destinataire doit être un membre actif de cette guilde." };
        }

        await db.guildConfig.update({
            where: { id: guild.id },
            data: { ownerId: newOwnerUserId }
        });

        // P2 — un transfert God réussi solde les éventuels claims de récupération ouverts.
        // Best-effort isolé : ne doit jamais faire échouer le transfert.
        try {
            await db.guildRecoveryClaim.updateMany({
                where: { guildId: guild.id, status: { in: ["PENDING", "ORPHAN_DETECTED"] } },
                data: { status: "APPROVED", decidedAt: new Date(), decidedBy: adminName },
            });
        } catch { /* suivi non bloquant */ }

        // 🔔 NOTIFY GOD
        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: "👑 Propriété Transférée",
            message: `La propriété de la guilde "${guild.name || guildId}" a été transférée.\n👤 Par: **${adminName}**`,
            type: "SYSTEM",
            success: true,
            metadata: { guildId, newOwnerUserId, performedBy: adminName, operation: "TRANSFER_OWNERSHIP" },
        });

        revalidatePath('/god');
        return { success: true };
    } catch (error) {
        logger.error('[GOD] transferGuildOwnership error:', error);
        return { success: false, error: 'Failed to transfer ownership' };
    }
}

/**
 * 👑 Augmenter ou modifier la capacité max de membres d'une guilde (Super-admin ou God scope "guilds")
 */
export async function updateGuildMaxMembers(guildId: string, maxMembers: number) {
    const isAdmin = await isSuperAdmin();
    const hasScope = await canGodAccess("guilds");
    if (!isAdmin && !hasScope) return { success: false, error: "Non autorisé" };

    if (isNaN(maxMembers) || maxMembers < 1 || maxMembers > 1000) {
        return { success: false, error: "La capacité doit être comprise entre 1 et 1000 membres." };
    }

    try {
        const session = await auth();
        const adminName = session?.user?.name || "Admin SigilOS";

        const isDiscordId = guildId.length < 25;
        const guild = await db.guildConfig.update({
            where: {
                id: isDiscordId ? undefined : guildId,
                discordGuildId: isDiscordId ? guildId : undefined
            },
            data: { maxMembers }
        });

        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: "📈 Capacité de Guilde Modifiée",
            message: `La guilde **"${guild.name}"** a une nouvelle capacité max de **${maxMembers}** membres (précédemment : ${guild.maxMembers}).\n👤 Par : **${adminName}**`,
            type: "SYSTEM",
            success: true,
            metadata: { guildId: guild.id, discordGuildId: guild.discordGuildId, maxMembers, performedBy: adminName, operation: "UPDATE_MAX_MEMBERS" },
        });

        revalidatePath('/god');
        revalidatePath(`/dashboard/${guild.discordGuildId}/admin/members`);
        return { success: true, maxMembers: guild.maxMembers };
    } catch (error) {
        logger.error('[GOD] updateGuildMaxMembers error:', error);
        return { success: false, error: 'Échec de la modification de la capacité' };
    }
}

