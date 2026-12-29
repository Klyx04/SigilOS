"use server";
import { logger } from "@/lib/logger";

/**
 * Songes Module - Server Actions
 * CRUD operations for Dream Runs
 */

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/prisma";
import { getUserContext } from "@/server/actions/user-actions";
import { Prisma } from "@prisma/client";
import { buildStandBy, canToggleStandBy, isStandByActive } from "@/lib/group-standby";
import { createNotification } from "@/server/notifications/create";
import { sendChannelMessage } from "@/server/discord";
import { rateLimit } from "@/lib/ratelimit";
import { getDisplayName } from "@/lib/display-name";
import { resolveSongesContributionPoints } from "@/lib/points-config";
import { syncSongesMirror } from "@/server/agenda-mirror-sync";
import { emitGuildActivity } from "@/server/guild-activity-emit";
import { getAppBaseUrl } from "@/lib/utils";
import { getUserAllowedClasses, resolveOwnedClass } from "@/lib/user-character-classes";
import { loadClassProfileByUserId } from "@/server/character-class-profile";
import { isRunOpen, runJoinRefusal } from "@/lib/songes/run-status";
import { resolveSongesClosureRewardProfileIds } from "@/lib/songes/closure-rewards";
import { DatePollInputSchema } from "@/lib/polls/post-date-poll-input";
import { normalizeDatePollOptions } from "@/lib/polls/post-date-poll";
import {
    closePostDatePollsForSource,
    createPostDatePollRecord,
    removePostDatePollVotesForUser,
} from "@/server/polls/post-date-poll-service";

// ============================================
// CONSTANTS & HELPERS
// ============================================

const JOIN_REQUEST_TTL_MS = 24 * 60 * 60 * 1000; // 24 heures

/**
 * Clean up expired join requests (Auto-Reject)
 * Called lazily when data is accessed
 */
async function cleanupExpiredRequests(guildId: string) {
    const expirationThreshold = new Date(Date.now() - JOIN_REQUEST_TTL_MS);

    // Find expired pending requests
    const expiredRequests = await db.dreamJoinRequest.findMany({
        where: {
            run: { guildId },
            status: "PENDING",
            createdAt: { lt: expirationThreshold },
        },
        include: { run: true },
    });

    if (expiredRequests.length === 0) return;

    // Process each expired request
    for (const req of expiredRequests) {
        // 1. Mark as REJECTED
        await db.dreamJoinRequest.update({
            where: { id: req.id },
            data: {
                status: "REJECTED",
                respondedAt: new Date(),
            },
        });

        // 2. Notify the user
        await createNotification(
            req.userId,
            "SYSTEM_INFO",
            "Candidature expirée",
            `Votre candidature pour la run ${req.run.difficulty} a expiré (aucune réponse du leader sous 10 minutes).`,
            `/dashboard/${guildId}/songes`,
            guildId,
            "SONGES"
        );
    }
}

// ============================================
// CONTEXT HELPER
// ============================================

async function getGuildUserContext(guildId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.id || !ctx.isMember) return null;

    return {
        ...ctx,
        userId: ctx.id,
        guildId: guildId, // This is the Discord Guild ID
    };
}

// ============================================
// SCHEMAS
// ============================================

const CreateRunSchema = z.object({
    difficulty: z.enum([
        "REVE_I", "REVE_II", "REVE_III",
        "PARADOXE_I", "PARADOXE_II", "PARADOXE_III", "PARADOXE_IV",
        "CAUCHEMAR_I", "CAUCHEMAR_II", "CAUCHEMAR_III"
    ]),
    objectives: z.array(z.enum([
        "MISSION_GUILDE", "DROP_LEGENDE", "SUCCES_NO_ACHAT", "FUN", "QUETE"
    ])).min(1, "Sélectionnez au moins un objectif"),
    publishToDiscord: z.boolean().optional(),
    epreuveCode: z.string().optional(), // Code épreuve (FONSOCAC, REVERSED, etc.) — null = run standard
    scheduledAt: z.date().optional().nullable(),
    mentionRoleIds: z.array(z.string()).default([]),
    linkedStuffId: z.string().nullable().optional(),
    linkedStuffName: z.string().nullable().optional(),
    linkedStuffThumbnail: z.string().nullable().optional(),
    linkedStuffUrl: z.string().nullable().optional(),
    leaderClass: z.string().optional(),
    /** Membres à inscrire d'office dès la création (profils actifs de la guilde). */
    memberProfileIds: z.array(z.string().min(1).max(64)).max(20).default([]),
    /** Classe choisie par membre pré-inscrit (profileId → classe), validée contre son roster. */
    memberClasses: z
        .record(z.string().max(64), z.string().trim().max(30))
        .refine((map) => Object.keys(map).length <= 20, { message: "Trop de classes de membres" })
        .optional(),
    /** Sondage de dates optionnel créé avec la run. */
    datePoll: DatePollInputSchema.optional().nullable(),
}).refine((data) => {
    if (data.epreuveCode) return true; // Épreuve bypasse la restriction objectifs
    const isParadoxeOrHigher = data.difficulty.startsWith("PARADOXE") || data.difficulty.startsWith("CAUCHEMAR");
    const restrictedObjectives = ["DROP_LEGENDE", "SUCCES_NO_ACHAT"];
    if (!isParadoxeOrHigher) {
        const hasRestricted = data.objectives.some(o => restrictedObjectives.includes(o));
        if (hasRestricted) return false;
    }
    return true;
}, {
    message: "Certains objectifs nécessitent une difficulté Paradoxe ou plus.",
    path: ["objectives"]
});

const AddFloorSchema = z.object({
    runId: z.string(),
    floorNumber: z.number().min(0).max(26), // Allow 0 for reset/entry
    roomType: z.enum(["COMBAT", "FONTAINE", "FAVEUR", "BOSS", "ENTREE"]),
    difficulty: z.number().min(1).max(60).optional(),
    pointsReveGained: z.number().min(0).default(0),
});

const AddBonusSchema = z.object({
    runId: z.string(),
    bonusName: z.string(),
    bonusType: z.string(),
    bonusRarete: z.string(),
    cost: z.number().min(0),
});

const DeleteBonusSchema = z.object({
    runId: z.string(),
    bonusId: z.string(),
});

const SetRoomSchema = z.object({
    runId: z.string(),
    roomNumber: z.number().min(0).max(26),
});

// ============================================
// CREATE RUN
// ============================================

