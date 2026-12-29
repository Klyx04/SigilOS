/**
 * 📝 Changelog - Server Actions
 *
 * SECURITY: Create/Update/Delete = Super-admin only
 * Viewing = Public access
 */

'use server';

import { logger } from "@/lib/logger";

import { z } from 'zod';
import { db } from '@/lib/prisma';
import { isSuperAdmin } from './super-admin-actions';
import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { ChangelogCategory } from '@prisma/client';
import { after } from 'next/server';
import { notifyChangelogPublished, purgeChangelogNotifications } from '@/server/changelog-notifications';
import { getAppBaseUrl } from '@/lib/utils';
import { DEFAULT_LOCALE, type Locale } from '@/lib/i18n/types';
import { getServerLocale } from '@/lib/i18n/server';
import { sanitizeHtml } from '@/lib/security';
import {
    PUBLIC_PLATFORM_CONFIG_SELECT,
    toPublicPlatformConfig,
} from '@/lib/platform-config-public';
import {
    CHANGELOG_CATEGORY_LABELS,
    CHANGELOG_CATEGORY_EMOJI,
    CHANGELOG_CATEGORY_COLORS,
} from '@/lib/changelog-meta';

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------

/**
 * Texte EN facultatif : une chaîne vide (ou uniquement des espaces) devient
 * `null` ⇒ l'affichage retombe sur le FR (jamais de release vide en anglais).
 */
const optionalEnText = (max: number) =>
    z.preprocess(
        (value) => (typeof value === "string" && value.trim() === "" ? null : value),
        z.string().max(max).trim().nullish()
    );

const ChangelogSchema = z.object({
    version: z.string().min(1).max(32).trim(),
    title: z.string().min(1).max(120).trim(),
    // Le résumé est saisi via l'éditeur riche (HTML) : le plafond porte sur le
    // TEXTE (500), pas sur le markup. Sans ça, quelques mots en gras suffisent
    // à déclencher « at most 500 character(s) ».
    summary: z.string().min(1).max(5000).trim().refine(
        (s) => {
            const text = s.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
            return text.length >= 1 && text.length <= 500;
        },
        { message: "Résumé : 500 caractères max (texte seul, sans la mise en forme)" }
    ),
    content: z.string().min(1).max(100000).trim(),
    category: z.nativeEnum(ChangelogCategory),
    isInternal: z.boolean().optional().default(false),
    // Traductions EN (facultatives) — repli FR à l'affichage si absentes.
    titleEn: optionalEnText(120),
    summaryEn: optionalEnText(5000),
    contentEn: optionalEnText(100000),
});

const ChangelogUpdateSchema = ChangelogSchema.partial();

type CreateChangelogInput = z.infer<typeof ChangelogSchema>;

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

/**
 * Create a new changelog entry (super-admin only)
 */
export async function createChangelogEntry(input: CreateChangelogInput) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) {
        return { success: false, error: 'Unauthorized' };
    }

    const parsed = ChangelogSchema.safeParse(input);
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Données invalides' };
    }

    try {
        const session = await auth();

        const entry = await db.changelogEntry.create({
            data: {
                ...parsed.data,
                publishedBy: session?.user?.id || 'UNKNOWN'
            }
        });

        revalidatePath('/god/changelog');

        // Les entrées internes ne sortent pas de la console God. Pour une entrée
        // publique, le fan-out part APRÈS la réponse : la publication ne doit pas
        // attendre une écriture par compte. `notifyChangelogPublished` ne lève
        // jamais (best-effort + logger).
        if (!entry.isInternal) {
            after(async () => {
                await notifyChangelogPublished({
                    id: entry.id,
                    version: entry.version,
                    title: entry.title,
                    summary: entry.summary,
                });
            });
        }

        return { success: true, entry };
    } catch (error) {
        logger.error('[Changelog] Create error:', error);
        return { success: false, error: 'Failed to create changelog entry' };
    }
}

/**
 * Update an existing changelog entry (super-admin only)
 */
