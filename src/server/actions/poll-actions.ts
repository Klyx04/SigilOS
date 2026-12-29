"use server";

import { auth } from "@/auth";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { PERMISSIONS, roleCanVote } from "@/lib/permissions";
import { getAppBaseUrl } from "@/lib/utils";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkGuildPermission, getUserContext } from "@/server/actions/user-actions";
import { getInternalGuildId } from "@/server/guild-id";
// Local types to avoid Prisma export issues
type PollStatus = "DRAFT" | "ACTIVE" | "CLOSED" | "CANCELLED";
import { deleteChannelMessage } from "@/server/discord";
// Fabrique d'embed **partagée** avec le module « Sondages programmés » : une
// seule source de vérité pour la description, les boutons de vote et la
// publication en salon (fichier sans `"use server"` ⇒ jamais exposé au client).
import { publishPollResultToDiscord, publishPollToDiscord, type PollCategory } from "@/server/polls/publish";
import {
    POLL_DESCRIPTION_MAX_LENGTH,
    POLL_DESCRIPTION_MIN_LENGTH,
    POLL_OPTION_LABEL_MAX_LENGTH,
    POLL_OPTION_MAX_COUNT,
    POLL_OPTION_MIN_COUNT,
    POLL_TITLE_MAX_LENGTH,
    POLL_TITLE_MIN_LENGTH,
} from "@/lib/polls/limits";
import { createAuditLog } from "@/server/actions/audit-actions";
import { getGameDisplayName } from "@/lib/display-name";
import { sanitizeHtml, sanitizeName } from "@/lib/security";
import { rateLimit } from "@/lib/ratelimit";
import { computeNonVoters, type PollMember } from "@/lib/polls/participation";
import { processPollVoteCore } from "@/server/polls/poll-vote-core";

// Durée max d'un sondage : 30 jours (au-delà, valeur plafonnée côté serveur).
// Un sondage « sans date » (expiresAt null) est fermé automatiquement par le cron close-old-polls après 30 jours.
const MAX_POLL_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

// Bornes de lecture : jamais de listes/relations non bornées côté serveur.
const POLLS_LIST_LIMIT = 200;
const POLL_OPTION_VOTES_LIMIT = 200;
const POLL_ACTIVE_MEMBERS_LIMIT = 1000;
const POLL_VOTERS_LIMIT = 1000;
const POLL_STATUSES: PollStatus[] = ["DRAFT", "ACTIVE", "CLOSED", "CANCELLED"];

// --- Types ---

export type ActionResponse<T = unknown> = {
    success: boolean;
    error?: string;
    data?: T;
};

// --- Settings Actions ---