export async function createDreamRun(guildId: string, data: z.infer<typeof CreateRunSchema>) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const validated = CreateRunSchema.safeParse(data);
    if (!validated.success) {
        return { success: false, error: validated.error.issues[0].message };
    }

    const datePoll = validated.data.datePoll ?? null;
    let pollInternalGuildId: string | null = null;
    let pollCreatorProfileId: string | null = null;
    if (datePoll) {
        const check = normalizeDatePollOptions(datePoll.options, new Date());
        if (!check.ok) return { success: false, error: check.error };
        const cfg = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!cfg) return { success: false, error: "Guilde non trouvée" };
        const creatorProfile = await db.userProfile.findFirst({
            where: { userId: ctx.userId, guildId: cfg.id, status: "ACTIVE" },
            select: { id: true },
        });
        if (!creatorProfile) return { success: false, error: "Profil SigilOS actif requis pour créer un sondage de dates." };
        pollInternalGuildId = cfg.id;
        pollCreatorProfileId = creatorProfile.id;
    }

    // Classe du meneur : validée contre SON roster (main + mules), fail-closed. Le menu
    // affichait toutes les classes ; une classe non possédée n'est plus acceptée.
    const ownedLeaderClass = resolveOwnedClass(
        validated.data.leaderClass,
        await loadClassProfileByUserId(ctx.userId, guildId)
    );
    if (!ownedLeaderClass.success) return { success: false, error: ownedLeaderClass.error };

    // RATE LIMIT: 3 créations par 10 minutes
    // 🛠️ Dev bypass : RATE_LIMIT_BYPASS_DISCORD_IDS (IDs Discord séparés par virgule)
    const bypassDiscordIds = (process.env.RATE_LIMIT_BYPASS_DISCORD_IDS ?? "").split(",").map(s => s.trim()).filter(Boolean);
    let isRateLimitBypassed = false;
    if (bypassDiscordIds.length > 0) {
        const account = await db.account.findFirst({
            where: { userId: ctx.userId, provider: "discord" },
            select: { providerAccountId: true },
        });
        isRateLimitBypassed = bypassDiscordIds.includes(account?.providerAccountId ?? "");
    }
    if (!isRateLimitBypassed) {
        const limiter = await rateLimit(`create_dream_run:${ctx.userId}:${guildId}`, 3, 10 * 60 * 1000);
        if (!limiter.success) return { success: false, error: "Trop de runs créées. Veuillez patienter.", resetAt: limiter.reset };
    }

    // Rule: A leader can only have one active run
    const existingRun = await db.dreamRun.findFirst({
        where: {
            guildId: ctx.guildId,
            leaderId: ctx.userId,
            status: { in: ["RECRUITING", "IN_PROGRESS"] },
        },
    });

    if (existingRun) {
        return { success: false, error: "Vous avez déjà une run active" };
    }

    // Membres pré-inscrits : profils actifs de la guilde uniquement, ordre conservé,
    // leader ignoré (il occupe le slot 1).
    const requestedMemberIds = [...new Set(validated.data.memberProfileIds)];
    const memberClasses = validated.data.memberClasses;
    let presetMembers: Array<{ id: string; userId: string; notificationPrefs: unknown; classe: string | null }> = [];
    if (requestedMemberIds.length > 0) {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };
        const rows = await db.userProfile.findMany({
            where: { id: { in: requestedMemberIds }, guildId: guildConfig.id, status: "ACTIVE" },
            select: {
                id: true,
                userId: true,
                pseudoDofus: true,
                classe: true,
                altPseudos: true,
                notificationPrefs: true,
            },
        });
        if (rows.length !== requestedMemberIds.length) {
            return { success: false, error: "Un membre sélectionné est introuvable dans cette guilde." };
        }
        const byId = new Map(rows.map((row) => [row.id, row]));
        const resolvedMembers: typeof presetMembers = [];
        for (const id of requestedMemberIds) {
            const row = byId.get(id);
            if (!row) continue;
            // Classe choisie : validée contre le roster du membre (main + mules), fail-closed.
            const owned = resolveOwnedClass(memberClasses?.[row.id] ?? null, row);
            if (!owned.success) return { success: false, error: owned.error };
            if (row.userId === ctx.userId) continue;
            resolvedMembers.push({
                id: row.id,
                userId: row.userId,
                notificationPrefs: row.notificationPrefs,
                classe: owned.classe,
            });
        }
        presetMembers = resolvedMembers;
    }

    const run = await db.dreamRun.create({
        data: {
            guildId: ctx.guildId,
            leaderId: ctx.userId,
            difficulty: validated.data.difficulty,
            objectives: validated.data.objectives,
            objective: validated.data.objectives[0], // Init legacy field
            epreuveCode: validated.data.epreuveCode ?? null,
            scheduledAt: validated.data.scheduledAt ?? null,
            mentionRoleId: validated.data.mentionRoleIds.length > 0 ? validated.data.mentionRoleIds.join(",") : null,
            status: "IN_PROGRESS",
            currentFloor: 1,
            startedAt: new Date(),
            members: {
                create: {
                    userId: ctx.userId,
                    slot: 1, // Leader takes slot 1
                    linkedStuffId: validated.data.linkedStuffId ?? null,
                    linkedStuffName: validated.data.linkedStuffName ?? null,
                    linkedStuffThumbnail: validated.data.linkedStuffThumbnail ?? null,
                    linkedStuffUrl: validated.data.linkedStuffUrl ?? null,
                },
            },
        },
    });

    if (datePoll && pollInternalGuildId && pollCreatorProfileId) {
        const createdPoll = await createPostDatePollRecord({
            guildId: pollInternalGuildId,
            creatorProfileId: pollCreatorProfileId,
            sourceType: "DREAM_RUN",
            sourceId: run.id,
            options: datePoll.options,
            allowMultipleVotes: datePoll.allowMultipleVotes,
            mentionParticipants: datePoll.mentionParticipants,
            durationHours: datePoll.durationHours,
        });
        if (!createdPoll.ok) {
            await db.dreamRun.delete({ where: { id: run.id } }).catch(() => null);
            return { success: false, error: createdPoll.error };
        }
        const { createAuditLog } = await import("@/server/actions/audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.userId,
            actorName: ctx.name || "Membre",
            action: "POST_DATE_POLL_CREATED",
            targetType: "POLL",
            targetId: createdPoll.pollId,
            metadata: { sourceType: "DREAM_RUN", dreamRunId: run.id, optionsCount: datePoll.options.length },
        }).catch(() => null);
    }

    // Create an ACCEPTED join request for the leader to store their class choice
    if (ownedLeaderClass.classe) {
        await db.dreamJoinRequest.create({
            data: {
                runId: run.id,
                userId: ctx.userId,
                classe: ownedLeaderClass.classe,
                status: "ACCEPTED",
                message: "Meneur de la run",
                linkedStuffId: validated.data.linkedStuffId ?? null,
                linkedStuffName: validated.data.linkedStuffName ?? null,
                linkedStuffThumbnail: validated.data.linkedStuffThumbnail ?? null,
                linkedStuffUrl: validated.data.linkedStuffUrl ?? null,
            }
        });
    }

    // Membres pré-inscrits (création) : slots 2..4 libres, puis file d'attente.
    if (presetMembers.length > 0) {
        const usedSlots = new Set([1]);
        let maxPosition = 0;
        const createdPreset: Array<{ userId: string; waitlisted: boolean }> = [];
        for (const member of presetMembers) {
            const nextSlot = [2, 3, 4].find((slot) => !usedSlots.has(slot));
            if (nextSlot) {
                usedSlots.add(nextSlot);
                await db.dreamRunMember.create({
                    data: { runId: run.id, userId: member.userId, slot: nextSlot },
                });
                createdPreset.push({ userId: member.userId, waitlisted: false });
            } else {
                maxPosition += 1;
                await db.dreamWaitlist.create({
                    data: { runId: run.id, userId: member.userId, position: maxPosition },
                });
                createdPreset.push({ userId: member.userId, waitlisted: true });
            }
            // Comme le meneur, la classe choisie du membre pré-inscrit vit dans sa demande
            // ACCEPTED (source unique lue par l'embed et la carte de run).
            if (member.classe) {
                await db.dreamJoinRequest.create({
                    data: {
                        runId: run.id,
                        userId: member.userId,
                        classe: member.classe,
                        status: "ACCEPTED",
                        message: "Inscrit par l'organisateur",
                    },
                });
            }
        }
        try {
            for (const member of presetMembers) {
                const prefs = (member.notificationPrefs as Record<string, unknown> | null) ?? {};
                if (prefs.songes === false) continue;
                const waitlisted = createdPreset.find((entry) => entry.userId === member.userId)?.waitlisted ?? false;
                await createNotification(
                    member.userId,
                    "SYSTEM_INFO",
                    "Inscription à une run Songes",
                    `Tu as été inscrit${waitlisted ? " en file d'attente" : ""} à une run Songes par l'organisateur.`,
                    `/dashboard/${guildId}/songes`,
                    guildId,
                    "SONGES"
                );
            }
        } catch (notifyError) {
            logger.warn("[Songes] notification des membres pré-inscrits échouée (non bloquant)", {
                error: String(notifyError),
            });
        }
    }

    // Auto-publish to Discord if requested — l'échec n'est jamais MUET : la run existe,
    // mais si rien n'a été posté dans la guilde, on le remonte au client (avertissement).
    let discordWarning: string | undefined;
    if (validated.data.publishToDiscord) {
        const { publishDiscordRun } = await import("@/server/songes-service");
        const published = await publishDiscordRun(ctx.guildId, run.id);
        if (!published.success) {
            discordWarning = published.error ?? "notification Discord non envoyée";
            logger.warn("[Songes] publication Discord impossible", { runId: run.id, error: discordWarning });
        }
    }

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    // Miroir agenda (R1) : best-effort, n'interrompt jamais la création.
    await syncSongesMirror(guildId, run.id);

    return { success: true, runId: run.id, discordWarning };
}

// ============================================
// UPDATE RUN (édition — chantier Songes)
// ============================================

const UpdateRunSchema = z.object({
    difficulty: z.enum([
        "REVE_I", "REVE_II", "REVE_III",
        "PARADOXE_I", "PARADOXE_II", "PARADOXE_III", "PARADOXE_IV",
        "CAUCHEMAR_I", "CAUCHEMAR_II", "CAUCHEMAR_III"
    ]),
    objectives: z.array(z.enum([
        "MISSION_GUILDE", "DROP_LEGENDE", "SUCCES_NO_ACHAT", "FUN", "QUETE"
    ])).min(1, "Sélectionnez au moins un objectif"),
    epreuveCode: z.string().nullable().optional(), // null = run standard
    scheduledAt: z.date().optional().nullable(),
    mentionRoleIds: z.array(z.string()).default([]),
    currentFloor: z.number().min(0).max(26).optional(),
    /** Classe du meneur — `undefined` = ne pas toucher (une run affiche toujours une classe). */
    leaderClass: z.string().max(30).optional(),
}).refine((data) => {
    if (data.epreuveCode) return true; // Épreuve bypasse la restriction objectifs
    const isParadoxeOrHigher = data.difficulty.startsWith("PARADOXE") || data.difficulty.startsWith("CAUCHEMAR");
    const restrictedObjectives = ["DROP_LEGENDE", "SUCCES_NO_ACHAT"];
    if (!isParadoxeOrHigher) {
        const hasRestricted = data.objectives.some(o => restrictedObjectives.includes(o));
        if (hasRestricted) return false;
    }
    return true;
}, {
    message: "Certains objectifs nécessitent une difficulté Paradoxe ou plus.",
    path: ["objectives"]
});

/**
 * Édite une run Songes (difficulté, objectifs, épreuve, date/heure, rôles ping, étage).
 * Sécurité : fail-closed (contexte guilde), guild isolation (la run doit appartenir
 * à la guilde du contexte), seuls le leader ou un admin peuvent modifier, rate-limit,
 * jamais de console.log → logger. Rafraîchit l'embed Discord si la run était publiée.
 */
export async function updateDreamRun(
    guildId: string,
    runId: string,
    data: z.infer<typeof UpdateRunSchema>
): Promise<{ success: boolean; error?: string; resetAt?: number }> {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const validated = UpdateRunSchema.safeParse(data);
    if (!validated.success) {
        return { success: false, error: validated.error.issues[0].message };
    }

    // RATE LIMIT : 10 éditions par 10 minutes (anti-spam)
    const limiter = await rateLimit(`update_dream_run:${ctx.userId}:${guildId}`, 10, 10 * 60 * 1000);
    if (!limiter.success) return { success: false, error: "Trop de modifications. Veuillez patienter.", resetAt: limiter.reset };

    try {
        // ── Guild isolation : la run doit appartenir à la guilde du contexte ──
        const run = await db.dreamRun.findFirst({
            where: { id: runId, guildId: ctx.guildId },
        });
        if (!run) return { success: false, error: "Run non trouvée" };

        // ── Seul le leader ou un admin peut modifier ──
        if (run.leaderId !== ctx.userId && !ctx.isAdmin) {
            return { success: false, error: "Seul le leader ou un administrateur peut modifier cette run" };
        }

        // ── Une run terminée/abandonnée n'est plus modifiable ──
        if (["COMPLETED", "FAILED", "ABANDONED"].includes(run.status)) {
            return { success: false, error: "Impossible de modifier une run terminée ou abandonnée" };
        }

        // Classe du meneur : validée contre le roster du MENEUR (même quand un admin édite).
        // `undefined` = champ non touché ; la run affiche toujours une classe, donc un
        // choix vide est refusé plutôt que d'inventer une valeur.
        let leaderClassValue: string | undefined;
        if (validated.data.leaderClass !== undefined) {
            const owned = resolveOwnedClass(
                validated.data.leaderClass,
                await loadClassProfileByUserId(run.leaderId, ctx.guildId)
            );
            if (!owned.success) return { success: false, error: owned.error };
            if (!owned.classe) {
                return { success: false, error: "Choisis une classe : la run affiche toujours celle du meneur." };
            }
            leaderClassValue = owned.classe;
        }

        await db.dreamRun.update({
            where: { id: runId },
            data: {
                difficulty: validated.data.difficulty,
                objectives: validated.data.objectives,
                objective: validated.data.objectives[0], // legacy field
                epreuveCode: validated.data.epreuveCode ?? null,
                scheduledAt: validated.data.scheduledAt ?? null,
                mentionRoleId: validated.data.mentionRoleIds.length > 0 ? validated.data.mentionRoleIds.join(",") : null,
                ...(validated.data.currentFloor !== undefined && { currentFloor: validated.data.currentFloor }),
            },
        });

        // Classe du meneur : stockée dans SA demande ACCEPTED — la source que lit l'embed
        // (le meneur n'est pas un candidat, il n'a pas de ligne « participant » dédiée).
        if (leaderClassValue !== undefined) {
            const leaderRequest = await db.dreamJoinRequest.findFirst({
                where: { runId, userId: run.leaderId, status: "ACCEPTED" },
                orderBy: { createdAt: "desc" },
                select: { id: true },
            });
            if (leaderRequest) {
                await db.dreamJoinRequest.update({
                    where: { id: leaderRequest.id },
                    data: { classe: leaderClassValue },
                });
            } else if (leaderClassValue) {
                await db.dreamJoinRequest.create({
                    data: {
                        runId,
                        userId: run.leaderId,
                        classe: leaderClassValue,
                        status: "ACCEPTED",
                        message: "Meneur de la run",
                    },
                });
            }
        }

        // Rafraîchir l'embed Discord si la run était publiée (best-effort, non bloquant)
        try {
            const { updateDiscordRunEmbed } = await import("@/server/songes-service");
            await updateDiscordRunEmbed(ctx.guildId, runId);
        } catch (embedErr) {
            logger.warn("[updateDreamRun] refresh embed non bloquant", { error: embedErr });
        }

        revalidatePath(`/dashboard/${ctx.guildId}/songes`);
        // Miroir agenda (R1) : la date a peut-être changé → patch ou sortie.
        await syncSongesMirror(guildId, runId);
        return { success: true };
    } catch (error) {
        logger.error("[updateDreamRun] error:", error);
        return { success: false, error: "Erreur lors de la modification de la run" };
    }
}

