"use server";

import { db } from "@/lib/prisma";
import { resolveDofusServerName } from "@/lib/presentation-constants";
import { Prisma } from "@prisma/client";
import { isDofusbookBuildUrl, isDofusRoomBuildUrl } from "@/lib/dofusbook-utils";
import { revalidatePath } from "next/cache";
import { getUserContext, checkGuildPermission } from "./user-actions";
import { PERMISSIONS, hasStaffPermission } from "@/lib/permissions";
import { logger } from "@/lib/logger";
import { join } from "path";
import sharp from "sharp";
import { analyzeImage, hashImage, shouldAutoValidate } from "@/lib/llm-ocr";
import { writeFile, mkdir } from "fs/promises";
import { auth } from "@/auth";
import { rateLimit } from "@/lib/ratelimit";
import { clearCachePattern } from "@/lib/cache";
import { buildProfileSlug } from "@/lib/profile-slug";
import { getDefaultDiscordAvatar } from "@/lib/discord-avatars";
import { z } from "zod";
import { formatDofusPseudo, getAppBaseUrl } from "@/lib/utils";
import { resetProgressOnAlignmentChange } from "@/server/rush-alignment";
import { getInternalGuildId } from "@/server/guild-id";
import { DASHBOARD_PROFILE_SUMMARY_SELECT, type DashboardProfileSummary } from "@/lib/dashboard-profile-summary";
// Règle de pseudo PARTAGÉE (profil interne ↔ guide public) : une seule définition.
import {
    PSEUDO_PATTERN,
    PSEUDO_MIN_LENGTH,
    PSEUDO_MAX_LENGTH,
    PSEUDO_TOO_SHORT_MESSAGE,
    PSEUDO_TOO_LONG_MESSAGE,
    PSEUDO_FORMAT_MESSAGE,
} from "@/lib/pseudo-validation";
import { checkPseudoExistsOnLadder } from "@/server/ladder-pseudo";
import { fetchLadderSnapshot } from "@/server/ladder-snapshot";
import { getDiscordPublicUrl } from "@/lib/storage-utils";
import { getDisplayName } from "@/lib/display-name";
import { resolveDofusImageUrl } from "@/lib/dofus-image-url";
import { PREFERRED_ACTIVITY_IDS } from "@/lib/profile-activities";
import { metierIds } from "@/lib/metiers";
import { postChannelMessage } from "@/server/discord";
import {
    availabilityInputSchema,
    canAddProfileAbsence,
    getWeekKey,
    isAbsenceDateWithinBounds,
    isVacationRangeValid,
    migrateAvailabilityToV2,
    pickRepresentativeAbsence,
} from "@/lib/planning-availability";


/**
 * Pre-warm the Redis cache for Dofusbook builds.
 * Called non-blocking (setTimeout) after a user saves their links.
 * Extracts the build ID from the URL and hits our own proxy to populate Redis.
 */
// warmDofusbookCache is disabled — Dofusbook API blocked by Cloudflare for all server IPs.
// Cache is warmed via getDofusbookPreview during the bake step in updateDofusBookLinks.
function warmDofusbookCache(_urls: string[]): void { /* no-op */ }


export type ActionResponse<T = null> = {
    success: boolean;
    error?: string;
    data?: T;
};

// ============================================================================
// SCHEMAS
// ============================================================================

const UpdateProfileSchema = z.object({
    guildId: z.string(),
    pseudoDofus: z.string()
        .max(50, "Le pseudo ne peut pas dépasser 50 caractères")
        .regex(/^[a-zA-Z\u00C0-\u017F\u00DF\u00FF\u0100-\u017F\-\s\[\]]*$/, "Le pseudo ne doit contenir que des lettres, espaces, tirets et crochets (pas de chiffres ni d'autres caractères spéciaux)")
        .optional(),
    classe: z.string().optional(),
    metiers: z.array(z.union([
        z.string(),
        z.object({
            id: z.string().optional(),
            name: z.string(),
            level: z.number().int().min(1).max(200).optional(),
        }),
    ])).optional(),
    forgemagieStatus: z.enum(["FREE", "PAID", "UNAVAILABLE"]).optional(),
    fmPriceClassic: z.number().min(0, "Prix invalide").nullable().optional(),
    fmPriceTrans: z.number().min(0, "Prix invalide").nullable().optional(),
    fmPriceExo: z.number().min(0, "Prix invalide").nullable().optional(),
    showPresence: z.boolean().optional(),
    alignment: z.string().nullable().optional(),
    alignmentOrder: z.string().nullable().optional(),
    alignmentLevel: z.number().min(0).max(100).optional(),
    introduction: z.string().max(2000, "Présentation trop longue").nullable().optional(),
    objectifs: z.string().max(1000, "Objectifs trop longs").nullable().optional(),
    preferredActivities: z.array(z.enum(PREFERRED_ACTIVITY_IDS)).optional(),
    discordContact: z.string().max(200, "Contact trop long").nullable().optional(),
    targetUserId: z.string().optional(),
});

// Schema borné strict : accepte GlobalAvailability (template/weeks) ET l'ancien format plat.
const UpdateAvailabilitySchema = z.object({
    guildId: z.string(),
    availability: availabilityInputSchema,
    targetUserId: z.string().optional(),
});

const UpdateVacationSchema = z.object({
    guildId: z.string().trim().min(1).max(80),
    absenceId: z.string().trim().min(1).max(64).optional(),
    vacationStart: z.string().datetime().nullable().optional(),
    vacationEnd: z.string().datetime().nullable().optional(),
    vacationNotify: z.boolean().optional(),
    vacationReason: z.string().max(100, "Motif trop long").nullable().optional(),
    absenceVisibility: z.enum(["GUILD", "PRIVATE"]).optional(),
    /** `add` force la création (UI multi-absences) ; absent = comportement historique. */
    mode: z.enum(["add", "replace"]).optional(),
    targetUserId: z.string().trim().min(1).max(64).optional(),
}).superRefine((data, ctx) => {
    // Fin null autorisée (absence ouverte) ; sinon fin >= début obligatoire.
    if (!isVacationRangeValid(data.vacationStart ?? null, data.vacationEnd ?? null)) {
        ctx.addIssue({
            code: "custom",
            path: ["vacationEnd"],
            message: "La date de fin doit être postérieure ou égale à la date de début",
        });
    }
    if (data.vacationStart && !isAbsenceDateWithinBounds(data.vacationStart)) {
        ctx.addIssue({
            code: "custom",
            path: ["vacationStart"],
            message: "Date de début hors bornes",
        });
    }
    if (data.vacationEnd && !isAbsenceDateWithinBounds(data.vacationEnd)) {
        ctx.addIssue({
            code: "custom",
            path: ["vacationEnd"],
            message: "Date de fin hors bornes",
        });
    }
    if (data.absenceId && !data.vacationStart) {
        ctx.addIssue({
            code: "custom",
            path: ["vacationStart"],
            message: "La date de début est requise pour modifier une absence",
        });
    }
});

const DeleteAbsenceSchema = z.object({
    guildId: z.string().trim().min(1).max(80),
    absenceId: z.string().trim().min(1).max(64),
    targetUserId: z.string().trim().min(1).max(64).optional(),
});

const UpdateForgemagieSchema = z.object({
    guildId: z.string(),
    status: z.enum(["FREE", "PAID", "UNAVAILABLE"]),
    targetUserId: z.string().optional(),
});

const SendVacationNotificationSchema = z.object({
    guildId: z.string(),
    pseudo: z.string(),
    profileId: z.string(),
    startDate: z.string().nullable(),
    endDate: z.string().nullable(),
    reason: z.string().nullable().optional(),
});

const UpdateNotificationPrefsSchema = z.object({
    guildId: z.string(),
    prefs: z.object({
        missions: z.boolean().optional(),
        songes: z.boolean().optional(),
        events: z.boolean().optional(),
        ladder: z.boolean().optional(),
        // Clés exposées par le profil (`user-settings.tsx`) et/ou lues par les annonces
        // d'activité de guilde (`guild-activity.ts`) — sans elles, Zod les supprimait.
        objectifs: z.boolean().optional(),
        paliers: z.boolean().optional(),
        dofus: z.boolean().optional(),
        succes: z.boolean().optional(),
        polls: z.boolean().optional(),
        admin_validations: z.boolean().optional(),
        ocre: z.boolean().optional(),
        donjons: z.boolean().optional(),
        // §11.9 — Marché : un booléen **par type** de notification. Clés
        // explicites (jamais un `record` libre) : le Json du profil ne peut
        // recevoir que ces huit clés connues.
        market: z.object({
            offer_received: z.boolean().optional(),
            reserved: z.boolean().optional(),
            reservation_ended: z.boolean().optional(),
            offer_answered: z.boolean().optional(),
            sold: z.boolean().optional(),
            reminder: z.boolean().optional(),
            archived: z.boolean().optional(),
            report_opened: z.boolean().optional(),
        }).optional(),
    }),
    targetUserId: z.string().optional(),
});

const SyncSuccessPointsSchema = z.object({
    guildId: z.string(),
    imageData: z.string(), // Base64 image string (data:image/...)
    targetUserId: z.string().optional(),
});

const TogglePinnedNavItemSchema = z.object({
    guildId: z.string(),
    href: z.string(),
});

const ToggleHiddenNavItemSchema = z.object({
    guildId: z.string(),
    href: z.string(),
});

// ============================================================================
// PROFILE CRUD
// ============================================================================

/**
 * Indique si le toggle God « Fallback Pseudo Manuel » est actif.
 * Utilisé côté client pour autoriser la saisie d'un pseudo SANS vérification
 * ladder Ankama (identité de combat / pseudo principal) quand la liaison est KO.
 */
export async function isLadderManualFallbackEnabled(): Promise<boolean> {
    try {
        const session = await auth();
        if (!session?.user?.id) return false;
        const platform = await db.platformConfig.findUnique({
            where: { id: "singleton" },
            select: { ladderManualFallback: true }
        });
        return platform?.ladderManualFallback ?? false;
    } catch {
        return false; // fail-closed : sans l'info, on garde la vérification
    }
}

/**
 * Verify a Dofus pseudo using the ladder API.
 * Accessible to all members for profile setup.
 */
export async function verifyDofusPseudo(pseudo: string, guildId: string) {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const viewer = await getUserContext(guildId);
    if (!viewer.isMember) return { success: false, error: "Accès refusé" };

    if (!pseudo || pseudo.length < 2) return { success: false, error: "Pseudo trop court" };

    // ── FALLBACK MANUEL (toggle God) ─────────────────────────────────────────
    // Si le super-admin a activé `PlatformConfig.ladderManualFallback` (le worker
    // Ankama est KO, ou on veut assouplir l'entrée), on autorise la saisie du pseudo
    // SANS vérification ladder. Sécurité : la sanitisation est déléguée au schéma Zod
    // (lettres, espaces, tirets, crochets — pas de chiffres), validé côté serveur.
    try {
        const platform = await db.platformConfig.findUnique({
            where: { id: "singleton" },
            select: { ladderManualFallback: true, ladderManualFallbackUpdatedAt: true }
        });
        if (platform?.ladderManualFallback) {
            return {
                success: true,
                data: {
                    found: true,
                    level: null,
                    xp: null,
                    character_name: pseudo,
                    manualFallback: true
                }
            };
        }
    } catch (fallbackErr) {
        logger.warn("[verifyDofusPseudo] Fallback check failed, continuing to worker", { error: fallbackErr });
    }
    // ── FIN FALLBACK MANUEL ──────────────────────────────────────────────────

    // Use a strict rate limit for this potentially expensive worker call
    const rateLimitKey = `rate-limit:verify-pseudo:${session.user.id}`;
    const isRateLimited = await rateLimit(rateLimitKey, 10, 60_000); // 10 checks per minute
    if (!isRateLimited.success) return { success: false, error: "Trop de tentatives. Veuillez patienter." };

    const WORKER_URL = process.env.DOFUS_LADDER_WORKER_URL;
    const WORKER_SECRET = process.env.DOFUS_LADDER_WORKER_KEY || process.env.DOFUS_LADDER_WORKER_SECRET;
    
    if (!WORKER_URL) {
        logger.error("DOFUS_LADDER_WORKER_URL is missing in environment");
        return { success: false, error: "Service de vérification indisponible." };
    }

    // Get guild's server ID + name (nom du serveur Dofus configuré côté admin)
    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { dofusServerId: true, dofusServerName: true }
    });
    
    const serverId = guildConfig?.dofusServerId || "295"; // Default to Imagiro
    const serverName = resolveDofusServerName(guildConfig?.dofusServerName, guildConfig?.dofusServerId);

    try {
        const headers: Record<string, string> = { "Accept": "application/json" };
        if (WORKER_SECRET) headers["X-SigilOS-Key"] = WORKER_SECRET;

        // We check 'general' as it's the most reliable for existence
        const url = `${WORKER_URL}?server_id=${encodeURIComponent(serverId)}&name=${encodeURIComponent(pseudo)}&type=general`;
        const res = await fetch(url, { 
            headers,
            next: { revalidate: 3600 } // Cache verification for 1h
        });
        
        const data = await res.json().catch(() => null);
        const found = data?.success || data?.found;

        if (res.status === 200 && found) {
            return { 
                success: true, 
                data: { 
                    found: true, 
                    level: data?.level || data?.data?.level, 
                    xp: data?.xp || data?.data?.xp,
                    character_name: data?.character_name || data?.data?.character_name
                } 
            };
        }

        return { success: false, error: `Pseudo "${pseudo}" introuvable sur ${serverName}. Vérifiez l'orthographe exacte.` };
    } catch (err: any) {
        logger.error("Verify Pseudo Error", { error: err });
        return { success: false, error: "Erreur de communication avec le service de vérification." };
    }
}