export async function getPollSettings(guildId: string): Promise<ActionResponse<{
    pollsNotifyChannelId: string | null;
    pollsPingRoleIds?: string[];
}>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const { requireGuildConfigAccess } = await import("@/server/guards");
    const guard = await requireGuildConfigAccess(guildId, "Lecture des paramètres de Sondage");
    if (!guard.isAuthorized) return { success: false, error: guard.error };

    try {
        const config = await (db.guildConfig as any).findUnique({
            where: { discordGuildId: guildId },
            select: { pollsNotifyChannelId: true, pollsPingRoleIds: true }
        });

        if (!config) return { success: false, error: "Guilde introuvable" };

        return {
            success: true,
            data: {
                pollsNotifyChannelId: config.pollsNotifyChannelId,
                pollsPingRoleIds: config.pollsPingRoleIds || []
            }
        };
    } catch (error) {
        logger.error("Get Poll Settings Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Public (member-accessible) poll config.
 * Only exposes what members need: the configured publish channel and whitelisted ping roles.
 * Does NOT expose sensitive admin settings.
 */
export async function getPollPublicConfig(guildId: string): Promise<ActionResponse<{
    pollsNotifyChannelId: string | null;
    pollsPingRoleIds: string[];
}>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    // Any authenticated member can call this — we only expose public-safe fields
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return { success: false, error: "Accès refusé" };

    try {
        const config = await (db.guildConfig as any).findUnique({
            where: { discordGuildId: guildId },
            select: { pollsNotifyChannelId: true, pollsPingRoleIds: true }
        });

        if (!config) return { success: false, error: "Guilde introuvable" };

        return {
            success: true,
            data: {
                pollsNotifyChannelId: config.pollsNotifyChannelId,
                pollsPingRoleIds: config.pollsPingRoleIds || []
            }
        };
    } catch (error) {
        logger.error("Get Poll Public Config Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}


const UpdatePollSettingsSchema = z.object({
    guildId: z.string().min(1).max(100),
    pollsNotifyChannelId: z.string().min(1).max(100).nullable(),
}).strict();

export async function updatePollSettings(
    guildId: string,
    rawData: unknown
): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const validation = UpdatePollSettingsSchema.safeParse({
        guildId,
        ...(rawData && typeof rawData === "object" ? rawData : {}),
    });
    if (!validation.success) return { success: false, error: "Données invalides" };
    const data = validation.data;

    const rateLimitResult = await rateLimit(`poll:settings:${session.user.id}:${data.guildId}`, 10, 60_000);
    if (!rateLimitResult.success) {
        return { success: false, error: "Trop de modifications, réessaie dans une minute." };
    }

    const { requireGuildConfigAccess } = await import("@/server/guards");
    const guard = await requireGuildConfigAccess(data.guildId, "Mise à jour des paramètres de Sondage");
    if (!guard.isAuthorized) return { success: false, error: guard.error };

    try {
        // SECURITY: Validate channel (if provided)
        if (data.pollsNotifyChannelId) {
            const { validateChannelBelongsToGuild } = await import("@/server/discord");
            const isValidChannel = await validateChannelBelongsToGuild(data.pollsNotifyChannelId, data.guildId);
            if (!isValidChannel) {
                return { success: false, error: "Ce salon n'appartient pas à votre serveur Discord" };
            }
        }

        await (db as any).guildConfig.update({
            where: { discordGuildId: data.guildId },
            data: {
                pollsNotifyChannelId: data.pollsNotifyChannelId
            }
        });

        revalidatePath(`/dashboard/${data.guildId}/admin/settings`);
        return { success: true };
    } catch (error) {
        logger.error("Update Poll Settings Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}

// --- Zod Schemas ---

const CreatePollSchema = z.object({
    guildId: z.string().min(1),
    title: z.string().min(POLL_TITLE_MIN_LENGTH, `Titre trop court (min ${POLL_TITLE_MIN_LENGTH} caractères)`).max(POLL_TITLE_MAX_LENGTH, `Titre trop long (max ${POLL_TITLE_MAX_LENGTH} caractères)`),
    description: z.string().min(POLL_DESCRIPTION_MIN_LENGTH, `La description est obligatoire (min ${POLL_DESCRIPTION_MIN_LENGTH} caractères)`).max(POLL_DESCRIPTION_MAX_LENGTH, `Description trop longue (max ${POLL_DESCRIPTION_MAX_LENGTH} caractères)`),
    category: z.enum(["SUGGESTION", "AMELIORATION", "EVENT", "MISSION", "AUTRE"]),
    options: z.array(z.object({
        label: z.string().min(1).max(POLL_OPTION_LABEL_MAX_LENGTH),
        emoji: z.string().max(10).optional(),
    })).min(POLL_OPTION_MIN_COUNT).max(POLL_OPTION_MAX_COUNT), // 10 options max : au-delà, Discord n'a plus de place pour les boutons
    allowMultipleVotes: z.boolean().default(false),
    expiresAt: z.string().datetime().optional().nullable(),
    // Discord publish config
    publishToDiscord: z.boolean().default(false),
    discordChannelId: z.string().optional(),
    mentionEveryone: z.boolean().default(false),
    mentionRoleId: z.string().optional(),
    // Multi-role pings (CSV stocké dans mentionRoleId côté BDD, pattern DJ/songes)
    mentionRoleIds: z.array(z.string()).max(10).default([]),
    externalUrl: z.string().url().optional().nullable().or(z.literal("")),
}).strict();

const UpdatePollSchema = z.object({
    pollId: z.string().min(1).max(100),
    guildId: z.string().min(1).max(100),
    title: z.string().min(POLL_TITLE_MIN_LENGTH).max(POLL_TITLE_MAX_LENGTH).optional(),
    description: z.string().min(POLL_DESCRIPTION_MIN_LENGTH).max(POLL_DESCRIPTION_MAX_LENGTH).optional().nullable(),
    category: z.enum(["SUGGESTION", "AMELIORATION", "EVENT", "MISSION", "AUTRE"]).optional(),
    allowMultipleVotes: z.boolean().optional(),
    expiresAt: z.string().datetime().optional().nullable(),
    externalUrl: z.string().url().max(500).optional().nullable().or(z.literal("")),
    // Champs éditables envoyés par la modale `poll-creator.tsx` (alignés sur la création).
    options: z.array(z.object({
        label: z.string().min(1).max(POLL_OPTION_LABEL_MAX_LENGTH),
        emoji: z.string().max(10).optional(),
    })).min(POLL_OPTION_MIN_COUNT).max(POLL_OPTION_MAX_COUNT).optional(),
    publishToDiscord: z.boolean().optional(),
    discordChannelId: z.string().max(100).optional(),
    mentionEveryone: z.boolean().optional(),
    mentionRoleId: z.string().max(100).optional(),
    mentionRoleIds: z.array(z.string().max(100)).max(10).optional(),
}).strict();

const ClosePollSchema = z.object({
    discordGuildId: z.string().min(1).max(100),
    pollId: z.string().min(1).max(100),
    outcome: z.string().max(500).optional().nullable(),
    shouldNotifyDiscord: z.boolean().default(true),
}).strict();

const PublishPollEmbedSchema = z.object({
    discordGuildId: z.string().min(1).max(100),
    pollId: z.string().min(1).max(100),
    channelId: z.string().min(1).max(100),
    mentionEveryone: z.boolean().default(false),
    mentionRoleId: z.string().max(500).optional(),
}).strict();

const CastVoteSchema = z.object({
    discordGuildId: z.string().min(1).max(100),
    optionId: z.string().min(1).max(100),
}).strict();

/**
 * Accès au module Sondages : membre ACTIF + `canViewPolls` (permission
 * `community:access` + module `polls`) + module explicitement actif pour les
 * non-superadmins (fail-closed si la lecture du module échoue).
 */
async function hasPollModuleAccess(
    discordGuildId: string,
    ctx: { isMember?: boolean; canViewPolls?: boolean; isSuperAdmin?: boolean }
): Promise<{ allowed: boolean; error?: string }> {
    if (!ctx.isMember || !ctx.canViewPolls) return { allowed: false, error: "Accès refusé" };
    if (ctx.isSuperAdmin) return { allowed: true };
    const { isModuleEnabled } = await import("@/server/actions/module-actions");
    const enabled = await isModuleEnabled(discordGuildId, "polls").catch(() => false);
    if (!enabled) return { allowed: false, error: "Le module Sondages est désactivé sur cette guilde." };
    return { allowed: true };
}

// --- Category Config ---
// `POLL_CATEGORY_CONFIG` (et `PollCategory`) vivent dans `@/server/polls/publish`
// depuis le module « Sondages programmés » : la même palette alimente l'embed
// publié par une action et celui publié automatiquement par le cron.

// --- Helpers ---

async function canCreatePoll(guildId: string, userId: string): Promise<boolean> {
    const session = await auth();
    if (!session?.user?.id || session.user.id !== userId) return false;

    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return false;
    if (ctx.isAdmin || ctx.isSuperAdmin) return true;

    // Check SigilOS custom roles — le profil est celui de `userId` dans CETTE guilde.
    const activeGrants = await db.sigilRoleGrant.findMany({
        where: {
            profile: {
                userId,
                guild: { discordGuildId: guildId },
            },
            role: { slug: "poll-creator" },
            revokedAt: null,
            OR: [
                { expiresAt: null },
                { expiresAt: { gt: new Date() } },
            ],
        },
    });
    return activeGrants.length > 0;
}

// Alias for UI/internal use
export async function checkUserHasPollRole(guildId: string, userId: string): Promise<boolean> {
    return canCreatePoll(guildId, userId);
}

/**
 * Checks if a user has created a poll in the same category in the last 7 days.
 * Admins are exempt.
 */
async function checkPollCooldown(guildId: string, profileId: string, category: PollCategory): Promise<{ onCooldown: boolean; resetAt?: Date }> {
    const ctx = await getUserContext(guildId);
    if (ctx.isAdmin || ctx.isSuperAdmin) return { onCooldown: false };

    const lastPoll = await db.poll.findFirst({
        where: {
            creatorId: profileId,
            category,
            // 🔒 Cloisonnement : le cooldown ne compte que les sondages de cette guilde.
            guild: { discordGuildId: guildId },
            createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
        },
        orderBy: { createdAt: "desc" }
    });

    if (lastPoll) {
        const resetAt = new Date(lastPoll.createdAt.getTime() + 7 * 24 * 60 * 60 * 1000);
        return { onCooldown: true, resetAt };
    }

    return { onCooldown: false };
}


async function lazyClosePollsForGuild(guildConfigId: string): Promise<void> {
    try {
        const now = new Date();
        // On lit les embeds AVANT la fermeture : sans ces deux ids, l'embed de vote
        // resterait cliquable après la clôture (même trou que le vote tardif, cf. `processPollVote`).
        const targets = await db.poll.findMany({
            where: {
                guildId: guildConfigId,
                status: "ACTIVE",
                OR: [
                    { expiresAt: { lt: now } },
                    { expiresAt: null, createdAt: { lt: new Date(Date.now() - MAX_POLL_DURATION_MS) } },
                ],
            },
            select: { id: true, discordChannelId: true, discordMessageId: true },
        });
        if (targets.length === 0) return;

        // Garde d'état dans le WHERE : un sondage repassé ACTIVE entre-temps n'est pas fermé.
        await db.poll.updateMany({
            where: { id: { in: targets.map((t) => t.id) }, status: "ACTIVE" },
            data: {
                status: "CLOSED",
                closedAt: now,
            },
        });

        // L'embed de vote ne survit pas à la clôture (règle unique des 3 chemins de fermeture).
        for (const target of targets) {
            if (target.discordChannelId && target.discordMessageId) {
                await deleteChannelMessage(target.discordChannelId, target.discordMessageId).catch(() => null);
            }
        }
    } catch (e) {
        logger.error("[Polls] Lazy close error", { error: e });
    }
}

// --- Actions ---

export async function getPolls(
    discordGuildId: string,
    filters?: { status?: PollStatus; statuses?: PollStatus[]; category?: PollCategory }
): Promise<ActionResponse> {
    const session = await auth();
    const guard = await checkGuildPermission(session, discordGuildId, PERMISSIONS.COMMUNITY_ACCESS);
    if (!guard.allowed) return { success: false, error: guard.error };

    const ctx = await getUserContext(discordGuildId);
    const access = await hasPollModuleAccess(discordGuildId, ctx);
    if (!access.allowed) return { success: false, error: access.error };

    try {
        const internalGuildId = await getInternalGuildId(discordGuildId);
        if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

        // Lazy close expired polls
        await lazyClosePollsForGuild(internalGuildId);

        const where: Record<string, unknown> = { guildId: internalGuildId };
        if (filters?.status && POLL_STATUSES.includes(filters.status)) where.status = filters.status;
        if (filters?.statuses?.length) {
            const statuses = filters.statuses.filter((status) => POLL_STATUSES.includes(status));
            if (statuses.length > 0) where.status = { in: statuses };
        }
        if (filters?.category) where.category = filters.category;

        const polls = await db.poll.findMany({
            where,
            take: POLLS_LIST_LIMIT,
            include: {
                options: {
                    include: {
                        _count: { select: { votes: true } },
                    },
                    orderBy: { order: "asc" },
                },
                _count: { select: { options: true } },
            },
            orderBy: { createdAt: "desc" },
        });

        // `PollList` s'appuie sur `totalVotes` pour le compteur global et le tri
        // « Plus votés » : on le calcule depuis les compteurs d'options déjà lus.
        const pollsWithTotalVotes = polls.map((poll: any) => ({
            ...poll,
            totalVotes: (poll.options ?? []).reduce(
                (sum: number, option: any) => sum + (option._count?.votes ?? 0),
                0
            ),
        }));

        return { success: true, data: JSON.parse(JSON.stringify(pollsWithTotalVotes, (_, v) => typeof v === 'bigint' ? v.toString() : v)) };
    } catch (error) {
        logger.error("[Polls] getPolls error", { error, discordGuildId });
        return { success: false, error: "Failed to fetch polls" };
    }
}

/**
 * Compteur léger pour « Aujourd'hui » : un sondage actif s'affiche sans charger
 * les options, les votes ni tous les sondages. Même garde que `getPolls` ; la
 * clôture paresseuse est conservée pour ne pas compter un sondage expiré.
 */
export async function getActivePollsCount(discordGuildId: string): Promise<ActionResponse<number>> {
    const session = await auth();
    const guard = await checkGuildPermission(session, discordGuildId, PERMISSIONS.COMMUNITY_ACCESS);
    if (!guard.allowed) return { success: false, error: guard.error };
    const ctx = await getUserContext(discordGuildId);
    if (!ctx.isMember || !ctx.canViewPolls) return { success: false, error: "Accès refusé" };

    try {
        const internalGuildId = await getInternalGuildId(discordGuildId);
        if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

        await lazyClosePollsForGuild(internalGuildId);

        const count = await db.poll.count({
            where: { guildId: internalGuildId, status: "ACTIVE" },
        });

        return { success: true, data: count };
    } catch (error) {
        logger.error("[Polls] getActivePollsCount error", { error, discordGuildId });
        return { success: false, error: "Failed to fetch active polls count" };
    }
}

export async function getPoll(
    discordGuildId: string,
    pollId: string
): Promise<ActionResponse> {
    const session = await auth();
    const guard = await checkGuildPermission(session, discordGuildId, PERMISSIONS.COMMUNITY_ACCESS);
    if (!guard.allowed) return { success: false, error: guard.error };
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    const ctx = await getUserContext(discordGuildId);
    const access = await hasPollModuleAccess(discordGuildId, ctx);
    if (!access.allowed) return { success: false, error: access.error };

    try {
        const guildConfig = await db.guildConfig.findUniqueOrThrow({
            where: { discordGuildId },
        });

        const poll = await (db as any).poll.findUnique({
            where: { id: pollId },
            include: {
                options: {
                    include: {
                        votes: {
                            orderBy: { createdAt: "asc" },
                            take: POLL_OPTION_VOTES_LIMIT,
                            include: {
                                voter: {
                                    select: {
                                        id: true,
                                        pseudoDofus: true,
                                        discordNickname: true,
                                        userId: true,
                                        user: { select: { image: true, name: true } },
                                    },
                                },
                            },
                        },
                        _count: { select: { votes: true } },
                    },
                    orderBy: { order: "asc" },
                },
            },
        });

        if (!poll) return { success: false, error: "Poll not found" };
        if (poll.guildId !== guildConfig.id) return { success: false, error: "Access denied" };

        // Get user profile to check their votes
        const profile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } },
        });

        const userVotedOptionIds = profile
            ? poll.options
                .filter((o: any) => o.votes.some((v: any) => v.voterId === profile.id))
                .map((o: any) => o.id)
            : [];

        // Onglet « N'ont pas voté » : membres ACTIFS de la guilde privés des votants (règle pure
        // `computeNonVoters`). Une seule requête de votants, `distinct` sur le profil : en choix
        // multiple un votant laisse plusieurs lignes, qui ne doivent pas devenir « plusieurs votants ».
        // 🔒 Cloisonnement : les membres sont lus avec `poll.guildId` (le sondage a déjà été vérifié
        //    comme appartenant à la guilde plus haut) — jamais un identifiant venu du client.
        // 🔒 Jamais sur un sondage anonyme : la liste des non-votants révélerait les votants par
        //    complément, alors que leurs identités sont masquées partout ailleurs dans ce cas.
        let nonVoters: PollMember[] = [];
        let voterCount = 0;
        let memberCount = 0;
        if (!poll.isAnonymous) {
            const [votes, members] = await Promise.all([
                db.pollVote.findMany({
                    where: { option: { pollId } },
                    select: { voterId: true },
                    distinct: ["voterId"],
                    take: POLL_VOTERS_LIMIT,
                }),
                db.userProfile.findMany({
                    where: { guildId: poll.guildId, status: "ACTIVE" },
                    select: {
                        id: true,
                        pseudoDofus: true,
                        discordNickname: true,
                        user: { select: { name: true, image: true } },
                    },
                    take: POLL_ACTIVE_MEMBERS_LIMIT,
                }),
            ]);

            const voterProfileIds = votes.map((vote) => vote.voterId);
            voterCount = new Set(voterProfileIds).size;
            memberCount = members.length;
            nonVoters = computeNonVoters(
                members.map((member) => ({
                    id: member.id,
                    pseudoDofus: member.pseudoDofus,
                    discordNickname: member.discordNickname,
                    userName: member.user?.name ?? null,
                    image: member.user?.image ?? null,
                })),
                voterProfileIds
            );
        }

        // If anonymous, strip voter info
        const sanitizedPoll = {
            ...poll,
            options: poll.options.map((o: any) => ({
                ...o,
                votes: poll.isAnonymous
                    ? []
                    : o.votes.map((v: any) => ({
                        id: v.id,
                        voterId: v.voterId,
                        voterName: v.voter.pseudoDofus || v.voter.discordNickname || v.voter.user?.name || "Membre",
                        voterImage: v.voter.user?.image || null,
                        createdAt: v.createdAt,
                    })),
                voteCount: o._count.votes,
            })),
            userVotedOptionIds,
            totalVotes: poll.options.reduce((sum: number, o: any) => sum + o._count.votes, 0),
            nonVoters,
            voterCount,
            memberCount,
        };

        return { success: true, data: JSON.parse(JSON.stringify(sanitizedPoll, (_, v) => typeof v === 'bigint' ? v.toString() : v)) };
    } catch (error) {
        logger.error("[Polls] getPoll error", { error, pollId });
        return { success: false, error: "Failed to fetch poll" };
    }
}

export async function createPoll(
    rawData: z.infer<typeof CreatePollSchema>
): Promise<ActionResponse<{ pollId: string }>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const validation = CreatePollSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides: " + validation.error.message };
    const data = validation.data;

    const canCreate = await canCreatePoll(data.guildId, session.user.id);
    if (!canCreate) return { success: false, error: "Vous n'avez pas la permission de créer des sondages." };

    // #55 — rate-limit création de sondages (spam anti-discord).
    const rateLimitResult = await rateLimit(`poll:create:${session.user.id}`, 5, 60_000);
    if (!rateLimitResult.success) {
        return { success: false, error: "Trop de sondages créés, réessaie dans une minute." };
    }

    try {
        const guildConfig = await db.guildConfig.findUniqueOrThrow({
            where: { discordGuildId: data.guildId },
        });

        const profile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } },
        });
        if (!profile) return { success: false, error: "Profil introuvable" };

        // Check cooldown
        const cooldown = await checkPollCooldown(data.guildId, profile.id, data.category as PollCategory);
        if (cooldown.onCooldown) {
            return {
                success: false,
                error: `Limite atteinte : 1 sondage par catégorie par semaine. Disponible le ${cooldown.resetAt?.toLocaleDateString("fr-FR")}`
            };
        }

        const ctx = await getUserContext(data.guildId);
        const creatorName = ctx.name || "Membre";
        const isAdmin = ctx.isAdmin || ctx.isSuperAdmin;

        // 🔒 SECURITY: Enforce channel restriction for non-admins.
        // Members can only publish to the admin-configured channel.
        const adminChannelId = (guildConfig as any).pollsNotifyChannelId as string | null;
        if (data.publishToDiscord && data.discordChannelId && !isAdmin) {
            if (data.discordChannelId !== adminChannelId) {
                logger.error(`[Security] Non-admin tried to publish poll to unauthorized channel. User: ${session.user.id}, channel: ${data.discordChannelId}`);
                return { success: false, error: "Salon non autorisé. Seul l'admin peut choisir un autre salon." };
            }
        }

        // 🔒 SECURITY: Only admins can use @everyone or @here.
        let safeMentionEveryone = data.mentionEveryone;
        if (safeMentionEveryone && !isAdmin) {
            logger.error(`[Security] Non-admin tried to mention @everyone in poll. User: ${session.user.id}`);
            safeMentionEveryone = false;
        }

        // 🔒 SECURITY: Whitelist des rôles de ping appliquée de façon IDENTIQUE
        // aux admins et aux membres (fail-closed, pattern DJ/songes). Chaque rôle
        // doit appartenir à pollsPingRoleIds configuré par l'admin.
        const allowedRoleIds: string[] = (guildConfig as any).pollsPingRoleIds || [];
        const combinedRoleIds = [
            ...(data.mentionRoleIds || []),
            ...(data.mentionRoleId ? [data.mentionRoleId] : []),
        ];
        const uniqueRoleIds = [...new Set(combinedRoleIds)];
        const invalidRoles = uniqueRoleIds.filter((id) => !allowedRoleIds.includes(id));
        if (invalidRoles.length > 0) {
            logger.error(`[Security] Ping de rôle(s) non whitelisté(s) ${invalidRoles.join(", ")}. User: ${session.user.id}`);
        }
        const safeMentionRoleIds = uniqueRoleIds.filter((id) => allowedRoleIds.includes(id));
        // Stocké CSV pour supporter plusieurs rôles (pattern DJ/songes)
        const safeMentionRoleId = safeMentionRoleIds.length > 0 ? safeMentionRoleIds.join(",") : null;

        // Create poll + options in transaction
        const poll = await db.$transaction(async (tx) => {
            // Durée max 30 jours ; « sans date » (null) = fermé par le cron après 30 jours.
            const finalExpiresAt = data.expiresAt
                ? new Date(Math.min(new Date(data.expiresAt).getTime(), Date.now() + MAX_POLL_DURATION_MS))
                : null;

            const newPoll = await tx.poll.create({
                data: {
                    guildId: guildConfig.id,
                    title: sanitizeName(data.title, 200) || data.title,
                    description: sanitizeHtml(data.description || null, 2000) || null,
                    category: data.category as PollCategory,
                    status: "ACTIVE",
                    creatorId: profile.id,
                    creatorName,
                    allowMultipleVotes: data.allowMultipleVotes,
                    // ⛔ Anonymat RETIRÉ (14/10/2026, demande du propriétaire) :
                    // aucune entrée client n'est acceptée (les schémas Zod ne portent
                    // plus le champ, et ils sont `.strict()`), et le serveur écrit
                    // `false` — la colonne ne sert plus qu'à lire d'anciens sondages.
                    isAnonymous: false,
                    expiresAt: finalExpiresAt,
                    mentionEveryone: safeMentionEveryone,
                    mentionRoleId: safeMentionRoleId || null,
                    externalUrl: data.externalUrl || null,
                },
            });

            // Create options
            await tx.pollOption.createMany({
                data: data.options.map((opt, index) => ({
                    pollId: newPoll.id,
                    label: sanitizeName(opt.label, 200) || opt.label,
                    emoji: opt.emoji || null,
                    order: index,
                })),
            });

            return newPoll;
        });

        // Publish to Discord if requested
        const channelToUse = data.discordChannelId || adminChannelId;
        // #102 — le « rôle à mentionner par défaut » est supprimé : seuls les rôles
        // explicitement choisis (et whitelistés) sont mentionnés à la publication.
        const roleToUse = safeMentionEveryone ? undefined : (safeMentionRoleId || undefined);

        if (data.publishToDiscord && !channelToUse) {
            return {
                success: true,
                data: { pollId: poll.id },
                error: "Sondage créé, mais impossible de publier sur Discord : le salon n'est pas configuré dans les paramètres."
            };
        }

        if (data.publishToDiscord && channelToUse) {
            await publishPollToDiscord(
                data.guildId,
                poll.id,
                channelToUse,
                safeMentionEveryone,
                roleToUse || undefined
            );
        }

        // Audit log
        await createAuditLog({
            guildId: data.guildId,
            actorUserId: session.user.id,
            actorName: creatorName,
            action: "POLL_CREATED",
            targetType: "POLL",
            targetId: poll.id,
            metadata: { title: data.title, category: data.category, optionsCount: data.options.length },
        });

        revalidatePath(`/dashboard/${data.guildId}/sondages`);
        return { success: true, data: { pollId: poll.id } };
    } catch (error) {
        logger.error("[Polls] createPoll error", { error, guildId: data.guildId });
        return { success: false, error: "Erreur lors de la création du sondage" };
    }
}