/**
 * **Reprise de lead** d'une run Songes (lot B, 30/10/2026) — le leader ou un administrateur
 * désigne un **membre de la run** à sa place.
 *
 * Pourquoi : `updateDreamRun`, `closeDreamRun`, `reopenDreamRun` et `kickMember` étaient
 * **leader-only sans dérogation**. Un leader parti ou banni laissait une run ni clôturable
 * ni réparable. Même patron que `transferRaidLead`.
 *
 * Le nouveau lead garde **sa** place dans l'équipe (le leader occupe le slot 1) : rien n'est
 * supprimé, seul `leaderId` change — le nombre de joueurs reste juste.
 */
export async function transferRunLead(
    guildId: string,
    runId: string,
    targetUserId: string
): Promise<{ success: boolean; error?: string }> {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const limiter = await rateLimit(`transfer_dream_run:${ctx.userId}:${guildId}`, 5, 60_000);
    if (!limiter.success) return { success: false, error: "Trop de transferts. Veuillez patienter." };

    try {
        const run = await db.dreamRun.findFirst({
            where: { id: runId, guildId: ctx.guildId },
            select: { id: true, leaderId: true, status: true },
        });
        if (!run) return { success: false, error: "Run non trouvée" };

        if (!canToggleStandBy({ isCreator: run.leaderId === ctx.userId, isAdmin: Boolean(ctx.isAdmin) })) {
            return { success: false, error: "Seul le leader de la run ou un administrateur peut transférer le lead." };
        }
        if (!["RECRUITING", "IN_PROGRESS"].includes(run.status)) {
            return { success: false, error: "Cette run est terminée : plus de lead à transférer." };
        }
        if (targetUserId === run.leaderId) {
            return { success: false, error: "Cette personne est déjà le leader de la run." };
        }

        // La cible doit être **dans l'équipe** : on ne confie pas la run à un tiers.
        const member = await db.dreamRunMember.findFirst({
            where: { runId, userId: targetUserId },
            select: { id: true },
        });
        if (!member) return { success: false, error: "La cible doit être membre de la run." };

        await db.dreamRun.update({
            where: { id: runId, guildId: ctx.guildId },
            data: { leaderId: targetUserId },
        });

        const { createAuditLog } = await import("@/server/actions/audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.userId,
            actorName: ctx.name || "Membre",
            action: "SONGES_LEAD_TRANSFERRED" as never,
            targetType: "DREAM_RUN" as never,
            targetId: runId,
            metadata: {
                fromLeaderId: run.leaderId,
                toLeaderId: targetUserId,
                byAdmin: Boolean(ctx.isAdmin),
            },
        });

        const { createNotification } = await import("@/server/notifications/create");
        await createNotification(
            targetUserId,
            "SYSTEM_INFO",
            "Tu es désormais leader d'une run Songes",
            `${ctx.name || "Le leader"} t'a transféré le lead de la run.`,
            `/dashboard/${guildId}/songes`,
            guildId,
            "SONGES"
        ).catch(() => { });

        try {
            const { updateDiscordRunEmbed } = await import("@/server/songes-service");
            await updateDiscordRunEmbed(ctx.guildId, runId);
        } catch (embedErr) {
            logger.warn("[transferRunLead] refresh embed non bloquant", { error: embedErr });
        }

        revalidatePath(`/dashboard/${ctx.guildId}/songes`);
        await syncSongesMirror(guildId, runId);
        return { success: true };
    } catch (error) {
        logger.error("[transferRunLead] error:", error);
        return { success: false, error: "Erreur lors du transfert de lead" };
    }
}

/**
 * **Stand-by** d'une run Songes (30/10/2026) — pause posée par le **leader** ou un
 * **administrateur**.
 *
 * Contrat (`@/lib/group-standby`) : suspend le rappel H-1, les relances d'inactivité et la
 * clôture J+21 ; les candidatures restent ouvertes ; `paused` est idempotent.
 */
export async function setDreamRunStandBy(
    guildId: string,
    runId: string,
    paused: boolean,
    reason?: string
): Promise<{ success: boolean; error?: string }> {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const limiter = await rateLimit(`standby_dream_run:${ctx.userId}:${guildId}`, 10, 60_000);
    if (!limiter.success) return { success: false, error: "Trop de changements. Veuillez patienter." };

    try {
        const run = await db.dreamRun.findFirst({
            where: { id: runId, guildId: ctx.guildId },
            select: { id: true, leaderId: true, status: true, standBy: true },
        });
        if (!run) return { success: false, error: "Run non trouvée" };

        if (!canToggleStandBy({ isCreator: run.leaderId === ctx.userId, isAdmin: Boolean(ctx.isAdmin) })) {
            return { success: false, error: "Seul le leader de la run ou un administrateur peut la mettre en stand-by." };
        }
        if (["COMPLETED", "FAILED", "ABANDONED"].includes(run.status)) {
            return { success: false, error: "Impossible de mettre en stand-by une run terminée ou abandonnée" };
        }
        if (isStandByActive(run.standBy) === paused) return { success: true };

        if (paused) {
            // `DreamRun.guildId` porte le **snowflake** Discord, alors que `UserProfile.guildId`
            // porte l'id interne : deux résolutions distinctes, jamais la même valeur.
            const guildConfig = await db.guildConfig.findUnique({
                where: { discordGuildId: guildId },
                select: { id: true },
            });
            const leaderProfile = guildConfig
                ? await db.userProfile.findFirst({
                      where: { userId: run.leaderId, guildId: guildConfig.id },
                      select: { pseudoDofus: true, discordNickname: true },
                  })
                : null;
            const state = buildStandBy({
                at: new Date(),
                userId: ctx.userId,
                name: leaderProfile?.pseudoDofus || leaderProfile?.discordNickname || "un membre",
            });
            if (!state) return { success: false, error: "Impossible d'identifier l'auteur de la pause." };
            await db.dreamRun.update({ where: { id: runId, guildId: ctx.guildId }, data: { standBy: state as never } });
        } else {
            await db.dreamRun.update({ where: { id: runId, guildId: ctx.guildId }, data: { standBy: Prisma.DbNull } });
        }

        const { createAuditLog } = await import("@/server/actions/audit-actions");
        await createAuditLog({
            guildId,
            actorUserId: ctx.userId,
            actorName: ctx.name || "Membre",
            action: "SONGES_RUN_STANDBY" as never,
            targetType: "DREAM_RUN" as never,
            targetId: runId,
            metadata: {
                paused,
                byAdmin: Boolean(ctx.isAdmin),
                reason: (reason ?? "").slice(0, 300) || (paused ? "Mise en stand-by" : "Reprise"),
            },
        });

        try {
            const { updateDiscordRunEmbed } = await import("@/server/songes-service");
            await updateDiscordRunEmbed(ctx.guildId, runId);
        } catch (embedErr) {
            logger.warn("[setDreamRunStandBy] refresh embed non bloquant", { error: embedErr });
        }

        revalidatePath(`/dashboard/${ctx.guildId}/songes`);
        await syncSongesMirror(guildId, runId);
        return { success: true };
    } catch (error) {
        logger.error("[setDreamRunStandBy] error:", error);
        return { success: false, error: "Erreur lors du changement de stand-by" };
    }
}

/**
 * Lightweight public config fetch for Songes (no admin required)
 */
export async function getSongesPublicConfig(guildId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié" };

    try {
        const config = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { songesNotifyChannelId: true },
        });
        return { success: true, data: { songesNotifyChannelId: config?.songesNotifyChannelId || null } };
    } catch (error) {
        return { success: false, error: "Erreur serveur" };
    }
}

// ============================================
// GET RUNS
// ============================================

export async function getDreamRuns(guildId: string, statusFilter?: string[]) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé", runs: [] };

    // Cleanup is now handled by the BullMQ worker (daily job)

    const runs = await db.dreamRun.findMany({
        where: {
            guildId: ctx.guildId,
            ...(statusFilter && { status: { in: statusFilter as ("RECRUITING" | "IN_PROGRESS" | "COMPLETED" | "FAILED" | "ABANDONED")[] } }),
        },
        include: {
            members: {
                orderBy: { slot: "asc" },
            },
            waitlist: {
                orderBy: { position: "asc" },
            },
            joinRequests: {
                where: { status: { in: ["PENDING", "ACCEPTED"] } },
                select: { id: true, userId: true, message: true, classe: true, status: true },
            },
            _count: {
                select: { floors: true, bonuses: true },
            },
        },
        orderBy: { createdAt: "desc" },
        take: 50, // Limit to last 50 runs for performance
    });

    return { success: true, runs };
}

export async function getDreamRunById(guildId: string, runId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé", run: null };

    // Cleanup is now handled by the BullMQ worker (daily job)

    const [run, guildConfig] = await Promise.all([
        db.dreamRun.findFirst({
            where: {
                id: runId,
                guildId: ctx.guildId,
            },
            include: {
                members: {
                    orderBy: { slot: "asc" },
                },
                waitlist: {
                    orderBy: { position: "asc" },
                },
                floors: {
                    orderBy: { floorNumber: "asc" },
                },
                joinRequests: {
                    where: { status: { in: ["PENDING", "ACCEPTED"] } },
                    select: { id: true, userId: true, message: true, classe: true, status: true },
                },
                _count: {
                    select: { floors: true, bonuses: true },
                },
                bonuses: {
                    orderBy: { acquiredAt: "asc" },
                },
            },
        }),
        db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { songesNotifyChannelId: true }
        })
    ]);

    if (!run) {
        return { success: false, error: "Run non trouvée", run: null };
    }

    return { 
        success: true, 
        run, 
        songesNotifyChannelId: guildConfig?.songesNotifyChannelId || null 
    };
}