export async function getUserProfile(guildId: string): Promise<ActionResponse<any>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    try {
        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const profile = await db.userProfile.findUnique({
            where: {
                userId_guildId: {
                    userId: session.user.id,
                    guildId: guildConfig.id
                }
            },
            include: {
                user: true,
                skins: {
                    orderBy: { createdAt: "desc" }
                },
                absences: {
                    orderBy: { startDate: "desc" }
                },
                roleGrants: {
                    where: {
                        revokedAt: null,
                        OR: [
                            { expiresAt: null },
                            { expiresAt: { gt: new Date() } }
                        ]
                    },
                    include: { role: true }
                }
            }
        });

        if (!profile) return { success: false, error: "Profil introuvable" };

        // Services actifs et candidature en attente : lectures indépendantes, une seule attente.
        const [activeServices, pendingSubmission] = await Promise.all([
            db.serviceListing.findMany({
                where: {
                    profileId: profile.id,
                    guildId: guildConfig.id,
                    status: "ACTIVE"
                },
                orderBy: { createdAt: "desc" }
            }),
            (db as any).achievementSubmission.findFirst({
                where: {
                    profileId: profile.id,
                    status: "PENDING"
                },
                orderBy: { createdAt: "desc" }
            }),
        ]);

        const serializedAbsences = profile.absences.map((absence) => ({
            id: absence.id,
            startDate: absence.startDate.toISOString(),
            endDate: absence.endDate ? absence.endDate.toISOString() : null,
            reason: absence.reason ?? null,
            visibility: absence.visibility,
        }));
        // Repli avant backfill : le congé historique reste visible/éditable même sans ligne ProfileAbsence.
        if (serializedAbsences.length === 0 && profile.vacationStart) {
            serializedAbsences.push({
                id: `legacy_${profile.id}`,
                startDate: profile.vacationStart.toISOString(),
                endDate: profile.vacationEnd ? profile.vacationEnd.toISOString() : null,
                reason: profile.vacationReason ?? null,
                visibility: "GUILD",
            });
        }

        return {
            success: true,
            data: {
                ...profile,
                createdAt: profile.createdAt.toISOString(),
                updatedAt: profile.updatedAt.toISOString(),
                lastActivityAt: profile.lastActivityAt?.toISOString() || null,
                vacationStart: profile.vacationStart?.toISOString() || null,
                vacationEnd: profile.vacationEnd?.toISOString() || null,
                vacationReason: profile.vacationReason || null,
                absences: serializedAbsences,
                hasSeenWelcome: profile.hasSeenWelcome,
                introduction: profile.introduction,
                objectifs: profile.objectifs || null,
                preferredActivities: (profile.preferredActivities as string[]) || [],
                discordContact: profile.discordContact || null,
                showPresence: profile.showPresence,
                pinnedNavItems: profile.pinnedNavItems,
                hiddenNavItems: profile.hiddenNavItems,
                alignment: profile.alignment,
                alignmentOrder: profile.alignmentOrder,
                alignmentLevel: profile.alignmentLevel,
                altPseudos: profile.altPseudos,
                metamobPseudo: profile.metamobPseudo,
                metamobVerified: profile.metamobVerified,
                metamobLastSync: profile.metamobLastSync,
                dofusBookLinks: profile.dofusBookLinks,
                activeServices: activeServices.map(s => ({
                    id: s.id,
                    title: s.title,
                    category: s.category,
                    price: s.price,
                    description: s.description,
                    imageUrl: s.dofusItemIconUrl || s.dungeonImageUrl || null,
                    professions: s.professions,
                    dungeonName: s.dungeonName || null,
                    dungeonImageUrl: s.dungeonImageUrl || null,
                    dofusItemIconUrl: s.dofusItemIconUrl || null,
                    dofusItemName: s.dofusItemName || null,
                    createdAt: s.createdAt.toISOString()
                })),
                sigilRoles: profile.roleGrants.map(rg => ({
                    id: rg.role.id,
                    slug: rg.role.slug,
                    label: rg.role.label,
                    color: rg.role.color,
                    icon: rg.role.icon,
                    expiresAt: rg.expiresAt
                })),
                pendingSubmission: pendingSubmission ? {
                    id: pendingSubmission.id,
                    points: pendingSubmission.points,
                    ocrScore: pendingSubmission.ocrScore,
                    createdAt: pendingSubmission.createdAt.toISOString()
                } : null
            }
        };
    } catch (error) {
        logger.error("Get Profile Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Synthèse d'accueil — **trois champs, une lecture** (B-3, 21/11/2026).
 *
 * La page d'accueil n'utilise que `hasSeenWelcome`, `availability` et `pseudoDofus`.
 * `getUserProfile` charge en plus le compte, les skins, les rôles accordés, les services
 * actifs et la candidature en attente (4 lectures) : cette synthèse ne fait qu'une lecture
 * `UserProfile`, avec un `select` borné. **Ne pas l'élargir sans mesure.**
 */
export async function getUserProfileSummary(guildId: string): Promise<ActionResponse<DashboardProfileSummary>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    try {
        const internalGuildId = await getInternalGuildId(guildId);
        if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

        const profile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: session.user.id, guildId: internalGuildId } },
            select: DASHBOARD_PROFILE_SUMMARY_SELECT,
        });

        if (!profile) return { success: false, error: "Profil introuvable" };
        return { success: true, data: profile };
    } catch (error) {
        logger.error("Get Profile Summary Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}

export async function togglePinnedNavItem(rawData: z.infer<typeof TogglePinnedNavItemSchema>) {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const validation = TogglePinnedNavItemSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const { guildId, href } = validation.data;

    try {
        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const profile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } },
            select: { pinnedNavItems: true }
        });

        if (!profile) return { success: false, error: "Profil introuvable" };

        let pinned = profile.pinnedNavItems || [];
        if (pinned.includes(href)) {
            pinned = pinned.filter(h => h !== href);
        } else {
            pinned = [...pinned, href];
        }

        await db.userProfile.update({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } },
            data: { pinnedNavItems: pinned }
        });

        // 🛡️ CRITICAL: Invalidate Server-side memory cache
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(session.user.id, guildConfig.id, guildId);

        revalidatePath(`/dashboard/${guildId}`, 'layout');
        return { success: true, pinned };
    } catch (error) {
        logger.error("Toggle Pinned Nav Item Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

export async function toggleHiddenNavItem(rawData: z.infer<typeof ToggleHiddenNavItemSchema>) {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const validation = ToggleHiddenNavItemSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const { guildId, href } = validation.data;

    try {
        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const profile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } },
            select: { hiddenNavItems: true }
        });

        if (!profile) return { success: false, error: "Profil introuvable" };

        let hidden = profile.hiddenNavItems || [];
        if (hidden.includes(href)) {
            hidden = hidden.filter(h => h !== href);
        } else {
            hidden = [...hidden, href];
        }

        await db.userProfile.update({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } },
            data: { hiddenNavItems: hidden }
        });

        // 🛡️ CRITICAL: Invalidate Server-side memory cache
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(session.user.id, guildConfig.id, guildId);

        revalidatePath(`/dashboard/${guildId}`, 'layout');
        return { success: true, hidden };
    } catch (error) {
        logger.error("Toggle Hidden Nav Item Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

export async function getMemberProfile(guildId: string, profileId: string): Promise<ActionResponse<any>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    try {
        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // Verify caller is member of guild
        const callerProfile = await db.userProfile.findUnique({
            where: {
                userId_guildId: { userId: session.user.id, guildId: guildConfig.id }
            }
        });
        if (!callerProfile) return { success: false, error: "Accès refusé" };

        // Fetch target profile (SECURITY: Only active profiles are accessible)
        const profile = await db.userProfile.findFirst({
            where: {
                id: profileId,
                guildId: guildConfig.id,
                status: "ACTIVE"  // Prevent access to archived/banned profiles
            },
            include: {
                legendaryCrafts: true,
                absences: {
                    orderBy: { startDate: "desc" }
                },
                user: {
                    include: {
                        accounts: {
                            where: { provider: "discord" },
                            select: { providerAccountId: true }
                        }
                    }
                },
                roleGrants: {
                    where: {
                        revokedAt: null,
                        OR: [
                            { expiresAt: null },
                            { expiresAt: { gt: new Date() } }
                        ]
                    },
                    include: { role: true }
                }
            }
        });

        if (!profile) return { success: false, error: "Profil introuvable" };

        // Fetch Discord info
        let discordInfo = null;
        const discordAccountId = profile.user.accounts?.[0]?.providerAccountId;
        if (discordAccountId) {
            try {
                const { fetchGuildMember, fetchGuildRoles } = await import("@/server/discord");
                const member = await fetchGuildMember(guildId, discordAccountId);
                if (member) {
                    const nickname = member.nick || member.user?.global_name || member.user?.username || null;
                    let roleName = "Membre";
                    let roleColor = 0;
                    const joinedAt = member.joined_at ? member.joined_at : null;

                    if (member.roles && member.roles.length > 0) {
                        const guildRoles = await fetchGuildRoles(guildId);
                        const memberRoles = guildRoles
                            .filter(r => member.roles.includes(r.id))
                            .sort((a, b) => b.position - a.position);

                        if (memberRoles.length > 0) {
                            roleName = memberRoles[0].name;
                            roleColor = memberRoles[0].color || 0;
                        }

                        // Admin Check
                        const guildConfig = await db.guildConfig.findUnique({ 
                            where: { discordGuildId: guildId },
                            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true }
                        });
                        const rolesMapping = (guildConfig?.rolesMapping as Record<string, string[]>) || {};
                        const isAdmin = member.roles.some(rid => {
                            const hasSigilAdmin = rolesMapping[rid]?.includes(PERMISSIONS.SYSTEM_GOD);
                            const role = guildRoles.find(r => r.id === rid);
                            const hasDiscordAdmin = role ? (BigInt(role.permissions) & 0x8n) === 0x8n : false;
                            return hasSigilAdmin || hasDiscordAdmin;
                        });

                        discordInfo = { nickname, roleName, roleColor, joinedAt, isAdmin };
                    } else {
                        discordInfo = { nickname, roleName, roleColor, joinedAt, isAdmin: false };
                    }
                }
            } catch (e) {
                logger.warn("Failed to fetch Discord info", { error: e });
            }
        }

        // Get Start of Week (Monday)
        const now = new Date();
        const day = now.getDay(); // 0 (Sun) - 6 (Sat)
        const diff = now.getDate() - day + (day === 0 ? -6 : 1); // Adjust when day is Sunday
        const startOfWeek = new Date(now.setDate(diff));
        startOfWeek.setHours(0, 0, 0, 0);

        // Fetch validated submissions with mission data for XP calculation (Total & Weekly)
        const allValidatedSubmissions = await db.submission.findMany({
            where: {
                profileId: profile.id,
                status: "VALIDATED"
            },
            include: {
                mission: {
                    select: { xpReward: true }
                }
            }
        });

        const weeklySubmissions = allValidatedSubmissions.filter((s: { updatedAt: Date }) => s.updatedAt >= startOfWeek);
        const weeklyMissions = weeklySubmissions.length;
        const weeklyXp = weeklySubmissions.reduce((acc: number, curr: { mission: { xpReward: number | null } }) => acc + (curr.mission.xpReward || 0), 0);

        // Count validated missions (Total)
        const validatedMissionsCount = allValidatedSubmissions.length;

        // Fetch active services for member
        const activeServices = await db.serviceListing.findMany({
            where: {
                profileId: profile.id,
                guildId: guildConfig.id,
                status: "ACTIVE"
            },
            orderBy: { createdAt: "desc" }
        });

        return {
            success: true,
            data: {
                ...profile,
                createdAt: profile.createdAt.toISOString(),
                updatedAt: profile.updatedAt.toISOString(),
                userUpdatedAt: profile.userUpdatedAt ? profile.userUpdatedAt.toISOString() : profile.createdAt.toISOString(),
                lastActivityAt: profile.lastActivityAt?.toISOString() || null,
                vacationStart: profile.vacationStart?.toISOString() || null,
                vacationEnd: profile.vacationEnd?.toISOString() || null,
                vacationReason: profile.vacationReason || null,
                absences: profile.absences.map((absence) => ({
                    id: absence.id,
                    startDate: absence.startDate.toISOString(),
                    endDate: absence.endDate ? absence.endDate.toISOString() : null,
                    // Un motif privé n'est jamais exposé à un autre membre.
                    reason: absence.visibility === "PRIVATE" ? null : (absence.reason ?? null),
                    visibility: absence.visibility,
                })),
                user: { id: profile.user.id, name: getDisplayName(profile), image: profile.user.image },
                introduction: profile.introduction,
                objectifs: profile.objectifs || null,
                preferredActivities: (profile.preferredActivities as string[]) || [],
                discordContact: profile.discordContact || null,
                alignment: profile.alignment,
                alignmentOrder: profile.alignmentOrder,
                alignmentLevel: profile.alignmentLevel,
                altPseudos: profile.altPseudos,
                metamobPseudo: profile.metamobPseudo,
                metamobVerified: profile.metamobVerified,
                metamobLastSync: profile.metamobLastSync,
                dofusBookLinks: profile.dofusBookLinks,
                activeServices: activeServices.map(s => ({
                    id: s.id,
                    title: s.title,
                    category: s.category,
                    price: s.price,
                    description: s.description,
                    imageUrl: s.dofusItemIconUrl || s.dungeonImageUrl || null,
                    professions: s.professions,
                    dungeonName: s.dungeonName || null,
                    dungeonImageUrl: s.dungeonImageUrl || null,
                    dofusItemIconUrl: s.dofusItemIconUrl || null,
                    dofusItemName: s.dofusItemName || null,
                    createdAt: s.createdAt.toISOString()
                })),
                discordInfo,
                sigilRoles: profile.roleGrants.map(rg => ({
                    id: rg.role.id,
                    slug: rg.role.slug,
                    label: rg.role.label,
                    color: rg.role.color,
                    icon: rg.role.icon,
                    expiresAt: rg.expiresAt
                })),
                validatedMissionsCount,
                weeklyMissions,
                weeklyXp
            }
        };
    } catch (error) {
        logger.error("Get Member Profile Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Résout un profil membre à partir d'un "slug" human-readable.
 * Priorité : pseudoDofus (insensible à la casse) → id (cuid, backward-compat).
 * Cela permet des URLs propres : /members/Darkaine au lieu de /members/cmofl232x...
 */
export async function getMemberProfileBySlug(guildId: string, slug: string): Promise<ActionResponse<any>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // Security: caller must be member of the guild
        const callerProfile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } }
        });
        if (!callerProfile) return { success: false, error: "Accès refusé" };

        // Decode the slug (handles URL-encoded characters)
        const decoded = decodeURIComponent(slug);

        // Try pseudoDofus, then discordNickname, then user.name, then fall back to id
        const profile = await db.userProfile.findFirst({
            where: {
                guildId: guildConfig.id,
                status: "ACTIVE",
                OR: [
                    { pseudoDofus: { equals: decoded, mode: "insensitive" } },
                    { discordNickname: { equals: decoded, mode: "insensitive" } },
                    { user: { name: { equals: decoded, mode: "insensitive" } } },
                    { id: decoded },
                ]
            },
            select: { id: true }
        });

        if (!profile) return { success: false, error: "Profil introuvable" };

        // Delegate to the canonical getMemberProfile with the resolved id
        return getMemberProfile(guildId, profile.id);
    } catch (error) {
        logger.error("Get Member Profile By Slug Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

export async function updateUserProfile(rawData: z.infer<typeof UpdateProfileSchema>): Promise<ActionResponse<{ cleared: number }>> {
    const session = await auth();
    if (!session?.user?.id) {
        logger.warn("[updateUserProfile] refus", { code: "PROFILE_UNAUTHORIZED" });
        return { success: false, error: "Session expirée. Reconnecte-toi puis réessaie." };
    }

    const validation = UpdateProfileSchema.safeParse(rawData);
    if (!validation.success) {
        // Le détail des champs fautifs reste dans les logs (jamais à l'écran).
        logger.warn("[updateUserProfile] refus", {
            code: "PROFILE_SCHEMA_INVALID",
            fields: validation.error.issues.map((issue) => issue.path.join(".")),
        });
        return { success: false, error: "Certains champs sont invalides. Vérifie le pseudo et la classe." };
    }
    const { guildId, classe, metiers, forgemagieStatus, fmPriceClassic, fmPriceTrans, fmPriceExo, showPresence, alignment, alignmentOrder, alignmentLevel, introduction, objectifs, preferredActivities, discordContact, targetUserId } = validation.data;
    let { pseudoDofus } = validation.data;

    // Formater le pseudo Dofus
    if (pseudoDofus) {
        pseudoDofus = formatDofusPseudo(pseudoDofus);
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true, dofusServerId: true, dofusServerName: true }
        });
        if (!guildConfig) {
            logger.warn("[updateUserProfile] refus", { code: "PROFILE_GUILD_NOT_FOUND" });
            return { success: false, error: "Guilde introuvable" };
        }

        // --- SECURITY: RBAC / OWNERSHIP CHECK ---
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated) {
            logger.warn("[updateUserProfile] refus", { code: "PROFILE_UNAUTHORIZED" });
            return { success: false, error: "Session expirée. Reconnecte-toi puis réessaie." };
        }

        // Effective user is self, or target if God
        const effectiveUserId = (user.isSuperAdmin && targetUserId) ? targetUserId : session.user.id;
        const isOwner = effectiveUserId === session.user.id;
        const isGod = user.isSuperAdmin;

        if (!isOwner && !isGod) {
            // Aucun identifiant dans les logs (règle : jamais de snowflake).
            logger.warn("[updateUserProfile] refus", { code: "PROFILE_FORBIDDEN" });
            return { success: false, error: "Vous n'avez pas la permission de modifier ce profil." };
        }

        // Snapshot ladder immédiat (rempli ci-dessous si un pseudo est fourni).
        let ladderSnapshot: {
            successPoints?: number;
            totalXp?: bigint;
            dofusLevel?: number;
            classe?: string;
            lastLadderUpdate?: Date;
        } = {};

        // Uniqueness Check for Pseudo Dofus
        if (pseudoDofus) {
            const existing = await db.userProfile.findFirst({
                where: {
                    guildId: guildConfig.id,
                    pseudoDofus: { equals: pseudoDofus, mode: "insensitive" },
                    userId: { not: effectiveUserId } // Exclude target
                }
            });

            if (existing) {
                logger.warn("[updateUserProfile] refus", { code: "PROFILE_PSEUDO_TAKEN", pseudo: pseudoDofus });
                return { success: false, error: `Le pseudo "${pseudoDofus}" est déjà utilisé par un autre membre.` };
            }

            // 🛡️ ANKAMA LADDER CHECK: Le pseudo doit exister sur les pages officielles Ankama
            // SuperAdmins sont exemptés (bypass pour les overrides admin)
            const serverId = (guildConfig as any).dofusServerId || "295";
            const serverName = resolveDofusServerName((guildConfig as any).dofusServerName, (guildConfig as any).dofusServerId);
            if (!isGod) {
                const existsOnLadder = await checkPseudoExistsOnLadder(pseudoDofus, serverId);
                if (existsOnLadder === false) {
                    // Toggle God « Fallback Pseudo Manuel » : saisie assumée sans
                    // preuve ladder (liaison Ankama KO). Sans lui → refus.
                    const manualFallback = await isLadderManualFallbackEnabled();
                    if (!manualFallback) {
                        logger.warn("[updateUserProfile] refus", {
                            code: "PROFILE_LADDER_NOT_FOUND",
                            pseudo: pseudoDofus,
                        });
                        return { success: false, error: `Pseudo "${pseudoDofus}" introuvable sur ${serverName}. Vérifiez l'orthographe exacte.` };
                    }
                }
                // null = service indisponible → on laisse passer (fail-open)
            }

            // Snapshot ladder immédiat : la vérif ci-dessus prouve l'existence mais
            // n'importait aucun point — le nouveau restait à 0 PTS + « MAUVAIS ÉLÈVE »
            // jusqu'à la prochaine bulk (22 h). On importe dès la saisie du pseudo.
            // Noyau partagé avec le profil public (`src/server/ladder-snapshot.ts`) :
            // un worker KO rend `{}` et n'échoue jamais la sauvegarde.
            ladderSnapshot = await fetchLadderSnapshot(pseudoDofus, serverId);
        }
        // La classe explicite reste prioritaire : on l'isole du spread.
        const { classe: ladderClasse, ...ladderRest } = ladderSnapshot;

        // Logique jeu : changer de cité/Ordre réinitialise la branche quittée. Le reset vit
        // dans l'ACTION (pas dans un formulaire) : l'onboarding et les fiches profil écrivent
        // aussi l'alignement, sans passer par le sélecteur du guide (mesure du 12/11/2026).
        let cleared = 0;
        if (alignment !== undefined || alignmentOrder !== undefined) {
            const currentProfile = await db.userProfile.findUnique({
                where: { userId_guildId: { userId: effectiveUserId, guildId: guildConfig.id } },
                select: { id: true, alignment: true, alignmentOrder: true },
            });
            if (currentProfile) {
                cleared = await resetProgressOnAlignmentChange({
                    profileId: currentProfile.id,
                    characterSlot: "PRINCIPAL",
                    current: { alignment: currentProfile.alignment, alignmentOrder: currentProfile.alignmentOrder },
                    next: { alignment, alignmentOrder },
                });
            }
        }

        const now = new Date();
        await db.userProfile.upsert({
            where: {
                userId_guildId: {
                    userId: effectiveUserId,
                    guildId: guildConfig.id
                }
            },
            update: {
                pseudoDofus: pseudoDofus !== undefined ? (pseudoDofus || null) : undefined,
                // Choix explicite prioritaire : la classe ladder ne remplit que si absente.
                classe: classe ?? ladderClasse,
                metiers: metiers ? (metiers as any) : undefined,
                forgemagieStatus,
                fmPriceClassic: fmPriceClassic !== undefined ? fmPriceClassic : undefined,
                fmPriceTrans: fmPriceTrans !== undefined ? fmPriceTrans : undefined,
                fmPriceExo: fmPriceExo !== undefined ? fmPriceExo : undefined,
                showPresence: showPresence !== undefined ? showPresence : undefined,
                alignment: alignment !== undefined ? alignment : undefined,
                alignmentOrder: alignmentOrder !== undefined ? alignmentOrder : undefined,
                alignmentLevel: alignmentLevel !== undefined ? alignmentLevel : undefined,
                introduction: introduction !== undefined ? (introduction || null) : undefined,
                objectifs: objectifs !== undefined ? (objectifs || null) : undefined,
                preferredActivities: preferredActivities !== undefined ? (preferredActivities as any) : undefined,
                discordContact: discordContact !== undefined ? (discordContact || null) : undefined,
                userUpdatedAt: now,
                ...ladderRest,
            },
            create: {
                userId: effectiveUserId,
                guildId: guildConfig.id,
                pseudoDofus: pseudoDofus || null,
                classe: classe ?? ladderClasse ?? null,
                metiers: metiers ? (metiers as any) : undefined,
                forgemagieStatus,
                fmPriceClassic: fmPriceClassic || null,
                fmPriceTrans: fmPriceTrans || null,
                fmPriceExo: fmPriceExo || null,
                showPresence: showPresence ?? true,
                alignment: alignment || null,
                alignmentOrder: alignmentOrder || null,
                alignmentLevel: alignmentLevel || 0,
                introduction: introduction || null,
                objectifs: objectifs || null,
                preferredActivities: preferredActivities ? (preferredActivities as any) : undefined,
                discordContact: discordContact || null,
                status: "ACTIVE",
                userUpdatedAt: now,
                ...ladderRest,
            }
        });

        // 🛡️ CRITICAL: Invalidate Server-side memory cache
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(effectiveUserId, guildConfig.id, guildId);

        revalidatePath(`/dashboard/${guildId}/profile`);
        revalidatePath(`/dashboard/${guildId}/members`);
        // Snapshot ladder éventuel : purger le cache du module ladder aussi.
        await clearCachePattern(`ladder:*:${guildId}*`);
        return { success: true, data: { cleared } };
    } catch (error) {
        logger.error("[updateUserProfile] échec", { code: "PROFILE_DB_ERROR", error });
        return { success: false, error: "Erreur lors de la sauvegarde. Réessaie dans un instant." };
    }
}