export async function updatePoll(rawData: unknown): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const validation = UpdatePollSchema.safeParse(rawData);
    if (!validation.success) return { success: false, error: "Données invalides" };
    const data = validation.data;

    const rateLimitResult = await rateLimit(`poll:update:${session.user.id}:${data.guildId}`, 10, 60_000);
    if (!rateLimitResult.success) {
        return { success: false, error: "Trop de modifications, réessaie dans une minute." };
    }

    try {
        const guildConfig = await db.guildConfig.findUniqueOrThrow({
            where: { discordGuildId: data.guildId },
        });

        const poll = await (db.poll as any).findUnique({
            where: { id: data.pollId },
            include: { options: true }
        });

        if (!poll) return { success: false, error: "Sondage introuvable" };
        
        // 🔒 SECURITY: Multi-tenant isolation check
        if (poll.guildId !== guildConfig.id) {
            logger.error(`[Security] Cross-guild poll update attempt! User ${session.user.id} tried to update poll ${poll.id} from Guild ${guildConfig.id} but poll belongs to ${poll.guildId}`);
            return { success: false, error: "Accès refusé" };
        }

        const ctx = await getUserContext(data.guildId);
        const profile = await db.userProfile.findUnique({
            where: { userId_guildId: { userId: session.user.id, guildId: guildConfig.id } },
        });

        if (!profile) return { success: false, error: "Profil introuvable" };

        const isAdmin = ctx.isAdmin || ctx.isSuperAdmin;

        // Permission check: Admin or Creator WITH active Micro
        const isCreator = poll.creatorId === profile.id;
        const hasMicro = await checkUserHasPollRole(data.guildId, session.user.id);

        if (!isAdmin) {
            if (!isCreator || !hasMicro) {
                return { success: false, error: "Vous devez avoir le micro pour modifier votre sondage." };
            }
        }

        // Only allow editing if the poll is active
        if (poll.status !== "ACTIVE") {
            return { success: false, error: "Impossible de modifier un sondage fermé ou annulé." };
        }

        // 🔒 SECURITY: same Discord rules as creation (configured channel for
        // non-admins, @everyone admin-only, ping roles whitelisted). The edit
        // never creates a new embed — an existing embed is refreshed below.
        const adminChannelId = (guildConfig as any).pollsNotifyChannelId as string | null;
        if (data.discordChannelId && !isAdmin && data.discordChannelId !== adminChannelId) {
            logger.error(`[Security] Non-admin tried to update poll with unauthorized channel. User: ${session.user.id}`);
            return { success: false, error: "Salon non autorisé. Seul l'admin peut choisir un autre salon." };
        }

        let safeMentionEveryone: boolean | undefined = undefined;
        if (data.mentionEveryone !== undefined) {
            safeMentionEveryone = data.mentionEveryone;
            if (safeMentionEveryone && !isAdmin) {
                logger.error(`[Security] Non-admin tried to mention @everyone in poll update. User: ${session.user.id}`);
                safeMentionEveryone = false;
            }
        }

        let safeMentionRoleId: string | null | undefined = undefined;
        if (data.mentionRoleIds !== undefined || data.mentionRoleId !== undefined) {
            const allowedRoleIds: string[] = (guildConfig as any).pollsPingRoleIds || [];
            const combinedRoleIds = [
                ...(data.mentionRoleIds || []),
                ...(data.mentionRoleId ? [data.mentionRoleId] : []),
            ];
            const uniqueRoleIds = [...new Set(combinedRoleIds)];
            const invalidRoles = uniqueRoleIds.filter((id) => !allowedRoleIds.includes(id));
            if (invalidRoles.length > 0) {
                logger.error(`[Security] Ping de rôle(s) non whitelisté(s) ${invalidRoles.join(", ")}. User: ${session.user.id}`);
            }
            const safeRoleIds = uniqueRoleIds.filter((id) => allowedRoleIds.includes(id)).slice(0, 10);
            safeMentionRoleId = safeRoleIds.length > 0 ? safeRoleIds.join(",") : null;
        }

        await db.$transaction(async (tx) => {
            await tx.poll.update({
                where: { id: poll.id },
                data: {
                    title: data.title ? (sanitizeName(data.title, 200) || data.title) : undefined,
                    description: data.description !== undefined ? sanitizeHtml(data.description || null, 2000) : undefined,
                    category: data.category as PollCategory,
                    allowMultipleVotes: data.allowMultipleVotes,
                    // Un sondage anonyme d'avant le retrait perd son anonymat dès sa
                    // première modification (aucun champ client ne peut le maintenir).
                    isAnonymous: false,
                    expiresAt: data.expiresAt ? new Date(Math.min(new Date(data.expiresAt).getTime(), Date.now() + MAX_POLL_DURATION_MS)) : data.expiresAt === null ? null : poll.expiresAt,
                    externalUrl: data.externalUrl !== undefined ? (data.externalUrl || null) : undefined,
                    mentionEveryone: safeMentionEveryone,
                    mentionRoleId: safeMentionRoleId,
                }
            });

            // Édition des options : on met à jour par position pour conserver les
            // votes déjà exprimés sur une option dont seul le libellé/emoji change.
            if (data.options) {
                const existingOptions = [...((poll.options as any[]) ?? [])].sort((a, b) => a.order - b.order);
                const keptIds: string[] = [];
                for (let index = 0; index < data.options.length; index++) {
                    const option = data.options[index];
                    const payload = {
                        label: sanitizeName(option.label, 200) || option.label,
                        emoji: option.emoji || null,
                        order: index,
                    };
                    const existing = existingOptions[index];
                    if (existing) {
                        const updated = await tx.pollOption.update({
                            where: { id: existing.id },
                            data: payload,
                            select: { id: true },
                        });
                        keptIds.push(updated?.id ?? existing.id);
                    } else {
                        const created = await tx.pollOption.create({
                            data: { pollId: poll.id, ...payload },
                            select: { id: true },
                        });
                        keptIds.push(created.id);
                    }
                }
                if (keptIds.length < existingOptions.length) {
                    await tx.pollOption.deleteMany({
                        where: { pollId: poll.id, id: { notIn: keptIds } },
                    });
                }
            }
        });

        // Audit log
        await createAuditLog({
            guildId: data.guildId,
            actorUserId: session.user.id,
            actorName: ctx.name || "Membre",
            action: "POLL_UPDATED" as any,
            targetType: "POLL",
            targetId: poll.id,
            metadata: { title: data.title || poll.title },
        });

        // Sync Discord embed if it exists
        if (poll.discordMessageId && poll.discordChannelId) {
            publishPollToDiscord(
                data.guildId,
                poll.id,
                poll.discordChannelId,
                false,
                undefined,
                true // Is update
            ).catch(err => logger.error("[Polls] Failed to sync Discord edit", { error: err }));
        }

        revalidatePath(`/dashboard/${data.guildId}/sondages`);
        revalidatePath(`/dashboard/${data.guildId}/sondages/${poll.id}`);
        return { success: true };
    } catch (error) {
        logger.error("[Polls] updatePoll error", { error });
        return { success: false, error: "Erreur lors de la mise à jour" };
    }
}