// ============================================
// JOIN / LEAVE RUN
// ============================================

export async function joinDreamRun(guildId: string, runId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    if (!ctx.canJoinSonges) {
        return { success: false, error: "Non autorisé: permission requise pour rejoindre les Songes" };
    }

    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
        include: { members: true, waitlist: true },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    if (run.status !== "RECRUITING") {
        return { success: false, error: "Cette run n'est plus en recrutement" };
    }

    // Check if already member
    if (run.members.some((m) => m.userId === ctx.userId)) {
        return { success: false, error: "Vous êtes déjà dans cette run" };
    }

    // Check if already in waitlist
    if (run.waitlist.some((w) => w.userId === ctx.userId)) {
        return { success: false, error: "Vous êtes déjà en file d'attente" };
    }

    // RATE LIMIT: Shared with sendJoinRequest (5 per 10 min)
    const limiter = await rateLimit(`join_request:${ctx.userId}:${guildId}`, 5, 10 * 60 * 1000);
    if (!limiter.success) return { success: false, error: "Trop d'actions. Veuillez réessayer plus tard." };

    // Find next available slot
    const usedSlots = run.members.map((m) => m.slot);
    const nextSlot = [1, 2, 3, 4].find((s) => !usedSlots.includes(s));

    if (nextSlot) {
        // Join directly
        try {
            await db.dreamRunMember.create({
                data: {
                    runId,
                    userId: ctx.userId,
                    slot: nextSlot,
                },
            });
        } catch (error: any) {
            // P2002: Unique constraint violation (Race condition on the slot)
            if (error.code === 'P2002') {
                return { success: false, error: "Ce slot vient tout juste d'être pris par un autre joueur. Veuillez réessayer." };
            }
            throw error; // Re-throw other unexpected errors
        }
    } else {
        // Add to waitlist
        const maxPosition = run.waitlist.length > 0
            ? Math.max(...run.waitlist.map((w) => w.position))
            : 0;

        await db.dreamWaitlist.create({
            data: {
                runId,
                userId: ctx.userId,
                position: maxPosition + 1,
            },
        });

        revalidatePath(`/dashboard/${ctx.guildId}/songes`);
        // Miroir agenda (R1) : la composition affichée suit les membres.
        await syncSongesMirror(guildId, runId);
        return { success: true, waitlisted: true };
    }

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    // Miroir agenda (R1) : la composition affichée suit les membres.
    await syncSongesMirror(guildId, runId);
    return { success: true, waitlisted: false };
}

const AddDreamRunMemberSchema = z.object({
    targetProfileId: z.string().min(1).max(64),
    /** Classe du membre inscrit (une de ses classes possédées) — validée côté serveur. */
    classe: z.string().trim().max(30).nullable().optional(),
});

/**
 * **Inscriptions par le créateur** — le leader de la run (ou un admin) inscrit un
 * autre membre d'office. Mêmes règles que `joinDreamRun` : run en recrutement,
 * isolement guilde, premier slot libre (1..4) sinon file d'attente (`DreamWaitlist`),
 * jamais de doublon ; la demande PENDING éventuelle de la cible est consommée.
 * Auth + RBAC fail-closed, Zod borné, rate limit Redis, embed Discord + miroir agenda.
 */
export async function addDreamRunMemberByLeader(
    guildId: string,
    runId: string,
    targetProfileId: string,
    classe?: string | null,
) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const parsed = AddDreamRunMemberSchema.safeParse({ targetProfileId, classe: classe ?? undefined });
    if (!parsed.success) return { success: false, error: "Données invalides" };

    const limiter = await rateLimit(`dream-organizer-add:${guildId}:${ctx.userId}`, 20, 60_000);
    if (!limiter.success) {
        return { success: false, code: "RATE_LIMITED", error: "Trop de requêtes. Veuillez réessayer plus tard." };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: ctx.guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const run = await db.dreamRun.findFirst({
            where: { id: runId, guildId: ctx.guildId },
            include: { members: true, waitlist: true },
        });
        if (!run) return { success: false, error: "Run non trouvée" };

        if (run.leaderId !== ctx.userId && !ctx.isAdmin) {
            return { success: false, error: "Seul le leader de la run ou un administrateur peut inscrire un membre." };
        }
        if (run.status !== "RECRUITING") {
            return { success: false, error: "Cette run n'est plus en recrutement" };
        }

        const target = await db.userProfile.findFirst({
            where: { id: parsed.data.targetProfileId, guildId: guildConfig.id, status: "ACTIVE" },
            select: { userId: true, pseudoDofus: true, classe: true, altPseudos: true, notificationPrefs: true },
        });
        if (!target?.userId) return { success: false, error: "Membre introuvable dans cette guilde" };

        // Classe choisie : validée contre le roster de la cible (fail-closed).
        const ownedClass = resolveOwnedClass(parsed.data.classe ?? null, target);
        if (!ownedClass.success) return { success: false, error: ownedClass.error };

        if (run.members.some((m) => m.userId === target.userId)) {
            return { success: false, error: "Ce membre est déjà dans cette run" };
        }
        if (run.waitlist.some((w) => w.userId === target.userId)) {
            return { success: false, error: "Ce membre est déjà en file d'attente" };
        }

        const usedSlots = new Set(run.members.map((m) => m.slot));
        const nextSlot = [1, 2, 3, 4].find((slot) => !usedSlots.has(slot));
        let waitlisted = false;

        if (nextSlot) {
            try {
                await db.dreamRunMember.create({
                    data: { runId, userId: target.userId, slot: nextSlot },
                });
            } catch (error: any) {
                if (error?.code === "P2002") {
                    return { success: false, error: "Ce slot vient tout juste d'être pris par un autre joueur. Veuillez réessayer." };
                }
                throw error;
            }
        } else {
            const maxPosition = run.waitlist.length > 0
                ? Math.max(...run.waitlist.map((w) => w.position))
                : 0;
            await db.dreamWaitlist.create({
                data: { runId, userId: target.userId, position: maxPosition + 1 },
            });
            waitlisted = true;
        }

        // Une demande en attente de la cible n'a plus lieu d'être : elle est déjà inscrite.
        await db.dreamJoinRequest.deleteMany({
            where: { runId, userId: target.userId, status: "PENDING" },
        });
        // La classe choisie vit dans une demande ACCEPTED (source lue par l'embed et la carte).
        if (ownedClass.classe) {
            await db.dreamJoinRequest.upsert({
                where: { runId_userId: { runId, userId: target.userId } },
                create: {
                    runId,
                    userId: target.userId,
                    classe: ownedClass.classe,
                    status: "ACCEPTED",
                    message: "Inscrit par le chef de run",
                },
                update: {
                    classe: ownedClass.classe,
                    status: "ACCEPTED",
                    message: "Inscrit par le chef de run",
                },
            });
        }

        const targetPrefs = (target.notificationPrefs as Record<string, unknown> | null) ?? {};
        if (targetPrefs.songes !== false) {
            try {
                await createNotification(
                    target.userId,
                    "SYSTEM_INFO",
                    "Inscription à une run Songes",
                    `Tu as été inscrit${waitlisted ? " en file d'attente" : ""} à une run Songes par le chef de run.`,
                    `/dashboard/${guildId}/songes`,
                    guildId,
                    "SONGES"
                );
            } catch (notifyError) {
                logger.warn("[addDreamRunMemberByLeader] notification de la cible échouée (non bloquant)", {
                    error: String(notifyError),
                });
            }
        }

        revalidatePath(`/dashboard/${ctx.guildId}/songes`);
        const { updateDiscordRunEmbed } = await import("@/server/songes-service");
        await updateDiscordRunEmbed(ctx.guildId, runId);
        await syncSongesMirror(guildId, runId);
        return { success: true, waitlisted };
    } catch (error) {
        logger.error("[addDreamRunMemberByLeader]", error);
        return { success: false, error: "Erreur lors de l'inscription" };
    }
}

export async function leaveDreamRun(guildId: string, runId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
        include: { members: true, waitlist: true },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    // If leader leaves, abandon the run — par la fonction UNIQUE, qui purge aussi le
    // post Discord et recopie le miroir agenda. Sans elle, le sujet de forum restait
    // vivant avec ses boutons alors que la run avait disparu du site.
    if (run.leaderId === ctx.userId) {
        const { abandonDreamRun } = await import("@/server/songes-service");
        const abandoned = await abandonDreamRun(guildId, runId);
        if (!abandoned) {
            return { success: false, error: "La run n'a pas pu être clôturée. Réessaie." };
        }

        revalidatePath(`/dashboard/${ctx.guildId}/songes`);
        return { success: true, runAbandoned: true };
    }

    // Remove from members
    const member = run.members.find((m) => m.userId === ctx.userId);
    if (member) {
        await db.dreamRunMember.delete({ where: { id: member.id } });
        await removePostDatePollVotesForUser("DREAM_RUN", runId, ctx.userId, ctx.guildId).catch(() => null);

        // Promote first waitlisted user
        const firstWaitlisted = run.waitlist[0];
        if (firstWaitlisted) {
            await db.$transaction([
                db.dreamRunMember.create({
                    data: {
                        runId,
                        userId: firstWaitlisted.userId,
                        slot: member.slot,
                    },
                }),
                db.dreamWaitlist.delete({ where: { id: firstWaitlisted.id } }),
                // Update positions
                db.dreamWaitlist.updateMany({
                    where: { runId },
                    data: { position: { decrement: 1 } },
                }),
            ]);
        }

        revalidatePath(`/dashboard/${ctx.guildId}/songes`);

        // Update Discord embed if it exists
        const { updateDiscordRunEmbed } = await import("@/server/songes-service");
        await updateDiscordRunEmbed(ctx.guildId, runId);

        // Miroir agenda (R1) : la composition affichée suit les membres.
        await syncSongesMirror(guildId, runId);

        return { success: true };
    }

    // Remove from waitlist
    const waitlisted = run.waitlist.find((w) => w.userId === ctx.userId);
    if (waitlisted) {
        await db.$transaction([
            db.dreamWaitlist.delete({ where: { id: waitlisted.id } }),
            db.dreamWaitlist.updateMany({
                where: { runId, position: { gt: waitlisted.position } },
                data: { position: { decrement: 1 } },
            }),
        ]);

        revalidatePath(`/dashboard/${ctx.guildId}/songes`);
        return { success: true };
    }

    return { success: false, error: "Vous n'êtes pas dans cette run" };
}

// ============================================
// START / COMPLETE RUN
// ============================================