// ============================================================================
// AVAILABILITY & VACATION
// ============================================================================

export async function updateAvailability(rawData: z.infer<typeof UpdateAvailabilitySchema>): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const validation = UpdateAvailabilitySchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const { guildId, availability, targetUserId } = validation.data;

    const limiter = await rateLimit(`availability:${session.user.id}`, 20, 60 * 1000);
    if (!limiter.success) {
        return { success: false, error: "Trop de requêtes. Veuillez patienter un instant." };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // --- SECURITY: RBAC / OWNERSHIP CHECK ---
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated) return { success: false, error: "Unauthorized" };
        if (!user.isMember) return { success: false, error: "Forbidden: Member access required" };

        const targetsOther = !!targetUserId && targetUserId !== session.user.id;
        if (targetsOther && !user.isSuperAdmin) {
            logger.warn(`[Security] Unauthorized availability update attempt by ${session.user.id} (God: false)`);
            return { success: false, error: "Vous n'avez pas la permission de modifier ces disponibilités." };
        }
        const effectiveUserId = targetsOther ? (targetUserId as string) : session.user.id;

        await db.userProfile.update({
            where: {
                userId_guildId: { userId: effectiveUserId, guildId: guildConfig.id }
            },
            data: { 
                availability: migrateAvailabilityToV2(availability) as any,
                userUpdatedAt: new Date()
            }
        });

        // 🛡️ CRITICAL: Invalidate Server-side memory cache
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(effectiveUserId, guildConfig.id, guildId);

        revalidatePath(`/dashboard/${guildId}/profile`);
        revalidatePath(`/dashboard/${guildId}/planning`);
        return { success: true };
    } catch (error) {
        logger.error("Update Availability Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

export async function dismissAvailabilityReminder(guildId: string): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };
    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const currentProfile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } },
            select: { availability: true }
        });
        if (!currentProfile) return { success: false, error: "Profil introuvable" };

        const weekKey = getWeekKey(new Date());
        const rawExisting = currentProfile.availability;
        const existing = (rawExisting && typeof rawExisting === "object" && !Array.isArray(rawExisting)
            ? rawExisting as Record<string, any>
            : {});
        // Un ancien format plat (`{ lundi: [...] }`) est enveloppé dans `template`
        // pour ne pas perdre les disponibilités en ajoutant `dismissedWeek`.
        const base = existing.version === 2 || "template" in existing || "weeks" in existing
            ? existing
            : { template: existing };

        await db.userProfile.update({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } },
            data: {
                availability: {
                    ...base,
                    dismissedWeek: weekKey,
                    dismissedAt: new Date().toISOString()
                }
            }
        });

        return { success: true };
    } catch (error) {
        logger.error("Dismiss Availability Reminder Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

type SerializedAbsence = {
    id: string;
    startDate: string;
    endDate: string | null;
    reason: string | null;
    visibility: string;
};

type AbsenceSyncData = {
    absences: SerializedAbsence[];
    vacationStart: string | null;
    vacationEnd: string | null;
    vacationReason: string | null;
};

function serializeProfileAbsence(absence: {
    id: string;
    startDate: Date;
    endDate: Date | null;
    reason: string | null;
    visibility: string;
}): SerializedAbsence {
    return {
        id: absence.id,
        startDate: absence.startDate.toISOString(),
        endDate: absence.endDate ? absence.endDate.toISOString() : null,
        reason: absence.reason ?? null,
        visibility: absence.visibility,
    };
}

/**
 * Recopie l'absence représentative dans les colonnes historiques
 * `UserProfile.vacation*` (compatibilité Rush/agenda/accueil/annuaire).
 */
async function syncLegacyVacationColumns(
    profileId: string,
    guildId: string,
    options?: { notify?: boolean; fallbackReason?: string | null },
): Promise<AbsenceSyncData> {
    const absences = await db.profileAbsence.findMany({
        where: { profileId, guildId },
        orderBy: { startDate: "asc" },
    });
    const representative = pickRepresentativeAbsence(absences);
    await db.userProfile.update({
        where: { id: profileId },
        data: {
            vacationStart: representative ? representative.startDate : null,
            vacationEnd: representative ? representative.endDate : null,
            vacationReason: representative ? representative.reason : null,
            ...(options?.notify !== undefined ? { vacationNotify: options.notify } : {}),
            userUpdatedAt: new Date(),
        },
    });
    return {
        absences: absences.map(serializeProfileAbsence),
        vacationStart: representative ? representative.startDate.toISOString() : null,
        vacationEnd: representative?.endDate ? representative.endDate.toISOString() : null,
        vacationReason: representative ? representative.reason : null,
    };
}

export async function updateVacationMode(rawData: z.infer<typeof UpdateVacationSchema>): Promise<ActionResponse<AbsenceSyncData>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const validation = UpdateVacationSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const {
        guildId,
        absenceId,
        vacationStart,
        vacationEnd,
        vacationNotify,
        vacationReason,
        absenceVisibility,
        mode,
        targetUserId,
    } = validation.data;

    const limiter = await rateLimit(`vacation:${session.user.id}`, 20, 60 * 1000);
    if (!limiter.success) {
        return { success: false, error: "Trop de requêtes. Veuillez patienter un instant." };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // --- SECURITY: RBAC / OWNERSHIP CHECK ---
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated) return { success: false, error: "Unauthorized" };
        if (!user.isMember) return { success: false, error: "Forbidden: Member access required" };

        const canEditOthers = user.canEditVacation || user.isSuperAdmin;
        const targetsOther = !!targetUserId && targetUserId !== session.user.id;
        if (targetsOther && !canEditOthers) {
            logger.warn(`[Security] Unauthorized vacation update attempt by ${session.user.id} (CanEditOthers: false)`);
            return { success: false, error: "Vous n'avez pas la permission de modifier ce mode absence." };
        }
        const effectiveUserId = targetsOther ? (targetUserId as string) : session.user.id;

        const profile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: effectiveUserId, guildId: guildConfig.id } },
            select: { id: true, guildId: true, absences: { select: { id: true, visibility: true } } },
        });
        if (!profile || profile.guildId !== guildConfig.id) {
            return { success: false, error: "Profil introuvable" };
        }

        if (absenceId) {
            // Modification ciblée : l'absence doit appartenir au profil ET à la guilde.
            const target = await db.profileAbsence.findFirst({
                where: { id: absenceId, profileId: profile.id, guildId: guildConfig.id },
                select: { id: true, visibility: true },
            });
            if (!target) return { success: false, error: "Absence introuvable" };
            await db.profileAbsence.update({
                where: { id: target.id },
                data: {
                    startDate: new Date(vacationStart as string),
                    endDate: vacationEnd ? new Date(vacationEnd) : null,
                    reason: vacationReason ?? null,
                    visibility: absenceVisibility ?? target.visibility ?? "GUILD",
                },
            });
        } else if (!vacationStart) {
            // Effacement legacy : aucune absence restante + colonnes vidées.
            await db.profileAbsence.deleteMany({
                where: { profileId: profile.id, guildId: guildConfig.id },
            });
        } else if (mode === "add" || profile.absences.length > 1) {
            if (!canAddProfileAbsence(profile.absences.length)) {
                return { success: false, error: "Nombre maximal d'absences atteint" };
            }
            await db.profileAbsence.create({
                data: {
                    profileId: profile.id,
                    guildId: guildConfig.id,
                    startDate: new Date(vacationStart),
                    endDate: vacationEnd ? new Date(vacationEnd) : null,
                    reason: vacationReason ?? null,
                    visibility: absenceVisibility ?? "GUILD",
                },
            });
        } else if (profile.absences.length === 0) {
            await db.profileAbsence.create({
                data: {
                    profileId: profile.id,
                    guildId: guildConfig.id,
                    startDate: new Date(vacationStart),
                    endDate: vacationEnd ? new Date(vacationEnd) : null,
                    reason: vacationReason ?? null,
                    visibility: absenceVisibility ?? "GUILD",
                },
            });
        } else {
            // Un seul congé existant (éditeur historique) : mis à jour au lieu d'être dupliqué.
            await db.profileAbsence.update({
                where: { id: profile.absences[0].id },
                data: {
                    startDate: new Date(vacationStart),
                    endDate: vacationEnd ? new Date(vacationEnd) : null,
                    reason: vacationReason ?? null,
                    visibility: absenceVisibility ?? profile.absences[0].visibility ?? "GUILD",
                },
            });
        }

        const data = await syncLegacyVacationColumns(profile.id, guildConfig.id, {
            notify: vacationNotify ?? false,
        });

        // 🛡️ CRITICAL: Invalidate Server-side memory cache
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(effectiveUserId, guildConfig.id, guildId);

        revalidatePath(`/dashboard/${guildId}/profile`);
        revalidatePath(`/dashboard/${guildId}/planning`);
        return { success: true, data };
    } catch (error) {
        logger.error("Update Vacation Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

export async function deleteProfileAbsence(rawData: z.infer<typeof DeleteAbsenceSchema>): Promise<ActionResponse<AbsenceSyncData>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const validation = DeleteAbsenceSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const { guildId, absenceId, targetUserId } = validation.data;

    const limiter = await rateLimit(`vacation:${session.user.id}`, 20, 60 * 1000);
    if (!limiter.success) {
        return { success: false, error: "Trop de requêtes. Veuillez patienter un instant." };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const user = await getUserContext(guildId);
        if (!user.isAuthenticated) return { success: false, error: "Unauthorized" };
        if (!user.isMember) return { success: false, error: "Forbidden: Member access required" };

        const canEditOthers = user.canEditVacation || user.isSuperAdmin;
        const targetsOther = !!targetUserId && targetUserId !== session.user.id;
        if (targetsOther && !canEditOthers) {
            logger.warn(`[Security] Unauthorized absence delete attempt by ${session.user.id} (CanEditOthers: false)`);
            return { success: false, error: "Vous n'avez pas la permission de modifier ce mode absence." };
        }
        const effectiveUserId = targetsOther ? (targetUserId as string) : session.user.id;

        const profile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: effectiveUserId, guildId: guildConfig.id } },
            select: { id: true, guildId: true },
        });
        if (!profile || profile.guildId !== guildConfig.id) {
            return { success: false, error: "Profil introuvable" };
        }

        // Isolation : suppression conditionnée par profil + guilde (garde d'état dans le WHERE).
        const deleted = await db.profileAbsence.deleteMany({
            where: { id: absenceId, profileId: profile.id, guildId: guildConfig.id },
        });
        if (deleted.count === 0) return { success: false, error: "Absence introuvable" };

        const data = await syncLegacyVacationColumns(profile.id, guildConfig.id);

        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(effectiveUserId, guildConfig.id, guildId);

        revalidatePath(`/dashboard/${guildId}/profile`);
        revalidatePath(`/dashboard/${guildId}/planning`);
        return { success: true, data };
    } catch (error) {
        logger.error("Delete Profile Absence Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

export async function updateNotificationPrefs(rawData: z.infer<typeof UpdateNotificationPrefsSchema>): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const validation = UpdateNotificationPrefsSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const { guildId, prefs, targetUserId } = validation.data;

    try {
        const guildConfig = await db.guildConfig.findUnique({ where: { discordGuildId: guildId }, select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true } });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // --- SECURITY: RBAC / OWNERSHIP CHECK ---
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated) return { success: false, error: "Non authentifié" };

        const effectiveUserId = (user.isSuperAdmin && targetUserId) ? targetUserId : session.user.id;
        const isOwner = effectiveUserId === session.user.id;
        const isGod = user.isSuperAdmin;

        if (!isOwner && !isGod) {
            logger.warn(`[Security] Unauthorized notification prefs update attempt by ${session.user.id} on ${effectiveUserId} (God: ${isGod})`);
            return { success: false, error: "Vous n'avez pas la permission de modifier ces préférences." };
        }

        const currentProfile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: effectiveUserId, guildId: guildConfig.id } },
            select: { notificationPrefs: true }
        });

        const currentPrefs = (currentProfile?.notificationPrefs as any) || {};
        // §11.9 — `market` est un objet imbriqué : une fusion **superficielle**
        // écraserait les sept autres interrupteurs quand le client n'en envoie
        // qu'un seul. On fusionne donc explicitement cette clé.
        const newPrefs = {
            ...currentPrefs,
            ...prefs,
            ...(prefs.market ? { market: { ...(currentPrefs.market ?? {}), ...prefs.market } } : {}),
        };

        await db.userProfile.update({
            where: {
                userId_guildId: { userId: effectiveUserId, guildId: guildConfig.id }
            },
            data: { notificationPrefs: newPrefs }
        });

        // 🛡️ CRITICAL: Invalidate Server-side memory cache
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(effectiveUserId, guildConfig.id, guildId);

        revalidatePath(`/dashboard/${guildId}/profile`);
        return { success: true };
    } catch (error) {
        logger.error("Update Notification Prefs Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

export async function updateForgemagieStatus(rawData: z.infer<typeof UpdateForgemagieSchema>): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const validation = UpdateForgemagieSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const { guildId, status, targetUserId } = validation.data;

    try {
        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // --- SECURITY: RBAC / OWNERSHIP CHECK ---
        const user = await getUserContext(guildId);
        if (!user.isAuthenticated) return { success: false, error: "Unauthorized" };

        const effectiveUserId = (user.isSuperAdmin && targetUserId) ? targetUserId : session.user.id;
        const isOwner = effectiveUserId === session.user.id;
        const isGod = user.isSuperAdmin;

        if (!isOwner && !isGod) {
            logger.warn(`[Security] Unauthorized forgemagie update attempt by ${session.user.id} on ${effectiveUserId} (God: ${isGod})`);
            return { success: false, error: "Vous n'avez pas la permission de modifier ce statut." };
        }

        await db.userProfile.update({
            where: {
                userId_guildId: { userId: effectiveUserId, guildId: guildConfig.id }
            },
            data: { forgemagieStatus: status }
        });

        // 🛡️ CRITICAL: Invalidate Server-side memory cache
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(effectiveUserId, guildConfig.id, guildId);

        return { success: true };
    } catch (error) {
        logger.error("Update Forgemagie Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

const AltPseudoObjectSchema = z.object({
    id: z.string().optional(),
    pseudo: z.string()
        .min(PSEUDO_MIN_LENGTH, PSEUDO_TOO_SHORT_MESSAGE)
        .max(PSEUDO_MAX_LENGTH, PSEUDO_TOO_LONG_MESSAGE)
        .regex(PSEUDO_PATTERN, PSEUDO_FORMAT_MESSAGE),
    classe: z.string().optional(),
    level: z.number().min(0).max(200).optional(),
    alignment: z.string().nullable().optional(),
    alignmentOrder: z.string().nullable().optional(),
    alignmentLevel: z.number().min(0).max(100).optional(),
});

const UpdateAltPseudosSchema = z.object({
    guildId: z.string(),
    altPseudos: z.array(AltPseudoObjectSchema).max(10, "Maximum 10 personnages"),
    targetUserId: z.string().optional(),
});

export async function updateAltPseudos(rawData: z.infer<typeof UpdateAltPseudosSchema>): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const validation = UpdateAltPseudosSchema.safeParse(rawData);
    if (!validation.success) {
        logger.error("[Alt Pseudos] Validation error", { error: validation.error.format() });
        return { success: false, error: "Données invalides" };
    }
    const { guildId, altPseudos, targetUserId } = validation.data;

    logger.info(`[Alt Pseudos] Updating alt pseudos for guild ${guildId}`, { altPseudos });

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated) return { success: false, error: "Unauthorized" };

    try {
        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true, dofusServerId: true, dofusServerName: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // --- SECURITY: RBAC / OWNERSHIP CHECK ---
        const effectiveUserId = (user.isSuperAdmin && targetUserId) ? targetUserId : session.user.id;
        const isOwner = effectiveUserId === session.user.id;
        const isGod = user.isSuperAdmin;

        if (!isOwner && !isGod) {
            logger.warn(`[Security] Unauthorized alt pseudos update attempt by ${session.user.id} on ${effectiveUserId} (God: ${isGod})`);
            return { success: false, error: "Vous n'avez pas la permission de modifier ces pseudos secondaires." };
        }

        const cleanedPseudos = altPseudos.slice(0, 10).map(p => ({
            ...p,
            pseudo: formatDofusPseudo(p.pseudo)
        }));

        // 🛡️ ANKAMA LADDER CHECK: Chaque mule doit exister sur le ladder officiel Ankama
        // SuperAdmins sont exemptés
        if (!isGod) {
            const serverId = (guildConfig as any).dofusServerId || "295";
            const serverName = resolveDofusServerName((guildConfig as any).dofusServerName, (guildConfig as any).dofusServerId);
            const ladderChecks = await Promise.all(
                cleanedPseudos.map(p => checkPseudoExistsOnLadder(p.pseudo, serverId))
            );
            for (let i = 0; i < cleanedPseudos.length; i++) {
                if (ladderChecks[i] === false) {
                    return { success: false, error: `La mule "${cleanedPseudos[i].pseudo}" introuvable sur ${serverName}. Vérifiez l'orthographe exacte.` };
                }
            }
        }

        logger.info(`[Dofusbook] Profile ${effectiveUserId} in guild ${guildConfig.id} -> Saving`, { cleanedPseudos });

        await db.userProfile.update({
            where: {
                userId_guildId: { userId: effectiveUserId, guildId: guildConfig.id }
            },
            data: { altPseudos: cleanedPseudos }
        });

        logger.info(`[Dofusbook] Successfully updated database for ${user.id}`);

        // 🛡️ CRITICAL: Invalidate Server-side memory cache
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(effectiveUserId, guildConfig.id, guildId);

        revalidatePath(`/dashboard/${guildId}/profile`);
        return { success: true };
    } catch (error: unknown) {
        logger.error("[Dofusbook] Update Alt Pseudos DATABASE ERROR", { error });
        return { success: false, error: "Erreur serveur critique" };
    }
}

const UpdateMuleAlignmentSchema = z.object({
    guildId: z.string(),
    pseudo: z.string()
        .min(PSEUDO_MIN_LENGTH, PSEUDO_TOO_SHORT_MESSAGE)
        .max(PSEUDO_MAX_LENGTH, PSEUDO_TOO_LONG_MESSAGE),
    alignment: z.string().nullable(),
    alignmentOrder: z.string().nullable(),
    alignmentLevel: z.number().min(0).max(100).optional(),
});

/**
 * Met à jour l'alignement d'UNE mule (altPseudos du profil).
 * Utilisé par le module guide (Rush Sylvestre) quand on édite
 * l'alignement d'une mule : la donnée vit dans le MÊME tableau `altPseudos`
 * que le profil perso → la synchro est parfaite dans les deux sens.
 */
export async function updateMuleAlignment(rawData: z.infer<typeof UpdateMuleAlignmentSchema>): Promise<ActionResponse<{ cleared: number }>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const validation = UpdateMuleAlignmentSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const { guildId, pseudo, alignment, alignmentOrder, alignmentLevel } = validation.data;

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated) return { success: false, error: "Unauthorized" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const profile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } },
            select: { id: true, altPseudos: true }
        });
        if (!profile) return { success: false, error: "Profil introuvable" };

        const alts = Array.isArray(profile.altPseudos) ? (profile.altPseudos as any[]) : [];
        const idx = alts.findIndex((m: any) => m.pseudo === pseudo);
        if (idx === -1) return { success: false, error: `La mule "${pseudo}" est introuvable sur votre profil.` };

        // Même règle que le profil principal : la mule qui change de cité/Ordre est
        // décochée sur SA branche (characterSlot = pseudo), avant l'écriture.
        const cleared = await resetProgressOnAlignmentChange({
            profileId: profile.id,
            characterSlot: pseudo,
            current: {
                alignment: alts[idx].alignment ?? null,
                alignmentOrder: alts[idx].alignmentOrder ?? null,
            },
            next: { alignment, alignmentOrder },
        });

        const isNeutre = !alignment || alignment === "neutre";
        alts[idx] = {
            ...alts[idx],
            alignment: alignment || "neutre",
            alignmentOrder: isNeutre ? null : alignmentOrder,
            alignmentLevel: isNeutre ? 0 : (alignmentLevel ?? alts[idx].alignmentLevel ?? 0),
        };

        await db.userProfile.update({
            where: { id: profile.id },
            data: { altPseudos: alts as any, userUpdatedAt: new Date() }
        });

        // 🛡️ Invalider le cache pour que le guide et le profil lisent la nouvelle valeur
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(session.user.id, guildConfig.id, guildId);

        revalidatePath(`/dashboard/${guildId}/profile`);
        revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
        return { success: true, data: { cleared } };
    } catch (error) {
        logger.error("Update Mule Alignment Error", { error });
        return { success: false, error: "Erreur lors de la sauvegarde" };
    }
}