export async function castVote(
    discordGuildId: string,
    optionId: string
): Promise<ActionResponse<{ action: "voted" | "removed" }>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const validation = CastVoteSchema.safeParse({ discordGuildId, optionId });
    if (!validation.success) return { success: false, error: "Données invalides" };
    const input = validation.data;

    const guard = await checkGuildPermission(session, input.discordGuildId, PERMISSIONS.COMMUNITY_ACCESS);
    if (!guard.allowed) return { success: false, error: guard.error };

    const ctx = await getUserContext(input.discordGuildId);
    const access = await hasPollModuleAccess(input.discordGuildId, ctx);
    if (!access.allowed) return { success: false, error: access.error };

    try {
        // 🔒 Identité = session uniquement. Le core re-résout le profil ACTIVE en DB
        // et applique le rate-limit unique (`poll:vote:*`).
        return await processPollVoteCore({
            discordGuildId: input.discordGuildId,
            userId: session.user.id,
            optionId: input.optionId,
        });
    } catch (error) {
        logger.error("[Polls] castVote error", { error, optionId: input.optionId });
        return { success: false, error: "Erreur lors du vote" };
    }
}


// --- Filtres de participation (rôle Discord + recherche membre) ---

export interface PollParticipationFilters {
    /** Rôles Discord de la guilde (hiérarchie Discord), pour le sélecteur. */
    roles: { id: string; name: string; color: string | null }[];
    /** `profileId` → identifiants de rôles Discord (fail-soft : `{}` si indisponible). */
    rolesByProfileId: Record<string, string[]>;
}