export async function startDreamRun(guildId: string, runId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    if (run.leaderId !== ctx.userId) {
        return { success: false, error: "Seul le leader peut démarrer la run" };
    }

    if (run.status !== "RECRUITING") {
        return { success: false, error: "Cette run ne peut pas être démarrée" };
    }

    await db.dreamRun.update({
        where: { id: runId },
        data: {
            status: "IN_PROGRESS",
            startedAt: new Date(),
            currentFloor: 1,
        },
    });

    // Update Discord embed to reflect "In Progress" status
    const { updateDiscordRunEmbed } = await import("@/server/songes-service");
    await updateDiscordRunEmbed(ctx.guildId, runId);

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    return { success: true };
}

export async function completeDreamRun(guildId: string, runId: string, success: boolean) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    if (run.leaderId !== ctx.userId) {
        return { success: false, error: "Seul le leader peut terminer la run" };
    }

    await db.dreamRun.update({
        where: { id: runId },
        data: {
            status: success ? "COMPLETED" : "FAILED",
            completedAt: new Date(),
        },
    });

    // Chantier N (lot N-2a) : **seule** une run terminée s'annonce (un échec n'est pas une histoire
    // à raconter). L'acteur est le leader — la run porte un `userId`, l'émetteur le résout en profil.
    if (success) {
        await emitGuildActivity({
            guildId: ctx.guildId,
            userId: run.leaderId,
            kind: "songes",
            entityId: runId,
            detail: run.epreuveCode ?? null,
        });
    }

    // Remove Discord embed as the run is over
    const { deleteDiscordRunEmbed } = await import("@/server/songes-service");
    await deleteDiscordRunEmbed(ctx.guildId, runId);

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    // Miroir agenda (R1) : run terminée → COMPLETED (filigrane « Terminé »).
    await syncSongesMirror(guildId, runId);
    return { success: true };
}

// ============================================
// ADD FLOOR
// ============================================

export async function addDreamFloor(guildId: string, data: z.infer<typeof AddFloorSchema>) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const validated = AddFloorSchema.safeParse(data);
    if (!validated.success) {
        return { success: false, error: "Données invalides" };
    }

    const run = await db.dreamRun.findFirst({
        where: { id: validated.data.runId, guildId: ctx.guildId },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    if (run.leaderId !== ctx.userId) {
        return { success: false, error: "Seul le leader peut ajouter des étages" };
    }

    // RATE LIMIT: 30 floors per 10 minutes
    const limiter = await rateLimit(`add_dream_floor:${ctx.userId}:${run.id}`, 30, 10 * 60 * 1000);
    if (!limiter.success) return { success: false, error: "Action trop rapide. Votre progression semble suspecte." };

    if (run.status !== "IN_PROGRESS") {
        return { success: false, error: "La run n'est pas en cours" };
    }

    // Create floor and update run
    await db.$transaction([
        db.dreamFloor.create({
            data: {
                runId: validated.data.runId,
                floorNumber: validated.data.floorNumber,
                roomType: validated.data.roomType,
                difficulty: validated.data.difficulty,
                pointsReveGained: validated.data.pointsReveGained,
            },
        }),
        db.dreamRun.update({
            where: { id: validated.data.runId },
            data: {
                currentFloor: validated.data.floorNumber,
                pointsReve: { increment: validated.data.pointsReveGained },
            },
        }),
    ]);

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    return { success: true };
}

// ============================================
// ADD BONUS
// ============================================

// ============================================
// ADD BONUS / DELETE BONUS
// ============================================

export async function deleteDreamBonus(guildId: string, data: z.infer<typeof DeleteBonusSchema>) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const limiter = await rateLimit(`delete_dream_bonus:${ctx.userId}:${guildId}`, 10, 60_000);
    if (!limiter.success) return { success: false, error: "Trop d'actions. Veuillez réessayer plus tard." };

    const validated = DeleteBonusSchema.safeParse(data);
    if (!validated.success) return { success: false, error: "Données invalides" };

    const run = await db.dreamRun.findFirst({
        where: { id: validated.data.runId, guildId: ctx.guildId },
    });

    if (!run) return { success: false, error: "Run non trouvée" };
    if (run.leaderId !== ctx.userId) return { success: false, error: "Seul le leader peut supprimer des bonus" };

    await db.dreamRunBonus.delete({
        where: { id: validated.data.bonusId }
    });

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    return { success: true };
}

export async function addDreamBonus(guildId: string, data: z.infer<typeof AddBonusSchema>) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const limiter = await rateLimit(`add_dream_bonus:${ctx.userId}:${guildId}`, 10, 60_000);
    if (!limiter.success) return { success: false, error: "Trop d'actions. Veuillez réessayer plus tard." };

    const validated = AddBonusSchema.safeParse(data);
    if (!validated.success) {
        return { success: false, error: "Données invalides" };
    }

    const run = await db.dreamRun.findFirst({
        where: { id: validated.data.runId, guildId: ctx.guildId },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    if (run.leaderId !== ctx.userId) {
        return { success: false, error: "Seul le leader peut acheter des bonus" };
    }

    // Simply add the bonus, no PR cost system
    await db.dreamRunBonus.create({
        data: {
            runId: validated.data.runId,
            bonusName: validated.data.bonusName,
            bonusType: validated.data.bonusType,
            bonusRarete: validated.data.bonusRarete,
            cost: 0,
        },
    });

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    return { success: true };
}

// ============================================
// JOIN REQUEST SYSTEM
// ============================================

const SendJoinRequestSchema = z.object({
    runId: z.string(),
    classe: z.string().min(1),
    message: z.string().optional(),
    linkedStuffId: z.string().nullable().optional(),
    linkedStuffName: z.string().nullable().optional(),
    linkedStuffThumbnail: z.string().nullable().optional(),
    linkedStuffUrl: z.string().nullable().optional(),
});

export async function sendJoinRequest(guildId: string, data: z.infer<typeof SendJoinRequestSchema>) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    // RATE LIMIT: 5 join requests per 10 minutes per user/guild
    const limiter = await rateLimit(`join_request:${ctx.userId}:${guildId}`, 5, 10 * 60 * 1000);
    if (!limiter.success) {
        return { success: false, error: "Trop de demandes. Veuillez réessayer plus tard." };
    }

    const validated = SendJoinRequestSchema.safeParse(data);
    if (!validated.success) {
        return { success: false, error: "Données invalides" };
    }

    // Security Check: Ensure user has the 'canJoinSonges' permission 
    if (!ctx.canJoinSonges) {
        return { success: false, error: "Non autorisé: permission requise pour rejoindre les Songes" };
    }

    // Find run by ID AND Guild ID (Isolation)
    const run = await db.dreamRun.findFirst({
        where: {
            id: validated.data.runId,
            guildId: ctx.guildId
        },
        include: { members: true },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    // Allow candidature for RECRUITING or IN_PROGRESS runs — refus par cause sinon
    // (archivée / terminée / échouée), même règle que le service Discord.
    if (!isRunOpen(run.status)) {
        return { success: false, error: runJoinRefusal(run.status) };
    }

    // Check if already member
    if (run.members.some((m: { userId: string }) => m.userId === ctx.id)) {
        return { success: false, error: "Vous êtes déjà dans cette run" };
    }

    // Check if PENDING request already exists
    const existingPendingRequest = await db.dreamJoinRequest.findFirst({
        where: { runId: run.id, userId: ctx.id, status: "PENDING" },
    });
    if (existingPendingRequest) {
        return { success: false, error: "Vous avez déjà une demande en cours" };
    }

    // =========================================================================
    // ANTI-SPAM PROTECTION
    // Prevent users from spamming cancel/apply to trigger notifications
    // Check if the LEADER received a notification about THIS USER in the last 5 mins
    // =========================================================================

    // 1. Get candidate name (needed for the spam check query)
    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: run.guildId },
        select: { id: true, songesNotifyChannelId: true }, // Select channel ID here too for later
    });

    let candidateName = "Un joueur";
    let candidateProfileId = "";

    if (guildConfig) {
        const candidateProfile = await db.userProfile.findFirst({
            where: { userId: ctx.id, guildId: guildConfig.id },
            select: { id: true, discordNickname: true, pseudoDofus: true, user: { select: { name: true } } },
        });
        if (candidateProfile) {
            candidateName = getDisplayName(candidateProfile);
            candidateProfileId = candidateProfile.id;
        }
    }

    // 2. Check for recent notifications (Last 5 minutes)
    // We look for a notification sent to the LEADER, with title "Candidature Songes",
    // and containing the candidate's name.
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const recentSpam = await db.notification.findFirst({
        where: {
            userId: run.leaderId,
            title: "Candidature Songes",
            message: { contains: candidateName },
            createdAt: { gt: fiveMinutesAgo },
        },
    });

    if (recentSpam) {
        const timeSinceLastSpam = Date.now() - recentSpam.createdAt.getTime();
        const remainingTimeMs = 5 * 60 * 1000 - timeSinceLastSpam;

        if (remainingTimeMs > 0) {
            const minutes = Math.floor(remainingTimeMs / 60000);
            const seconds = Math.floor((remainingTimeMs % 60000) / 1000);
            return { success: false, error: `Veuillez patienter encore ${minutes}m ${seconds}s avant de candidater.` };
        }
    }

    // =========================================================================

    // Delete any old ACCEPTED/REJECTED requests to allow re-application
    // (unique constraint on runId + userId)
    await db.dreamJoinRequest.deleteMany({
        where: {
            runId: run.id,
            userId: ctx.id,
            status: { in: ["ACCEPTED", "REJECTED"] }
        },
    });

    const joinRequest = await db.dreamJoinRequest.create({
        data: {
            runId: validated.data.runId,
            userId: ctx.id!,
            classe: validated.data.classe,
            message: validated.data.message,
            linkedStuffId: validated.data.linkedStuffId ?? null,
            linkedStuffName: validated.data.linkedStuffName ?? null,
            linkedStuffThumbnail: validated.data.linkedStuffThumbnail ?? null,
            linkedStuffUrl: validated.data.linkedStuffUrl ?? null,
        },
    });

    // Create notification for leader if enabled
    if (run.notifyOnJoinRequest) {
        await createNotification(
            run.leaderId,
            "SONGES_JOIN_REQUEST",
            "Candidature Songes",
            `**${candidateName}** (${validated.data.classe}) • Étage ${run.currentFloor}`,
            `/dashboard/${guildId}/songes`,
            guildId
        );

        // Also send Discord notification if channel is configured
        if (guildConfig && guildConfig.songesNotifyChannelId) {
            // Get leader's pseudo for the embed
            const leaderProfile = await db.userProfile.findFirst({
                where: { userId: run.leaderId, guildId: guildConfig.id },
                select: { discordNickname: true, pseudoDofus: true, user: { select: { name: true } } },
            });
            const leaderName = leaderProfile?.discordNickname || leaderProfile?.user?.name || "Leader";

            // Get leader's Discord ID for mention
            const leaderAccount = await db.account.findFirst({
                where: { userId: run.leaderId, provider: "discord" },
                select: { providerAccountId: true },
            });
            const leaderMention = leaderAccount?.providerAccountId ? `<@${leaderAccount.providerAccountId}>` : leaderName;

            // Determine embed color based on difficulty tier
            let embedColor = 0x9333ea;
            if (run.difficulty.startsWith("CAUCHEMAR")) embedColor = 0xdc2626;
            else if (run.difficulty.startsWith("PARADOXE")) embedColor = 0xf59e0b;
            else if (run.difficulty.startsWith("REVE")) embedColor = 0x22c55e;

            const difficultyDisplay = run.difficulty.replace("_", " ");
            const { getAppBaseUrl } = await import("@/lib/utils");
            const runUrl = `${getAppBaseUrl()}/dashboard/${run.guildId}/songes`;

            // SECURITY: Validate channel belongs to this guild before sending
            const { validateChannelBelongsToGuild, sendChannelMessage } = await import("@/server/discord");
            const isValidChannel = await validateChannelBelongsToGuild(guildConfig.songesNotifyChannelId, run.guildId);

            if (isValidChannel) {
                const messageId = await sendChannelMessage(
                    guildConfig.songesNotifyChannelId,
                    `Un nouveau joueur a postulé.`,
                    {
                        embedTitle: "📩 Nouvelle candidature Songes",
                        embedColor,
                        fields: [
                            { name: "👤 Candidat", value: candidateName, inline: true },
                            { name: "🛡️ Classe", value: `**${validated.data.classe}**`, inline: true },
                            { name: "💀 Difficulté", value: `\`${difficultyDisplay}\``, inline: true },
                            { name: "📝 Message", value: validated.data.message ? `>>> ${validated.data.message.slice(0, 200)}` : "*Aucun*", inline: false },
                        ],
                        embedFooter: `SigilOS • Songes`,
                        mentionContent: `👋 ${leaderMention} — **${candidateName}** a postulé ! [→ Dashboard](<${runUrl}>)`,
                        suppressEmbeds: true,
                    }
                );

                if (messageId) {
                    await db.dreamJoinRequest.update({
                        where: { id: joinRequest.id },
                        data: {
                            discordMessageId: messageId,
                            discordChannelId: guildConfig.songesNotifyChannelId
                        }
                    });
                }
            }
        }
    }

    revalidatePath(`/dashboard/${run.guildId}/songes`);
    return { success: true };
}