// ============================================================================
// DOFUSBOOK LINKS
// ============================================================================

const UpdateDofusBookLinksSchema = z.object({
    guildId: z.string(),
    links: z.array(z.object({
        id: z.string(),
        name: z.string()
            .min(1, "Nom requis")
            .max(30, "Nom trop long (max 30)"),
        url: z.string().refine(
            // 🎯 Source unique de vérité (`src/lib/dofusbook-utils.ts`) : accepte le site,
            // l'app « desktop » (`/desktop/fr/equipement/<id>-slug/objets`) et les liens
            // courts d-bk.net. Les regex locales les refusaient (bug du 18/09/2026 :
            // « FORMAT DE LIEN INVALIDE » à l'enregistrement).
            (url) => isDofusbookBuildUrl(url) || isDofusRoomBuildUrl(url),
            { message: "Format de lien invalide (DofusBook : …/equipement/<id> ou d-bk.net — DofusRoom : dofusroom.com)" }
        ),
        tags: z.array(z.string()).optional(),
        classId: z.number().nullable().optional(),
        source: z.enum(["dofusbook", "dofusroom"]).nullable().optional(),
        previewData: z.any().nullable().optional(),
        discordMessageId: z.string().nullable().optional(),
        createdAt: z.string().nullable().optional(),
        updatedAt: z.string().nullable().optional(),
    }).passthrough()).max(30, "Maximum 30 builds"),
    targetUserId: z.string().optional(),
});