function toHexColor(color: number | null | undefined): string | null {
    if (!color || color <= 0) return null; // 0 = pas de couleur Discord (rôle neutre)
    return `#${color.toString(16).padStart(6, "0")}`;
}

/**
 * Rôles Discord + appartenance de chaque membre — **lecture seule**, pour filtrer
 * les listes de participation (votants / non-votants) côté dashboard.
 *
 * Pourquoi côté serveur : l'appartenance à un rôle est une donnée Discord, pas
 * une donnée SigilOS. On la lit donc par **un seul** appel mis en cache 10 min
 * (`listGuildMembers`) et on la croise avec les profils de la guilde via les
 * comptes Discord. Aucun rôle n'est déduit, aucune donnée inventée.
 *
 * 🔒 SECURITY : session + membre de la guilde + `canViewPolls` exigés (même
 * garde que la fiche d'un sondage) ; `guildId` résolu côté serveur.
 * 🎯 Seuls les rôles **autorisés à voter** sont renvoyés (`roleCanVote` sur le
 * mapping RBAC) : un rôle sans accès ne peut pas voter, il n'a rien à faire dans
 * le filtre.
 * 🔒 Fail-soft : toute erreur Discord ⇒ `{ roles: [], rolesByProfileId: {} }`
 * (le filtre par rôle disparaît, les listes restent complètes — jamais vides
 * parce qu'on n'a pas pu savoir).
 */
