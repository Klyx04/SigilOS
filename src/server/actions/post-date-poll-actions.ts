"use server";

import { auth } from "@/auth";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { getUserContext } from "@/server/actions/user-actions";
import { createAuditLog } from "@/server/actions/audit-actions";
import {
    POST_DATE_POLL_EDIT_RATE,
    POST_DATE_POLL_VOTE_RATE,
    type PostPollSourceType,
} from "@/lib/polls/post-date-poll";
import {
    applyPostDatePollWinner,
    closePostDatePoll,
    createPostDatePollRecord,
    getPostDatePollManageFlags,
    getPostDatePollSourceState,
    getPostDatePollViewerEligibilities,
    publishPostDatePollsForSource,
    sourceFilter,
    updatePostDatePoll,
    voteOnPostDatePoll,
} from "@/server/polls/post-date-poll-service";
import { DatePollInputSchema } from "@/lib/polls/post-date-poll-input";

type ActionResponse<T = unknown> = { success: boolean; error?: string; data?: T };

const SourceTypeSchema = z.enum(["CALENDAR_EVENT", "DJ_POST", "DREAM_RUN"]);

async function internalGuildIdFor(discordGuildId: string): Promise<string | null> {
    const config = await db.guildConfig.findUnique({
        where: { discordGuildId },
        select: { id: true },
    });
    return config?.id ?? null;
}

async function assertPollInGuild(guildId: string, pollId: string) {
    const internalGuildId = await internalGuildIdFor(guildId);
    if (!internalGuildId) return { ok: false as const, error: "Guilde introuvable." };
    const poll = await (db as any).postDatePoll.findFirst({
        where: { id: pollId, guildId: internalGuildId },
        include: {
            guild: { select: { discordGuildId: true } },
            creator: {
                select: {
                    id: true,
                    userId: true,
                    pseudoDofus: true,
                    discordNickname: true,
                    user: { select: { name: true, image: true } },
                },
            },
            event: {
                select: {
                    id: true,
                    title: true,
                    type: true,
                    creatorId: true,
                    status: true,
                    startDate: true,
                    endDate: true,
                    discordChannelId: true,
                    discordMessageId: true,
                    metadata: true,
                },
            },
            djPost: {
                select: {
                    id: true,
                    profileId: true,
                    status: true,
                    questName: true,
                    dungeonsJson: true,
                    discordChannelId: true,
                    discordMessageId: true,
                    dungeon: { select: { name: true } },
                    profile: { select: { userId: true } },
                },
            },
            dreamRun: {
                select: {
                    id: true,
                    leaderId: true,
                    status: true,
                    difficulty: true,
                    scheduledAt: true,
                    discordChannelId: true,
                    discordMessageId: true,
                },
            },
        },
    });
    if (!poll) return { ok: false as const, error: "Sondage introuvable." };
    return { ok: true as const, internalGuildId, poll };
}

/** Liste des sondages de dates d'un post + état de l'utilisateur pour l'UI. */
export async function getPostDatePollsForSource(
    guildId: string,
    sourceType: PostPollSourceType,
    sourceId: string,
): Promise<
    ActionResponse<{
        polls: Array<{
            id: string;
            dungeonIndex: number | null;
            label: string | null;
            allowMultipleVotes: boolean;
            mentionParticipants: boolean;
            status: string;
            expiresAt: string;
            closedAt: string | null;
            appliedAt: string | null;
            appliedOptionId: string | null;
            totalVotes: number;
            eligible: boolean;
            options: Array<{
                id: string;
                startsAt: string;
                label: string | null;
                votes: Array<{ voterId: string; voterName: string; voterImage: string | null }>;
            }>;
        }>;
        canManage: boolean;
        sourceOpen: boolean;
        viewerProfileId: string | null;
        availableTargets: Array<{ dungeonIndex: number | null; label: string | null }>;
    }>
> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };
    const parsedSource = z
        .object({ sourceType: SourceTypeSchema, sourceId: z.string().min(1).max(64) })
        .safeParse({ sourceType, sourceId });
    if (!parsedSource.success) return { success: false, error: "Source invalide" };
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return { success: false, error: "Accès refusé" };
    const canViewSource =
        sourceType === "CALENDAR_EVENT"
            ? ctx.canViewCalendar
            : sourceType === "DJ_POST"
              ? ctx.canViewFinder
              : ctx.canViewSonges;
    if (!canViewSource) return { success: false, error: "Accès refusé" };
    const internalGuildId = await internalGuildIdFor(guildId);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable." };

    try {
        // Vérifie que la source appartient bien à la guilde.
        const filter = sourceFilter(sourceType, sourceId);
        const sourceExists =
            sourceType === "CALENDAR_EVENT"
                ? await db.guildEvent.count({ where: { id: sourceId, guildId: internalGuildId } })
                : sourceType === "DJ_POST"
                  ? await (db as any).djSearchPost.count({ where: { id: sourceId, guildId: internalGuildId } })
                  : await (db as any).dreamRun.count({
                        where: { id: sourceId, guildId: { in: [internalGuildId, guildId] } },
                    });
        if (!sourceExists) return { success: false, error: "Post introuvable." };

        const rows = await (db as any).postDatePoll.findMany({
            where: { guildId: internalGuildId, ...filter },
            orderBy: [{ dungeonIndex: "asc" }, { createdAt: "asc" }],
            include: {
                // Source incluse pour calculer l'éligibilité depuis les lignes déjà
                // chargées (aucun rechargement complet par sondage).
                guild: { select: { discordGuildId: true } },
                creator: { select: { userId: true } },
                event: {
                    select: {
                        id: true,
                        title: true,
                        type: true,
                        creatorId: true,
                        status: true,
                        startDate: true,
                        endDate: true,
                        discordChannelId: true,
                        discordMessageId: true,
                        metadata: true,
                    },
                },
                djPost: {
                    select: {
                        id: true,
                        profileId: true,
                        status: true,
                        questName: true,
                        dungeonsJson: true,
                        discordChannelId: true,
                        discordMessageId: true,
                        dungeon: { select: { name: true } },
                        profile: { select: { userId: true } },
                    },
                },
                dreamRun: {
                    select: {
                        id: true,
                        leaderId: true,
                        status: true,
                        difficulty: true,
                        scheduledAt: true,
                        discordChannelId: true,
                        discordMessageId: true,
                    },
                },
                options: {
                    orderBy: { order: "asc" },
                    include: {
                        votes: {
                            orderBy: { createdAt: "asc" },
                            select: {
                                voterProfileId: true,
                                voter: {
                                    select: {
                                        pseudoDofus: true,
                                        discordNickname: true,
                                        user: { select: { name: true, image: true } },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        });
        const actor = {
            userId: ctx.id ?? "",
            profileId: ctx.profileId,
            isAdmin: ctx.isAdmin,
            canManageCalendar: ctx.canManageCalendar,
            canManageRaid: ctx.canManageRaid,
            canManageFinder: ctx.canManageFinder,
            canManageSonges: ctx.canManageSonges,
        };
        const sourceState = await getPostDatePollSourceState(
            sourceType,
            sourceId,
            internalGuildId,
            guildId,
            actor,
        );
        if (!sourceState.exists) return { success: false, error: "Post introuvable." };
        if (rows.length === 0) {
            return {
                success: true,
                data: {
                    polls: [],
                    canManage: sourceState.canManage,
                    sourceOpen: sourceState.sourceOpen,
                    viewerProfileId: ctx.profileId ?? null,
                    availableTargets: sourceState.targets,
                },
            };
        }

        const canManage =
            sourceState.canManage ||
            (await getPostDatePollManageFlags(rows[0].id, actor));

        let sourceOpen = sourceState.sourceOpen;
        const eligibilityByPollId = await getPostDatePollViewerEligibilities(rows, ctx.profileId);
        const polls = [];
        for (const row of rows) {
            const eligibility = eligibilityByPollId.get(row.id) ?? {
                eligible: false,
                isCreator: false,
                sourceOpen: sourceState.sourceOpen,
            };
            sourceOpen = eligibility.sourceOpen;
            const options = (row.options ?? []).map((option: any) => ({
                id: option.id,
                startsAt: new Date(option.startsAt).toISOString(),
                label: option.label ?? null,
                votes: (option.votes ?? []).map((vote: any) => ({
                    voterId: vote.voterProfileId,
                    voterName:
                        vote.voter?.pseudoDofus?.trim?.() ||
                        vote.voter?.discordNickname?.trim?.() ||
                        vote.voter?.user?.name?.trim?.() ||
                        "Membre",
                    voterImage: vote.voter?.user?.image ?? null,
                })),
            }));
            const totalVotes = options.reduce((sum: number, o: any) => sum + o.votes.length, 0);
            polls.push({
                id: row.id,
                dungeonIndex: row.dungeonIndex ?? null,
                label: row.label ?? null,
                allowMultipleVotes: Boolean(row.allowMultipleVotes),
                mentionParticipants: Boolean(row.mentionParticipants),
                status: row.status,
                expiresAt: new Date(row.expiresAt).toISOString(),
                closedAt: row.closedAt ? new Date(row.closedAt).toISOString() : null,
                appliedAt: row.appliedAt ? new Date(row.appliedAt).toISOString() : null,
                appliedOptionId: row.appliedOptionId ?? null,
                totalVotes,
                eligible: eligibility.eligible,
                options,
            });
        }

        return {
            success: true,
            data: {
                polls,
                canManage,
                sourceOpen,
                viewerProfileId: ctx.profileId ?? null,
                availableTargets: sourceState.targets,
            },
        };
    } catch (error) {
        logger.error("[PostDatePollAction] getPostDatePollsForSource", { error: String(error) });
        return { success: false, error: "Impossible de charger les sondages du post." };
    }
}

export async function voteOnPostDatePollAction(
    guildId: string,
    pollId: string,
    optionId: string,
): Promise<ActionResponse<{ action: "voted" | "removed" }>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember || !ctx.profileId) {
        return { success: false, error: "Accès refusé" };
    }
    const parsed = z
        .object({ pollId: z.string().min(1).max(64), optionId: z.string().min(1).max(64) })
        .safeParse({ pollId, optionId });
    if (!parsed.success) return { success: false, error: "Données invalides" };

    const limited = await rateLimit(
        `postdatepoll:vote:${session.user.id}:${guildId}`,
        POST_DATE_POLL_VOTE_RATE.max,
        POST_DATE_POLL_VOTE_RATE.windowMs,
    );
    if (!limited.success) return { success: false, error: "Trop de votes, réessaie dans une minute." };

    const guard = await assertPollInGuild(guildId, parsed.data.pollId);
    if (!guard.ok) return { success: false, error: guard.error };

    const result = await voteOnPostDatePoll({
        pollId: parsed.data.pollId,
        optionId: parsed.data.optionId,
        voterProfileId: ctx.profileId,
    });
    if (!result.success) return { success: false, error: result.error || "Erreur lors du vote." };
    revalidatePath(`/dashboard/${guildId}/calendar`);
    revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
    revalidatePath(`/dashboard/${guildId}/songes`);
    return { success: true, data: { action: result.action ?? "voted" } };
}

const CreatePollActionSchema = z
    .object({
        sourceType: SourceTypeSchema,
        sourceId: z.string().min(1).max(64),
        dungeonIndex: z.number().int().min(0).max(4).nullable().optional(),
        datePoll: DatePollInputSchema,
    })
    .strict();

/** Ajout d'un sondage de dates sur un post DÉJÀ créé (créateur/staff du module). */
export async function createPostDatePollAction(
    guildId: string,
    input: z.infer<typeof CreatePollActionSchema>,
): Promise<ActionResponse<{ pollId: string }>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember || !ctx.profileId) {
        return { success: false, error: "Accès refusé" };
    }
    const parsed = CreatePollActionSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || "Données invalides" };
    const { sourceType, sourceId, dungeonIndex, datePoll } = parsed.data;

    const canViewSource =
        sourceType === "CALENDAR_EVENT"
            ? ctx.canViewCalendar
            : sourceType === "DJ_POST"
              ? ctx.canViewFinder
              : ctx.canViewSonges;
    if (!canViewSource) return { success: false, error: "Accès refusé" };

    const limited = await rateLimit(
        `postdatepoll:manage:${session.user.id}:${guildId}`,
        POST_DATE_POLL_EDIT_RATE.max,
        POST_DATE_POLL_EDIT_RATE.windowMs,
    );
    if (!limited.success) return { success: false, error: "Trop de modifications, réessaie dans une minute." };

    const internalGuildId = await internalGuildIdFor(guildId);
    if (!internalGuildId) return { success: false, error: "Guilde introuvable." };

    const state = await getPostDatePollSourceState(sourceType, sourceId, internalGuildId, guildId, {
        userId: ctx.id ?? "",
        profileId: ctx.profileId,
        isAdmin: ctx.isAdmin,
        canManageCalendar: ctx.canManageCalendar,
        canManageRaid: ctx.canManageRaid,
        canManageFinder: ctx.canManageFinder,
        canManageSonges: ctx.canManageSonges,
    });
    if (!state.exists) return { success: false, error: "Post introuvable." };
    if (!state.canManage) {
        return { success: false, error: "Seul le créateur ou le staff du module peut ajouter un sondage à ce post." };
    }
    if (!state.sourceOpen) return { success: false, error: "Ce post est clôturé : impossible d'ajouter un sondage." };

    const requestedDungeon = sourceType === "DJ_POST" ? (dungeonIndex ?? null) : null;
    const target = state.targets.find((t) => t.dungeonIndex === requestedDungeon);
    if (!target) {
        return {
            success: false,
            error:
                sourceType === "DJ_POST" && state.targets.length > 0
                    ? "Choisis un donjon sans sondage actif pour ce post."
                    : "Un sondage de dates est déjà en cours pour ce post.",
        };
    }

    const created = await createPostDatePollRecord({
        guildId: internalGuildId,
        creatorProfileId: ctx.profileId,
        sourceType,
        sourceId,
        dungeonIndex: target.dungeonIndex,
        label: target.label,
        options: datePoll.options,
        allowMultipleVotes: datePoll.allowMultipleVotes,
        mentionParticipants: datePoll.mentionParticipants,
        durationHours: datePoll.durationHours,
    });
    if (!created.ok) return { success: false, error: created.error };

    await createAuditLog({
        guildId,
        actorUserId: session.user.id,
        actorName: ctx.name || "Membre",
        action: "POST_DATE_POLL_CREATED",
        targetType: "POLL",
        targetId: created.pollId,
        metadata: {
            sourceType,
            sourceId,
            dungeonIndex: target.dungeonIndex,
            optionsCount: datePoll.options.length,
            mentionParticipants: datePoll.mentionParticipants,
            addedAfterCreation: true,
        },
    });

    // Post déjà publié sur Discord : le sondage part tout de suite dans son fil/canal.
    await publishPostDatePollsForSource(sourceType, sourceId).catch(() => null);

    revalidatePath(`/dashboard/${guildId}/calendar`);
    revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
    revalidatePath(`/dashboard/${guildId}/songes`);
    return { success: true, data: { pollId: created.pollId } };
}

const UpdatePollActionSchema = z
    .object({
        pollId: z.string().min(1).max(64),
        options: z
            .array(
                z.object({
                    id: z.string().min(1).max(64).optional(),
                    startsAt: z.union([z.date(), z.string().min(1).max(64)]),
                    label: z.string().max(60).nullable().optional(),
                }),
            )
            .min(2)
            .max(6),
        allowMultipleVotes: z.boolean().optional(),
        durationHours: z.number().int().min(1).max(720).nullable().optional(),
    })
    .strict();

export async function updatePostDatePollAction(
    guildId: string,
    input: z.infer<typeof UpdatePollActionSchema>,
): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return { success: false, error: "Accès refusé" };
    const parsed = UpdatePollActionSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || "Données invalides" };

    const limited = await rateLimit(
        `postdatepoll:edit:${session.user.id}:${guildId}`,
        POST_DATE_POLL_EDIT_RATE.max,
        POST_DATE_POLL_EDIT_RATE.windowMs,
    );
    if (!limited.success) return { success: false, error: "Trop de modifications, réessaie dans une minute." };

    const guard = await assertPollInGuild(guildId, parsed.data.pollId);
    if (!guard.ok) return { success: false, error: guard.error };
    const canManage = await getPostDatePollManageFlags(parsed.data.pollId, {
        userId: ctx.id ?? "",
        profileId: ctx.profileId,
        isAdmin: ctx.isAdmin,
        canManageCalendar: ctx.canManageCalendar,
        canManageRaid: ctx.canManageRaid,
        canManageFinder: ctx.canManageFinder,
        canManageSonges: ctx.canManageSonges,
    });
    if (!canManage) return { success: false, error: "Seul le créateur ou le staff du module peut modifier ce sondage." };

    const result = await updatePostDatePoll({
        pollId: parsed.data.pollId,
        options: parsed.data.options as any,
        allowMultipleVotes: parsed.data.allowMultipleVotes,
        durationHours: parsed.data.durationHours,
    });
    if (!result.success) return { success: false, error: result.error };
    await createAuditLog({
        guildId,
        actorUserId: session.user.id,
        actorName: ctx.name || "Membre",
        action: "POST_DATE_POLL_UPDATED",
        targetType: "POLL",
        targetId: parsed.data.pollId,
        metadata: { optionsCount: parsed.data.options.length },
    });
    revalidatePath(`/dashboard/${guildId}/calendar`);
    revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
    revalidatePath(`/dashboard/${guildId}/songes`);
    return { success: true };
}