export async function getPendingJoinRequests(guildId: string, runId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé", requests: [] };

    // Find run by ID AND Guild ID (Strict Isolation)
    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée ou accès refusé", requests: [] };
    }

    // Non-leaders are now allowed to see pending requests (UI requirement)
    // Visibility restriction handled by UI (Action buttons hidden for non-leaders)

    // Cleanup is now handled by the BullMQ worker (daily job)

    const requests = await db.dreamJoinRequest.findMany({
        where: { runId, status: "PENDING" },
        orderBy: { createdAt: "asc" },
    });

    // Fetch user profiles for display names
    // Note: run.guildId is Discord Guild ID, but profile.guildId is internal DB ID
    const userIds = requests.map(r => r.userId);

    // Get internal guildId from GuildConfig
    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: run.guildId },
        select: { id: true },
    });

    const profiles = guildConfig ? await db.userProfile.findMany({
        where: { userId: { in: userIds }, guildId: guildConfig.id },
        select: {
            userId: true,
            discordNickname: true,
            pseudoDofus: true,
            user: { select: { name: true, image: true } }
        },
    }) : [];

    // Enrich requests with display names and avatars
    const enrichedRequests = requests.map(r => {
        const profile = profiles.find(p => p.userId === r.userId);
        const displayName = profile?.discordNickname || profile?.pseudoDofus || profile?.user?.name || "Joueur";
        const avatar = profile?.user?.image || null;
        return { ...r, displayName, avatar };
    });

    return { success: true, requests: enrichedRequests };
}

const RespondJoinRequestSchema = z.object({
    requestId: z.string(),
    accept: z.boolean(),
});

export async function respondToJoinRequest(guildId: string, data: z.infer<typeof RespondJoinRequestSchema>) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const limiter = await rateLimit(`respond_join_request:${ctx.userId}:${guildId}`, 30, 60_000);
    if (!limiter.success) return { success: false, error: "Trop d'actions. Veuillez réessayer plus tard." };

    const validated = RespondJoinRequestSchema.safeParse(data);
    if (!validated.success) {
        return { success: false, error: "Données invalides" };
    }

    const request = await db.dreamJoinRequest.findFirst({
        where: { id: validated.data.requestId },
        include: { run: { include: { members: true } } },
    });

    if (!request) {
        return { success: false, error: "Demande non trouvée" };
    }

    // Security Check: Ensure request belongs to current guild
    if (request.run.guildId !== ctx.guildId) {
        return { success: false, error: "Non autorisé" };
    }

    // Only leader can respond
    if (request.run.leaderId !== ctx.userId) {
        return { success: false, error: "Seul le leader peut accepter/refuser" };
    }

    if (validated.data.accept) {
        // Check if there's room
        if (request.run.members.length >= 4) {
            return { success: false, error: "L'équipe est déjà complète" };
        }

        // Find next available slot
        const usedSlots = request.run.members.map((m: { slot: number }) => m.slot);
        const nextSlot = [1, 2, 3, 4].find((s) => !usedSlots.includes(s));

        if (!nextSlot) {
            return { success: false, error: "Aucun slot disponible" };
        }

        // Accept: add as member
        await db.$transaction([
            db.dreamJoinRequest.update({
                where: { id: validated.data.requestId },
                data: { status: "ACCEPTED", respondedAt: new Date() },
            }),
            db.dreamRunMember.create({
                data: {
                    runId: request.runId,
                    userId: request.userId,
                    slot: nextSlot,
                    linkedStuffId: request.linkedStuffId,
                    linkedStuffName: request.linkedStuffName,
                    linkedStuffThumbnail: request.linkedStuffThumbnail,
                    linkedStuffUrl: request.linkedStuffUrl,
                },
            }),
        ]);

        // Notify candidate of acceptance
        await createNotification(
            request.userId,
            "SYSTEM_INFO",
            "Candidature acceptée !",
            `Votre candidature pour la run ${request.run.difficulty} a été acceptée. Bienvenue dans l'équipe !`,
            `/dashboard/${request.run.guildId}/songes`,
            request.run.guildId,
            "SONGES"
        );

        // Update Discord embed
        const { updateDiscordRunEmbed } = await import("@/server/songes-service");
        await updateDiscordRunEmbed(request.run.guildId, request.runId);
    } else {
        // Reject
        await db.dreamJoinRequest.update({
            where: { id: validated.data.requestId },
            data: { status: "REJECTED", respondedAt: new Date() },
        });

        // Notify candidate of rejection
        await createNotification(
            request.userId,
            "SYSTEM_INFO",
            "Candidature refusée",
            `Votre candidature pour la run ${request.run.difficulty} a été refusée.`,
            `/dashboard/${request.run.guildId}/songes`,
            request.run.guildId,
            "SONGES"
        );
    }

    // Clean up Discord candidacy embed if it exists
    if (request.discordMessageId && request.discordChannelId) {
        try {
            const { deleteChannelMessage } = await import("@/server/discord");
            await deleteChannelMessage(request.discordChannelId, request.discordMessageId);
        } catch (error) {
            logger.error("[Songes] Error deleting candidacy message:", error);
        }
    }

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    // Miroir agenda (R1) : la composition affichée suit les membres.
    await syncSongesMirror(guildId, request.runId);
    return { success: true };
}

// ============================================
// KICK MEMBER (Leader only)
// ============================================

export async function kickMember(guildId: string, runId: string, targetUserId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
        include: { members: true, waitlist: true },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    // Only leader can kick
    if (run.leaderId !== ctx.userId) {
        return { success: false, error: "Seul le leader peut éjecter un membre" };
    }

    // Cannot kick yourself (use leave instead)
    if (targetUserId === ctx.userId) {
        return { success: false, error: "Utilisez 'quitter' pour vous retirer" };
    }

    // Find the member to kick
    const member = run.members.find((m: { userId: string }) => m.userId === targetUserId);
    if (!member) {
        return { success: false, error: "Ce joueur n'est pas dans la run" };
    }

    // Remove member
    await db.dreamRunMember.delete({ where: { id: member.id } });
    await removePostDatePollVotesForUser("DREAM_RUN", runId, targetUserId, ctx.guildId).catch(() => null);

    // Notify kicked member
    await createNotification(
        targetUserId,
        "SYSTEM_INFO",
        "Retiré d'une run Songes",
        `Vous avez été retiré de la run ${run.difficulty} par le leader.`,
        `/dashboard/${ctx.guildId}/songes`,
        guildId,
        "SONGES"
    );

    // Promote first waitlisted user
    const firstWaitlisted = run.waitlist[0];
    if (firstWaitlisted) {
        await db.$transaction([
            db.dreamRunMember.create({
                data: {
                    runId,
                    userId: firstWaitlisted.userId,
                    slot: member.slot,
                },
            }),
            db.dreamWaitlist.delete({ where: { id: firstWaitlisted.id } }),
            db.dreamWaitlist.updateMany({
                where: { runId },
                data: { position: { decrement: 1 } },
            }),
        ]);
    }

    // Update Discord embed
    const { updateDiscordRunEmbed } = await import("@/server/songes-service");
    await updateDiscordRunEmbed(ctx.guildId, runId);

    // Miroir agenda (R1) : la composition affichée suit les membres.
    await syncSongesMirror(guildId, runId);

    // Audit Log if kick by admin (redundant with leader check but for completeness)
    if (ctx.isAdmin && run.leaderId !== ctx.userId) {
        const guildConfig = await db.guildConfig.findUnique({ where: { discordGuildId: guildId }, select: { id: true } });
        await db.auditLog.create({
            data: {
                guildId: guildConfig!.id,
                actorUserId: ctx.userId,
                actorName: ctx.name || "Admin",
                action: "SONGES_MEMBER_KICKED_BY_ADMIN",
                targetType: "DREAM_RUN_MEMBER",
                targetId: targetUserId,
                metadata: { runId, leaderId: run.leaderId } as any,
            }
        });
    }

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    return { success: true };
}

// ============================================
// GET MY JOIN REQUEST STATUS
// ============================================