export async function updateDofusBookLinks(rawData: z.infer<typeof UpdateDofusBookLinksSchema>): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const validation = UpdateDofusBookLinksSchema.safeParse(rawData);
    if (!validation.success) {
        logger.error("[DofusBook Validation Error]", JSON.stringify(validation.error.format(), null, 2));
        return { success: false, error: "Données invalides" };
    }
    const { guildId, links, targetUserId } = validation.data;

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated) return { success: false, error: "Unauthorized" };
    if (!user.isMember) return { success: false, error: "Not a member" };

    try {
        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // --- SECURITY: RBAC / OWNERSHIP CHECK ---
        const effectiveUserId = (user.isSuperAdmin && targetUserId) ? targetUserId : session.user.id;
        const isOwner = effectiveUserId === session.user.id;
        const isGod = user.isSuperAdmin;

        if (!isOwner && !isGod) {
            logger.warn(`[Security] Unauthorized builds update attempt by ${session.user.id} on ${effectiveUserId} (God: ${isGod})`);
            return { success: false, error: "Vous n'avez pas la permission de modifier ces builds." };
        }

        // --- PREVIEW BAKING (Server-side) ---
        // Fetch metadata for any link missing it (new ones or changed ones)
        const { getDofusbookPreview } = await import("./dofusbook-actions");
        
        // Optimization: fetch existing links once
        const existingProfile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: effectiveUserId, guildId: guildConfig.id } },
            select: { id: true, dofusBookLinks: true, classe: true }
        });
        const existingLinks = (existingProfile?.dofusBookLinks as any[]) || [];

        const now = new Date().toISOString();
        const bakedLinks = await Promise.all(links.map(async (link) => {
            // Find if we already have this build in our DB
            const matchingOld = existingLinks.find(l => l.id === link.id);
            
            const isUnchanged = matchingOld && 
                matchingOld.url === link.url && 
                matchingOld.name === link.name && 
                JSON.stringify(matchingOld.tags || []) === JSON.stringify(link.tags || []) &&
                matchingOld.classId === link.classId;

            const initialCreatedAt = link.createdAt || matchingOld?.createdAt || now;

            if (isUnchanged && matchingOld.previewData) {
                // Existing unchanged build — preserve original createdAt and updatedAt
                return { 
                    ...link, 
                    previewData: matchingOld.previewData,
                    createdAt: initialCreatedAt,
                    updatedAt: matchingOld.updatedAt || initialCreatedAt 
                };
            }

            if (matchingOld && matchingOld.url === link.url && matchingOld.previewData) {
                // Modified name/tags/classId on same URL — keep preview, update updatedAt
                return {
                    ...link,
                    previewData: matchingOld.previewData,
                    createdAt: initialCreatedAt,
                    updatedAt: now
                };
            }

            // NEW build or changed URL — fetch/bake preview and set timestamps
            try {
                const res = await getDofusbookPreview(link.url, true);
                if (res.success && res.data) {
                    return { 
                        ...link, 
                        previewData: res.data, 
                        source: "dofusbook" as const,
                        createdAt: initialCreatedAt,
                        updatedAt: now
                    };
                }
            } catch (e) {
                logger.error(`[Server Baking] Failed for ${link.url}:`, e);
            }
            return { 
                ...link, 
                source: "dofusbook" as const,
                createdAt: initialCreatedAt,
                updatedAt: now
            };
        }));

        const filteredLinks = bakedLinks.filter((link) => {
            const isDofusRoom = /dofusroom\.com/.test(link.url);
            return !isDofusRoom;
        });

        await db.userProfile.update({
            where: {
                userId_guildId: { userId: effectiveUserId, guildId: guildConfig.id }
            },
            data: { 
                dofusBookLinks: filteredLinks as any,
                userUpdatedAt: new Date()
            }
        });

        // Galerie Stuff (6b) : double écriture table dédiée (lecture paginée SQL).
        if (existingProfile?.id) {
            const { syncProfileGalleryBuilds } = await import("@/server/gallery-builds");
            await syncProfileGalleryBuilds(existingProfile.id, guildConfig.id, filteredLinks, {
                profileClass: existingProfile.classe ?? null,
            }).catch(() => undefined);
        }

        // 🛡️ CRITICAL: Invalidate Server-side memory cache
        const { invalidateUserContextCache } = await import("./user-actions");
        await invalidateUserContextCache(effectiveUserId, guildConfig.id, guildId);

        revalidatePath(`/dashboard/${guildId}/profile`);
        revalidatePath(`/dashboard/${guildId}/galerie-stuff`);

        return { success: true };
    } catch (error: unknown) {
        logger.error("Update Builds Error", { error, guildId });
        return { success: false, error: "Erreur serveur" };
    }
}

// ============================================================================
// GAMIFICATION
// ============================================================================