export async function updateChangelogEntry(id: string, input: Partial<CreateChangelogInput>) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) {
        return { success: false, error: 'Unauthorized' };
    }

    if (!id || typeof id !== 'string' || id.length > 64) {
        return { success: false, error: 'ID invalide' };
    }

    const parsed = ChangelogUpdateSchema.safeParse(input);
    if (!parsed.success) {
        return { success: false, error: parsed.error.issues[0]?.message ?? 'Données invalides' };
    }

    try {
        const entry = await db.changelogEntry.update({
            where: { id },
            data: parsed.data
        });

        revalidatePath('/god/changelog');

        return { success: true, entry };
    } catch (error) {
        logger.error('[Changelog] Update error:', error);
        return { success: false, error: 'Failed to update changelog entry' };
    }
}

/**
 * Delete a changelog entry (super-admin only)
 */
export async function deleteChangelogEntry(id: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) {
        return { success: false, error: 'Unauthorized' };
    }

    if (!id || typeof id !== 'string' || id.length > 64) {
        return { success: false, error: 'ID invalide' };
    }

    try {
        await db.changelogEntry.delete({
            where: { id }
        });

        // Purge les notifications de compte liées à l'entrée supprimée (type + lien).
        await purgeChangelogNotifications(id);

        revalidatePath('/god/changelog');

        return { success: true };
    } catch (error) {
        logger.error('[Changelog] Delete error:', error);
        return { success: false, error: 'Failed to delete changelog entry' };
    }
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/**
 * Repli FR : une traduction EN absente (NULL en base) ne doit jamais faire
 * disparaître la release — on retombe sur le texte source.
 */
function localizeChangelogEntry<
    T extends {
        title: string;
        summary: string | null;
        content: string;
        titleEn: string | null;
        summaryEn: string | null;
        contentEn: string | null;
    },
>(entry: T, locale: Locale): T {
    if (locale === DEFAULT_LOCALE) return entry;

    return {
        ...entry,
        title: entry.titleEn?.trim() || entry.title,
        summary: entry.summaryEn?.trim() || entry.summary,
        content: entry.contentEn?.trim() || entry.content,
    };
}

const changelogCategorySchema = z.nativeEnum(ChangelogCategory);
const changelogIdSchema = z.string().trim().min(1).max(64);

/**
 * Get all changelog entries
 * Optional category filter
 * `locale` : sélectionne les traductions EN quand elles existent (repli FR).
 *
 * 🔒 **Public par défaut** (`onlyPublic = true`) : les brouillons `isInternal` ne
 * sortent que si un super-admin demande explicitement `onlyPublic: false`.
 */
export async function getChangelogEntries(
    category?: ChangelogCategory,
    onlyPublic: boolean = true,
    locale: Locale = DEFAULT_LOCALE
) {
    try {
        if (!onlyPublic) {
            const isAdmin = await isSuperAdmin();
            if (!isAdmin) {
                logger.warn('[Changelog] lecture admin refusée : super-admin requis');
                return [];
            }
        }

        const where: Record<string, unknown> = {};
        if (category !== undefined) {
            const parsedCategory = changelogCategorySchema.safeParse(category);
            if (!parsedCategory.success) {
                logger.warn('[Changelog] catégorie invalide');
                return [];
            }
            where.category = parsedCategory.data;
        }
        if (onlyPublic) where.isInternal = false;

        const entries = await db.changelogEntry.findMany({
            where: Object.keys(where).length > 0 ? where : undefined,
            orderBy: { publishedAt: 'desc' }
        });

        return entries.map(e => localizeChangelogEntry({
            ...e,
            publishedAt: e.publishedAt.toISOString()
        }, locale));
    } catch (error) {
        logger.error('[Changelog] Fetch error:', error);
        return [];
    }
}

/**
 * Get a single changelog entry by ID
 */
export async function getChangelogEntry(id: string) {
    const parsedId = changelogIdSchema.safeParse(id);
    if (!parsedId.success) {
        return null;
    }

    try {
        const entry = await db.changelogEntry.findUnique({
            where: { id: parsedId.data }
        });

        if (!entry) return null;

        // 🔒 Une entrée interne (brouillon God) ne sort que pour un super-admin.
        if (entry.isInternal) {
            const isAdmin = await isSuperAdmin();
            if (!isAdmin) return null;
        }

        return {
            ...entry,
            publishedAt: entry.publishedAt.toISOString()
        };
    } catch (error) {
        logger.error('[Changelog] Fetch single error:', error);
        return null;
    }
}