export async function getPollParticipationFilters(guildId: string): Promise<ActionResponse<PollParticipationFilters>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, rolesMapping: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const ctx = await getUserContext(guildId);
        if (!ctx.isMember || !ctx.canViewPolls) return { success: false, error: "Accès refusé" };

        const empty: PollParticipationFilters = { roles: [], rolesByProfileId: {} };

        try {
            const { listGuildMembers, fetchGuildRoles } = await import("@/server/discord");
            const [discordMembers, discordRoles, profiles] = await Promise.all([
                listGuildMembers(guildId, 1000),
                fetchGuildRoles(guildId, { excludeManaged: true }).catch(() => []),
                db.userProfile.findMany({
                    where: { guildId: guildConfig.id, status: "ACTIVE" },
                    select: { id: true, userId: true },
                }),
            ]);

            const accounts = profiles.length > 0
                ? await db.account.findMany({
                    where: { provider: "discord", userId: { in: profiles.map((p) => p.userId) } },
                    select: { userId: true, providerAccountId: true },
                })
                : [];
            const discordIdByUserId = new Map(accounts.map((a) => [a.userId, a.providerAccountId]));
            // Index par identifiant Discord : plus de `find` linéaire par profil (O(N²)).
            const memberByDiscordId = new Map<string, (typeof discordMembers)[number]>();
            for (const member of discordMembers) {
                const discordId = member.user?.id;
                if (discordId) memberByDiscordId.set(discordId, member);
            }

            const rolesByProfileId: Record<string, string[]> = {};
            for (const profile of profiles) {
                const discordId = discordIdByUserId.get(profile.userId);
                if (!discordId) continue;
                const member = memberByDiscordId.get(discordId);
                if (!member) continue;
                // `@everyone` (id = id de la guilde) n'est pas un rôle filtrable : tout le
                // monde l'a, il ne discrimine rien.
                rolesByProfileId[profile.id] = (member.roles ?? []).filter((roleId) => roleId !== guildId);
            }

            // Seuls les rôles dont les membres **peuvent voter** sont proposés
            // (mapping RBAC → `community:access` ou admin) : filtrer par « BOTS »
            // ou par un rôle sans accès ne discrimine rien. RBAC non configuré ⇒
            // liste complète (on n'invente pas une restriction).
            const rolesMapping = (guildConfig.rolesMapping as Record<string, string[]> | null) ?? null;
            const roles = discordRoles
                .filter((role) => roleCanVote(rolesMapping, role.id))
                .slice()
                .sort((a, b) => (b.position ?? 0) - (a.position ?? 0))
                .map((role) => ({ id: role.id, name: role.name, color: toHexColor(role.color) }));

            return { success: true, data: { roles, rolesByProfileId } };
        } catch (error) {
            // Fail-soft volontaire : le filtre par rôle est un confort, jamais une condition
            // d'affichage des résultats.
            logger.warn("[Polls] Filtres de participation indisponibles (Discord) — listes complètes", { error });
            return { success: true, data: empty };
        }
    } catch (error) {
        logger.error("[Polls] getPollParticipationFilters error", { error, guildId });
        return { success: false, error: "Erreur serveur" };
    }
}

export async function closePoll(
    discordGuildId: string,
    pollId: string,
    outcome?: string,
    shouldNotifyDiscord: boolean = true
): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const validation = ClosePollSchema.safeParse({
        discordGuildId,
        pollId,
        outcome: outcome ?? null,
        shouldNotifyDiscord,
    });
    if (!validation.success) return { success: false, error: "Données invalides" };
    const input = validation.data;

    const rateLimitResult = await rateLimit(`poll:close:${session.user.id}:${input.discordGuildId}`, 10, 60_000);
    if (!rateLimitResult.success) {
        return { success: false, error: "Trop de clôtures, réessaie dans une minute." };
    }

    try {
        const guildConfig = await db.guildConfig.findUniqueOrThrow({ where: { discordGuildId: input.discordGuildId } });
        const ctx = await getUserContext(input.discordGuildId);

        const poll = await db.poll.findUnique({
            where: { id: input.pollId },
            include: { options: { include: { _count: { select: { votes: true } } } } }
        });
        if (!poll) return { success: false, error: "Sondage introuvable" };
        if (poll.guildId !== guildConfig.id) return { success: false, error: "Access denied" };

        // Only admin or poll creator can close
        const isAdmin = ctx.isAdmin || ctx.isSuperAdmin;
        const isCreator = ctx.profileId === poll.creatorId;
        if (!isAdmin && !isCreator) return { success: false, error: "Seul l'admin ou le créateur peut fermer ce sondage" };

        // 🔒 Garde d'état atomique : une seule clôture gagne, les notifications et
        // le résultat Discord partent uniquement pour celle-ci.
        const closed = await db.poll.updateMany({
            where: { id: poll.id, guildId: guildConfig.id, status: "ACTIVE" },
            data: {
                status: "CLOSED",
                closedAt: new Date(),
                outcome: input.outcome || null
            },
        });
        if (closed.count === 0) {
            return { success: false, error: "Ce sondage est déjà clôturé." };
        }

        // 1. Send Outcome to Discord if requested
        if (input.shouldNotifyDiscord && input.outcome && poll.discordChannelId) {
            await sendPollOutcomeToDiscord(input.discordGuildId, poll.id, input.outcome);
        }

        // 2. Cleanup original Interactive Embed (or update it)
        if (poll.discordMessageId && poll.discordChannelId) {
            await deleteChannelMessage(poll.discordChannelId, poll.discordMessageId).catch(() => null);
        }

        // 3. Notify participants on Dashboard
        if (input.outcome) {
            await notifyPollParticipants(poll.id, input.outcome);
        }

        await createAuditLog({
            guildId: input.discordGuildId,
            actorUserId: session.user.id,
            actorName: ctx.name || "Admin",
            action: "POLL_CLOSED",
            targetType: "POLL",
            targetId: pollId,
            metadata: { title: poll.title, hasOutcome: !!input.outcome },
        });

        revalidatePath(`/dashboard/${discordGuildId}/sondages`);
        return { success: true };
    } catch (error) {
        logger.error("[Polls] closePoll error", { error, pollId });
        return { success: false, error: "Erreur lors de la fermeture" };
    }
}

/**
 * Résultat d'une clôture **manuelle**. Le rendu vit dans
 * `@/server/polls/publish` (une seule fabrique, partagée avec la clôture
 * automatique d'une série récurrente) : ici, seul le texte de décision est
 * propre à la clôture humaine.
 */
async function sendPollOutcomeToDiscord(
    discordGuildId: string,
    pollId: string,
    outcome: string
) {
    await publishPollResultToDiscord(discordGuildId, pollId, {
        decisionTitle: "Décision Finale",
        decision: outcome,
        footer: "SigilOS • Résultat acté par un admin",
    });
}