export async function getProfileStats(guildId: string, userId?: string): Promise<ActionResponse<{
    xp: number;
    weeklyXp: number;
    guildatons: number;
    missionsValidated: number;
    weeklyMissions: number;
    lastActivity: { description: string; date: string | Date } | null;
    joinedAt: string | Date | null;
    weeklyActivity: { week: string; submissions: number; validated: number }[];
    missionsByCategory: { category: string; count: number; validated: number }[];
    totalGuildMissions: number;
    discordStats?: {
        weekly: { messages: number; voice: number };
        monthly: { messages: number; voice: number };
        total: { messages: number; voice: number };
    };
}>> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated) return { success: false, error: "Unauthorized" };

    const targetUserId = userId || user.id!;

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const profile = await db.userProfile.findUnique({
            where: {
                userId_guildId: { userId: targetUserId, guildId: guildConfig.id }
            },
            select: {
                id: true,
                xp: true,
                guildatons: true,
                lastActivityAt: true,
                userId: true,
                discordMessageCountWeekly: true,
                discordMessageCountMonthly: true,
                discordMessageCountTotal: true,
                discordVoiceTimeWeekly: true,
                discordVoiceTimeMonthly: true,
                discordVoiceTimeTotal: true,
            }
        });

        if (!profile) return { success: false, error: "Profil introuvable" };

        // Get Start of Week (Monday)
        const now = new Date();
        const startOfWeek = new Date(now);
        const day = now.getDay();
        const diff = now.getDate() - day + (day === 0 ? -6 : 1);
        startOfWeek.setDate(diff);
        startOfWeek.setHours(0, 0, 0, 0);

        // Fenêtre d'activité : 12 dernières semaines (84 jours), bornée en base.
        const twelveWeeksAgo = new Date(now);
        twelveWeeksAgo.setDate(twelveWeeksAgo.getDate() - 84);

        // Fetch weekly stats and total mission count in parallel
        const [weeklySubmissions, totalMissionsCount, recentSubmissions, memberSubmissions, totalGuildMissions] = await Promise.all([
            db.submission.findMany({
                where: {
                    profileId: profile.id,
                    status: "VALIDATED",
                    updatedAt: { gte: startOfWeek }
                },
                select: {
                    mission: {
                        select: { xpReward: true }
                    }
                }
            }),
            db.submission.count({
                where: {
                    profileId: profile.id,
                    status: "VALIDATED"
                }
            }),
            // Activité hebdomadaire : seulement la fenêtre de 12 semaines, select minimal.
            db.submission.findMany({
                where: {
                    profileId: profile.id,
                    createdAt: { gte: twelveWeeksAgo },
                },
                select: {
                    status: true,
                    createdAt: true,
                },
            }),
            // Répartition par catégorie : contrat existant = tout l'historique.
            // Select minimal (pas de relation complète), aucune borne de date.
            db.submission.findMany({
                where: { profileId: profile.id },
                select: {
                    status: true,
                    mission: { select: { category: true } },
                },
            }),
            db.mission.count({
                where: { guildId: guildConfig.id }
            })
        ]);

        const weeklyMissionsCount = weeklySubmissions.length;
        const weeklyXp = weeklySubmissions.reduce((acc, curr) => acc + (curr.mission?.xpReward || 0), 0);
        
        const weeks: Record<string, { submissions: number; validated: number }> = {};
        for (let i = 11; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i * 7);
            const key = `S${getISOWeek(d)}`;
            weeks[key] = { submissions: 0, validated: 0 };
        }

        recentSubmissions.forEach(s => {
            const key = `S${getISOWeek(s.createdAt)}`;
            if (weeks[key]) {
                weeks[key].submissions++;
                if (s.status === "VALIDATED") weeks[key].validated++;
            }
        });

        const weeklyActivity = Object.entries(weeks).map(([week, data]) => ({ week, ...data }));

        // Category Breakdown — tout l'historique comme avant l'audit perf.
        const categoryMap: Record<string, { total: number; validated: number }> = {};
        memberSubmissions.forEach(s => {
            const cat = s.mission.category;
            if (!categoryMap[cat]) categoryMap[cat] = { total: 0, validated: 0 };
            categoryMap[cat].total++;
            if (s.status === "VALIDATED") categoryMap[cat].validated++;
        });

        const missionsByCategory = Object.entries(categoryMap).map(([category, data]) => ({
            category,
            count: data.total,
            validated: data.validated,
        }));

        return {
            success: true,
            data: {
                xp: profile.xp,
                guildatons: profile.guildatons,
                missionsValidated: totalMissionsCount,
                weeklyXp,
                weeklyMissions: weeklyMissionsCount,
                lastActivity: profile.lastActivityAt
                    ? { description: "Dernière activité", date: profile.lastActivityAt.toISOString() }
                    : null,
                joinedAt: null,
                weeklyActivity,
                missionsByCategory,
                totalGuildMissions,
                discordStats: {
                    weekly: { 
                        messages: profile.discordMessageCountWeekly, 
                        voice: profile.discordVoiceTimeWeekly 
                    },
                    monthly: { 
                        messages: profile.discordMessageCountMonthly, 
                        voice: profile.discordVoiceTimeMonthly 
                    },
                    total: { 
                        messages: profile.discordMessageCountTotal, 
                        voice: profile.discordVoiceTimeTotal 
                    },
                }
            }
        };
    } catch (error: unknown) {
        logger.error("Get Profile Stats Error", { error, guildId, targetUserId });
        return { success: false, error: "Erreur lors du calcul des statistiques." };
    }
}

// ============================================================================
// DIRECTORY ACTIONS
// ============================================================================

export async function getGuildMembers(
    guildId: string,
    filters?: { job?: string; class?: string; hasVacation?: boolean }
): Promise<ActionResponse<any[]>> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated) return { success: false, error: "Unauthorized" };

    try {
        const guildConfig = await (db.guildConfig as any).findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, rolesMapping: true, usersMapping: true, ownerId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const whereClause: any = {
            guildId: guildConfig.id,
            status: "ACTIVE"
        };

        if (filters?.class) {
            whereClause.classe = filters.class;
        }

        const profiles = await db.userProfile.findMany({
            where: whereClause,
            include: { 
                user: true,
                legendaryCrafts: true
            },
            orderBy: { pseudoDofus: 'asc' }
        });

        let result = profiles;

        if (filters?.job) {
            result = result.filter((p: any) => {
                const ids = metierIds(p.metiers);
                return ids.includes(filters.job!);
            });
        }

        if (filters?.hasVacation === false) {
            const now = new Date();
            result = result.filter((p: any) => {
                if (!p.vacationStart || !p.vacationEnd) return true;
                return !(p.vacationStart <= now && p.vacationEnd >= now);
            });
        }

        // 3. Parallelize Discord correlation for Admin rights
        const { listGuildMembers, fetchGuildRoles } = await import("@/server/discord");
        // `fresh: true` : l'annuaire affiche le pseudo et le rôle Discord courants après un
        // renommage / changement de rôle (le cache 10 min gardait l'état précédent).
        const [discordMembers, allRoles] = await Promise.all([
            listGuildMembers(guildId, 1000, { fresh: true }).catch(() => [] as any[]),
            fetchGuildRoles(guildId, { excludeManaged: false }).catch(() => [] as any[])
        ]);

        // Rôles admin (bit Discord 0x8 ou system:god — même règle que getUserContext) et
        // rôles staff (permissions staff/system canoniques uniquement, cf. STAFF_PERMISSION_IDS).
        const adminRoleIds = new Set<string>();
        const staffRoleIds = new Set<string>();
        const rolesMapping = (guildConfig?.rolesMapping as Record<string, string[]>) || {};
        const usersMapping = (guildConfig?.usersMapping as Record<string, string[]>) || {};
        const ownerId = typeof guildConfig?.ownerId === "string" ? guildConfig.ownerId : null;

        for (const role of allRoles) {
            const rolePerms = rolesMapping[role.id];
            const hasDiscordAdmin = (BigInt(role.permissions) & 0x8n) === 0x8n;
            const hasSigilAdmin = Boolean(rolePerms?.includes(PERMISSIONS.SYSTEM_GOD));
            if (hasDiscordAdmin || hasSigilAdmin) {
                adminRoleIds.add(role.id);
            }
            if (hasDiscordAdmin || hasSigilAdmin || hasStaffPermission(rolePerms)) {
                staffRoleIds.add(role.id);
            }
        }

        const discordMemberMap = new Map(discordMembers.map(m => [m.user.id, m]));

        // Fetch Discord Accounts for matching
        const users = await db.user.findMany({
            where: { id: { in: result.map((p: any) => p.userId) } },
            include: { accounts: { where: { provider: "discord" } } }
        });
        const userDiscordIdMap = new Map(users.map((u: any) => [u.id, u.accounts[0]?.providerAccountId]));

        // Map with Discord cache data + Real-time Admin check
        const mappedResult = result.map((p: any) => {
            const discordId = userDiscordIdMap.get(p.userId as string);
            const discordMember = discordId ? discordMemberMap.get(discordId as string) : null;

            // Même source que getUserContext : admin Discord, propriétaire ou system:god.
            // Staff = admin ou permission staff/system canonique (jamais les rôles de module).
            const personalPerms = discordId ? usersMapping[discordId] : undefined;
            const isOwner = Boolean(ownerId && ownerId === p.userId);
            const isAdmin =
                isOwner ||
                (discordMember
                    ? (discordMember as any).roles.some((rid: string) => adminRoleIds.has(rid))
                    : false) ||
                Boolean(personalPerms?.some((perm) => perm === PERMISSIONS.SYSTEM_GOD));
            const isStaff =
                isAdmin ||
                (discordMember
                    ? (discordMember as any).roles.some((rid: string) => staffRoleIds.has(rid))
                    : false) ||
                hasStaffPermission(personalPerms);

            // Pseudo serveur et rôle principal Discord courants (mêmes règles que la fiche
            // profil : surnom serveur → nom global → username ; rôle le plus haut).
            const liveDisplayName = discordMember
                ? String(
                      (discordMember as any).nick ||
                          (discordMember as any).user?.global_name ||
                          (discordMember as any).user?.username ||
                          ""
                  ).trim()
                : "";
            const liveRoleIds = new Set<string>(
                Array.isArray((discordMember as any)?.roles)
                    ? ((discordMember as any).roles as string[]).map(String)
                    : []
            );
            const livePrimaryRole = discordMember
                ? allRoles
                      .filter((role: any) => liveRoleIds.has(String(role.id)) && String(role.id) !== guildId)
                      .sort((a: any, b: any) => (b.position ?? 0) - (a.position ?? 0))[0] ?? null
                : null;
            const resolvedDisplayName = liveDisplayName || getDisplayName(p);

            return {
                ...p,
                createdAt: p.createdAt.toISOString(),
                updatedAt: p.updatedAt.toISOString(),
                lastActivityAt: p.lastActivityAt?.toISOString() || null,
                vacationStart: p.vacationStart?.toISOString() || null,
                vacationEnd: p.vacationEnd?.toISOString() || null,
                vacationReason: p.vacationReason || null,
                // SECURITY/CORRECTNESS: totalXp is BigInt (non-sérialisable par JSON).
                // Le spread ...p le propageait tel quel → crash rendu serveur (#441) quand
                // un membre avait une valeur non-null (JSON.stringify throw sur BigInt).
                // Converti explicitement en string pour être sérialisable.
                totalXp: p.totalXp != null ? p.totalXp.toString() : null,
                user: {
                    id: p.user.id,
                    name: resolvedDisplayName,
                    // Avatar — `user.image` est le hash Discord figé au login OAuth. S'il est
                    // absent (membre jamais connecté, hash purgé, Discord injoignable), on sert
                    // l'avatar **par défaut officiel** de Discord (`embed/avatars/{n}.png`, jamais
                    // 404) plutôt que de ne rien afficher : même règle que `ui/avatar.tsx`, mais
                    // appliquée **à la source** pour que l'annuaire et la démo publique rendent
                    // exactement la même chose. `null` reste possible → repli initiales côté UI.
                    image: p.user.image ?? getDefaultDiscordAvatar(discordId as string | undefined),
                },
                displayName: resolvedDisplayName,
                roleColor: livePrimaryRole?.color ?? (p.discordRoleColor || 0),
                roleName: livePrimaryRole?.name ?? (p.discordRoleName || "Membre"),
                isAdmin,
                isStaff,
                alignment: p.alignment,
                alignmentOrder: p.alignmentOrder,
                alignmentLevel: p.alignmentLevel,
                altPseudos: p.altPseudos
            };
        });

        return { success: true, data: mappedResult };

    } catch (error: unknown) {
        logger.error("Get Members Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

// ============================================================================
// DISCORD NOTIFICATIONS
// ============================================================================

// Rate Limiting needs to be outside the function scope to persist across calls (in stateful server environments)
// Note: specifically for server actions in Next.js, this map persists as long as the lambda/container is warm.
// Rate Limiter used inside function

export async function sendVacationNotification(rawData: z.infer<typeof SendVacationNotificationSchema>): Promise<ActionResponse> {
    const validation = SendVacationNotificationSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const { guildId, pseudo, profileId, startDate, endDate } = validation.data;

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated) return { success: false, error: "Unauthorized" };

    // Rate Limiting Check: 1 per minute
    const limiter = await rateLimit(`vacation_notif:${user.id}`, 1, 60 * 1000);
    if (!limiter.success) {
        return { success: false, error: `Veuillez patienter un instant avant de renvoyer une notification.` };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, absenceChannelId: true }
        });

        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // SECURITY: Verify the profile belongs to the session user to prevent impersonation
        const profile = await db.userProfile.findUnique({
            where: { id: profileId },
            select: { userId: true, discordNickname: true, pseudoDofus: true, user: { select: { name: true } } }
        });

        if (!profile || profile.userId !== user.id) {
            logger.warn("Impersonation attempt blocked", { userId: user.id, profileId, guildId });
            return { success: false, error: "Non autorisé" };
        }

        if (!guildConfig.absenceChannelId) {
            return { success: false, error: "Aucun salon configuré pour les notifications d'absence" };
        }

        // SECURITY: Validate channel belongs to this guild
        const { validateChannelBelongsToGuild } = await import("@/server/discord");
        const isValidChannel = await validateChannelBelongsToGuild(guildConfig.absenceChannelId, guildId);
        if (!isValidChannel) {
            return { success: false, error: "Salon Discord invalide ou n'appartient pas à ce serveur" };
        }



        // Use the SECURED pseudo from the database profile, not the provided one
        const securedPseudo = getDisplayName(profile);

        const channelId = guildConfig.absenceChannelId;
        const appUrl = getAppBaseUrl();
        // 🔗 #126 : slug lisible pour le lien Discord (pseudoDofus → discordNickname → id)
        const profileSlug = encodeURIComponent(buildProfileSlug({
            pseudoDofus: profile.pseudoDofus,
            discordNickname: profile.discordNickname,
            id: profileId,
        }));
        const profileUrl = `${appUrl}/dashboard/${guildId}/members/${profileSlug}`;

        // Format dates — Discord dynamic timestamps <t:...> (each viewer sees their own timezone)
        const dateTs = (dateStr: string | null): string | null => {
            if (!dateStr) return null;
            const date = new Date(dateStr);
            return isNaN(date.getTime()) ? null : String(Math.floor(date.getTime() / 1000));
        };
        const startTs = dateTs(startDate);
        const endTs = dateTs(endDate);

        const embed: any = {
            title: "🏝️ Notification d'absence",
            description: `[${securedPseudo}](${profileUrl}) sera absent(e).`,
            color: 0x06b6d4, // Cyan
            fields: [
                { name: "📅 Début", value: startTs ? `<t:${startTs}:F>` : "Pas de date prévue", inline: true },
                { name: "📅 Retour", value: endTs ? `<t:${endTs}:F>` : "Pas de date prévue", inline: true },
            ],
            footer: { text: "SigilOS • Anti-Spam (1min) • Tout abus sera sanctionné" },
            timestamp: new Date().toISOString(),
        };

        if (validation.data.reason) {
            embed.fields.push({ name: "📝 Motif", value: validation.data.reason, inline: false });
        }

        try {
            await postChannelMessage(channelId, { embeds: [embed] });
        } catch (err: any) {
            // F-15 : message d'erreur sûr, jamais le corps brut de Discord.
            const errMsg = String(err?.message ?? err);
            logger.error("Discord API Error", { error: errMsg, guildId });
            if (errMsg.includes("Permission bloquée")) {
                return { success: false, error: "Bot n'a pas accès au salon. Vérifiez les permissions." };
            }
            return { success: false, error: "Erreur Discord API" };
        }

        return { success: true };
    } catch (error) {
        logger.error("Send Vacation Notification Error", { error, guildId });
        return { success: false, error: "Erreur serveur" };
    }
}