/**
 * Get the latest published changelog entry
 * `locale` : sélectionne les traductions EN quand elles existent (repli FR).
 */
export async function getLatestChangelogEntry(locale: Locale = DEFAULT_LOCALE) {
    try {
        const entry = await db.changelogEntry.findFirst({
            // 🔒 Les entrées INTERNES (brouillons/notes God) ne doivent JAMAIS
            // s'afficher aux utilisateurs (modale auto-pop ni page publique).
            where: { isInternal: false },
            orderBy: { publishedAt: 'desc' }
        });

        if (!entry) return null;

        return localizeChangelogEntry({
            ...entry,
            publishedAt: entry.publishedAt.toISOString()
        }, locale);
    } catch (error) {
        logger.error('[Changelog] Fetch latest error:', error);
        return null;
    }
}

/**
 * Check if the user should see the changelog modal
 */
export async function checkChangelogVisibility(): Promise<{
    show: boolean;
    changelog?: NonNullable<Awaited<ReturnType<typeof getLatestChangelogEntry>>>;
    markSeen?: string;
}> {
    const session = await auth();
    if (!session?.user?.id) return { show: false };

    try {
        const [user, latest] = await Promise.all([
            db.user.findUnique({
                where: { id: session.user.id },
                select: { lastSeenChangelogId: true }
            }),
            getLatestChangelogEntry(await getServerLocale())
        ]);

        if (!latest) return { show: false };
        if (user?.lastSeenChangelogId === latest.id) return { show: false };

        // NOUVEL UTILISATEUR (jamais vu aucune release) : ne pas imposer le popup
        // changelog pendant son arrivée/onboarding/tour. On renvoie markSeen pour que
        // le client marque silencieusement la dernière release comme vue — le lien
        // « Maj » de la sidebar reste le chemin d'accès au changelog.
        if (!user?.lastSeenChangelogId) {
            return { show: false, markSeen: latest.id };
        }

        return { show: true, changelog: latest };
    } catch (error) {
        logger.error('[Changelog] Visibility check error:', error);
        return { show: false };
    }
}

/**
 * Mark a changelog entry as seen by the user
 */
export async function markChangelogAsSeen(changelogId: string) {
    const session = await auth();
    if (!session?.user?.id) return { success: false };

    const parsedId = changelogIdSchema.safeParse(changelogId);
    if (!parsedId.success) {
        logger.warn('[Changelog] markChangelogAsSeen refusé : identifiant invalide');
        return { success: false };
    }

    try {
        await db.user.update({
            where: { id: session.user.id },
            data: { lastSeenChangelogId: parsedId.data }
        });

        return { success: true };
    } catch (error) {
        logger.error('[Changelog] Mark as seen error:', error);
        return { success: false };
    }
}

// ---------------------------------------------------------------------------
// Discord & Platform Config
// ---------------------------------------------------------------------------

/**
 * Lecture complète de `PlatformConfig` — réservée au panneau God.
 * Les surfaces publiques utilisent `getPublicPlatformConfig()` (DTO allowlisté).
 */
export async function getPlatformConfig() {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: "Unauthorized" };
    try {
        let config = await db.platformConfig.findUnique({ where: { id: "singleton" } });
        if (!config) {
            config = await db.platformConfig.create({ data: { id: "singleton" } });
        }
        return { success: true, config };
    } catch (e) {
        return { success: false, error: "Erreur lecture config" };
    }
}

/**
 * Drapeaux publics strictement nécessaires (filtre NSFW client, message de maintenance).
 * Ne renvoie jamais la ligne `PlatformConfig` brute.
 */
export async function getPublicPlatformConfig() {
    try {
        const config = await db.platformConfig.findUnique({
            where: { id: "singleton" },
            select: PUBLIC_PLATFORM_CONFIG_SELECT,
        });
        return { success: true as const, config: toPublicPlatformConfig(config) };
    } catch (e) {
        return { success: false as const, config: null, error: "Erreur lecture config" };
    }
}