export async function getMyJoinRequestStatus(guildId: string, runId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé", status: null };

    // Only look for PENDING requests in the current guild context
    const request = await db.dreamJoinRequest.findFirst({
        where: {
            runId,
            userId: ctx.id,
            status: "PENDING",
            run: { guildId: ctx.guildId } // Strict Scoping
        },
        include: { run: { select: { guildId: true } } }
    });

    if (!request) {
        return { success: true, status: null };
    }

    // Check expiration on the fly
    const expirationThreshold = new Date(Date.now() - JOIN_REQUEST_TTL_MS);
    if (request.createdAt < expirationThreshold) {
        // Expire it now
        await db.dreamJoinRequest.update({
            where: { id: request.id },
            data: { status: "REJECTED", respondedAt: new Date() }
        });

        // Notify
        await createNotification(
            request.userId,
            "SYSTEM_INFO",
            "Candidature expirée",
            "Votre candidature a expiré (délai dépassé).",
            `/dashboard/${request.run.guildId}/songes`,
            request.run.guildId,
            "SONGES"
        );

        return { success: true, status: "REJECTED" };
    }

    return { success: true, status: request.status };
}

// ============================================
// GET MEMBER PROFILES (with Dofus pseudos)
// ============================================

export async function getMemberProfiles(guildId: string, userIds: string[]) {
    // Determine internal guildId for profile lookup
    const guildConfig = await (db.guildConfig as any).findUnique({
        where: { discordGuildId: guildId },
        select: { id: true, rolesMapping: true, usersMapping: true },
    });
    const internalGuildId = guildConfig?.id;

    // userIds are internal Prisma User IDs (not Discord IDs)
    // Query profiles directly
    const profiles = internalGuildId && userIds.length > 0 ? await db.userProfile.findMany({
        where: {
            userId: { in: userIds },
            guildId: internalGuildId,
        },
        select: {
            userId: true,
            pseudoDofus: true,
            classe: true,
            discordNickname: true,
            discordRoleName: true,
            user: {
                select: {
                    name: true,
                    image: true,
                    accounts: {
                        where: { provider: "discord" },
                        select: { providerAccountId: true }
                    }
                },
            },
        },
    }) : [];

    // Transform to include discordNickname with fallbacks + Admin check
    const rolesMapping = (guildConfig?.rolesMapping as Record<string, string[]>) || {};
    const usersMapping = (guildConfig?.usersMapping as Record<string, string[]>) || {};

    // identify role names that grant admin access
    const enrichedProfiles = profiles.map((p) => {
        const discordNickname = p.discordNickname || p.user?.name || null;
        const discordAccountId = p.user?.accounts?.[0]?.providerAccountId;

        const isAdmin = p.discordRoleName === "Administrateur" ||
            Object.entries(rolesMapping).some(([_, perms]) =>
                perms.includes("admin:access") && p.discordRoleName
            ) ||
            (discordAccountId && usersMapping[discordAccountId]?.includes("admin:access"));

        return {
            userId: p.userId,
            pseudoDofus: p.pseudoDofus,
            classe: p.classe,
            discordNickname,
            isAdmin,
            avatar: p.user?.image || null
        };
    });

    // For users without profiles, fetch from User table directly as fallback
    const foundUserIds = new Set(profiles.map((p) => p.userId));
    const missingUserIds = userIds.filter((uid) => !foundUserIds.has(uid));

    if (missingUserIds.length > 0) {
        const users = await db.user.findMany({
            where: { id: { in: missingUserIds } },
            select: { id: true, name: true, image: true },
        });

        for (const user of users) {
            enrichedProfiles.push({
                userId: user.id,
                pseudoDofus: null,
                classe: null,
                discordNickname: user.name || null,
                isAdmin: false,
                avatar: user.image || null
            });
        }
    }

    return { success: true, profiles: enrichedProfiles };
}


// ============================================
// UPDATE CURRENT FLOOR (Leader only)
// ============================================

export async function updateCurrentFloor(guildId: string, runId: string, floorNumber: number) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const limiter = await rateLimit(`update_current_floor:${ctx.userId}:${runId}`, 30, 60_000);
    if (!limiter.success) return { success: false, error: "Trop d'actions. Veuillez réessayer plus tard." };

    // Validate floor number
    if (floorNumber < 0 || floorNumber > 26) {
        return { success: false, error: "Numéro d'étage invalide (0-26)" };
    }

    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    // Only leader can update floor
    if (run.leaderId !== ctx.userId) {
        return { success: false, error: "Seul le leader peut modifier la progression" };
    }

    // Update the current floor
    await db.dreamRun.update({
        where: { id: runId },
        data: {
            currentFloor: floorNumber,
            // Auto-start if setting floor > 0 and not started yet
            ...(floorNumber > 0 && run.status === "RECRUITING" && {
                status: "IN_PROGRESS",
                startedAt: new Date(),
            }),
            // NO auto-complete at floor 26 - leader must use closeDreamRun action
        },
    });

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    return { success: true };
}

// ============================================
// CLOSE RUN (Leader manually marks as complete)
// ============================================

export async function closeDreamRun(guildId: string, runId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    // Dérogation administrateur (lot B, 30/10/2026) + modération des activités (`GAME_MODERATE`) :
    // sans elle, une run dont le leader est parti / banni restait **inclôturable**.
    if (run.leaderId !== ctx.userId && !ctx.isAdmin && !ctx.canManageSonges) {
        return { success: false, error: "Seul le leader ou un membre autorisé (Modération des Activités) peut clôturer la run" };
    }

    if (run.status !== "IN_PROGRESS") {
        return { success: false, error: "Seule une run en cours peut être clôturée" };
    }

    await db.dreamRun.update({
        where: { id: runId },
        data: {
            status: "COMPLETED",
            completedAt: new Date(),
        },
    });
    await closePostDatePollsForSource("DREAM_RUN", runId, { removeMessages: true }).catch(() => null);

    // Remove Discord embed
    const { deleteDiscordRunEmbed } = await import("@/server/songes-service");
    await deleteDiscordRunEmbed(ctx.guildId, runId);

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    // Miroir agenda (R1) : run clôturée → COMPLETED (filigrane « Terminé »).
    await syncSongesMirror(guildId, runId);
    return { success: true };
}

// ============================================
// REOPEN RUN (Leader can reopen a completed run)
// ============================================

export async function reopenDreamRun(guildId: string, runId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
    });

    if (!run) {
        return { success: false, error: "Run non trouvée" };
    }

    // Dérogation administrateur (lot B, 30/10/2026) + modération des activités — même raison que la clôture.
    if (run.leaderId !== ctx.userId && !ctx.isAdmin && !ctx.canManageSonges) {
        return { success: false, error: "Seul le leader ou un membre autorisé (Modération des Activités) peut réouvrir la run" };
    }

    if (run.status !== "COMPLETED" && run.status !== "FAILED") {
        return { success: false, error: "Seule une run terminée ou échouée peut être réouverte" };
    }

    await db.dreamRun.update({
        where: { id: runId },
        data: {
            status: "IN_PROGRESS",
            completedAt: null, // Clear completion date
        },
    });

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    // Miroir agenda (R1) : run réouverte → de nouveau visible si datée.
    await syncSongesMirror(guildId, runId);
    return { success: true };
}

// ============================================
// CANCEL JOIN REQUEST (User cancels their own)
// ============================================

export async function cancelJoinRequest(guildId: string, runId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    // Find user's pending request for this run (Scoped by Guild)
    const request = await db.dreamJoinRequest.findFirst({
        where: {
            runId,
            userId: ctx.id,
            status: "PENDING",
            run: { guildId: ctx.guildId }
        },
    });

    if (!request) {
        return { success: false, error: "Aucune candidature en attente" };
    }

    // Delete the request
    await db.dreamJoinRequest.delete({
        where: { id: request.id },
    });

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    return { success: true };
}

// ============================================
// NOTIFY MEMBERS ACTION
// ============================================

export async function triggerRunNotification(guildId: string, runId: string, message: string, scheduledAt?: Date) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
        include: { members: true }
    });

    if (!run) return { success: false, error: "Run non trouvée" };
    if (run.leaderId !== ctx.userId) return { success: false, error: "Seul le leader peut notifier les membres" };

    // Spam Protection: 15 minutes cooldown
    const COOLDOWN_MS = 15 * 60 * 1000;
    if (run.lastReminderAt && (Date.now() - run.lastReminderAt.getTime() < COOLDOWN_MS)) {
        const remainingMinutes = Math.ceil((COOLDOWN_MS - (Date.now() - run.lastReminderAt.getTime())) / 60000);
        return { success: false, error: `Anti-spam : Veuillez attendre ${remainingMinutes} minute(s) avant le prochain rappel.` };
    }

    // Dashboard notifications for each member
    // Use relative time (locale-independent) so it works for every timezone
    const { formatDistanceToNow } = await import("date-fns");
    const { fr } = await import("date-fns/locale");
    const rdvLabel = scheduledAt
        ? `RDV prévu dans ${formatDistanceToNow(scheduledAt, { locale: fr, addSuffix: false })} • ${message}`
        : `Message du leader : ${message}`;

    const notificationPromises = run.members.map(member =>
        createNotification(
            member.userId,
            "SYSTEM_INFO",
            "Rappel Songes",
            rdvLabel,
            `/dashboard/${ctx.guildId}/songes`,
            guildId,
            "SONGES"
        )
    );

    await Promise.all(notificationPromises);

    // Update last reminder timestamp
    await db.dreamRun.update({
        where: { id: runId },
        data: { lastReminderAt: new Date() }
    });

    // Discord Ping
    const { notifyRunMembers } = await import("@/server/songes-service");

    // Format message for Discord with timestamp if provided
    let discordMessage = message;
    if (scheduledAt) {
        const unixTimestamp = Math.floor(scheduledAt.getTime() / 1000);
        discordMessage = `🕒 **Rendez-vous prévu :** <t:${unixTimestamp}:F> (<t:${unixTimestamp}:R>)\n\n${message}`;
    }

    const result = await notifyRunMembers(ctx.guildId, runId, discordMessage);

    // Track leader reminders for later cleanup
    if (result.success && result.messageId && run.discordChannelId) {
        await db.dreamRunReminder.create({
            data: {
                runId: runId,
                discordMessageId: result.messageId,
                discordChannelId: run.discordChannelId
            }
        });
    }

    return result;
}

/**
 * Statut vocal avant rappel manuel Songes — lecture seule (aucun ping).
 * Visible par : seul le leader de la run (même règle que `triggerRunNotification`).
 */