export async function closePostDatePollAction(guildId: string, pollId: string): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return { success: false, error: "Accès refusé" };
    const parsed = z.string().min(1).max(64).safeParse(pollId);
    if (!parsed.success) return { success: false, error: "Données invalides" };
    const limited = await rateLimit(
        `postdatepoll:manage:${session.user.id}:${guildId}`,
        POST_DATE_POLL_EDIT_RATE.max,
        POST_DATE_POLL_EDIT_RATE.windowMs,
    );
    if (!limited.success) return { success: false, error: "Trop de modifications, réessaie dans une minute." };
    const guard = await assertPollInGuild(guildId, parsed.data);
    if (!guard.ok) return { success: false, error: guard.error };
    const canManage = await getPostDatePollManageFlags(parsed.data, {
        userId: ctx.id ?? "",
        profileId: ctx.profileId,
        isAdmin: ctx.isAdmin,
        canManageCalendar: ctx.canManageCalendar,
        canManageRaid: ctx.canManageRaid,
        canManageFinder: ctx.canManageFinder,
        canManageSonges: ctx.canManageSonges,
    });
    if (!canManage) return { success: false, error: "Seul le créateur ou le staff du module peut clôturer ce sondage." };

    const result = await closePostDatePoll(parsed.data);
    if (!result.success) return { success: false, error: result.error };
    await createAuditLog({
        guildId,
        actorUserId: session.user.id,
        actorName: ctx.name || "Membre",
        action: "POST_DATE_POLL_CLOSED",
        targetType: "POLL",
        targetId: parsed.data,
    });
    revalidatePath(`/dashboard/${guildId}/calendar`);
    revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
    revalidatePath(`/dashboard/${guildId}/songes`);
    return { success: true };
}