export async function updatePlatformConfig(data: { 
    hubChannelId?: string, 
    serviceStatusChannelId?: string,
    ticketAutoRoleId?: string,
    ticketSupportGuildId?: string,
    godNotifyChannelId?: string,
    godNotifyRoleId?: string,
    godNotifyWebEnabled?: boolean,
    statusIsLite?: boolean,
    statusMode?: string,
    statusMention?: string,
    statusFrequency?: number,
    /** LG-3 — plafond de guildes par utilisateur (borné 1..10, jamais 0). */
    maxGuildsPerUser?: number,
    kofiChannelId?: string,
    nsfwFilterEnabled?: boolean,
    donationsEnabled?: boolean,
    questFeedbackChannelId?: string,
    ladderManualFallback?: boolean,
    // Chantier #68 — choix God de l'icône du bloc d'en-tête des pages quêtes par Dofus
    dofusQuestHeaderIcon?: string,
    // Chantier #72 — toggle God « Membres Spécifiques » (permissions RBAC individuelles)
    rbacUsersMappingEnabled?: boolean,
    // Chantier #16 — toggle God « Forcer le mode sombre » (kill-switch fail-closed)
    forceDarkMode?: boolean,
    // Refonte onboarding — kill-switch God « Auto-onboarding » (nouvelles guildes)
    autoOnboardingEnabled?: boolean,
    // Décors saisonniers globaux (JSON validé Zod, fail-closed)
    seasonalTheme?: unknown
}) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: 'Unauthorized' };

    const session = await auth();
    const actorId = session?.user?.id || null;

    // Chantier #68 — validation Zod (fail-closed) : seules 2 icônes sont acceptées
    if (data.dofusQuestHeaderIcon !== undefined) {
        const iconSchema = z.enum(["serie-de-quete", "icone-succes"]);
        const iconParsed = iconSchema.safeParse(data.dofusQuestHeaderIcon);
        if (!iconParsed.success) {
            return { success: false, error: "Icône du bloc quête invalide (serie-de-quete | icone-succes)" };
        }
    }

    // Chantier #72 — le toggle « Membres Spécifiques » est un booléen strict (fail-closed).
    if (data.rbacUsersMappingEnabled !== undefined && typeof data.rbacUsersMappingEnabled !== "boolean") {
        return { success: false, error: "Valeur invalide pour rbacUsersMappingEnabled (booléen requis)" };
    }

    // Chantier #16 — le kill-switch « Forcer le mode sombre » est un booléen strict (fail-closed).
    if (data.forceDarkMode !== undefined && typeof data.forceDarkMode !== "boolean") {
        return { success: false, error: "Valeur invalide pour forceDarkMode (booléen requis)" };
    }

    // LG-3 — seuil de guildes par utilisateur : **entier borné 1..10**, jamais 0 (un 0 refuserait
    // même la première guilde et verrouillerait la plateforme). Même borne que `resolveGuildLimit`.
    if (data.maxGuildsPerUser !== undefined) {
        const limitParsed = z.coerce.number().int().min(1).max(10).safeParse(data.maxGuildsPerUser);
        if (!limitParsed.success) {
            return { success: false, error: "Seuil de guildes invalide (entier de 1 à 10)" };
        }
        data.maxGuildsPerUser = limitParsed.data;
    }

    // Refonte onboarding — le kill-switch « Auto-onboarding » est un booléen strict (fail-closed).
    if (data.autoOnboardingEnabled !== undefined && typeof data.autoOnboardingEnabled !== "boolean") {
        return { success: false, error: "Valeur invalide pour autoOnboardingEnabled (booléen requis)" };
    }

    // Décors saisonniers — validation Zod stricte (fail-closed sur preset / dates / portée).
    let validatedSeasonalTheme: Record<string, unknown> | undefined;
    if (data.seasonalTheme !== undefined) {
        const { seasonalThemeSchema } = await import("@/lib/seasonal-theme");
        const parsedSeason = seasonalThemeSchema.safeParse(data.seasonalTheme);
        if (!parsedSeason.success) {
            return {
                success: false,
                error: parsedSeason.error.issues[0]?.message || "Configuration de décor saisonnier invalide",
            };
        }
        validatedSeasonalTheme = {
            enabled: parsedSeason.data.enabled,
            preset: parsedSeason.data.preset,
            scope: parsedSeason.data.scope,
            intensity: parsedSeason.data.intensity,
            startDate: parsedSeason.data.startDate ?? null,
            endDate: parsedSeason.data.endDate ?? null,
        };
    }

    try {
        const config = await (db.platformConfig as any).upsert({
            where: { id: "singleton" },
            update: { 
                ...(data.hubChannelId !== undefined && { hubChannelId: data.hubChannelId || null }),
                ...(data.serviceStatusChannelId !== undefined && { serviceStatusChannelId: data.serviceStatusChannelId || null }),
                ...(data.ticketAutoRoleId !== undefined && { ticketAutoRoleId: data.ticketAutoRoleId || null }),
                ...(data.ticketSupportGuildId !== undefined && { ticketSupportGuildId: data.ticketSupportGuildId || null }),
                ...(data.godNotifyChannelId !== undefined && { godNotifyChannelId: data.godNotifyChannelId || null }),
                ...(data.godNotifyRoleId !== undefined && { godNotifyRoleId: data.godNotifyRoleId || null }),
                ...(data.godNotifyWebEnabled !== undefined && { godNotifyWebEnabled: data.godNotifyWebEnabled }),
                ...(data.statusIsLite !== undefined && { statusIsLite: data.statusIsLite }),
                ...(data.statusMode !== undefined && { statusMode: data.statusMode }),
                ...(data.statusMention !== undefined && { statusMention: data.statusMention }),
                ...(data.statusFrequency !== undefined && { statusFrequency: data.statusFrequency }),
                ...(data.kofiChannelId !== undefined && { kofiChannelId: data.kofiChannelId || null }),
                ...(data.nsfwFilterEnabled !== undefined && { nsfwFilterEnabled: data.nsfwFilterEnabled }),
                // LG-3 — plafond de guildes par utilisateur (validé 1..10 plus haut).
                ...(data.maxGuildsPerUser !== undefined && { maxGuildsPerUser: data.maxGuildsPerUser }),
                ...(data.donationsEnabled !== undefined && { donationsEnabled: data.donationsEnabled }),
                ...(data.questFeedbackChannelId !== undefined && { questFeedbackChannelId: data.questFeedbackChannelId || null }),
                // Toggle God : fallback saisie manuelle pseudo si le ladder Ankama est KO.
                ...(data.ladderManualFallback !== undefined && {
                    ladderManualFallback: data.ladderManualFallback,
                    ladderManualFallbackUpdatedAt: new Date(),
                    ladderManualFallbackUpdatedBy: actorId,
                }),
                // Chantier #68 — choix God de l'icône du bloc quêtes par Dofus
                ...(data.dofusQuestHeaderIcon !== undefined && {
                    dofusQuestHeaderIcon: data.dofusQuestHeaderIcon,
                    dofusQuestHeaderIconUpdatedAt: new Date(),
                    dofusQuestHeaderIconUpdatedBy: actorId,
                }),
                // Chantier #72 — toggle God « Membres Spécifiques » (kill-switch fail-closed)
                ...(data.rbacUsersMappingEnabled !== undefined && {
                    rbacUsersMappingEnabled: data.rbacUsersMappingEnabled,
                    rbacUsersMappingUpdatedAt: new Date(),
                    rbacUsersMappingUpdatedBy: actorId,
                }),
                // Chantier #16 — toggle God « Forcer le mode sombre » (kill-switch fail-closed)
                ...(data.forceDarkMode !== undefined && {
                    forceDarkMode: data.forceDarkMode,
                    forceDarkModeUpdatedAt: new Date(),
                    forceDarkModeUpdatedBy: actorId,
                }),
                // Refonte onboarding — kill-switch « Auto-onboarding » (nouvelles guildes)
                ...(data.autoOnboardingEnabled !== undefined && {
                    autoOnboardingEnabled: data.autoOnboardingEnabled,
                }),
                ...(validatedSeasonalTheme !== undefined && {
                    seasonalTheme: validatedSeasonalTheme,
                })
            },
            create: { 
                id: "singleton", 
                hubChannelId: data.hubChannelId || null,
                serviceStatusChannelId: data.serviceStatusChannelId || null,
                ticketAutoRoleId: data.ticketAutoRoleId || null,
                ticketSupportGuildId: data.ticketSupportGuildId || null,
                godNotifyChannelId: data.godNotifyChannelId || null,
                godNotifyRoleId: data.godNotifyRoleId || null,
                godNotifyWebEnabled: data.godNotifyWebEnabled ?? true,
                statusIsLite: data.statusIsLite || false,
                statusMode: data.statusMode || "living",
                statusMention: data.statusMention || "none",
                statusFrequency: data.statusFrequency || 15,
                kofiChannelId: data.kofiChannelId || null,
                nsfwFilterEnabled: data.nsfwFilterEnabled !== undefined ? data.nsfwFilterEnabled : true,
                donationsEnabled: data.donationsEnabled !== undefined ? data.donationsEnabled : true,
                questFeedbackChannelId: data.questFeedbackChannelId || null,
                ladderManualFallback: data.ladderManualFallback ?? false,
                dofusQuestHeaderIcon: data.dofusQuestHeaderIcon ?? "serie-de-quete",
                rbacUsersMappingEnabled: data.rbacUsersMappingEnabled ?? true,
                forceDarkMode: data.forceDarkMode ?? false,
                autoOnboardingEnabled: data.autoOnboardingEnabled ?? true,
                ...(validatedSeasonalTheme !== undefined && {
                    seasonalTheme: validatedSeasonalTheme,
                })
            }
        });

        // Chantier #72 — invalide le cache du kill-switch RBAC individuel (propagation immédiate)
        if (data.rbacUsersMappingEnabled !== undefined) {
            const { invalidateRbacUsersMappingCache } = await import("@/lib/platform-rbac");
            invalidateRbacUsersMappingCache();
            logger.info("[PlatformConfig] Toggle RBAC Membres Spécifiques modifié", {
                enabled: data.rbacUsersMappingEnabled,
                by: actorId,
            });
        }

        // #75 — trace God des modifications de config plateforme (qui / quand / quoi)
        const changedFields = Object.keys(data);
        const { createGodAuditLog } = await import("./audit-actions");
        await createGodAuditLog({
            action: "GOD_CONFIG_OVERRIDE",
            targetType: "CONFIG",
            targetId: "singleton",
            metadata: { changedFields, by: actorId },
        });

        revalidatePath('/');
        revalidatePath('/god');
        revalidatePath('/maintenance');
        return { success: true, config };
    } catch (e) {
        logger.error('[updatePlatformConfig]', e);
        return { success: false, error: "Erreur écriture config" };
    }
}