export async function getSongesVoiceStatus(guildId: string, runId: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };
    try {
        const run = await db.dreamRun.findFirst({
            where: { id: runId, guildId: ctx.guildId },
            select: { id: true, leaderId: true, members: { select: { userId: true } } },
        });
        if (!run) return { success: false, error: "Run non trouvée" };
        if (run.leaderId !== ctx.userId) return { success: false, error: "Seul le leader peut voir ce statut" };

        const accounts = await db.account.findMany({
            where: { userId: { in: run.members.map(m => m.userId) }, provider: "discord" },
            select: { providerAccountId: true },
        });
        const leaderAccount = await db.account.findFirst({
            where: { userId: run.leaderId, provider: "discord" },
            select: { providerAccountId: true },
        });
        const { splitByVoice } = await import("@/server/voice-reminder-service");
        const split = await splitByVoice(
            guildId,
            accounts.map(a => a.providerAccountId),
            leaderAccount?.providerAccountId ?? null
        );
        return {
            success: true,
            total: accounts.length,
            present: split.presentCount,
            absent: split.absentCount,
            captainInVoice: !!split.captainChannelId,
        };
    } catch (error) {
        logger.error("[getSongesVoiceStatus] error:", error);
        return { success: false, error: "Erreur lors de la lecture du vocal" };
    }
}

// ============================================
// CONTRIBUTION POINTS — CLOSE RUN WITH DISTRIBUTION
// ============================================

/**
 * Points de contribution Songes — calcul délégué à la config admin
 * `GuildConfig.pointsConfig` (défauts : Rêve = 1, Paradoxe = 2, Cauchemar = 3).
 * Épreuves exclues (gérées séparément par l'appelant).
 */

/**
 * Lightweight guild member list for the Songes close modal.
 * Returns id (profileId), name, and avatar of active guild members.
 */
export async function getSongesGuildMembersForClose(
    guildId: string
): Promise<{ success: boolean; data?: { id: string; userId: string; name: string; image: string | null; classes: string[] }[]; error?: string }> {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { id: true },
    });
    if (!guildConfig) return { success: false, error: "Guilde introuvable" };

    const profiles = await db.userProfile.findMany({
        where: { guildId: guildConfig.id, status: "ACTIVE" },
        select: {
            id: true,
            userId: true,
            discordNickname: true,
            pseudoDofus: true,
            classe: true,
            altPseudos: true,
            user: { select: { name: true, image: true } },
        },
        orderBy: { pseudoDofus: "asc" },
    });

    return {
        success: true,
        data: profiles.map((p) => ({
            id: p.id,           // profileId (used for contribution points)
            userId: p.userId,   // internal userId (used to match run members)
            name: getDisplayName(p),
            image: p.user.image,
            // Seules les classes (icônes + choix) — jamais les pseudos des mules.
            classes: getUserAllowedClasses(p),
        })),
    };
}

/**
 * Clôture une run Songes et distribue les points de contribution aux présents validés.
 *
 * - **Les runs « épreuve » distribuent AUSSI** : l'écran de clôture annonce le barème de la
 *   difficulté (réglé par la guilde dans `admin/points`) et « Confirmer & distribuer » ⇒ refuser
 *   ici était une **impasse**. Mesure du 13/10/2026 : une run PARADOXE II (épreuve) affichait
 *   « +2 points » puis renvoyait « Les runs épreuve ne distribuent pas de points de contribution »
 *   — la garde venait d'un passage sécurité générique (`4881fb1b`, 04/04/2026) et **aucun appelant
 *   ne la respectait** (le docblock l'imputait au client, qui ne l'a jamais vérifiée).
 * - Le **leader** (créateur) ne reçoit pas de points.
 * - Les membres sont identifiés par leur **profileId** interne ; l'écriture reste **bornée à la
 *   guilde** (`guildId: guildConfig.id`) et **journalisée** (`SONGES_RUN_CLOSED_WITH_CONTRIBUTIONS`,
 *   avec la difficulté **et** le code d'épreuve éventuel).
 * @param validatedProfileIds - profileIds des participants à récompenser (validés par le leader)
 */
export async function closeRunWithContributions(
    guildId: string,
    runId: string,
    validatedProfileIds: string[]
): Promise<{ success: boolean; data?: { pointsAwarded: number }; error?: string }> {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    // Load run with guildId isolation
    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId: ctx.guildId },
        include: { members: true },
    });

    if (!run) return { success: false, error: "Run non trouvée" };

    // Leader, admin ou modération des activités (`GAME_MODERATE`) : la clôture avec distribution
    // reste tracée (acteur + `byStaff`) et le leader est toujours exclu des points.
    const staffClosure = run.leaderId !== ctx.userId;
    if (staffClosure && !ctx.isAdmin && !ctx.canManageSonges) {
        return { success: false, error: "Seul le leader ou un membre autorisé peut valider la clôture avec distribution" };
    }
    if (run.status !== "RECRUITING" && run.status !== "IN_PROGRESS") {
        return { success: false, error: "Seule une run ouverte peut être clôturée avec distribution" };
    }

    // Les runs « épreuve » distribuent le barème de leur difficulté, exactement comme les autres :
    // l'écran de clôture l'annonce, le leader est exclu, l'écriture est bornée à la guilde.

    // Get internal guildConfig to resolve profile IDs + config points personnalisée (admin)
    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { id: true, pointsConfig: true },
    });
    if (!guildConfig) return { success: false, error: "Guilde introuvable" };

    const pts = resolveSongesContributionPoints(run.difficulty, guildConfig.pointsConfig as unknown);

    // Determine the leader's profile ID to exclude them from rewards
    const leaderProfile = await db.userProfile.findFirst({
        where: { userId: run.leaderId, guildId: guildConfig.id },
        select: { id: true },
    });
    const leaderProfileId = leaderProfile?.id ?? null;

    // Staff non-leader : borner aux membres réels de la run et exclure l'acteur
    // (sinon un membre du staff pourrait s'auto-attribuer des points).
    let actorProfileId: string | null = null;
    let runMemberProfileIds: string[] = [];
    if (staffClosure) {
        const actorProfile = await db.userProfile.findFirst({
            where: { userId: ctx.userId, guildId: guildConfig.id },
            select: { id: true },
        });
        actorProfileId = actorProfile?.id ?? null;
        const memberProfiles = await db.userProfile.findMany({
            where: { guildId: guildConfig.id, userId: { in: run.members.map((member) => member.userId) } },
            select: { id: true },
        });
        runMemberProfileIds = memberProfiles.map((profile) => profile.id);
    }

    // Le leader est toujours exclu ; le staff ne distribue qu'aux membres de la run.
    const staffEligibleProfileIds = staffClosure
        ? new Set(
              resolveSongesClosureRewardProfileIds({
                  validatedProfileIds,
                  leaderProfileId,
                  staffClosure,
                  actorProfileId,
                  runMemberProfileIds,
              })
          )
        : null;
    const toReward = validatedProfileIds.filter((pid) => pid !== leaderProfileId)
        .filter((pid) => !staffEligibleProfileIds || staffEligibleProfileIds.has(pid));

    // Remove Discord embed before deleting run from DB
    try {
        const { deleteDiscordRunEmbed } = await import("@/server/songes-service");
        await deleteDiscordRunEmbed(ctx.guildId, runId);
    } catch (_) {
        // Non-fatal
    }

    // Miroir agenda (R1) : la run est clôturée mais le miroir reste en
    // COMPLETED (filigrane « Terminé ») — on le fige AVANT de supprimer la run.
    await db.dreamRun.update({
        where: { id: runId },
        data: { status: "COMPLETED", completedAt: new Date() },
    });
    await closePostDatePollsForSource("DREAM_RUN", runId, { removeMessages: true }).catch(() => null);
    await syncSongesMirror(guildId, runId);

    // Delete the run (Ménage Time)
    await db.dreamRun.delete({
        where: { id: runId },
    });

    // Award contribution points
    if (toReward.length > 0) {
        await db.userProfile.updateMany({
            where: {
                id: { in: toReward },
                guildId: guildConfig.id, // guild isolation
            },
            data: { contributionPoints: { increment: pts } },
        });
    }

    // Audit log
    try {
        await db.auditLog.create({
            data: {
                guildId: guildConfig.id,
                actorUserId: ctx.userId,
                actorName: ctx.name || (run.leaderId !== ctx.userId ? "Staff" : "Leader"),
                action: "SONGES_RUN_CLOSED_WITH_CONTRIBUTIONS",
                targetType: "DREAM_RUN",
                targetId: runId,
                metadata: {
                    difficulty: run.difficulty,
                    epreuveCode: run.epreuveCode,
                    pointsAwarded: pts,
                    rewardedCount: toReward.length,
                    byStaff: staffClosure,
                } as any,
            },
        });
    } catch (_) {
        // Non-fatal audit log failure
    }

    revalidatePath(`/dashboard/${ctx.guildId}/songes`);
    return { success: true, data: { pointsAwarded: pts } };
}

/**
 * Fetch past dream runs for a specific member
 */
export async function getMemberDreamRuns(guildId: string, userId?: string) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié ou non autorisé" };

    const targetUserId = userId || ctx.userId;

    const runs = await db.dreamRun.findMany({
        where: {
            guildId: ctx.guildId,
            members: {
                some: { userId: targetUserId }
            },
            status: { in: ["COMPLETED", "FAILED", "ABANDONED"] }
        },
        include: {
            members: {
                orderBy: { slot: "asc" },
                include: {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            image: true,
                            profiles: {
                                where: { guildId: ctx.guildId },
                                select: { pseudoDofus: true, classe: true }
                            }
                        }
                    }
                }
            },
            _count: {
                select: { floors: true }
            }
        },
        orderBy: { completedAt: "desc" },
        take: 20
    });

    return { success: true, runs };
}

// ============================================
// UPDATE STUFF
// ============================================

const UpdateStuffSchema = z.object({
    runId: z.string(),
    linkedStuffId: z.string().nullable(),
    linkedStuffName: z.string().nullable(),
    linkedStuffThumbnail: z.string().nullable(),
    linkedStuffUrl: z.string().nullable(),
});

export async function updateMemberStuff(guildId: string, data: z.infer<typeof UpdateStuffSchema>) {
    const ctx = await getGuildUserContext(guildId);
    if (!ctx) return { success: false, error: "Non authentifié" };

    const limiter = await rateLimit(`update_member_stuff:${ctx.userId}:${guildId}`, 10, 60_000);
    if (!limiter.success) return { success: false, error: "Trop d'actions. Veuillez réessayer plus tard." };

    const validated = UpdateStuffSchema.safeParse(data);
    if (!validated.success) return { success: false, error: "Données invalides" };

    // Update the member record for this user in this run
    await db.dreamRunMember.update({
        where: {
            runId_userId: {
                runId: validated.data.runId,
                userId: ctx.userId
            }
        },
        data: {
            linkedStuffId: validated.data.linkedStuffId,
            linkedStuffName: validated.data.linkedStuffName,
            linkedStuffThumbnail: validated.data.linkedStuffThumbnail,
            linkedStuffUrl: validated.data.linkedStuffUrl
        }
    });

    revalidatePath(`/dashboard/${guildId}/songes`);
    return { success: true };
}