async function notifyPollParticipants(pollId: string, outcome: string) {
    const { createNotification } = await import("@/server/notifications/create");
    const poll = await (db as any).poll.findUnique({
        where: { id: pollId },
        select: { title: true, guildId: true, guild: { select: { discordGuildId: true } } }
    });
    if (!poll) return;

    const voters = await (db as any).pollVote.findMany({
        where: { optionId: { in: (await (db as any).pollOption.findMany({ where: { pollId }, select: { id: true } })).map((o: any) => o.id) } },
        select: { voter: { select: { userId: true } } },
        distinct: ["voterId"]
    });

    const appUrl = getAppBaseUrl();
    const link = `${appUrl}/dashboard/${poll.guild.discordGuildId}/sondages/${pollId}`;

    await Promise.all(voters.map((v: any) =>
        createNotification(
            v.voter.userId,
            "SYSTEM_INFO",
            `🏁 Décision prise : ${poll.title}`,
            `L'admin a clôturé le sondage avec la conclusion suivante : "${outcome.length > 60 ? outcome.substring(0, 57) + "..." : outcome}"`,
            link,
            poll.guild.discordGuildId,
            "POLL"
        )
    ));
}

export async function deletePoll(
    discordGuildId: string,
    pollId: string
): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const guard = await checkGuildPermission(session, discordGuildId, PERMISSIONS.SYSTEM_CONFIG);
    if (!guard.allowed) return { success: false, error: guard.error };

    try {
        const guildConfig = await db.guildConfig.findUniqueOrThrow({ where: { discordGuildId } });
        const poll = await (db as any).poll.findUnique({ where: { id: pollId } });
        if (!poll) return { success: false, error: "Sondage introuvable" };
        if (poll.guildId !== guildConfig.id) return { success: false, error: "Access denied" };

        // Cleanup Discord embed
        if (poll.discordMessageId && poll.discordChannelId) {
            await deleteChannelMessage(poll.discordChannelId, poll.discordMessageId);
        }

        await (db as any).poll.delete({ where: { id: pollId } });

        await createAuditLog({
            guildId: discordGuildId,
            actorUserId: session.user.id,
            actorName: (await getUserContext(discordGuildId)).name || "Admin",
            action: "POLL_DELETED",
            targetType: "POLL",
            targetId: pollId,
            metadata: { title: poll.title },
        });

        revalidatePath(`/dashboard/${discordGuildId}/sondages`);
        return { success: true };
    } catch (error) {
        logger.error("[Polls] deletePoll error", { error, pollId });
        return { success: false, error: "Erreur lors de la suppression" };
    }
}

// --- Discord Embed : la fabrique d'embed et les boutons de vote vivent dans
// `@/server/polls/publish` (module « Sondages programmés ») — une seule source.
export async function publishPollEmbed(
    discordGuildId: string,
    pollId: string,
    channelId: string,
    mentionEveryone: boolean = false,
    mentionRoleId?: string
): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const validation = PublishPollEmbedSchema.safeParse({
        discordGuildId,
        pollId,
        channelId,
        mentionEveryone,
        mentionRoleId,
    });
    if (!validation.success) return { success: false, error: "Données invalides" };
    const input = validation.data;

    const rateLimitResult = await rateLimit(`poll:publish:${session.user.id}:${input.discordGuildId}`, 10, 60_000);
    if (!rateLimitResult.success) {
        return { success: false, error: "Trop de publications, réessaie dans une minute." };
    }

    const ctx = await getUserContext(input.discordGuildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return { success: false, error: "Unauthorized" };
    const isAdmin = ctx.isAdmin || ctx.isSuperAdmin;

    try {
        const guildConfig = await db.guildConfig.findUniqueOrThrow({ where: { discordGuildId: input.discordGuildId } });
        const poll = await db.poll.findUnique({ where: { id: input.pollId } });
        if (!poll) return { success: false, error: "Sondage introuvable" };
        if (poll.guildId !== guildConfig.id) return { success: false, error: "Access denied" };

        const isCreator = ctx.profileId === poll.creatorId;
        if (!isAdmin && !isCreator) return { success: false, error: "Permission refusée" };

        // 🔒 Mêmes règles que `createPoll` : salon configuré imposé aux non-admins,
        // salon validé dans CETTE guilde, @everyone admin seulement, rôles whitelistés.
        const adminChannelId = (guildConfig as any).pollsNotifyChannelId as string | null;
        if (!isAdmin && (!adminChannelId || input.channelId !== adminChannelId)) {
            logger.error(`[Security] Non-admin tried to publish poll to unauthorized channel. User: ${session.user.id}`);
            return { success: false, error: "Salon non autorisé. Seul l'admin peut choisir un autre salon." };
        }

        if (input.mentionEveryone && !isAdmin) {
            logger.error(`[Security] Non-admin tried to mention @everyone in poll publish. User: ${session.user.id}`);
            return { success: false, error: "Seul un administrateur peut mentionner @everyone." };
        }

        const { validateChannelBelongsToGuild } = await import("@/server/discord");
        const isValidChannel = await validateChannelBelongsToGuild(input.channelId, input.discordGuildId).catch(() => false);
        if (!isValidChannel) {
            return { success: false, error: "Ce salon n'appartient pas à votre serveur Discord" };
        }

        // Whitelist de ping : le même filtre s'applique aux admins et aux membres.
        const allowedRoleIds: string[] = (guildConfig as any).pollsPingRoleIds || [];
        const requestedRoleIds = String(input.mentionRoleId || "")
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean);
        const uniqueRoleIds = [...new Set(requestedRoleIds)];
        const invalidRoles = uniqueRoleIds.filter((id) => !allowedRoleIds.includes(id));
        if (invalidRoles.length > 0) {
            logger.error(`[Security] Ping de rôle(s) non whitelisté(s) ${invalidRoles.join(", ")}. User: ${session.user.id}`);
        }
        const safeRoleIds = uniqueRoleIds.filter((id) => allowedRoleIds.includes(id)).slice(0, 10);
        const safeMentionRoleId = safeRoleIds.length > 0 ? safeRoleIds.join(",") : undefined;

        await publishPollToDiscord(
            input.discordGuildId,
            input.pollId,
            input.channelId,
            isAdmin ? input.mentionEveryone : false,
            safeMentionRoleId
        );
        revalidatePath(`/dashboard/${input.discordGuildId}/sondages`);
        return { success: true };
    } catch (error) {
        logger.error("[Polls] publishPollEmbed error", { error, pollId: input.pollId });
        return { success: false, error: "Erreur lors de la publication" };
    }
}

// --- SigilOS Role Check (exported for UI) ---