/**
 * Toggle maintenance mode on/off (GOD only).
 */
export async function toggleMaintenanceMode(enabled: boolean, message?: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: 'Unauthorized' };

    try {
        await (db.platformConfig as any).upsert({
            where: { id: "singleton" },
            update: { 
                maintenanceMode: enabled,
                ...(message !== undefined && { maintenanceMessage: message || null })
            },
            create: {
                id: "singleton",
                maintenanceMode: enabled,
                maintenanceMessage: message || null,
            }
        });

        // #75 — trace God du basculement maintenance
        const { createGodAuditLog } = await import("./audit-actions");
        await createGodAuditLog({
            action: "GOD_MAINTENANCE_MODE",
            targetType: "MAINTENANCE",
            targetId: "singleton",
            metadata: { enabled, message: message || null },
        });

        revalidatePath('/');
        revalidatePath('/maintenance');
        revalidatePath('/god');
        return { success: true };
    } catch (e) {
        logger.error('[toggleMaintenanceMode]', e);
        return { success: false, error: "Erreur maintenance" };
    }
}

export async function testStatusPing(channelId?: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: 'Unauthorized' };

    try {
        // Un TEST est un geste EXPLICITE de l'opérateur : il doit être TENTÉ pour de vrai,
        // même si le disjoncteur a mis le salon en pause d'écriture — sinon le bouton ment
        // (mesure du 26/09/2026 : « envoyé avec succès » alors qu'aucun message n'existait).
        // On lève donc la pause, puis on rapporte le résultat RÉEL.
        const { clearDiscordChannelBlock } = await import("@/lib/discord-channel-health");
        if (channelId) await clearDiscordChannelBlock(channelId);

        const { sendGlobalStatusPing } = await import("./status-actions");
        // Force the mode to 'notification' so it bypasses the "Living Status" edit check
        // This ensures the test ALWAYS pushes a notification that the admin can see at the bottom
        const res = await sendGlobalStatusPing(true, 'notification', undefined, channelId);

        if (res.success && res.delivered === false) {
            return { success: false, error: res.warning ?? "Aucun message Discord envoyé." };
        }
        return res;
    } catch (e: any) {
        logger.error('[testStatusPing]', e);
        return { success: false, error: e.message || "Erreur interne" };
    }
}