// ============================================================================
// OCR & LADDER SYNC
// ============================================================================

export async function syncMemberSuccessPoints(rawData: z.infer<typeof SyncSuccessPointsSchema>): Promise<ActionResponse<{ points: number, debugImage?: string, pending?: boolean, confidence?: number }>> {
    const validation = SyncSuccessPointsSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const { guildId, imageData, targetUserId } = validation.data;

    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!user.isMember && !user.isSuperAdmin) return { success: false, error: "Permissions insuffisantes" };

    const effectiveUserId = (targetUserId && user.isSuperAdmin) ? targetUserId : session.user.id;

    // 1. Sanitization & Rate Limiting
    const limiter = await rateLimit(`sync_success:${user.id}`, 10, 10 * 60 * 1000);
    if (!limiter.success) {
        return { success: false, error: "Limite de tentatives atteinte. Veuillez patienter 10 minutes." };
    }

    if (imageData.length > 6000000) {
        return { success: false, error: "L'image est trop lourde (max 4Mo)." };
    }

    if (!imageData.startsWith("data:image/")) {
        return { success: false, error: "Format d'image invalide." };
    }

    try {
        const base64Data = imageData.split(',')[1];
        if (!base64Data) return { success: false, error: "Données d'image corrompues." };

        const buffer = Buffer.from(base64Data, 'base64');

        const imageHash = await hashImage(buffer);

        const guildConfig = await db.guildConfig.findUnique({ 
            where: { discordGuildId: guildId },
            select: { id: true, discordGuildId: true, rolesMapping: true, missionNotifyChannelId: true, missionValidationNotifyRoleId: true }
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const existingHash = await db.imageHash.findFirst({
            where: { hash: imageHash }
        });


        if (existingHash) {
            logger.warn("Duplicate image detected", { userId: user.id, guildId });
            return { success: false, error: "Cette image a déjà été utilisée pour une validation dans cette guilde." };
        }

        const currentProfile = await db.userProfile.findFirst({
            where: { userId: effectiveUserId, guildId: guildConfig.id }
        });
        if (!currentProfile) return { success: false, error: "Profil introuvable" };

        const existingPending = await (db as any).achievementSubmission.findFirst({
            where: { profileId: currentProfile.id, status: "PENDING" }
        });


        if (existingPending) {
            return { success: false, error: "Vous avez déjà une demande en attente." };
        }

        // --- LLM OCR ANALYSIS ---
        const ocrResult = await analyzeImage({
            imageBase64: base64Data,
            mimeType: imageData.split(';')[0].split(':')[1], // Extract from data:image/png;base64,...
            context: 'achievement'
        });



        if (!ocrResult.moderation.isAppropriate) {
            return { success: false, error: `Image rejetée : ${ocrResult.moderation.reason}` };
        }

        // Parse points from text (LLM usually gives us the number if we asked correctly in prompt)
        // However, the prompt in llm-ocr.ts currently returns broad text. 
        // Let's refine the point extraction from ocrResult.text
        const pointsMatch = ocrResult.text.match(/(\d{1,2}\s?\d{3})/); // Matches things like 21 644 or 15000
        let points = 0;
        if (pointsMatch) {
            points = parseInt(pointsMatch[0].replace(/\s/g, ''), 10);
        } else {
            // Fallback: look for any number > 100
            const numbers = ocrResult.text.match(/\d{3,5}/g);
            if (numbers) {
                points = Math.max(...numbers.map(n => parseInt(n, 10)));
            }
        }

        // If points are invalid OR OCR is skipped/failed, force manual validation
        const ocrWorked = ocrResult.success && !ocrResult.error?.includes('unreachable') && !ocrResult.rawResponse?.includes('DEV_SKIP');
        const pointsValid = points > 0 && points <= 35000;

        if (!pointsValid && ocrWorked) {
            // OCR worked but couldn't find valid points - reject
            return { success: false, error: "Impossible de détecter un score de points de succès valide." };
        }

        // If OCR didn't work OR points invalid, force manual validation path
        const forceManual = !ocrWorked || !pointsValid;

        const { autoValidate } = shouldAutoValidate(ocrResult, 'achievement');

        // If OCR is skipped/failed OR points invalid, always go manual
        if (autoValidate && !forceManual) {

            await db.$transaction([
                db.userProfile.update({
                    where: {
                        id: currentProfile.id,
                        guildId: guildConfig.id // MANDATORY Guild Isolation
                    },
                    data: {
                        successPoints: points,
                        lastLadderUpdate: new Date(),
                    }
                }),
                (db as any).imageHash.create({
                    data: {
                        guildId: guildConfig.id,
                        hash: imageHash,
                        sourceType: "ACHIEVEMENT",
                        sourceId: "AUTO_VALIDATED",
                        uploaderId: session.user.id
                    }
                })
            ]);


            revalidatePath(`/dashboard/${guildConfig.discordGuildId}/profile`);
            revalidatePath(`/dashboard/${guildConfig.discordGuildId}/ladder`);

            return {
                success: true,
                data: {
                    points,
                    confidence: ocrResult.confidence,
                    debugImage: imageData
                }
            };
        } else {
            // MANUAL VALIDATION PATH
            // Save preview image for staff (light resizing is handled by client or we can do it here)
            // For now we use the raw imageData as it's already limited to 4MB

            // Chemin canonique du comptage God « Succès » (`guilds/{id}/achievements`), et non
            // plus `proofs/{discordGuildId}` qui mélangeait succès et missions dans la même brique.
            const uploadRelativeDir = `guilds/${guildConfig.id}/achievements`;
            const uploadDir = join(process.cwd(), "private_uploads", uploadRelativeDir);
            await mkdir(uploadDir, { recursive: true });
            const { randomUUID: genProofUUID } = await import("crypto");
            const fileName = `${genProofUUID()}.webp`;
            const filePath = join(uploadDir, fileName);

            // Buffer already created at line 1183
            const optimizedBuffer = await sharp(buffer)
                .resize(1920, null, {
                    withoutEnlargement: true,
                    fit: 'inside'
                })
                .webp({ quality: 80 })
                .toBuffer();

            await writeFile(filePath, optimizedBuffer);
            const proofUrl = `/api/storage/${uploadRelativeDir}/${fileName}`;

            const submission = await (db as any).achievementSubmission.create({
                data: {
                    profileId: currentProfile.id,
                    guildId: guildConfig.id,
                    points,
                    proofUrl,
                    ocrScore: ocrResult.confidence,
                    ocrRawText: ocrResult.text
                }
            });

            // Store hash to prevent reusing the same image while pending
            await (db as any).imageHash.create({
                data: {
                    guildId: guildConfig.id,
                    hash: imageHash,
                    sourceType: "ACHIEVEMENT",
                    sourceId: submission.id,
                    uploaderId: session.user.id
                }
            });

            // Notify validators via Discord
            try {
                const achievementChannel = (guildConfig as any).achievementNotifyChannelId || guildConfig.missionNotifyChannelId;
                if (achievementChannel) {
                    const { sendChannelMessage } = await import("@/server/discord");
                    const userName = currentProfile.discordNickname || currentProfile.pseudoDofus || "Un membre";
                    const absoluteLink = `${getAppBaseUrl()}/dashboard/${guildConfig.discordGuildId}/admin/validation`;
                    const absoluteImageUrl = getDiscordPublicUrl(proofUrl);
                    
                    const mentionRole = (guildConfig as any).achievementNotifyRoleId || guildConfig.missionValidationNotifyRoleId;
                    const content = mentionRole ? (mentionRole === "everyone" ? "Bonjour @everyone !" : `Bonjour <@&${mentionRole}> !`) : "Bonjour le Staff !";

                    const discordMsgId = await sendChannelMessage(achievementChannel, content, {
                        embedTitle: `🏆 [Validation] ${userName} - Succès`,
                        embedDescription: `**${userName}** a posté une preuve pour confirmation manuelle de **${points} points** de succès.`,
                        embedColor: 0x0ea5e9,
                        embedUrl: absoluteLink,
                        embedImage: absoluteImageUrl,
                        embedFooter: "SigilOS \u2022 Points de Succès",
                        components: submission?.id ? [
                            {
                                type: 1,
                                components: [
                                    { type: 2, style: 3, label: "\u2705 Valider", custom_id: `validate:achievement:${submission.id}:${guildConfig.discordGuildId}` },
                                    { type: 2, style: 4, label: "\u274c Rejeter", custom_id: `validate:achievement_reject:${submission.id}:${guildConfig.discordGuildId}` },
                                ],
                            },
                        ] : undefined,
                    });

                    // Save discordMessageId for later embed deletion
                    if (discordMsgId && submission?.id) {
                        await (db as any).achievementSubmission.update({
                            where: { id: submission.id },
                            data: { discordMessageId: `${achievementChannel}:${discordMsgId}` },
                        });
                    }
                }
            } catch (discordError) {
                logger.error("[SyncSuccess] Discord Notification Error", { error: discordError });
            }


            return {
                success: true,
                data: {
                    points,
                    pending: true,
                    confidence: ocrResult.confidence,
                    debugImage: imageData
                }
            };
        }
    } catch (error: unknown) {
        logger.error("Sync Success Points Error", { error, userId: user.id, guildId });
        return {
            success: false,
            error: "Erreur lors du traitement de l'image (OLLAMA/OCR)"
        };
    }
}

// ============================================================================
// ACHIEVEMENT VALIDATION
// ============================================================================

export type AchievementSubmissionEntry = {
    id: string;
    guildId: string;
    profileId: string;
    points: number;
    proofUrl: string;
    ocrScore: number | null;
    ocrRawText: string | null;
    status: "PENDING" | "VALIDATED" | "REJECTED";
    createdAt: Date;
    profile: {
        id: string;
        pseudoDofus: string | null;
        discordNickname: string | null;
        discordRoleColor: number | null;
        user: { name: string | null; image: string | null };
    };
};

export async function getPendingAchievementSubmissions(guildId: string): Promise<ActionResponse<AchievementSubmissionEntry[]>> {
    const session = await auth();
    const guard = await checkGuildPermission(session, guildId, PERMISSIONS.MISSIONS_OFFICER);
    if (!guard.allowed) return { success: false, error: guard.error };

    try {
        const guild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guild) return { success: false, error: "Guilde introuvable" };

        const entries = await (db as any).achievementSubmission.findMany({
            where: { guildId: guild.id, status: "PENDING" },
            include: {
                profile: {
                    select: {
                        id: true,
                        pseudoDofus: true,
                        discordNickname: true,
                        discordRoleColor: true,
                        user: { select: { name: true, image: true } }
                    }
                }
            },
            orderBy: { createdAt: "desc" }
        });

        return { success: true, data: entries };
    } catch (error) {
        logger.error("getPendingAchievementSubmissions error", { error, guildId });
        return { success: false, error: "Erreur serveur" };
    }
}

const reviewAchievementSchema = z.object({
    guildId: z.string().min(1),
    submissionId: z.string().min(1),
    action: z.enum(["VALIDATE", "REJECT"]),
    rejectedReason: z.string().max(200).optional().nullable(),
});