export async function checkCanCreatePoll(discordGuildId: string): Promise<ActionResponse<{ canCreate: boolean }>> {
    const session = await auth();
    if (!session?.user?.id) return { success: true, data: { canCreate: false } };

    const ctx = await getUserContext(discordGuildId);
    // In the PIM system, all active members can potentially create a poll 
    // (after acquiring the role), so we show the button to all members.
    return { success: true, data: { canCreate: ctx.isMember } };
}
export async function getMicroStatus(discordGuildId: string): Promise<ActionResponse<{
    holder: { id: string; name: string; image?: string } | null;
    expiresAt?: string;
    isMicroHolder: boolean;
    isAdmin: boolean;
    isSuperAdmin: boolean;
}>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Unauthorized" };

    try {
        const ctx = await getUserContext(discordGuildId);
        const guildConfig = await db.guildConfig.findUniqueOrThrow({ where: { discordGuildId } });

        const activeGrant = await (db as any).sigilRoleGrant.findFirst({
            where: {
                role: { guildId: guildConfig.id, slug: "poll-creator" },
                revokedAt: null,
                expiresAt: { gt: new Date() }
            },
            include: {
                profile: {
                    include: { user: { select: { image: true, name: true } } }
                }
            },
            // Déterministe : en cas de grants historiques multiples, le plus récent gagne.
            orderBy: [{ grantedAt: "desc" }, { id: "desc" }]
        });

        if (!activeGrant) return { success: true, data: { holder: null, isMicroHolder: false, isAdmin: ctx.isAdmin, isSuperAdmin: ctx.isSuperAdmin } };

        return {
            success: true,
            data: {
                holder: {
                    id: activeGrant.profileId,
                    name: getGameDisplayName(activeGrant.profile),
                    image: activeGrant.profile.user.image || undefined
                },
                expiresAt: activeGrant.expiresAt?.toISOString(),
                isMicroHolder: activeGrant.profile.userId === session.user.id,
                isAdmin: ctx.isAdmin,
                isSuperAdmin: ctx.isSuperAdmin
            }
        };
    } catch (e) {
        return { success: false, error: "Impossible de récupérer le statut du micro" };
    }
}

export async function acquirePollCreatorRole(discordGuildId: string): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const rateLimitResult = await rateLimit(`poll:micro:acquire:${session.user.id}:${discordGuildId}`, 10, 60_000);
    if (!rateLimitResult.success) {
        return { success: false, error: "Trop de demandes de micro, réessaie dans une minute." };
    }

    const ctx = await getUserContext(discordGuildId);
    const profileId = ctx.profileId;
    if (!profileId) return { success: false, error: "Profil introuvable" };

    try {
        const guildConfig = await db.guildConfig.findUniqueOrThrow({ where: { discordGuildId } });

        // 🔒 Acquisition atomique (isolation Serializable) : la vérification du
        // titulaire, le cooldown et l'écriture du grant ne peuvent pas s'entrelacer
        // avec une autre acquisition concurrente.
        const txResult = await db.$transaction(async (tx) => {
            // Ensure role exists (upsert : deux acquisitions simultanées ne créent pas de doublon)
            const role = await tx.sigilRole.upsert({
                where: { guildId_slug: { guildId: guildConfig.id, slug: "poll-creator" } },
                create: {
                    guildId: guildConfig.id,
                    slug: "poll-creator",
                    label: "Créateur de Sondages",
                    description: "Permet de créer des sondages (Micro de Guilde)",
                    permissions: ["polls:create"],
                    color: "#06b6d4"
                },
                update: {},
            });

            // Check for active holder (ordre déterministe)
            const activeGrant = await tx.sigilRoleGrant.findFirst({
                where: {
                    roleId: role.id,
                    revokedAt: null,
                    expiresAt: { gt: new Date() }
                },
                include: { profile: true },
                orderBy: [{ grantedAt: "desc" }, { id: "desc" }],
            });

            // Bypass active holder check only for SuperAdmins (GOD Mode)
            if (!ctx.isSuperAdmin && activeGrant) {
                if (activeGrant.profileId === profileId) {
                    return { ok: false as const, error: "Vous avez déjà le micro" };
                }
                const name = activeGrant.profile.pseudoDofus || activeGrant.profile.discordNickname || "Membre";
                return { ok: false as const, error: `Le micro est déjà pris par ${name}` };
            }

            // --- SECURITY: 24h Cooldown (SuperAdmins bypass this) ---
            if (!ctx.isSuperAdmin) {
                const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
                const recentGrant = await tx.sigilRoleGrant.findFirst({
                    where: {
                        roleId: role.id,
                        profileId,
                        grantedAt: { gt: twentyFourHoursAgo }
                    },
                    orderBy: [{ grantedAt: "desc" }, { id: "desc" }],
                });

                if (recentGrant) {
                    const diff = Date.now() - new Date(recentGrant.grantedAt).getTime();
                    const remainingMs = (24 * 60 * 60 * 1000) - diff;
                    const remainingHours = Math.floor(remainingMs / (1000 * 60 * 60));
                    const remainingMins = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));

                    const timeStr = remainingHours > 0
                        ? `${remainingHours}h ${remainingMins}min`
                        : `${remainingMins}min`;

                    return {
                        ok: false as const,
                        error: `Sécurité : Cooldown de 24h actif. Disponible dans environ ${timeStr}.`
                    };
                }
            }
            // ------------------------------

            // Exclusivity: Revoke any other grants
            await tx.sigilRoleGrant.updateMany({
                where: { roleId: role.id, revokedAt: null },
                data: { revokedAt: new Date() }
            });

            // Grant role for 1 hour
            const expiresAt = new Date();
            expiresAt.setHours(expiresAt.getHours() + 1);

            await tx.sigilRoleGrant.upsert({
                where: {
                    roleId_profileId: {
                        roleId: role.id,
                        profileId
                    }
                },
                create: {
                    roleId: role.id,
                    profileId,
                    grantedBy: profileId,
                    expiresAt,
                    revokedAt: null
                },
                update: {
                    grantedBy: profileId,
                    grantedAt: new Date(),
                    expiresAt,
                    revokedAt: null
                }
            });

            return { ok: true as const, roleId: role.id };
        }, { isolationLevel: "Serializable" });

        if (!txResult.ok) {
            return { success: false, error: txResult.error };
        }

        // Audit Log
        const actorName = ctx.name || "Membre";
        await createAuditLog({
            guildId: discordGuildId,
            actorUserId: session.user.id,
            actorName,
            action: "POLL_CREATOR_ROLE_ACQUIRED",
            targetType: "ROLE",
            targetId: txResult.roleId,
            metadata: {
                roleSlug: "poll-creator",
                duration: "1h",
                reason: "Acquisition du droit de sondage"
            },
        });

        revalidatePath(`/dashboard/${discordGuildId}/sondages`);
        return { success: true };
    } catch (error) {
        logger.error("[Polls] acquirePollCreatorRole error", { error });
        return { success: false, error: "Erreur lors de l'acquisition du rôle" };
    }
}

export async function releasePollCreatorRole(discordGuildId: string): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const rateLimitResult = await rateLimit(`poll:micro:release:${session.user.id}:${discordGuildId}`, 10, 60_000);
    if (!rateLimitResult.success) {
        return { success: false, error: "Trop de demandes, réessaie dans une minute." };
    }

    const ctx = await getUserContext(discordGuildId);
    if (!ctx.profileId) return { success: false, error: "Profil introuvable" };

    try {
        const guildConfig = await db.guildConfig.findUniqueOrThrow({ where: { discordGuildId } });

        // Revoke the active grant for this profile and role
        // We use updateMany to be safe/simple, scoped to this profile.
        const result = await db.sigilRoleGrant.updateMany({
            where: {
                profileId: ctx.profileId,
                role: { guildId: guildConfig.id, slug: "poll-creator" },
                revokedAt: null
            },
            data: { revokedAt: new Date() }
        });

        if (result.count === 0) {
            return { success: false, error: "Vous n'avez pas le micro actuellement." };
        }

        // Audit Log
        await createAuditLog({
            guildId: discordGuildId,
            actorUserId: session.user.id,
            actorName: ctx.name || "Membre",
            action: "POLL_CREATOR_ROLE_RELEASED" as any,
            targetType: "ROLE",
            targetId: "poll-creator",
            metadata: { reason: "Libération manuelle" },
        });

        revalidatePath(`/dashboard/${discordGuildId}/sondages`);
        return { success: true };
    } catch (error) {
        logger.error("[Polls] releasePollCreatorRole error", { error });
        return { success: false, error: "Erreur lors de la libération du micro" };
    }
}