export async function testBackupNotification(channelId?: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: 'Unauthorized' };

    try {
        // Idem « Test Ping » : un geste explicite de l'opérateur doit être TENTÉ pour de
        // vrai (on lève la pause d'écriture) et on rapporte ce qui s'est réellement passé,
        // au lieu d'annoncer un succès pour un message qui n'existe pas.
        const { clearDiscordChannelBlock } = await import("@/lib/discord-channel-health");
        if (channelId) await clearDiscordChannelBlock(channelId);

        const { notifyGod } = await import("@/server/god-notifications");
        const res = await notifyGod({
            title: "Sauvegarde Système (TEST)",
            message: "Ceci est une notification de test pour vérifier le bon fonctionnement du flux R2 / Cloudflare.",
            type: "SYSTEM",
            success: true,
            forceChannelId: channelId, // New parameter to override DB config during test
            metadata: {
                target: "R2_BUCKET_TEST",
                size: "42.5 MB",
                duration: "1.2s",
                mode: "MANUAL_TEST"
            }
        });

        if (res.success && res.discordMessageId === null) {
            return {
                success: false,
                error: "Aucun message Discord envoyé (salon en pause d'écriture ou bot sans accès). L'alerte reste visible dans la console God.",
            };
        }
        return res;
    } catch (e: any) {
        logger.error('[testBackupNotification]', e);
        return { success: false, error: e.message || "Erreur interne" };
    }
}