export async function reviewAchievementSubmission(input: z.infer<typeof reviewAchievementSchema>): Promise<ActionResponse> {
    const session = await auth();
    const guard = await checkGuildPermission(session, input.guildId, PERMISSIONS.MISSIONS_OFFICER);
    if (!guard.allowed) return { success: false, error: guard.error };

    const parsed = reviewAchievementSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message };

    try {
        const submission = await (db as any).achievementSubmission.findUnique({
            where: { id: input.submissionId },
            include: { profile: true }
        });

        if (!submission) return { success: false, error: "Soumission introuvable" };
        if (submission.status !== "PENDING") return { success: false, error: "Déjà traitée" };

        const newStatus = input.action === "VALIDATE" ? "VALIDATED" : "REJECTED";

        await (db as any).achievementSubmission.update({
            where: { id: submission.id },
            data: {
                status: newStatus,
                validatedAt: new Date(),
                rejectedReason: input.action === "REJECT" ? (input.rejectedReason || "Refusé par le staff") : null
            }
        });

        if (newStatus === "VALIDATED") {
            await db.userProfile.update({
                where: { id: submission.profileId },
                data: { successPoints: submission.points }
            });

            // Interrupteur « Succès validés » (chantier N, lot N-4) : la préférence existait dans
            // le profil depuis N-1 mais **rien ne l'émettait** — elle ne filtrait donc rien. Une
            // seule ligne de flux, le détail porte les points réellement accordés.
            {
                const { emitGuildActivity } = await import("@/server/guild-activity-emit");
                await emitGuildActivity({
                    guildId: submission.guildId,
                    profileId: submission.profileId,
                    kind: "succes",
                    entityId: submission.id,
                    detail: `${submission.points} points`,
                });
            }
        }

        // Cleanup Discord embed
        if (submission.discordMessageId?.includes(":")) {
            const [channelId, msgId] = submission.discordMessageId.split(":");
            if (channelId && msgId) {
                try {
                    const { deleteChannelMessage } = await import("@/server/discord");
                    await deleteChannelMessage(channelId, msgId);
                } catch (e) {
                    logger.error("Failed to delete achievement Discord embed", { error: e });
                }
            }
        }

        // Cleanup proof file + image hash
        if (submission.proofUrl) {
            const { deleteProofFile } = await import("@/lib/storage-utils");
            await deleteProofFile(submission.proofUrl);
            await (db as any).imageHash.deleteMany({
                where: { sourceType: "ACHIEVEMENT", sourceId: submission.id }
            });
        }

        revalidatePath(`/dashboard/${input.guildId}/admin/validation`);
        revalidatePath(`/dashboard/${input.guildId}/ladder`);
        revalidatePath(`/dashboard/${input.guildId}/profile`);

        return { success: true };
    } catch (error) {
        logger.error("reviewAchievementSubmission error", { error, guildId: input.guildId });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Refresh user success points via official Dofus ladder proxy (Cloudflare Worker)
 * Strategies: CF Worker (Scraping) -> Database Update
 */
export async function refreshUserSuccessPoints(guildId: string): Promise<ActionResponse<{ points: number, level: number }>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!user.canSyncLadder) return { success: false, error: "Ce module est désactivé sur ce serveur." };

    try {
        // 1. Get profile and server config
        const profile = await db.userProfile.findFirst({
            where: {
                userId: session.user.id,
                guild: { discordGuildId: guildId }
            },
            include: { guild: true }
        });

        if (!profile) return { success: false, error: "Profil introuvable" };
        if (!profile.pseudoDofus) return { success: false, error: "Veuillez renseigner votre pseudo Dofus dans l'onglet Général." };

        // 2. Rate limiting (once every 30 minutes per user)
        const limiter = await rateLimit(`ladder_sync:${session.user.id}`, 1, 30 * 60 * 1000);
        if (!limiter.success) {
            return { success: false, error: "Veuillez patienter 30 minutes entre deux synchronisations ladder." };
        }

        // 3. Call CF Worker Scraper
        const workerUrl = process.env.DOFUS_LADDER_WORKER_URL;
        const workerSecret = process.env.DOFUS_LADDER_WORKER_KEY || process.env.DOFUS_LADDER_WORKER_SECRET;

        if (!workerUrl) {
            return { success: false, error: "Service de synchronisation non configuré." };
        }

        const serverId = profile.guild.dofusServerId || "295"; // Draconiros by default
        const serverName = resolveDofusServerName(profile.guild.dofusServerName, profile.guild.dofusServerId);
        const targetUrl = `${workerUrl}?server_id=${serverId}&name=${encodeURIComponent(profile.pseudoDofus)}`;

        const response = await fetch(targetUrl, {
            headers: {
                "Accept": "application/json",
                ...(workerSecret ? { "X-SigilOS-Key": workerSecret } : {}),
            },
            cache: "no-store",
            signal: AbortSignal.timeout(15000),
        });

        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            logger.error("[LadderSync] Worker error", { status: response.status, error });
            return { success: false, error: "Le ladder de Dofus est actuellement inaccessible." };
        }

        const result = await response.json();

        if (!result.success || !result.found) {
            return { success: false, error: `Personnage "${profile.pseudoDofus}" introuvable sur ${serverName}. Vérifiez l'orthographe.` };
        }

        // 4. Update Database
        const updatedPoints = result.points;
        let updatedLevel: number | undefined = typeof result.level === "number" ? result.level : undefined;

        // 5. Second appel : ladder général (XP) — sans lui, le bouton ne faisait
        // que les succès et l'XP restait à 0 (en prime, le stamp lastLadderUpdate
        // ci-dessous bloquait la sync bulk 22 h).
        let updatedXp: bigint | undefined;
        try {
            const generalUrl = `${workerUrl}?server_id=${serverId}&name=${encodeURIComponent(profile.pseudoDofus)}&type=general`;
            const generalResponse = await fetch(generalUrl, {
                headers: {
                    "Accept": "application/json",
                    ...(workerSecret ? { "X-SigilOS-Key": workerSecret } : {}),
                },
                cache: "no-store",
                signal: AbortSignal.timeout(15000),
            });
            if (generalResponse.ok) {
                const generalResult = await generalResponse.json();
                if (generalResult?.success && generalResult?.found) {
                    if (generalResult.totalXp) {
                        const cleanXp = String(generalResult.totalXp).replace(/\D/g, "").slice(0, 15);
                        if (cleanXp) updatedXp = BigInt(cleanXp);
                    }
                    if (generalResult.level && updatedLevel === undefined) {
                        const lvl = Math.min(Math.max(Number(generalResult.level), 1), 300);
                        if (Number.isFinite(lvl)) updatedLevel = lvl;
                    }
                }
            }
        } catch {
            // XP indisponible : on garde au moins les succès (pas d'échec global)
        }

        await db.userProfile.update({
            where: { id: profile.id },
            data: {
                successPoints: updatedPoints,
                ...(updatedXp !== undefined ? { totalXp: updatedXp } : {}),
                ...(updatedLevel ? { dofusLevel: updatedLevel } : {}),
                lastLadderUpdate: new Date(),
                // Optionally update level if we have a field for it, SigilOS usually focuses on pseudo/points
            }
        });

        revalidatePath(`/dashboard/${guildId}/ladder`);
        revalidatePath(`/dashboard/${guildId}/profile`);
        // Cache ladder Redis : sinon le module affiche les anciennes valeurs 5-10 min.
        await clearCachePattern(`ladder:*:${guildId}*`);

        return {
            success: true,
            data: {
                points: updatedPoints,
                level: updatedLevel ?? 0
            }
        };

    } catch (error) {
        logger.error("[LadderSync] Server Error", { error, guildId, userId: session.user.id });
        return { success: false, error: "Erreur lors de la synchronisation (Serveur)." };
    }
}

/**
 * Fetch a preview of the external ladder data without saving to DB.
 */
export async function getLadderPreview(guildId: string, target?: { pseudoDofus?: string | null, dofusServerId?: string | null }): Promise<ActionResponse<{ points: number, level: number, className?: string, rank?: number, guildRank?: number }>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated) return { success: false, error: "Non authentifié" };

    try {
        // #231 — Le God qui consulte le profil d'un membre ne doit pas recevoir SES propres
        // données de ladder. On cible explicitement le membre (pseudoDofus) passé par le composant ;
        // à défaut (profil perso) on retombe sur le profil du session.user.
        const profile = target?.pseudoDofus
            ? await db.userProfile.findFirst({
                where: { pseudoDofus: target.pseudoDofus, guild: { discordGuildId: guildId } },
                include: { guild: true },
            })
            : await db.userProfile.findFirst({
                where: { userId: session.user.id, guild: { discordGuildId: guildId } },
                include: { guild: true },
            });

        const pseudo = target?.pseudoDofus || profile?.pseudoDofus;
        if (!pseudo) return { success: false, error: "Pseudo manquant." };

        const workerUrl = process.env.DOFUS_LADDER_WORKER_URL;
        const workerSecret = process.env.DOFUS_LADDER_WORKER_KEY || process.env.DOFUS_LADDER_WORKER_SECRET;

        if (!workerUrl) return { success: false, error: "Service indisponible." };

        const serverId = target?.dofusServerId || profile?.guild?.dofusServerId || "295";
        const targetUrl = `${workerUrl}?server_id=${serverId}&name=${encodeURIComponent(pseudo)}`;

        const response = await fetch(targetUrl, {
            headers: {
                "Accept": "application/json",
                ...(workerSecret ? { "X-SigilOS-Key": workerSecret } : {}),
            },
            cache: "no-store",
            signal: AbortSignal.timeout(5000),
        });

        if (!response.ok) return { success: false, error: "Ankama injoignable." };

        const result = await response.json();
        if (!result.success || !result.found) return { success: false, error: "Inconnu au bataillon." };

        // 🛡️ FUZZY MAPPING HELPER
        // Some Workers return character info at the root, others nested in .data or .character
        const raw = result.character || result.data || result.results?.[0] || result;

        // Helper to find a value regardless of case or common variations
        const findValue = (obj: any, keys: string[]) => {
            const lowerKeys = keys.map(k => k.toLowerCase());
            for (const [key, value] of Object.entries(obj)) {
                if (lowerKeys.includes(key.toLowerCase())) return value;
            }
            return undefined;
        };

        // Cleaning numbers (removing spaces like "7 682" or thousand separators)
        const parseNumber = (val: any) => {
            if (typeof val === "number") return val;
            if (typeof val !== "string") return 0;
            return parseInt(val.replace(/\s/g, '').replace(/,/g, ''), 10) || 0;
        };

        // Determine Points and Level
        const points = parseNumber(findValue(raw, ["points", "success_points", "points_succès"])) || 0;
        const level = parseNumber(findValue(raw, ["level", "character_level", "niveau", "niv"])) || 0;
        
        // Determine Rank
        const rankValue = findValue(raw, ["rank", "rank_world", "world_rank", "pos", "position", "rang", "#"]);
        const rank = parseNumber(rankValue) || undefined;
        
        // Determine Class (Fallback to DB if Worker doesn't provide it)
        const workerClass = findValue(raw, ["className", "class", "character_class", "classe", "class_id"]);
        const className = workerClass ? workerClass.toString() : (profile?.classe || undefined);

        // Calculate Guild Rank (comparing fresh Ankama points with last known guild points)
        const guildRank = profile
            ? (await db.userProfile.count({
                where: {
                    guildId: profile.guildId,
                    status: "ACTIVE",
                    successPoints: { gt: points }
                }
            })) + 1
            : undefined;

        return {
            success: true,
            data: {
                points,
                level,
                className,
                rank,
                guildRank
            }
        };
    } catch {
        return { success: false, error: "Erreur réseau." };
    }
}

function getISOWeek(date: Date): number {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
    const week1 = new Date(d.getFullYear(), 0, 4);
    return 1 + Math.round(((d.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
}

export async function getMemberDofusSummaryForProfile(guildId: string, profileId: string): Promise<ActionResponse<{
    mainCharacter: { pseudo: string; dofusList: { slug: string; name: string; color: string | null; imageUrl: string | null; isObtained: boolean; progressPercent: number }[] };
    mules: { pseudo: string; dofusList: { slug: string; name: string; color: string | null; imageUrl: string | null; isObtained: boolean; progressPercent: number }[] }[];
}>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    try {
        const profile = await db.userProfile.findUnique({
            where: { id: profileId },
            select: { id: true, pseudoDofus: true, altPseudos: true, ocreProgressSnapshot: true }
        });
        if (!profile) return { success: false, error: "Profil introuvable" };

        const dofusItems = await (db as any).dofusItem.findMany({
            orderBy: { displayOrder: "asc" },
            select: { id: true, slug: true, nameShort: true, color: true, imageUrl: true }
        });

        const allProgress = await (db as any).playerDofusProgress.findMany({
            where: { profileId: profile.id },
            select: { dofusId: true, characterName: true, isObtained: true, completionPercent: true }
        });

        const progressByChar = new Map<string, Map<string, { isObtained: boolean; percent: number }>>();
        allProgress.forEach((p: any) => {
            const char = p.characterName || "PRINCIPAL";
            if (!progressByChar.has(char)) progressByChar.set(char, new Map());
            progressByChar.get(char)!.set(p.dofusId, { isObtained: p.isObtained, percent: p.completionPercent });
        });

        const mainName = profile.pseudoDofus || "Principal";
        const mainMap = progressByChar.get("PRINCIPAL") || new Map();

        // Les icônes Dofus sont désormais servies depuis nos ASSETS LOCAUX
        // (/module-dofus/*.png) pour ne plus dépendre du CDN dofusdb.fr.
        // Normalisation appliquée à la lecture via resolveDofusImageUrl(slug, imageUrl, nameShort)
        // (src/lib/dofus-image-url.ts) → couvre les bases existantes + le hub Quêtes Dofus.
        const mainDofusList = dofusItems.map((d: any) => {
            const prog = mainMap.get(d.id);
            return {
                slug: d.slug,
                name: d.nameShort,
                color: d.color,
                imageUrl: resolveDofusImageUrl(d.slug, d.imageUrl, d.nameShort),
                isObtained: prog?.isObtained ?? false,
                progressPercent: prog?.isObtained ? 100 : (prog?.percent ?? 0)
            };
        });

        const mulesList: any[] = [];
        const alts = Array.isArray(profile.altPseudos) ? profile.altPseudos : [];
        for (const alt of alts) {
            const charName = typeof alt === "string" ? alt : (alt && typeof alt === "object" && "pseudo" in (alt as any) ? String((alt as any).pseudo) : null);
            if (!charName) continue;
            const charMap = progressByChar.get(charName) || new Map();
            const dofusList = dofusItems.map((d: any) => {
                const prog = charMap.get(d.id);
                return {
                    slug: d.slug,
                    name: d.nameShort,
                    color: d.color,
                    imageUrl: resolveDofusImageUrl(d.slug, d.imageUrl, d.nameShort),
                    isObtained: prog?.isObtained ?? false,
                    progressPercent: prog?.isObtained ? 100 : (prog?.percent ?? 0)
                };
            });
            mulesList.push({ pseudo: charName, dofusList });
        }

        return {
            success: true,
            data: {
                mainCharacter: { pseudo: mainName, dofusList: mainDofusList },
                mules: mulesList
            }
        };
    } catch (e: any) {
        logger.error("getMemberDofusSummaryForProfile error:", e);
        return { success: false, error: "Erreur lors de la récupération des Dofus" };
    }
}