export async function applyPostDatePollWinnerAction(
    guildId: string,
    pollId: string,
    optionId: string,
): Promise<ActionResponse> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return { success: false, error: "Accès refusé" };
    const parsed = z
        .object({ pollId: z.string().min(1).max(64), optionId: z.string().min(1).max(64) })
        .safeParse({ pollId, optionId });
    if (!parsed.success) return { success: false, error: "Données invalides" };
    const limited = await rateLimit(
        `postdatepoll:manage:${session.user.id}:${guildId}`,
        POST_DATE_POLL_EDIT_RATE.max,
        POST_DATE_POLL_EDIT_RATE.windowMs,
    );
    if (!limited.success) return { success: false, error: "Trop de modifications, réessaie dans une minute." };
    const guard = await assertPollInGuild(guildId, parsed.data.pollId);
    if (!guard.ok) return { success: false, error: guard.error };
    const canManage = await getPostDatePollManageFlags(parsed.data.pollId, {
        userId: ctx.id ?? "",
        profileId: ctx.profileId,
        isAdmin: ctx.isAdmin,
        canManageCalendar: ctx.canManageCalendar,
        canManageRaid: ctx.canManageRaid,
        canManageFinder: ctx.canManageFinder,
        canManageSonges: ctx.canManageSonges,
    });
    if (!canManage) return { success: false, error: "Seul le créateur ou le staff du module peut appliquer la date." };

    const result = await applyPostDatePollWinner({
        pollId: parsed.data.pollId,
        optionId: parsed.data.optionId,
    });
    if (!result.success) return { success: false, error: result.error };
    if (guard.poll.djPostId) {
        try {
            const { updateDjDiscordEmbed } = await import("@/server/actions/dungeon-finder-actions");
            await updateDjDiscordEmbed(guildId, guard.poll.djPostId).catch(() => null);
        } catch {
            // embedding best-effort : la date du post est déjà enregistrée
        }
        try {
            const { syncDjMirror } = await import("@/server/agenda-mirror-sync");
            await syncDjMirror(guildId, guard.poll.djPostId).catch(() => null);
        } catch {
            // miroir best-effort
        }
    }
    await createAuditLog({
        guildId,
        actorUserId: session.user.id,
        actorName: ctx.name || "Membre",
        action: "POST_DATE_POLL_APPLIED",
        targetType: "POLL",
        targetId: parsed.data.pollId,
        metadata: { optionId: parsed.data.optionId },
    });
    revalidatePath(`/dashboard/${guildId}/calendar`);
    revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
    revalidatePath(`/dashboard/${guildId}/songes`);
    return { success: true };
}