/**
 * Envoie un event test vers Sentry (diagnostic observabilité).
 * Prouve que le DSN est actif : l'event doit apparaître dans
 * sentry.io → Issues en quelques secondes. Super-admin only.
 */
export async function sendSentryTestEvent() {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: 'Unauthorized' };

    if (!process.env.SENTRY_DSN) {
        return { success: false, error: 'SENTRY_DSN absent — pose-le dans .env.beta/.env.prod puis redéploie' };
    }

    try {
        const Sentry = await import("@sentry/nextjs");
        Sentry.captureMessage("SigilOS — event test God (diagnostic Sentry)", "info");
        await Sentry.flush(3000);
        return { success: true, error: undefined };
    } catch (e: any) {
        logger.error('[sendSentryTestEvent]', e);
        return { success: false, error: e.message || "Erreur interne" };
    }
}
/**
 * Texte brut d'un résumé HTML (les embeds Discord ne rendent pas le HTML).
 *
 * Sécurité : on passe par l'assainisseur **unique** du dépôt (`sanitizeHtml` → DOMPurify) avant la
 * mise à plat, et le retrait des balises est **répété jusqu'à stabilité** : un seul passage de
 * `/<[^>]*>/g` peut laisser « <script> » derrière lui (alerte CodeQL « incomplete multi-character
 * sanitization » — corrigée le 13/10/2026 sur la PR du module docs).
 */
function changelogSummaryText(summary: string | null): string {
    const safe = sanitizeHtml(summary ?? "", 2000, true) ?? "";
    let text = safe;
    for (let previous = ""; previous !== text; ) {
        previous = text;
        text = text.replace(/<[^>]*>/g, "");
    }
    return (
        text.replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim() ||
        "_Améliorations et corrections de bugs._"
    );
}

/**
 * DISC-1 — Publish a changelog entry to the SigilOS Hub (official Discord).
 * Requires hubChannelId in PlatformConfig. Super-admin only.
 */
export async function sendChangelogToDiscord(entryId: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: 'Unauthorized' };

    const platformConfig = await db.platformConfig.findUnique({ where: { id: "singleton" } });
    const hubChannelId = platformConfig?.hubChannelId;
    
    if (!hubChannelId) {
        return { success: false, error: 'Salon du Hub non configuré dans les paramètres GOD' };
    }

    if (!entryId || entryId.length > 64) return { success: false, error: 'ID invalide' };

    const entry = await db.changelogEntry.findUnique({ where: { id: entryId } });
    if (!entry) return { success: false, error: 'Entrée introuvable' };

    const emoji = CHANGELOG_CATEGORY_EMOJI[entry.category] ?? '📝';
    const color = CHANGELOG_CATEGORY_COLORS[entry.category] ?? 0x9333ea;

    // SLIM FORMAT — sans lien : le Hub touche aussi des non-membres, et il
    // n'existe plus de page changelog publique (l'ancienne URL rendait 404).
    const fullDescription = changelogSummaryText(entry.summary);

    const embed = {
        embedTitle: `${emoji} SigilOS ${entry.version} — ${entry.title}`,
        embedDescription: fullDescription.slice(0, 4096),
        embedColor: color,
        embedFooter: `SigilOS Updater • ${CHANGELOG_CATEGORY_LABELS[entry.category] ?? entry.category} • ${new Date(entry.publishedAt).toLocaleDateString('fr-FR')}`,
        embedThumbnail: `${getAppBaseUrl()}/assets/ui/logo-v2.png`
    };

    const { sendChannelMessage } = await import("@/server/discord");

    try {
        const mid = await sendChannelMessage(hubChannelId, "", embed);
        if (!mid) return { success: false, error: `Discord a rejeté le message (Salon introuvable ou permissions manquantes)` };
        return { success: true };
    } catch (error) {
        logger.error('[Changelog Discord] Fetch error:', error);
        return { success: false, error: "Erreur réseau lors de l'envoi" };
    }
}


/**
 * Broadcast a SigilOS Changelog to ALL active guilds (systemNotifyChannelId)
 * Super-admin only.
 */
export async function broadcastChangelogToGuilds(entryId: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) return { success: false, error: 'Unauthorized' };

    const entry = await db.changelogEntry.findUnique({ where: { id: entryId } });
    if (!entry) return { success: false, error: 'Entrée introuvable' };

    const guilds = await db.guildConfig.findMany({
        where: { isActive: true, systemNotifyChannelId: { not: null } },
        select: { discordGuildId: true, systemNotifyChannelId: true, name: true }
    });

    const results = {
        total: guilds.length,
        success: 0,
        failed: 0,
        errors: [] as string[]
    };

    const appUrl = getAppBaseUrl();
    const emoji = CHANGELOG_CATEGORY_EMOJI[entry.category] ?? '📝';
    const color = CHANGELOG_CATEGORY_COLORS[entry.category] ?? 0x9333ea;

    const { sendChannelMessage } = await import("@/server/discord");

    // Batch sending (serial to avoid rate limits)
    for (const guild of guilds) {
        try {
            // Lien par guilde : chaque salon reçoit l'URL de SA page interne.
            const guildChangelogUrl = `${appUrl}/dashboard/${guild.discordGuildId}/changelog`;
            const fullDescription = [
                changelogSummaryText(entry.summary),
                '',
                `> 🔗 **[Découvrir les nouveautés v${entry.version} sur SigilOS](${guildChangelogUrl})**`
            ].join('\n');

            const embed = {
                embedTitle: `${emoji} SigilOS ${entry.version} — ${entry.title}`,
                embedUrl: guildChangelogUrl,
                embedDescription: fullDescription.slice(0, 4096),
                embedColor: color,
                embedFooter: `SigilOS Updater • ${CHANGELOG_CATEGORY_LABELS[entry.category] ?? entry.category} • ${new Date(entry.publishedAt).toLocaleDateString('fr-FR')}`,
                embedThumbnail: `${getAppBaseUrl()}/assets/ui/logo-v2.png`
            };

            const mid = await sendChannelMessage(guild.systemNotifyChannelId!, "", embed);
            if (mid) results.success++;
            else throw new Error(`API null response for ${guild.name}`);
        } catch (e) {
            results.failed++;
            results.errors.push(`${guild.name}: ${(e as Error).message}`);
        }
    }

    return { success: true, results };
}
